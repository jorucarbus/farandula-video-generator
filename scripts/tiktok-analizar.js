// Analiza UN video de TikTok de una cuenta vigilada: baja el video, Whisper (local) y Gemini (solo texto) → analisis.json.
// Uso: node -r dotenv/config scripts/tiktok-analizar.js <url> --carpeta <ruta> --cuenta <handle>
const fs = require('fs'), path = require('path');
const TT = require('../envivo/tiktok');
const { extraerAudio } = require('../envivo/grabar');
const { ejecutarWhisper } = require('../edl/tiemposPalabras');

const args = process.argv.slice(2), op = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const url = args.find(a => /^https?:\/\//.test(a)), carpeta = op('carpeta'), cuenta = op('cuenta') || '';
if (!url || !carpeta) { console.error('Uso: tiktok-analizar.js <url> --carpeta <ruta> --cuenta <handle>'); process.exit(1); }

(async () => {
  const t0 = Date.now();
  const b = await TT.bajar(url, carpeta); console.log(`Video: ${Math.round(b.duracion)} s, ${b.vistas} vistas, ${b.comentarios} comentarios`);
  let texto = '';
  try {
    const wav = await extraerAudio(b.video, path.join(carpeta, 'audio.wav'));
    const t = await ejecutarWhisper(wav, { modelo: process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo', dispositivo: process.env.WHISPER_DEVICE || 'auto', vad: true, timeout: 900000 });
    texto = (t.palabras || []).map(p => p.w).join(' ').replace(/\s+/g, ' ').trim(); fs.rmSync(wav, { force: true });
    fs.writeFileSync(path.join(carpeta, 'transcripcion.json'), JSON.stringify(t));
  } catch (e) { console.log('Sin transcripción: ' + e.message); }
  const a = await TT.entender({ titulo: b.titulo, descripcion: b.descripcion, texto, cuenta });
  const r = { url, cuenta, ...b, video: path.basename(b.video), texto, ...a, creado: new Date().toISOString() };
  fs.writeFileSync(path.join(carpeta, 'analisis.json'), JSON.stringify(r, null, 1));
  console.log(`Listo en ${Math.round((Date.now() - t0) / 1000)} s: ${a.chisme} (${a.puntaje}/10)${a.historias.length ? ' · historias: ' + a.historias.map(h => h.persona).join(', ') : ''}`);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
