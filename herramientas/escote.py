"""Protege el escote de una toma, en local y gratis: lo mide, o lo cubre con un sticker o un difuminado que sigue al cuerpo.
Uso: python herramientas/escote.py <video> medir|sticker|blur [salida.mp4] [sticker.png]   -> JSON {personas, piel, perdidos, cubierto, motivo}
La zona sale del rostro (el pecho queda a ~1,9 alturas de cara) y se sigue con el movimiento de la propia ropa y piel; se suaviza mirando
toda la toma, asi no tiembla ni llega tarde. piel = parte del pecho con el color de piel del rostro (0 a 1)."""
import json, os, subprocess, sys
import cv2, numpy as np, mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
video, modo = sys.argv[1], sys.argv[2]
FF = os.environ.get('FFMPEG_GRABAR', 'ffmpeg')
det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=BaseOptions(model_asset_buffer=open(os.path.join(RAIZ, 'data-motor', 'modelos', 'blaze_face_short_range.tflite'), 'rb').read()), min_detection_confidence=0.5))


def fin(**k):
    print(json.dumps(k)); sys.exit(0)


def leer():
    c = cv2.VideoCapture(video); fps = c.get(cv2.CAP_PROP_FPS) or 30
    while True:
        ok, f = c.read()
        if not ok: break
        yield f, fps


