"""Parte LOCAL de la etiqueta de un clip (gratis; pedido de ella 2026-12-27: etiquetado mixto). De unos cuadros del clip saca:
personas visibles (caras con OpenCV YuNet), dónde está el rostro principal y el texto puesto encima (OCR de Windows, herramientas/letras.ps1).
Lo que hay que "entender" (descripción, tipo, vestuario, lugar) lo sigue poniendo Gemini con pocos cuadros chicos (edl/biblioteca.js).
Uso: etiqueta_pc.py <pedido.json: {"cuadros": [{"ruta", "t"}]}>  → última línea: {"personas": n, "rostro": {t, cx, cy, r} | null, "texto": "..."}"""
import json, os, re, subprocess, sys, tempfile
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
DET = os.path.join(AQUI, '..', 'data-motor', 'modelos', 'face_detection_yunet_2023mar.onnx')
MARCA = re.compile(r'^\W*$')


def ocr(rutas):
    d = tempfile.mkdtemp(prefix='etq-ocr-')
    lista, salida = os.path.join(d, 'l.txt'), os.path.join(d, 's.jsonl')
    with open(lista, 'w', encoding='utf8') as a:
        a.write('\n'.join(os.path.abspath(r) for r in rutas))
    try:
        subprocess.run(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', os.path.join(AQUI, 'letras.ps1'), lista, salida],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300, creationflags=0x08000000)
        with open(salida, encoding='utf8') as a:
            return {os.path.basename(j['f']).lower(): j['l'] for j in map(json.loads, a)}
    except Exception:
        return {}


def main():
    cuadros = json.load(open(sys.argv[1], encoding='utf8'))['cuadros']
    det = cv2.FaceDetectorYN.create(DET, '', (320, 320), 0.75, 0.3, 5000)
    cuentas, mejor = [], None
    for c in cuadros:
        img = cv2.imdecode(np.fromfile(c['ruta'], dtype=np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            continue
        h, w = img.shape[:2]
        det.setInputSize((w, h))
        _, f = det.detect(img)
        f = [] if f is None else [x for x in f if x[2] >= min(w, h) * 0.04]  # caras de fondo diminutas no cuentan
        cuentas.append(len(f))
        for x in f:
            nota = x[2] * x[14]
            if not mejor or nota > mejor[0]:
                mejor = (nota, {'t': c['t'], 'cx': round(float((x[0] + x[2] / 2) / w), 4), 'cy': round(float((x[1] + x[3] / 2) / h), 4), 'r': round(float(max(x[2], x[3]) / 2 / w), 4)})
    textos, vistos = [], set()
    for lineas in ocr([c['ruta'] for c in cuadros]).values():
        for l in lineas:
            t = str(l[0]).strip()
            if len(t) >= 3 and not MARCA.match(t) and t.lower() not in vistos:
                vistos.add(t.lower()); textos.append(t)
    personas = sorted(cuentas)[len(cuentas) // 2] if cuentas else 0  # la mediana: una cara que pasa en un cuadro no cuenta
    print(json.dumps({'personas': int(personas), 'rostro': mejor[1] if mejor else None, 'texto': ' · '.join(textos)[:160]}))


if __name__ == '__main__':
    main()
