"""Cara de una persona a partir de FOTOS QUE MANDA ELLA (local, gratis, sin Gemini; pedido de ella 2026-12-27: "que me pida imágenes y no esté adivinando").
Con una foto: tiene que haber UNA cara clara (las de fondo, chiquitas, no cuentan). Con varias: gana la cara que se repite en más fotos
(OpenCV YuNet + SFace); si ninguna se repite en al menos la mitad, no se adivina.
Uso: cara_fotos.py <pedido.json: {"fotos": [rutas]}>  → última línea de stdout:
  {"ok": true, "foto": ruta, "rostro": {"cx", "cy", "r"}, "mira": "frente"|"izquierda"|"derecha", "fotos": n, "coinciden": k}
  {"ok": false, "error": "por qué no"}"""
import json, os, sys
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
MOD = os.path.join(AQUI, '..', 'data-motor', 'modelos')
UMBRAL = 0.40


def leer(ruta):
    img = cv2.imdecode(np.fromfile(ruta, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError('no abre: ' + ruta)
    h, w = img.shape[:2]
    k = 1600 / max(h, w)
    return cv2.resize(img, (int(w * k), int(h * k))) if k < 1 else img


def mira(c):
    # landmarks YuNet: ojo derecho (4,5), ojo izquierdo (6,7), nariz (8,9) en píxeles de la imagen
    ojos = (c[4] + c[6]) / 2, abs(c[6] - c[4]) or 1
    d = (c[8] - ojos[0]) / ojos[1]
    return 'derecha' if d > 0.18 else 'izquierda' if d < -0.18 else 'frente'


def main():
    pedido = json.load(open(sys.argv[1], encoding='utf8'))
    fotos = pedido['fotos']
    fuente = pedido.get('fuentes') or list(range(len(fotos)))  # varios cuadros de un mismo link cuentan como UNA fuente
    det = cv2.FaceDetectorYN.create(os.path.join(MOD, 'face_detection_yunet_2023mar.onnx'), '', (320, 320), 0.8, 0.3, 5000)
    rec = cv2.FaceRecognizerSF.create(os.path.join(MOD, 'face_recognition_sface_2021dec.onnx'), '')
    caras = []  # (fuente, img, cara, rasgo, foto)
    for i, ruta in enumerate(fotos):
        try:
            img = leer(ruta)
        except Exception:
            continue
        h, w = img.shape[:2]
        det.setInputSize((w, h))
        _, f = det.detect(img)
        if f is None:
            continue
        grande = max(x[2] for x in f)
        for c in f:
            if c[2] >= max(grande * 0.5, min(w, h) * 0.06):  # las de fondo no cuentan
                caras.append((fuente[i], img, c, rec.feature(rec.alignCrop(img, c)), i))
    if not caras:
        return {'ok': False, 'error': 'no encontré ninguna cara clara en las fotos'}
    n = len({x[0] for x in caras})
    if len(fotos) == 1 or n == 1:
        en = [x for x in caras if x[4] == caras[0][4]]
        if len({x[4] for x in caras}) == 1 and len(en) > 1:
            return {'ok': False, 'error': f'en la foto salen {len(en)} personas: mándame una donde salga sola, o 2-3 fotos distintas de ella'}
        mejor, coinciden = en[0], 1
    else:
        # por cada cara: en cuántas fotos DISTINTAS hay una cara igual
        def votos(a):
            return len({b[0] for b in caras if b[0] != a[0] and rec.match(a[3], b[3], cv2.FaceRecognizerSF_FR_COSINE) >= UMBRAL}) + 1
        puntos = [(votos(a), a[2][2] * a[2][14], k) for k, a in enumerate(caras)]
        v, _, k = max(puntos)
        if v < max(2, (n + 1) // 2):
            return {'ok': False, 'error': f'ninguna cara se repite en tus {n} fotos: mándame fotos donde se le vea bien la cara'}
        grupo = [a for a in caras if a is caras[k] or rec.match(caras[k][3], a[3], cv2.FaceRecognizerSF_FR_COSINE) >= UMBRAL]
        # de ese grupo, la foto donde la cara sale más grande, nítida y sola
        def nota(a):
            otras = sum(1 for b in caras if b[4] == a[4] and b is not a)
            return a[2][2] * a[2][14] / (1 + otras)
        mejor, coinciden = max(grupo, key=nota), v
    _, img, c, _, i = mejor
    h, w = img.shape[:2]
    return {'ok': True, 'foto': fotos[i], 'rostro': {'cx': round(float((c[0] + c[2] / 2) / w), 4), 'cy': round(float((c[1] + c[3] / 2) / h), 4), 'r': round(float(max(c[2], c[3]) / 2 / w), 4)},
            'mira': mira(c), 'fotos': n, 'coinciden': int(coinciden)}


if __name__ == '__main__':
    try:
        r = main()
    except Exception as e:
        r = {'ok': False, 'error': str(e)[:200]}
    print(json.dumps(r))