def caras(im, zona=None):
    """Ventanas cuadradas (el modelo reduce a 128 px). zona = (x, y, alto) de la cara anterior: mira solo alrededor."""
    H, W = im.shape[:2]; rgb = cv2.cvtColor(im, cv2.COLOR_BGR2RGB); out = []
    if zona:
        l = int(min(H, W, zona[2] * 4)); V = [(int(min(max(0, zona[0] - l / 2), W - l)), int(min(max(0, zona[1] - l / 2), H - l)), l)]
    else:
        V = []
        for l in (min(H, W), min(H, W) * 5 // 9):
            ps = lambda t: sorted({0, t - l, *range(0, max(1, t - l), l // 2)})
            V += [(x, y, l) for y in ps(H) for x in ps(W)]
    for x, y, l in V:
        for d in det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb[y:y + l, x:x + l]))).detections:
            b = d.bounding_box; k = d.keypoints; s = d.categories[0].score
            ang = np.degrees(np.arctan2((k[1].y - k[0].y), (k[1].x - k[0].x)))
            giro = (k[2].x - (k[4].x + k[5].x) / 2) * l  # cabeza de lado: el cuerpo queda hacia la nuca, no bajo la nariz
            c = (x + b.origin_x + b.width / 2, y + b.origin_y + b.height / 2, b.height, s, ang, giro)
            if all(abs(c[0] - q[0]) > max(c[2], q[2]) * .6 or abs(c[1] - q[1]) > max(c[2], q[2]) * .6 for q in out): out.append(c)
    return out


cuadros = []
for f, fps in leer(): cuadros.append(f)
if not cuadros: fin(error='sin video')
H, W = cuadros[0].shape[:2]; n = len(cuadros)
# quienes salen: caras seguras en varias muestras de la toma
prueba = [[c for c in caras(cuadros[i]) if c[3] >= .65] for i in np.linspace(0, n - 1, 5).astype(int)]
personas = int(np.median([len(p) for p in prueba]))
if personas == 0: fin(personas=0, motivo='sin rostro: no se puede ubicar')
if max(len(p) for p in prueba) > 1: fin(personas=max(len(p) for p in prueba), motivo='varias personas')
ini = next(i for i, p in enumerate(prueba) if p); k0 = int(np.linspace(0, n - 1, 5).astype(int)[ini])

cara = [None] * n
for orden in (range(k0, n), range(k0 - 1, -1, -1)):
    z = prueba[ini][0]
    for i in orden:
        c = sorted(caras(cuadros[i], z), key=lambda c: np.hypot(c[0] - z[0], c[1] - z[1]))
        if c and np.hypot(c[0][0] - z[0], c[0][1] - z[1]) < z[2] * .8 and .6 < c[0][2] / z[2] < 1.6: cara[i] = z = c[0]
bien = [i for i in range(n) if cara[i]]; perdidos = 1 - len(bien) / n
F = np.array([[np.interp(i, bien, [cara[j][k] for j in bien]) for k in (0, 1, 2, 5)] for i in range(n)])
alto = float(np.median(F[:, 2]))

# movimiento del pecho, cuadro a cuadro, en los dos sentidos desde k0; la cara solo corrige la deriva
E = 480 / max(H, W); gris = [cv2.cvtColor(cv2.resize(f, None, fx=E, fy=E), cv2.COLOR_BGR2GRAY) for f in cuadros]
P = np.zeros((n, 4)); P[k0] = [F[k0, 0] - F[k0, 3] * .9, F[k0, 1] + F[k0, 2] * 1.7, 1, 0]
for orden, s in ((range(k0 + 1, n), -1), (range(k0 - 1, -1, -1), 1)):
    for i in orden:
        a = P[i + s].copy(); r = alto * a[2] * 1.1 * E; m = np.zeros_like(gris[0]); cv2.ellipse(m, (int(a[0] * E), int(a[1] * E)), (max(6, int(r)), max(6, int(r))), 0, 0, 360, 255, -1)
        q = cv2.goodFeaturesToTrack(gris[i + s], 80, .01, 4, mask=m); M = None
        if q is not None and len(q) >= 8:
            q2, st, _ = cv2.calcOpticalFlowPyrLK(gris[i + s], gris[i], q, None, winSize=(21, 21)); g = st.ravel() == 1
            if g.sum() >= 8: M, _ = cv2.estimateAffinePartial2D(q[g], q2[g], ransacReprojThreshold=1.5)
        if M is not None and .9 < np.hypot(M[0, 0], M[1, 0]) < 1.1:
            c = M @ np.array([a[0] * E, a[1] * E, 1]); a[:2] = c / E; a[2] *= np.hypot(M[0, 0], M[1, 0]); a[3] += np.degrees(np.arctan2(M[1, 0], M[0, 0]))
        else: a[:2] += F[i, :2] - F[i + s, :2]
        meta = np.array([F[i, 0] - F[i, 3] * .9, F[i, 1] + F[i, 2] * 1.7, F[i, 2] / F[k0, 2], 0]); P[i] = a + (meta - a) * [.04, .04, .06, .06]
g = cv2.getGaussianKernel(19, 4).ravel(); P = np.stack([np.convolve(np.pad(P[:, k], 9, 'edge'), g, 'valid') for k in range(4)], 1)

# cuanta piel se ve: color de la piel de la cara contra el pecho, debajo del cuello
piel = []
for i in bien[::max(1, len(bien) // 8)]:
    lab = cv2.cvtColor(cuadros[i], cv2.COLOR_BGR2LAB).astype(np.float32); x, y, h = F[i, :3]
    z = lambda x0, x1, y0, y1: lab[max(0, int(y0)):max(1, int(y1)), max(0, int(x0)):max(1, int(x1))].reshape(-1, 3)
    c = z(x - h * .28, x + h * .28, y - h * .05, y + h * .25); p = z(P[i, 0] - h * .65, P[i, 0] + h * .65, P[i, 1] - h * .55, P[i, 1] + h * .5)
    if len(c) < 20 or len(p) < 20: continue
    m = np.median(c, 0); piel.append(float(((np.abs(p[:, 1:] - m[1:]).max(1) < 9) & (np.abs(p[:, 0] - m[0]) < 70)).mean()))
R = dict(personas=1, piel=round(float(np.median(piel)), 2) if piel else None, perdidos=round(perdidos, 2), cara=round(alto / H, 3))
if modo == 'medir': fin(**R)
if perdidos > .35: fin(**R, cubierto=False, motivo='no se puede seguir bien')

ancho, st = alto * 2.35, None
if modo == 'sticker': st = cv2.imdecode(np.fromfile(sys.argv[4], np.uint8), cv2.IMREAD_UNCHANGED)
o = subprocess.Popen([FF, '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-', '-i', video, '-map', '0:v', '-map', '1:a?', '-c:a', 'copy', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', sys.argv[3]], stdin=subprocess.PIPE)
for i, f in enumerate(cuadros):
    x, y, s, a = P[i]; t = ancho * s
    if st is not None:
        e = t / st.shape[1]; M = cv2.getRotationMatrix2D((st.shape[1] / 2, st.shape[0] / 2), -a, e); M[:, 2] += [x - st.shape[1] / 2, y - st.shape[0] / 2]
        al = st[:, :, 3:].astype(np.float32) / 255; pre = np.dstack([st[:, :, :3] * al, al * 255]); w = cv2.warpAffine(pre, M, (W, H), flags=cv2.INTER_AREA if e > 1 else cv2.INTER_LINEAR)
        f = (f * (1 - w[:, :, 3:] / 255) + w[:, :, :3]).clip(0, 255).astype(np.uint8)
    else:
        m = np.zeros((H, W), np.float32); cv2.ellipse(m, ((x, y), (t * .95, t * .68), a), 1, -1); k = int(t * .16) | 1; m = cv2.GaussianBlur(m, (k, k), 0)
        c = F[i]; tapa = np.zeros((H, W), np.float32); cv2.ellipse(tapa, ((c[0], c[1]), (c[2] * 1.1, c[2] * 1.4), 0), 1, -1); m = (m * (1 - cv2.GaussianBlur(tapa, (k, k), 0)))[:, :, None]  # nunca sobre la cara
        d = max(4, int(t / 9)); b = cv2.resize(cv2.resize(f, (max(1, W // d), max(1, H // d)), interpolation=cv2.INTER_AREA), (W, H), interpolation=cv2.INTER_CUBIC); f = (f * (1 - m) + b * m).astype(np.uint8)
    o.stdin.write(f.tobytes())
o.stdin.close(); o.wait()
fin(**R, cubierto=o.returncode == 0, zona=[round(float(v), 3) for v in (P[0, 0] / W, P[0, 1] / H, ancho / W)])
