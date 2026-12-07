# Separa las voces de un audio, LOCAL y gratis (CPU). Uso: python voces.py pedido.json salida.json
# pedido: {"audios": [{"ruta": wav|video, "desde": segundo del episodio en que empieza}], "palabras": [{w,s,e}], "modelos": carpeta, "cuantas": N (máximo de voces, opcional)}
# salida: {"voces": [{"id": "A", "segundos", "tono", "huella": [...], "muestras": [{"audio": i, "a", "b"}]}], "palabras": [{"v": "A"|null, "c": confianza 0-1}]}
# 1) pyannote segmentation-3.0 marca los trozos donde habla UNA sola persona; 2) cada trozo se pasa una vez por WeSpeaker resnet152 (huella de
# la voz); 3) se agrupan las huellas; 4) cada palabra toma la voz de su trozo. Si dos personas hablan encima o la voz no es clara: v = null.
# Modelos oficiales de github.com/k2-fsa/sherpa-onnx (releases speaker-segmentation-models y speaker-recongition-models).
import json, os, shutil, subprocess, sys
import numpy as np
import onnxruntime as ort
import sherpa_onnx
from scipy.cluster.hierarchy import fcluster, linkage

SR, VENT, PASO = 16000, 160000, 80000          # ventanas de 10 s cada 5 s; de cada una se usa el centro
CORTE, MARGEN = 0.62, 0.08                      # distancia para juntar huellas; ventaja mínima sobre la segunda voz
HILOS = max(2, (os.cpu_count() or 4) // 2)
ped = json.load(open(sys.argv[1], encoding='utf8'))
M = ped['modelos']


def opciones():
    o = ort.SessionOptions(); o.intra_op_num_threads = HILOS; return o


seg = ort.InferenceSession(os.path.join(M, 'segmentacion.onnx'), opciones(), providers=['CPUExecutionProvider'])
ext = sherpa_onnx.SpeakerEmbeddingExtractor(sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=os.path.join(M, 'wespeaker_en_voxceleb_resnet152_LM.onnx'), num_threads=HILOS))


