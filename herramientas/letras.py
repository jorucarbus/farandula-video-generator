"""Dónde hay letras encima en cada video, por segundos (local y gratis: OCR de Windows + rostros de MediaPipe).
Uso: letras.py <pedido.json: [{"id","ruta"}]>  → última línea de stdout: { id: { v, dur (lo medido), total, ancho, alto, lineas, cuadros } }
  lineas:  { t0, t1, x0, y0, x1, y1, texto, clase }  clase: puesta (editada encima) | marca (usuario, logo o app) | escena (letrero o ropa: se mueve con la imagen)
           | duda (lectura suelta: solo cuenta en videos que ya tienen letras puestas)
  cuadros: [t, [[x0, y0, x1, y1], ...], escena] rostros; escena: número igual = mismo lugar y misma ropa (colores parecidos). Todo en 0-1 del cuadro visible. Un fallo deja { error } en ese id."""
import difflib, json, os, re, shutil, statistics, subprocess, sys, tempfile
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
MODELO = os.path.join(AQUI, '..', 'data-motor', 'modelos', 'blaze_face_short_range.tflite')
V, PASO, TOPE, HUECO = 2, 0.5, 90, 2.6  # TOPE: segundos que se miden; el resto del video no se usa
MARCA = re.compile(r'(tik ?tok|^@|\s@\w|@\w{3,}|capcut|kwai|instagram|facebook|youtube|suscr[ií]b|s[ií]guenos|s[ií]gueme|www\.|\.com\b)', re.I)


def detector():
    import mediapipe as mp
    from mediapipe.tasks.python import vision
    from mediapipe.tasks.python.core.base_options import BaseOptions
    d = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=BaseOptions(model_asset_path=MODELO), min_detection_confidence=0.55))
    return lambda bgr: [b.bounding_box for b in d.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))).detections]

LOGO = re.compile(r'(tik ?tok|capcut|kwai|^@)', re.I)


def valida(t, b):
    l = re.findall(r'[^\W\d_]', t)
    return len(l) >= 3 and len(l) >= 0.6 * len(t.replace(' ', '')) and re.search(r'[aeiouáéíóúy]', t, re.I) and b[3] - b[1] >= 0.008 or bool(MARCA.search(t))


def cuadros_de(ruta, tmp, n0, caras_de):
    cap = cv2.VideoCapture(ruta)
    if not cap.isOpened():
        raise RuntimeError('no abre')
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = (cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) / fps
    paso = PASO
    salida, sig, i, ancho, alto = [], 0.0, 0, 0, 0
    while cap.grab():  # en orden: saltar de cuadro en cuadro es más lento y menos exacto
        t = i / fps
        if t > TOPE:
            break
        i += 1
        if t + 1e-6 < sig:
            continue
        sig += paso
        ok, im = cap.retrieve()
        if not ok:
            continue
        alto, ancho = im.shape[:2]
        e = 720 / min(ancho, alto)
        im = cv2.resize(im, (round(ancho * e), round(alto * e)), interpolation=cv2.INTER_AREA if e < 1 else cv2.INTER_CUBIC)
        h, w = im.shape[:2]
        caras = [[round(b.origin_x / w, 3), round(b.origin_y / h, 3), round((b.origin_x + b.width) / w, 3), round((b.origin_y + b.height) / h, 3)] for b in caras_de(im)]
        blanco = np.where(im.min(axis=2) > 215, 0, 255).astype('uint8')  # letras blancas con borde: se leen mucho mejor en negro sobre blanco
        fs = []
        az, ve, ro = [im[:, :, c].astype(int) for c in range(3)]
        color = np.where((ro > 170) & (ve > 150) & (az < ve - 70), 0, 255).astype('uint8')  # amarillas
        g = cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (w // 2, h // 2), interpolation=cv2.INTER_AREA)
        for k, x in (('a', im), ('b', blanco), ('c', color)):
            if k != 'a' and not 0.001 < (x == 0).mean() < 0.45:
                continue
            f = os.path.join(tmp, f'{n0}_{len(salida)}{k}.jpg')
            cv2.imwrite(f, x, [cv2.IMWRITE_JPEG_QUALITY, 92])
            fs.append(f)
        hs = cv2.calcHist([cv2.cvtColor(cv2.GaussianBlur(im, (9, 9), 0), cv2.COLOR_BGR2HSV)], [0, 1, 2], None, [12, 6, 6], [0, 180, 0, 256, 0, 256])
        salida.append((round(t, 2), caras, fs, g, np.sqrt(hs / hs.sum()).reshape(-1, 1)))
    cap.release()
    if not salida:
        raise RuntimeError('sin cuadros')
    return salida, round(i / fps, 2), ancho, alto, paso, round(max(total, i / fps), 2)


def escenas(hs):
    """agrupa los cuadros por colores: el mismo lugar con la misma gente lleva el mismo número"""
    grupos, r = [], []
    for h in hs:
        s = [max(cv2.compareHist(h, g, cv2.HISTCMP_CORREL) for g in (gr[0], gr[-1])) for gr in grupos]
        k = int(np.argmax(s)) if s and max(s) > 0.7 else len(grupos)
        if k == len(grupos):
            grupos.append([])
        grupos[k].append(h)
        r.append(k)
    return r


def bordes(g, b):
    h, w = g.shape
    x = g[max(0, int(b[1] * h) - 2):int(b[3] * h) + 3, max(0, int(b[0] * w) - 2):int(b[2] * w) + 3].astype('float32')
    return np.hypot(cv2.Sobel(x, cv2.CV_32F, 1, 0), cv2.Sobel(x, cv2.CV_32F, 0, 1)) if min(x.shape) >= 4 else None


def extender(p, cs):
    """segundos en que el MISMO dibujo sigue en el mismo sitio aunque el OCR no lo haya leído"""
    m = p[len(p) // 2]
    ref = bordes(next(c[3] for c in cs if c[0] == m[0]), m[2])
    if ref is None:
        return []
    vistos = {x[0] for x in p}
    fuera = []
    for c in cs:
        if c[0] in vistos:
            continue
        o = bordes(c[3], m[2])
        if o is not None and np.corrcoef(ref.ravel(), o.ravel())[0, 1] > 0.6:
            fuera.append(c[0])
    return fuera


def junta(a, b):
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


def tapa(a, b):  # parte de la caja menor que queda dentro de la otra
    s = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return s / max(1e-6, min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])))


