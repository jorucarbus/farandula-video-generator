# Tiempos por palabra con faster-whisper (local, gratis). Uso: python whisper_palabras.py audio.mp3 salida.json [modelo]
# Salida: {"duracion": s, "palabras": [{"w": "texto", "s": inicio, "e": fin}]}. Sin red tras la primera descarga del modelo.
# El audio se decodifica con ffmpeg (FFMPEG_BIN o el del PATH) y se pasa como arreglo: así no depende de PyAV.
# Dispositivo: WHISPER_DEVICE=cpu|cuda|auto (por defecto cpu, como siempre). "auto" prueba la GPU y si no carga cae a CPU.
# WHISPER_VAD=1 salta los silencios y la música (útil en en vivos largos: evita frases inventadas en los huecos).
import glob, json, os, shutil, subprocess, sys, time

# Las DLL de CUDA instaladas con pip (nvidia-cublas-cu12, nvidia-cudnn-cu12) no están en el PATH: se agregan acá.
for d in glob.glob(os.path.join(sys.prefix, 'Lib', 'site-packages', 'nvidia', '*', 'bin')):
    try:
        os.add_dll_directory(d)
        os.environ['PATH'] = d + os.pathsep + os.environ.get('PATH', '')
    except Exception:
        pass

import numpy as np
from faster_whisper import WhisperModel

audio, salida = sys.argv[1], sys.argv[2]
modelo = sys.argv[3] if len(sys.argv) > 3 else 'small'
dispositivo = (os.environ.get('WHISPER_DEVICE') or 'cpu').lower()
vad = os.environ.get('WHISPER_VAD') == '1'
ffmpeg = os.environ.get('FFMPEG_BIN') or shutil.which('ffmpeg')
if not ffmpeg:
    sys.exit('falta ffmpeg (definir FFMPEG_BIN)')
t0 = time.time()
raw = subprocess.run([ffmpeg, '-v', 'quiet', '-i', audio, '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True).stdout
pcm = np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def transcribir(device):
    m = WhisperModel(modelo, device=device, compute_type='float16' if device == 'cuda' else 'int8')
    segs, info = m.transcribe(pcm, language='es', word_timestamps=True, vad_filter=vad, condition_on_previous_text=False)
    return [{'w': w.word.strip(), 's': round(w.start, 3), 'e': round(w.end, 3)} for s in segs for w in (s.words or [])]


usado = 'cpu' if dispositivo == 'cpu' else 'cuda'
try:
    palabras = transcribir(usado)
except Exception as e:
    if dispositivo != 'auto':
        raise
    print(f'GPU no disponible ({str(e)[:120]}); sigo con CPU', file=sys.stderr)
    usado = 'cpu'
    palabras = transcribir('cpu')
json.dump({'duracion': round(len(pcm) / 16000, 3), 'modelo': modelo, 'dispositivo': usado, 'palabras': palabras},
          open(salida, 'w', encoding='utf8'), ensure_ascii=False)
print(f'{len(palabras)} palabras, audio {len(pcm) / 16000:.1f}s, {time.time() - t0:.0f}s de proceso ({usado})')
