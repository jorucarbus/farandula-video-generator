"""Huella de audio: encuentra dónde aparece un fragmento (el audio de un TikTok) dentro de un audio largo (una hora del directo).

Estilo Shazam: picos del espectrograma, pares de picos -> hash; cada hash que coincide vota por un desfase
(segundo del directo - segundo del TikTok). Si muchos votos caen en el mismo desfase, ahí está el fragmento.
Sirve aunque el fragmento sean gritos o música, y aunque el creador hable encima en otras partes del TikTok.

Uso: python huella-audio.py <muestra.wav> <largo.wav>   (mono 8 kHz, s16; los prepara el que llama con ffmpeg)
Sale un JSON: {"ok": true, "hallado": bool, "desde": s en el directo, "hasta": s, "muestraDesde": s, "muestraHasta": s,
               "votos": n del corte más fuerte, "ruido": votos del mejor desfase que no pasó, "fragmentos": [cada corte hallado]}
Solo usa numpy.
"""
import json
import sys
import wave

import numpy as np

SR = 8000
N = 1024           # ventana de la FFT (128 ms)
HOP = 256          # 32 ms por cuadro
VECINOS_T = 10     # tamaño del vecindario para decidir que algo es un pico (cuadros)
VECINOS_F = 10     # (bandas)
FANOUT = 8         # pares por pico
DT_MAX = 64        # el segundo pico, hasta ~2 s después
SEG_CUADRO = HOP / SR
MIN_VOTOS = 20      # el ruido de fondo da 3 o 4


def leer(ruta):
    with wave.open(ruta, 'rb') as w:
        if w.getframerate() != SR or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise SystemExit(f'{ruta}: se espera mono 8 kHz s16')
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)


def espectro(x):
    if len(x) < N:
        x = np.pad(x, (0, N - len(x)))
    n = 1 + (len(x) - N) // HOP
    idx = np.arange(N)[None, :] + HOP * np.arange(n)[:, None]
    s = np.abs(np.fft.rfft(x[idx] * np.hanning(N), axis=1))[:, 1:300]   # hasta ~2,3 kHz: lo que sobrevive a la compresión
    return np.log1p(s)


def max_local(m, rt, rf):
    out = m.copy()
    for d in range(1, rt + 1):
        out[d:] = np.maximum(out[d:], m[:-d]); out[:-d] = np.maximum(out[:-d], m[d:])
    m2 = out.copy()
    for d in range(1, rf + 1):
        out[:, d:] = np.maximum(out[:, d:], m2[:, :-d]); out[:, :-d] = np.maximum(out[:, :-d], m2[:, d:])
    return out


def picos(s):
    umbral = np.median(s) + 1.0 * s.std()
    t, f = np.nonzero((s == max_local(s, VECINOS_T, VECINOS_F)) & (s > umbral))
    orden = np.lexsort((f, t))
    return t[orden], f[orden]


def hashes(t, f):
    """(hash, cuadro) por cada par de picos: frecuencia 1, frecuencia 2 y distancia en cuadros."""
    hs, ts = [], []
    n = len(t)
    for i in range(n):
        k = 0
        for j in range(i + 1, n):
            dt = t[j] - t[i]
            if dt == 0:
                continue
            if dt > DT_MAX or k >= FANOUT:
                break
            hs.append((int(f[i]) << 16) | (int(f[j]) << 7) | int(dt)); ts.append(int(t[i])); k += 1
    return np.array(hs, dtype=np.int64), np.array(ts, dtype=np.int64)


def buscar(muestra, largo):
    hm, tm = hashes(*picos(espectro(muestra)))
    hl, tl = hashes(*picos(espectro(largo)))
    if not len(hm) or not len(hl):
        return {'ok': True, 'hallado': False, 'votos': 0, 'ruido': 0, 'fragmentos': []}
    orden = np.argsort(hl); hl, tl = hl[orden], tl[orden]
    izq = np.searchsorted(hl, hm, 'left'); der = np.searchsorted(hl, hm, 'right')
    pares_d, pares_m = [], []
    for i in np.nonzero(der > izq)[0]:
        if der[i] - izq[i] > 200:      # hash demasiado común (silencio, ruido): no dice nada
            continue
        d = tl[izq[i]:der[i]] - tm[i]
        pares_d.append(d); pares_m.append(np.full(len(d), tm[i]))
    if not pares_d:
        return {'ok': True, 'hallado': False, 'votos': 0, 'ruido': 0, 'fragmentos': []}
    d = np.concatenate(pares_d); m = np.concatenate(pares_m)
    base = d.min(); cuenta = np.bincount(d - base)
    # tolera ±1 cuadro de diferencia
    suave = cuenta.copy(); suave[1:] += cuenta[:-1]; suave[:-1] += cuenta[1:]
    # Un TikTok suele ser un montaje de varios cortes del directo: cada corte vota por su propio desfase.
    # El ruido de fondo da 3 o 4 votos; un corte real, decenas o cientos.
    frags, resto = [], suave.copy()
    while len(frags) < 8:
        k = int(np.argmax(resto)); v = int(resto[k])
        if v < MIN_VOTOS:
            break
        resto[max(0, k - 30):k + 31] = 0
        des = k + base; mm = np.sort(m[np.abs(d - des) <= 1])
        a, b = (mm[int(len(mm) * 0.05)], mm[int(len(mm) * 0.95) - 1]) if len(mm) > 20 else (mm.min(), mm.max())
        frags.append({'votos': v, 'desfase': round(des * SEG_CUADRO, 2), 'desde': round((des + a) * SEG_CUADRO, 2), 'hasta': round((des + b) * SEG_CUADRO + N / SR, 2),
                      'muestraDesde': round(a * SEG_CUADRO, 2), 'muestraHasta': round(b * SEG_CUADRO + N / SR, 2)})
    ruido = int(resto.max()) if len(resto) else 0
    if not frags:
        return {'ok': True, 'hallado': False, 'votos': int(suave.max()), 'ruido': ruido, 'fragmentos': []}
    # El tramo a traer: el corte más fuerte y los que caen a menos de 10 min de él.
    top = frags[0]; juntos = [x for x in frags if abs(x['desde'] - top['desde']) < 600]
    return {'ok': True, 'hallado': True, 'votos': top['votos'], 'ruido': ruido, 'fragmentos': frags,
            'desde': min(x['desde'] for x in juntos), 'hasta': max(x['hasta'] for x in juntos),
            'muestraDesde': top['muestraDesde'], 'muestraHasta': top['muestraHasta']}

if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('uso: huella-audio.py <muestra.wav> <largo.wav>')
    print(json.dumps(buscar(leer(sys.argv[1]), leer(sys.argv[2]))))