def clasificar(vistas, paso, cs=(), dur=0):
    """vistas: [(t, texto, caja)] → pistas con su clase"""
    pistas = []
    for t, tx, b in vistas:
        cx, cy, alto = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, b[3] - b[1]
        mejor = None
        for p in pistas:
            u = p[-1]
            if t - u[0] > HUECO or t == u[0]:
                continue
            ub = u[2]
            sim = difflib.SequenceMatcher(None, tx.lower(), u[1].lower()).ratio()
            quieta = abs((ub[1] + ub[3]) / 2 - cy) < 0.012 and (abs(ub[0] - b[0]) < 0.02 or abs((ub[0] + ub[2]) / 2 - cx) < 0.02) and sim > 0.35
            s = sim + (1 if quieta else 0)
            if (quieta or sim > 0.62) and (mejor is None or s > mejor[0]):
                mejor = (s, p)
        mejor[1].append((t, tx, b)) if mejor else pistas.append([(t, tx, b)])
    centradas = [(t, tx, b) for t, tx, b in vistas if abs((b[0] + b[2]) / 2 - 0.5) < 0.1]
    fuera = []
    for p in pistas:
        cxs, cys = [(b[0] + b[2]) / 2 for _, _, b in p], [(b[1] + b[3]) / 2 for _, _, b in p]
        x0s = [b[0] for _, _, b in p]
        largo = max((x[1] for x in p), key=len)
        letras = len(re.findall(r'[^\W\d_]', largo))
        mov = max(min(statistics.pstdev(cxs), statistics.pstdev(x0s)), statistics.pstdev(cys))
        banda = {tx.lower() for t, tx, b in centradas if abs((b[1] + b[3]) / 2 - statistics.median(cys)) < 0.035}
        por_cuadro = {}
        for t, _, b in vistas:
            if abs((b[0] + b[2]) / 2 - 0.5) < 0.25:
                por_cuadro[t] = por_cuadro.get(t, 0) + 1
        estampado = statistics.median([por_cuadro.get(x[0], 0) for x in p]) >= 4  # muchas líneas a la vez: tela o cartel, no subtítulos
        if any(MARCA.search(x[1]) for x in p):
            c = 'marca'
        elif len(p) >= 3 and mov < 0.006:
            c = 'puesta'
        elif len(banda) >= 5 and not estampado and abs(statistics.median(cxs) - 0.5) < 0.12:  # subtítulos que cambian: siempre en la misma franja y centrados
            c = 'puesta'
        elif len(p) >= 2 and mov >= 0.006:
            c = 'escena'
        elif not estampado and (len(p) == 2 and letras >= 5 or letras >= 8 and len(largo.split()) >= 2):
            c = 'puesta'
        else:
            c = 'duda'
        q = [statistics.median([x[2][i] for x in p]) for i in range(4)] if c == 'puesta' and len(p) > 4 else None
        caja = p[0][2]
        for x in p:
            caja = junta(caja, x[2])
        if q:  # una lectura suelta muy grande no infla la caja
            caja = [max(caja[0], q[0] - 0.15), max(caja[1], q[1] - 0.02), min(caja[2], q[2] + 0.15), min(caja[3], q[3] + 0.02)]
        l = {'t0': round(max(0, p[0][0] - paso), 2), 't1': round(p[-1][0] + paso, 2), 'x0': round(caja[0], 3), 'y0': round(caja[1], 3), 'x1': round(caja[2], 3), 'y1': round(caja[3], 3), 'texto': largo[:80], 'clase': c}
        if c == 'marca' and any(LOGO.search(x[1].strip()) for x in p):  # el logo queda aunque pierda el nombre
            l['t0'], l['t1'] = 0, round(dur + 1, 2)
        fuera.append(l)
        if cs and c in ('puesta', 'marca') and len(p) >= 4 and mov < 0.006:
            for t in extender(p, cs):
                if not l['t0'] <= t <= l['t1']:
                    u = fuera[-1]
                    if u is not l and t - paso <= u['t1'] + 0.1:
                        u['t1'] = round(t + paso, 2)
                    else:
                        fuera.append({**l, 't0': round(max(0, t - paso), 2), 't1': round(t + paso, 2)})
    return fuera


