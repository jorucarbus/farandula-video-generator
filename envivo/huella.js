// Huella de audio: dónde aparece, dentro de un tramo del directo, el fragmento que mostró un TikTok.
// Prepara los dos audios (mono 8 kHz) y llama a scripts/huella-audio.py (numpy, del venv de Whisper).
// No usa palabras: encuentra gritos, peleas o música igual que una conversación.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const aWav = (entrada, salida) => execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-i', entrada, '-vn', '-ac', '1', '-ar', '8000', '-c:a', 'pcm_s16le', salida], { windowsHide: true, timeout: 10 * 60e3 });

// muestra: el video o audio del TikTok. largo: el audio del tramo del directo.
// → { hallado, desde, hasta (s en el tramo), muestraDesde, muestraHasta, votos, ruido, fragmentos } o null si no se pudo.
function buscar(muestra, largo, { log = () => {}, py = process.env.WHISPER_PY || 'python' } = {}) {
  if (!muestra || !fs.existsSync(muestra)) { log('Huella: no está el video del TikTok'); return null; }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'huella-')), m = path.join(d, 'muestra.wav'), l = path.join(d, 'largo.wav');
  try {
    aWav(muestra, m); aWav(largo, l);
    const r = JSON.parse(execFileSync(py, [path.join(__dirname, '..', 'scripts', 'huella-audio.py'), m, l], { windowsHide: true, timeout: 5 * 60e3, encoding: 'utf8' }));
    log(r.hallado ? `Huella: ${r.fragmentos.length} corte(s) del TikTok en este tramo; el más fuerte (${r.muestraDesde}–${r.muestraHasta} s del TikTok, ${r.votos} coincidencias, ruido ${r.ruido}); traer ${r.desde}–${r.hasta} s` : `Huella: el fragmento no está en este tramo (${r.votos} coincidencias)`);
    return r;
  } catch (e) { log('Huella: no se pudo comparar: ' + String(e.message).split('\n')[0]); return null; }
  finally { fs.rmSync(d, { recursive: true, force: true }); }
}

// Igual que buscar, sin trabar el gestor (ffmpeg y python en segundo plano).
async function comparar(muestra, largo, { py = process.env.WHISPER_PY || 'python' } = {}) {
  const { execFile } = require('child_process'), run = (c, a) => new Promise((ok, mal) => execFile(c, a, { windowsHide: true, timeout: 5 * 60e3, encoding: 'utf8' }, (e, out) => (e ? mal(e) : ok(out))));
  if (!muestra || !fs.existsSync(muestra) || !fs.existsSync(largo)) return null;
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'huella-')), m = path.join(d, 'muestra.wav'), l = path.join(d, 'largo.wav'), wav = (i, o) => run(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-i', i, '-vn', '-ac', '1', '-ar', '8000', '-c:a', 'pcm_s16le', o]);
  try { await wav(muestra, m); await wav(largo, l); return JSON.parse(await run(py, [path.join(__dirname, '..', 'scripts', 'huella-audio.py'), m, l])); }
  catch { return null; } // sin audio (foto convertida, historia muda): no hay con qué comparar
  finally { fs.rmSync(d, { recursive: true, force: true }); }
}

module.exports = { buscar, comparar };
