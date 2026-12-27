# Narra con Qwen3-TTS 1.7B (local, gratis), copiando la voz de una muestra. Directo, sin Voicebox.
# Uso: python qwen_voz.py pedido.json   pedido = {trozos:[texto...], muestra:wav, muestraTexto, semilla, salida:wav}
# Un trozo puede ser {texto, muestra, muestraTexto}: esa frase copia OTRA muestra (mapa de emociones de voz-mapa/).
# Cada trozo (varias frases) se lee por separado y se une con 0,15 s de aire. faster-qwen3-tts = mismo modelo con grafos de CUDA.
import json, sys, time
t0 = time.time()
import numpy as np, soundfile as sf, torch
from faster_qwen3_tts import FasterQwen3TTS

p = json.load(open(sys.argv[1], encoding='utf8'))
try:
    m = FasterQwen3TTS.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-Base', local_files_only=True)
except OSError:  # primera vez en una PC: baja el modelo (4,3 GB)
    m = FasterQwen3TTS.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-Base')
t1 = time.time()
torch.manual_seed(p['semilla'])
partes, sr, emos = [], 24000, []
for trozo in p['trozos']:
    emos.append(trozo.get('emocion') if isinstance(trozo, dict) else None)
    texto, muestra, muestraTexto = (trozo['texto'], trozo.get('muestra', p['muestra']), trozo.get('muestraTexto', p['muestraTexto'])) if isinstance(trozo, dict) else (trozo, p['muestra'], p['muestraTexto'])
    # 12,5 cuadros por segundo: tope holgado por si el modelo no encuentra el final
    a, sr = m.generate_voice_clone(text=texto, language='Spanish', ref_audio=muestra, ref_text=muestraTexto, non_streaming_mode=True,
                                   max_new_tokens=min(1500, 60 + int(len(texto) * 1.6)))
    partes += [np.asarray(a[0], dtype=np.float32).reshape(-1), np.zeros(int(sr * 0.15), dtype=np.float32)]
if p.get('suavizar'):
    # Mapa de emociones: los cambios de muestra se notaban como saltos. Cada frase se acerca a mitad de camino
    # al volumen medio (el susurro sigue más bajo, pero no se hunde), entra y sale con 25 ms de rampa, y donde
    # cambia la emoción el aire es de 0,35 s en vez de 0,15 s.
    voces = partes[0::2]
    db = [20 * np.log10(np.sqrt(np.mean(v ** 2)) + 1e-9) for v in voces]
    medio, rampa = float(np.median(db)), int(sr * 0.025)
    for i, v in enumerate(voces):
        v *= 10 ** ((medio - db[i]) * 0.5 / 20)
        if len(v) > 2 * rampa:
            v[:rampa] *= np.linspace(0, 1, rampa); v[-rampa:] *= np.linspace(1, 0, rampa)
    partes = []
    for i, v in enumerate(voces):  # tras la última también va aire: el [:-1] de abajo lo quita
        partes += [v, np.zeros(int(sr * (0.35 if i + 1 < len(voces) and emos[i + 1] != emos[i] else 0.15)), dtype=np.float32)]
onda = np.concatenate(partes[:-1])
sf.write(p['salida'], onda, sr)
print(json.dumps({'duracion': len(onda) / sr, 'carga': round(t1 - t0, 1), 'voz': round(time.time() - t1, 1), 'vramMB': torch.cuda.max_memory_reserved() // 1048576}))