def leer(listas, tmp, n=4):
    """OCR repartido en n procesos"""
    n = max(1, min(n, len(listas) // 20 + 1))
    ps = []
    for k in range(n):
        l, s = os.path.join(tmp, f'lista{k}.txt'), os.path.join(tmp, f'salida{k}.jsonl')
        with open(l, 'w', encoding='utf8') as a:
            a.write(chr(10).join(listas[k::n]))
        ps.append((s, subprocess.Popen(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', os.path.join(AQUI, 'letras.ps1'), l, s], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000)))
    r, mal = {}, 0
    for s, p in ps:
        mal += p.wait() != 0
        if os.path.exists(s) and not mal:
            with open(s, encoding='utf8') as a:
                r.update({j['f']: j['l'] for j in map(json.loads, a)})
    if mal:
        raise RuntimeError('el OCR de Windows falló')
    return r


def medir(x, caras_de):
    tmp = tempfile.mkdtemp(prefix='letras-')
    try:
        cs, dur, ancho, alto, paso, total = cuadros_de(x['ruta'], tmp, 'c', caras_de)
        ocr = leer([f for c in cs for f in c[2]], tmp)
        vistas = []
        sueltas = []
        for t, _, fs, _, _ in cs:
            aqui = []
            for f in fs:
                for tx, *b in ocr.get(os.path.basename(f), []):
                    if not valida(tx, b):
                        if len(re.findall(r'[^\W_]', tx)) >= 2 and b[3] - b[1] >= 0.01:
                            sueltas.append({'t0': round(max(0, t - paso), 2), 't1': round(t + paso, 2), 'x0': b[0], 'y0': b[1], 'x1': b[2], 'y1': b[3], 'texto': tx[:80], 'clase': 'duda'})
                        continue
                    igual = next((k for k, v in enumerate(aqui) if tapa(v[2], b) > 0.5), None)
                    if igual is None:
                        aqui.append((t, tx, b))
                    else:
                        v = aqui[igual]
                        aqui[igual] = (t, max(v[1], tx, key=len), junta(v[2], b))
            vistas += aqui
        lineas = clasificar(vistas, paso, cs, dur)
        lineas = lineas + sueltas if any(l['clase'] == 'puesta' for l in lineas) else [l for l in lineas if l['clase'] != 'duda']
        return {'v': V, 'dur': dur, 'total': total, 'ancho': ancho, 'alto': alto, 'lineas': lineas, 'cuadros': [[c[0], c[1], e] for c, e in zip(cs, escenas([c[4] for c in cs]))]}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    caras_de, r = detector(), {}
    for x in json.load(open(sys.argv[1], encoding='utf8')):
        try:
            r[x['id']] = medir(x, caras_de)
        except Exception as e:
            r[x['id']] = {'error': str(e)[:200]}
    print(json.dumps(r, ensure_ascii=False))


if __name__ == '__main__':
    main()