def leer(ruta):
    ff = os.environ.get('FFMPEG_BIN') or shutil.which('ffmpeg')
    raw = subprocess.run([ff, '-v', 'error', '-i', ruta, '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def huella(x):
    s = ext.create_stream(); s.accept_waveform(SR, x); s.input_finished()
    v = np.array(ext.compute(s)); return v / (np.linalg.norm(v) + 1e-9)


# Trozos de una sola voz: [a, b] en muestras. Clases del modelo: 0 silencio, 1-3 una persona, 4-6 dos a la vez.
def trozos(x):
    out, cortes = [], list(range(0, max(1, len(x) - VENT + PASO), PASO))
    for n, i in enumerate(cortes):
        y = x[i:i + VENT]; y = np.pad(y, (0, VENT - len(y)))
        cl = seg.run(None, {seg.get_inputs()[0].name: y[None, None]})[0][0].argmax(-1)
        esc = VENT / len(cl)
        a = 0 if n == 0 else int((VENT - PASO) / 2 / esc)
        b = len(cl) if n == len(cortes) - 1 else int((VENT + PASO) / 2 / esc)
        ini = a
        for k in range(a + 1, b + 1):
            if k == b or cl[k] != cl[ini]:
                if 1 <= cl[ini] <= 3:
                    p, q = int(i + ini * esc), min(len(x), int(i + k * esc))
                    while q - p > 6 * SR: out.append((p, p + 4 * SR)); p += 4 * SR
                    if q - p >= 0.3 * SR: out.append((p, q))
                ini = k
    return out


def tono(x):
    f = []
    for i in range(0, len(x) - 640, 320):
        y = x[i:i + 640] * np.hanning(640)
        if np.sqrt((y ** 2).mean()) < .01: continue
        a = np.fft.irfft(np.abs(np.fft.rfft(y, 2048)) ** 2)[:400]
        k = a[45:200].argmax() + 45
        if a[0] > 0 and a[k] / a[0] > .45: f.append(SR / k)
    return int(np.median(f)) if len(f) > 3 else None


audios = [(leer(a['ruta']), float(a['desde'])) for a in ped['audios']]
T = [{'i': i, 'a': a, 'b': b, 'h': huella(x[a:b])} for i, (x, _) in enumerate(audios) for a, b in trozos(x)]
largos = [t for t in T if t['b'] - t['a'] >= 1.5 * SR]
if not largos: largos = T
cent = []
if len(largos) == 1: cent = [largos[0]['h']]
elif largos:
    H = np.array([t['h'] for t in largos]); g = fcluster(linkage(H, 'average', metric='cosine'), CORTE, 'distance')
    dur = lambda k: sum(t['b'] - t['a'] for t, z in zip(largos, g) if z == k) / SR
    total = sum(t['b'] - t['a'] for t in largos) / SR
    ks = sorted(set(g), key=dur, reverse=True); ks = [k for k in ks if dur(k) >= max(4, .015 * total)][:max(1, min(8, int(ped.get('cuantas') or 8)))] or ks[:1]
    cent = [H[g == k].mean(0) for k in ks]; cent = [c / np.linalg.norm(c) for c in cent]
for vuelta in range(3):                         # afina: cada trozo a su voz más cercana y se recalcula el centro
    for t in T:
        s = np.array([c @ t['h'] for c in cent]); o = np.argsort(-s); t['v'] = int(o[0]); t['p'] = float(s[o[0]]); t['m'] = float(s[o[0]] - (s[o[1]] if len(o) > 1 else 0))
    for k in range(len(cent)):
        h = [t['h'] * (t['b'] - t['a']) for t in T if t['v'] == k and t['m'] > .15 and t['b'] - t['a'] >= SR]
        if h: c = np.sum(h, 0); cent[k] = c / np.linalg.norm(c)
tonos = []
for k in range(len(cent)):
    f = [z for z in (tono(audios[t['i']][0][t['a']:t['b']]) for t in sorted((t for t in T if t['v'] == k), key=lambda t: -t['m'] * min(4 * SR, t['b'] - t['a']))[:15]) if z]
    tonos.append(float(np.median(f)) if f else None)


# Segura: se parece claramente a UNA voz (más exigente si el trozo es corto) y su tono no es el de otra voz mucho más aguda o grave.
def segura(t):
    if 'ok' not in t:
        corto = t['b'] - t['a'] < .7 * SR
        t['ok'] = t['p'] >= (.38 if corto else .3) and t['m'] >= (.16 if corto else MARGEN)
        z, mio = t['ok'] and tono(audios[t['i']][0][t['a']:t['b']]), tonos[t['v']]
        if z and mio and any(o and max(o, mio) / min(o, mio) > 1.35 and abs(np.log(z / o)) < .5 * abs(np.log(z / mio)) for o in tonos): t['ok'] = False
    return t['ok']


ID = 'ABCDEFGH'; voces = []
for k, c in enumerate(cent):
    m = sorted((t for t in T if t['v'] == k and segura(t)), key=lambda t: -min(t['b'] - t['a'], 5 * SR) / SR * t['m'])
    voces.append({'id': ID[k], 'segundos': round(sum(t['b'] - t['a'] for t in m) / SR, 1), 'tono': int(tonos[k]) if tonos[k] else None, 'huella': [round(float(z), 5) for z in c],
                  'muestras': [{'audio': t['i'], 'a': round(t['a'] / SR, 2), 'b': round(t['b'] / SR, 2)} for t in m[:3]]})
for t in T: t['s'], t['e'] = t['a'] / SR + audios[t['i']][1], t['b'] / SR + audios[t['i']][1]
T.sort(key=lambda t: t['s']); ini = np.array([t['s'] for t in T]); palabras = []
for w in ped['palabras']:
    s, e = max(w['s'], w['e'] - .25 - .09 * len(w['w'])), max(w['e'], w['s'] + .05)   # Whisper estira la palabra tras una pausa
    mejor, cuanto = None, 0
    for t in T[max(0, int(np.searchsorted(ini, s)) - 40):int(np.searchsorted(ini, e)) + 1]:
        z = min(e, t['e']) - max(s, t['s'])
        if z > cuanto: mejor, cuanto = t, z
    ok = mejor and segura(mejor) and cuanto >= .25 * (e - s)
    palabras.append({'v': ID[mejor['v']] if ok else None, 'c': round(mejor['m'], 2) if mejor else 0})
json.dump({'voces': voces, 'palabras': palabras, 'parecido': [[round(float(a @ b), 2) for b in cent] for a in cent]}, open(sys.argv[2], 'w', encoding='utf8'), ensure_ascii=False)
print(f"{len(voces)} voces: " + ', '.join(f"{v['id']} {v['segundos']} s ~{v['tono']} Hz" for v in voces))
