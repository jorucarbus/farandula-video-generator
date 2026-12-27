"""Protege el pecho de una persona en una toma, en local y gratis.
Uso: python herramientas/escote.py <video> medir
     python herramientas/escote.py <video> auto <salida.mp4> <sticker.png|blur> <siempre|escote> [cubrir]   ("cubrir": sin probar el encuadre cerrado)
-> JSON {estado: normal|cerca|sticker|blur|descartada, motivo, personas, piel, perdidos}
siempre = se protege si el pecho entra en cuadro, con cualquier ropa; escote = solo si la ropa lo deja ver (modelo de vision local; si no responde, color de piel).
Orden: 1) encuadre cerrado a cara y hombros  2) sticker o difuminado que sigue al cuerpo  3) descartada. Ante la duda, descartada: nunca sale sin proteger.
La zona sale del rostro (el pecho queda a ~1,7 alturas de cara) y se sigue con el movimiento de la propia ropa; se suaviza mirando toda la toma."""
import base64, json, os, subprocess, sys, urllib.request
import cv2, numpy as np, mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
video, modo = sys.argv[1], sys.argv[2]
PECHO = 1.05  # el pecho empieza a esta distancia (en alturas de cara) bajo el centro de la cara
FF = os.environ.get('FFMPEG_GRABAR', 'ffmpeg')
det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=BaseOptions(model_asset_buffer=open(os.path.join(RAIZ, 'data-motor', 'modelos', 'blaze_face_short_range.tflite'), 'rb').read()), min_detection_confidence=0.5))


def fin(**k):
    print(json.dumps(k)); sys.exit(0)


def leer():
    c = cv2.VideoCapture(video); fps = c.get(cv2.CAP_PROP_FPS)
    if not 5 < fps < 121: fps = 30  # una foto (portada) no trae velocidad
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


def vision_local(im, pregunta, campos):
    """Modelo de vision de Ollama (gratis). 672 de ancho: con ese tamano no reescala y las coordenadas salen en pixeles de la imagen. None si no responde."""
    w, h = 672, max(56, round(672 * im.shape[0] / im.shape[1] / 28) * 28)
    q = dict(model=os.environ.get('OLLAMA_VISION', 'qwen2.5vl:7b'), stream=False, format=dict(type='object', properties=campos, required=list(campos)), options=dict(temperature=0, num_ctx=4096), messages=[dict(role='user', content=pregunta, images=[base64.b64encode(cv2.imencode('.jpg', cv2.resize(im, (w, h), interpolation=cv2.INTER_AREA))[1]).decode()])])
    try: return json.loads(json.loads(urllib.request.urlopen(urllib.request.Request(os.environ.get('OLLAMA_URL', 'http://localhost:11434').rstrip('/') + '/api/chat', json.dumps(q).encode(), {'content-type': 'application/json'}), timeout=120).read())['message']['content'])
    except Exception: return None


