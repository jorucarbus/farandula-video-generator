"""Juez LOCAL de tomas de paso (gratis, sin Gemini; pedido de ella 2026-12-27). Por cada cuadro dice si sirve como toma de la persona:
misma cara que la referencia (OpenCV YuNet + SFace), sola en el cuadro, nítida, que quepa en un recorte vertical, y si tiene letras
puestas encima (OCR que ya trae Windows, herramientas/letras.ps1).
Uso: juez_tomas.py <pedido.json: {"ref": ruta, "cuadros": [rutas]}>  → última línea de stdout: {"tomas": [{es, sim, despejada, letras, limpia, nitida, sola, vertical}]}
Modelos (no versionados): data-motor/modelos/face_detection_yunet_2023mar.onnx y face_recognition_sface_2021dec.onnx (opencv_zoo, Apache 2.0)."""
import json, os, subprocess, sys, tempfile
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
MOD = os.path.join(AQUI, '..', 'data-motor', 'modelos')
DET = os.path.join(MOD, 'face_detection_yunet_2023mar.onnx')
REC = os.path.join(MOD, 'face_recognition_sface_2021dec.onnx')
UMBRAL = 0.40      # coseno SFace: 0,363 es el corte de OpenCV; un poco más alto para no confundir parecidos
MIN_CARA = 0.07    # la cara tiene que medir al menos 7 % del lado corto del cuadro (más chica no sirve como toma)


def leer(ruta):
    img = cv2.imdecode(np.fromfile(ruta, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError('no abre: ' + ruta)
    return img


def caras(det, img):
    h, w = img.shape[:2]
    det.setInputSize((w, h))
    _, f = det.detect(img)
    return [] if f is None else [x for x in f if x[14] >= 0.75]


def rasgo(rec, img, cara):
    return rec.feature(rec.alignCrop(img, cara))


def ocr(rutas):
    """{ruta: [[texto, x0, y0, x1, y1], ...]} con el OCR de Windows; si falla, {} (las letras quedan sin revisar)."""
    if not rutas:
        return {}
    d = tempfile.mkdtemp(prefix='juez-ocr-')
    lista, salida = os.path.join(d, 'l.txt'), os.path.join(d, 's.jsonl')
    with open(lista, 'w', encoding='utf8') as a:
        a.write('\n'.join(os.path.abspath(r) for r in rutas))
    try:
        subprocess.run(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', os.path.join(AQUI, 'letras.ps1'), lista, salida],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600, creationflags=0x08000000)
        with open(salida, encoding='utf8') as a:
            return {os.path.basename(j['f']).lower(): j['l'] for j in map(json.loads, a)}  # letras.ps1 devuelve solo el nombre del archivo
    except Exception:
        return {}


def letras(lineas, cara):
    """ninguna | borde (solo en la franja de arriba o de abajo, lejos de la cara) | encima (toca la cara o cruza el centro)."""
    cx0, cy0, cx1, cy1 = cara
    hay = 'ninguna'
    for t, x0, y0, x1, y1 in lineas:
        if len(str(t).strip()) < 2:
            continue
        toca = not (x1 < cx0 or x0 > cx1 or y1 < cy0 or y0 > cy1)
        centro = y1 > 0.35 and y0 < 0.65 and x0 < 0.5 < x1
        if toca or centro:
            return 'encima'
        hay = 'borde'
    return hay


def main():
    pedido = json.load(open(sys.argv[1], encoding='utf8'))
    det = cv2.FaceDetectorYN.create(DET, '', (320, 320), 0.75, 0.3, 5000)
    rec = cv2.FaceRecognizerSF.create(REC, '')
    ref = leer(pedido['ref'])
    cr = caras(det, ref)
    if not len(cr):
        raise RuntimeError('no encuentro una cara en la foto de referencia')
    fr = rasgo(rec, ref, max(cr, key=lambda c: c[2] * c[3]))
    textos = ocr(pedido['cuadros'])
    out = []
    for ruta in pedido['cuadros']:
        r = {'es': False, 'sim': 0, 'despejada': True, 'letras': 'ninguna', 'limpia': True, 'nitida': True, 'sola': True, 'vertical': True}
        try:
            img = leer(ruta)
            h, w = img.shape[:2]
            lado = min(w, h)
            cs = [c for c in caras(det, img) if c[2] >= lado * MIN_CARA * 0.5]
            sims = [float(rec.match(fr, rasgo(rec, img, c), cv2.FaceRecognizerSF_FR_COSINE)) for c in cs]
            if cs:
                k = int(np.argmax(sims))
                c, s = cs[k], sims[k]
                r['sim'] = round(s, 3)
                r['es'] = s >= UMBRAL and c[2] >= lado * MIN_CARA
                r['despejada'] = c[14] >= 0.85  # lentes oscuros, manos o pelo encima bajan la confianza del detector
                # sola: ninguna otra cara de tamaño parecido (las de fondo, chiquitas, no cuentan)
                otras = [o for i, o in enumerate(cs) if i != k and o[2] >= c[2] * 0.5]
                r['sola'] = not otras
                # limpia: la misma persona dos veces = pantalla dividida o collage
                r['limpia'] = sum(1 for x in sims if x >= UMBRAL) <= 1
                x0, y0 = max(0, int(c[0])), max(0, int(c[1]))
                cara = img[y0:int(c[1] + c[3]), x0:int(c[0] + c[2])]
                if cara.size:
                    g = cv2.cvtColor(cara, cv2.COLOR_BGR2GRAY)
                    g = cv2.resize(g, (112, int(112 * g.shape[0] / max(1, g.shape[1]))))
                    r['nitida'] = cv2.Laplacian(g, cv2.CV_64F).var() >= 30 and g.mean() >= 35
                if w > h:  # horizontal: el recorte 9:16 alrededor de su cara (un tercio del ancho) tiene que mostrarla entera y sola
                    cw = h * 9 / 16
                    ccx = min(max(c[0] + c[2] / 2, cw / 2), w - cw / 2)
                    r['vertical'] = c[0] >= ccx - cw / 2 and c[0] + c[2] <= ccx + cw / 2 and not any(abs(o[0] + o[2] / 2 - ccx) < cw / 2 for o in otras)
                lin = textos.get(os.path.basename(ruta).lower(), [])
                r['letras'] = letras(lin, (c[0] / w, c[1] / h, (c[0] + c[2]) / w, (c[1] + c[3]) / h))
        except Exception as e:
            r['error'] = str(e)[:120]
        out.append(r)
    print(json.dumps({'tomas': out}, default=lambda x: x.item() if hasattr(x, 'item') else str(x)))


if __name__ == '__main__':
    main()
