"""Mira un trozo de video en local (gratis): cortes de plano y rostros, para encuadrarlo en vertical y elegir capturas clave.
Uso: python herramientas/encuadre.py <video> <desde> <dura> [filtro de recorte]  → JSON {ancho, alto, fps, n, cortes:[cuadro], muestras:[{f, nitidez, luz, caras:[{cx,cy,w,h,p,boca,nx,ny}]}]} (nx,ny = punta de la nariz)
Lee los cuadros con el MISMO ffmpeg -ss/-t/fps=30 que el render, así los números de cuadro coinciden. Coordenadas 0-1."""
import json, os, subprocess, sys
import cv2, numpy as np, mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
video, desde, dura = sys.argv[1], sys.argv[2], sys.argv[3]
filtro = (sys.argv[4] + ',') if len(sys.argv) > 4 and sys.argv[4] else ''
FF, FPS, CADA = os.environ.get('FFMPEG_GRABAR', 'ffmpeg'), 30, int(os.environ.get('ENCUADRE_CADA', '5'))
ALTO = 720
dim = subprocess.run([FF, '-v', 'error', '-ss', desde, '-i', video, '-frames:v', '1', '-vf', filtro + f'scale=-2:{ALTO}', '-f', 'image2pipe', '-c:v', 'png', '-'], capture_output=True).stdout
im = cv2.imdecode(np.frombuffer(dim, np.uint8), 1)
H, W = im.shape[:2]
# el modelo se abre desde memoria: mediapipe no abre rutas con tildes o espacios
det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=BaseOptions(model_asset_buffer=open(os.path.join(RAIZ, 'data-motor', 'modelos', 'blaze_face_short_range.tflite'), 'rb').read()), min_detection_confidence=0.6))


def caras(rgb):
    """El modelo reduce todo a 128 px: un rostro chico se pierde, así que se mira por ventanas cuadradas que se solapan."""
    out = []
    for lado in (H, H * 5 // 9):
        pasos = lambda t: sorted({0, t - lado, *range(0, max(1, t - lado), lado // 2)}) if t > lado else [0]
        for y in pasos(H):
            for x in pasos(W):
                v = np.ascontiguousarray(rgb[y:y + lado, x:x + lado]); h, w = v.shape[:2]
                for d in det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=v)).detections:
                    b = d.bounding_box
                    # cortado por el borde de la ventana: otra ventana lo ve entero
                    if (b.origin_x <= 2 and x > 0) or (b.origin_x + b.width >= w - 2 and x + w < W) or (b.origin_y + b.height >= h - 2 and y + h < H) or (b.origin_y <= 2 and y > 0): continue
                    k = d.keypoints[2] if d.keypoints and len(d.keypoints) > 2 else None  # punta de la nariz (BlazeFace)
                    out.append([x + b.origin_x, y + b.origin_y, b.width, b.height, d.categories[0].score, (x + k.x * w, y + k.y * h) if k else None])
    out.sort(key=lambda c: -c[4]); bien = []
    for c in out:
        if all(abs(c[0] + c[2] / 2 - q[0] - q[2] / 2) > max(c[2], q[2]) * .6 or abs(c[1] + c[3] / 2 - q[1] - q[3] / 2) > max(c[3], q[3]) * .6 for q in bien): bien.append(c)
    return bien


p = subprocess.Popen([FF, '-v', 'error', '-ss', desde, '-t', dura, '-i', video, '-an', '-vf', f'{filtro}fps={FPS},scale={W}:{H}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
difs, muestras, ant, antg, n = [], [], None, None, 0
while True:
    b = p.stdout.read(W * H * 3)
    if len(b) < W * H * 3: break
    rgb = np.frombuffer(b, np.uint8).reshape(H, W, 3)
    ch = cv2.resize(rgb, (64, 36), interpolation=cv2.INTER_AREA).astype(np.int16)
    difs.append(0.0 if ant is None else float(np.abs(ch - ant).mean())); ant = ch
    if n % CADA == 0 or difs[-1] > 18:
        g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY); lista = []
        for x, y, w, h, s, nz in caras(rgb):
            boca = 0.0
            if antg is not None:  # cuánto se mueve la zona de la boca frente a la de los ojos
                q = lambda a, z: (slice(max(0, int(y + h * a)), max(1, int(y + h * z))), slice(max(0, int(x + w * .2)), max(1, int(x + w * .8))))
                d = lambda r: float(cv2.absdiff(g[r], antg[r]).mean()) if g[r].size else 0.0
                boca = d(q(.6, 1)) - d(q(.1, .5))
            lista.append({'cx': round((x + w / 2) / W, 4), 'cy': round((y + h / 2) / H, 4), 'w': round(w / W, 4), 'h': round(h / H, 4), 'p': round(float(s), 2), 'boca': round(boca, 2), **({'nx': round(nz[0] / W, 4), 'ny': round(nz[1] / H, 4)} if nz else {})})
        muestras.append({'f': n, 'nitidez': round(float(cv2.Laplacian(g, cv2.CV_64F).var()), 1), 'luz': round(float(g.mean()), 1), 'firma': cv2.resize(rgb, (8, 4), interpolation=cv2.INTER_AREA).flatten().tolist(), 'caras': lista})
    if n % CADA == max(0, CADA - 2): antg = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    n += 1
p.wait()
d = np.array(difs); cortes = [0]
for i in range(1, len(d)):
    v = np.median(d[max(1, i - 8):i + 9])
    if d[i] > 14 and d[i] > v * 4 and d[i] == d[max(1, i - 3):i + 4].max() and i - cortes[-1] > 4: cortes.append(i)
print(json.dumps({'ancho': W, 'alto': H, 'fps': FPS, 'n': n, 'cortes': cortes, 'muestras': muestras}))