cuadros = []
for f, fps in leer(): cuadros.append(f)
if not cuadros: fin(error='sin video')
H, W = cuadros[0].shape[:2]; n = len(cuadros)
# quienes salen: caras seguras en varias muestras de la toma
prueba = [[c for c in caras(cuadros[i]) if c[3] >= .65] for i in np.linspace(0, n - 1, 9).astype(int)]
personas = int(np.median([len(p) for p in prueba]))
if personas == 0: fin(estado='descartada', personas=0, motivo='sin rostro: no se puede ubicar')
varias = max(len(p) for p in prueba)
if varias > 1:
    # el detector a veces ve una cara donde no hay: si la vision local cuenta una sola persona en toda la toma, se sigue con la cara principal
    v = [vision_local(cuadros[i], 'How many people (adults, children or babies, even partially visible: an arm, a leg, a back) are in this image? Ignore pictures on walls and mirror reflections of the same person.', dict(people=dict(type='integer'))) for i in (0, n // 2, n - 1)] if modo == 'auto' else [None]
    if not all(x and x['people'] == 1 for x in v): fin(estado='descartada', personas=varias, motivo='varias personas')
    ref = np.median([max(p, key=lambda c: c[2])[2] for p in prueba if p]); prueba = [[max(p, key=lambda c: c[3] * min(c[2], ref))] if p else [] for p in prueba]
ini = next(i for i, p in enumerate(prueba) if p); k0 = int(np.linspace(0, n - 1, 9).astype(int)[ini])

cara = [None] * n
for orden in (range(k0, n), range(k0 - 1, -1, -1)):
    z = prueba[ini][0]
    for i in orden:
        c = sorted(caras(cuadros[i], z), key=lambda c: np.hypot(c[0] - z[0], c[1] - z[1]))
        if c and np.hypot(c[0][0] - z[0], c[0][1] - z[1]) < z[2] * .8 and .6 < c[0][2] / z[2] < 1.6: cara[i] = z = c[0]
bien = [i for i in range(n) if cara[i]]; perdidos = 1 - len(bien) / n
F = np.array([[np.interp(i, bien, [cara[j][k] for j in bien]) for k in (0, 1, 2, 5)] for i in range(n)])
alto = float(np.median(F[:, 2]))

E = 480 / max(H, W); gris = [cv2.cvtColor(cv2.resize(f, None, fx=E, fy=E), cv2.COLOR_BGR2GRAY) for f in cuadros]
# cuanta piel se ve: color de la piel de la cara contra el pecho, debajo del cuello
piel = []
for i in bien[::max(1, len(bien) // 8)]:
    lab = cv2.cvtColor(cuadros[i], cv2.COLOR_BGR2LAB).astype(np.float32); x, y, h = F[i, :3]
    z = lambda x0, x1, y0, y1: lab[max(0, int(y0)):max(1, int(y1)), max(0, int(x0)):max(1, int(x1))].reshape(-1, 3)
    c = z(x - h * .28, x + h * .28, y - h * .05, y + h * .25); p = z(x - h * .65, x + h * .65, y + h * 1.15, y + h * 2.2)
    if len(c) < 20 or len(p) < 20: continue
    m = np.median(c, 0); piel.append(float(((np.abs(p[:, 1:] - m[1:]).max(1) < 9) & (np.abs(p[:, 0] - m[0]) < 70)).mean()))
R = dict(personas=1, piel=round(float(np.median(piel)), 2) if piel else None, perdidos=round(perdidos, 2), cara=round(alto / H, 3))
if modo == 'medir': fin(**R)
salida, tapa_con, nivel = sys.argv[3:6]
# solo adultos: si la persona parece menor o hay duda en algun cuadro, la toma no se usa (ni acercada ni cubierta)
edad = []
for i in (bien[len(bien) // 6], bien[len(bien) // 2], bien[len(bien) * 5 // 6]):
    x, y, h = F[i, :3]; edad.append(vision_local(cuadros[i][max(0, int(y - h * 1.2)):min(H, int(y + h * 2)), max(0, int(x - h * 1.4)):min(W, int(x + h * 1.4))], 'Is the main person clearly an adult (18 or older)? Answer adult only if clear; minor if under 18; unsure if it could be either.', dict(age=dict(type='string', enum=['adult', 'minor', 'unsure']))))
R['edad'] = [v and v['age'] for v in edad]
if any(e in ('minor', 'unsure') for e in R['edad']): fin(**R, estado='descartada', motivo='parece menor de edad o hay duda')
if None in R['edad']: R['sinVision'] = True
racha = max([b - a for a, b in zip([-1] + bien, bien + [n])]) - 1
if max(float(np.abs(a.astype(int) - b).mean()) for a, b in zip(gris, gris[1:] + gris[-1:])) > 38: fin(**R, estado='descartada', motivo='cambio de plano dentro de la toma')
if perdidos > .35 or racha > fps * .25: fin(**R, estado='descartada', motivo='no se puede seguir bien (se voltea o se tapa la cara)')
fondo = F[:, 1] + F[:, 2] * PECHO
if (fondo >= H).all(): fin(**R, estado='normal', motivo='el pecho no entra en cuadro')


def ver_escote():
    """Lo que dice la vision local de 3 cuadros de la zona del pecho (las tomas oscuras se aclaran: si no, no ve la ropa abierta)."""
    v = []
    for i in (bien[len(bien) // 6], bien[len(bien) // 2], bien[len(bien) * 5 // 6]):
        x, y, h = F[i, :3]; z = cuadros[i][max(0, int(y - h)):min(H, int(y + h * 3.4)), max(0, int(x - h * 1.8)):min(W, int(x + h * 1.8))]; luz = float(z.mean()) / 255
        if luz < .38: z = (255 * (z / 255.) ** max(.4, np.log(.45) / np.log(max(luz, .02)))).astype(np.uint8)
        v.append(vision_local(z, 'Describe en pocas palabras la prenda de arriba y clasifica su escote: ninguno (cuello cerrado o camiseta normal), leve (cuello abierto, no se ve el busto), pronunciado (se ve parte del busto, top tipo bikini, corse, sin tirantes bajo, cierre abierto o tela transparente).', dict(ropa=dict(type='string'), escote=dict(type='string', enum=['ninguno', 'leve', 'pronunciado']))))
    return v


if nivel == 'escote':
    v = ver_escote(); R['vision'] = v
    if all(x and x['escote'] != 'pronunciado' for x in v) and (R['piel'] or 0) < .3: fin(**R, estado='normal', motivo='sin escote a la vista')


def cerca():
    """Ventana 9:16 que sigue despacio a la cara y deja el pecho fuera en TODOS los cuadros. None si la cara no cabe o se veria pixelada."""
    g = cv2.getGaussianKernel(61, 14).ravel(); S = np.stack([np.convolve(np.pad(F[:, k], 30, 'edge'), g, 'valid') for k in (0, 1)], 1); h1 = F[:, 2].max()
    abajo = S[:, 1] + (fondo - S[:, 1]).min()
    for k in (2.3, 2.6, 2.9, 3.3):  # 2.3: solo cara y cuello (2026-12-27: con caras chicas casi nunca cabia y todo salia con sticker)
        hh = k * h1; ww = hh * 9 / 16
        if hh > H or ww > W or ww < float(os.environ.get('ESCOTE_ANCHO_MIN', 360)): continue
        y0 = np.clip(abajo - hh, 0, None); x0 = np.clip(S[:, 0] - ww / 2, 0, W - ww)
        if (y0 + hh > fondo + 1).any() or (F[:, 1] - F[:, 2] * .95 < y0).any() or (np.abs(F[:, 0] - x0 - ww / 2) > ww * .22).any(): continue
        return x0, y0, ww, hh
    return None


c = None if 'cubrir' in sys.argv else cerca()
if c:
    o = subprocess.Popen([FF, '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', '720x1280', '-r', str(fps), '-i', '-', '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', salida], stdin=subprocess.PIPE)
    for i, f in enumerate(cuadros): o.stdin.write(cv2.warpAffine(f, np.float32([[720 / c[2], 0, -c[0][i] * 720 / c[2]], [0, 1280 / c[3], -c[1][i] * 1280 / c[3]]]), (720, 1280), flags=cv2.INTER_CUBIC).tobytes())
    o.stdin.close(); fin(**R, donde=[round(float(v), 3) for v in (((F[:, 0] - c[0]) / c[2]).mean(), ((F[:, 1] - c[1]) / c[3]).max(), alto / c[2] / 2)], **(dict(estado='cerca', motivo='encuadre cerrado a cara y hombros') if o.wait() == 0 else dict(estado='descartada', motivo='fallo ffmpeg')))

if R.get('sinVision'): fin(**R, estado='descartada', motivo='sin vision local: no se puede revisar la edad ni ubicar el pecho')
# donde esta el pecho: la vision local lo marca en 5 cuadros (con el cuerpo de lado no queda debajo de la cara); se guarda respecto a la cara
K = []
for i in np.linspace(0, n - 1, 5).astype(int):
    v = vision_local(cuadros[i], "Locate the woman's chest (bust area: from below the collarbones to the bottom of the bust, both sides). Output its bbox_2d coordinates in JSON.", dict(bbox_2d=dict(type='array', items=dict(type='integer'), minItems=4, maxItems=4)))
    if not v: continue
    x0, y0, x1, y1 = [q * W / 672 for q in v['bbox_2d']]; x, y, h = F[i, :3]; alto_caja = min(y1 - y0, 2.1 * h)
    d = [((x0 + x1) / 2 - x) / h, (y0 + max(alto_caja, 1.1 * h) / 2 - y) / h, (x1 - x0) / h]
    if abs(d[0]) < 1.7 and .9 < d[1] < 2.7 and .5 < d[2] < 4.5: K.append([i, *d])
if len(K) < 4: fin(**R, estado='descartada', sinVision=vision_local(cuadros[0], 'ok?', dict(ok=dict(type='boolean'))) is None, motivo='no se ubica bien el pecho')
K = np.array(K); D = np.stack([np.interp(range(n), K[:, 0], K[:, k]) for k in (1, 2)], 1); meta = np.stack([F[:, 0] + D[:, 0] * F[:, 2], F[:, 1] + D[:, 1] * F[:, 2]], 1)
# entre esas marcas manda el movimiento de la propia ropa, cuadro a cuadro; las marcas corrigen la deriva
P = np.zeros((n, 4)); P[k0] = [*meta[k0], 1, 0]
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
        P[i] = a + (np.array([*meta[i], F[i, 2] / F[k0, 2], 0]) - a) * [.14, .14, .12, .06]
g = cv2.getGaussianKernel(19, 4).ravel(); P = np.stack([np.convolve(np.pad(P[:, k], 9, 'edge'), g, 'valid') for k in range(4)], 1)

if (np.abs(P[:, :2] - meta).max(1) > F[:, 2] * .6).any(): fin(**R, estado='descartada', motivo='el sticker no seguiria bien al cuerpo')
ancho, st = float(F[k0, 2]) * float(np.clip(np.median(K[:, 3]) * 1.3, 2.5, 3.1)), None
if tapa_con != 'blur': st = cv2.imdecode(np.fromfile(tapa_con, np.uint8), cv2.IMREAD_UNCHANGED)


def cara_libre(i, borde):
    """Nunca se tapa la cara: lo que cubre pasa por detras de ella."""
    c = F[i]; m = np.zeros((H, W), np.float32); cv2.ellipse(m, ((c[0], c[1]), (c[2] * .95, c[2] * 1.3), 0), 1, -1); k = int(c[2] * borde) | 1
    return cv2.GaussianBlur(m, (k, k), 0)[:, :, None]


o = subprocess.Popen([FF, '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-', '-i', video, '-map', '0:v', '-map', '1:a?', '-c:a', 'copy', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', salida], stdin=subprocess.PIPE)
for i, f in enumerate(cuadros):
    x, y, s, a = P[i]; t = ancho * s
    if st is not None:
        e = t / st.shape[1]; M = cv2.getRotationMatrix2D((st.shape[1] / 2, st.shape[0] / 2), -a, e); M[:, 2] += [x - st.shape[1] / 2, y - st.shape[0] / 2]
        al = st[:, :, 3:].astype(np.float32) / 255; pre = np.dstack([st[:, :, :3] * al, al * 255]); w = cv2.warpAffine(pre, M, (W, H), flags=cv2.INTER_AREA if e > 1 else cv2.INTER_LINEAR)
        w *= 1 - cara_libre(i, .06); f = (f * (1 - w[:, :, 3:] / 255) + w[:, :, :3]).clip(0, 255).astype(np.uint8)
    else:
        m = np.zeros((H, W), np.float32); cv2.ellipse(m, ((x, y), (t * .95, t * .8), a), 1, -1); k = int(t * .16) | 1; m = cv2.GaussianBlur(m, (k, k), 0)
        m = m[:, :, None] * (1 - cara_libre(i, .4))
        d = max(4, int(t / 9)); b = cv2.resize(cv2.resize(f, (max(1, W // d), max(1, H // d)), interpolation=cv2.INTER_AREA), (W, H), interpolation=cv2.INTER_CUBIC); f = (f * (1 - m) + b * m).astype(np.uint8)
    o.stdin.write(f.tobytes())
o.stdin.close(); o.wait()
fin(**R, **(dict(estado='sticker' if st is not None else 'blur', motivo='cubierto') if o.returncode == 0 else dict(estado='descartada', motivo='fallo ffmpeg')))
