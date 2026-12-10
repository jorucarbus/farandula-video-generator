// Videos nuevos de cuentas de TikTok que cuentan chismes (p. ej. @soyeddynieblas, @dayanechrissel): listar, bajar, transcribir y
// entender de qué chisme hablan, a quiénes mencionan y si dicen que algo está en la HISTORIA de alguien (Instagram), para ir a verla.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
const correr = (bin, args, { timeout = 180000 } = {}) => new Promise((ok, mal) => execFile(bin, args, { timeout, maxBuffer: 1 << 26, windowsHide: true }, (e, out, se) => (e ? mal(new Error(String(se || e.message).split('\n').filter(l => /ERROR|error/.test(l)).slice(-1)[0] || e.message)) : ok(out))));
const limpiarHandle = h => String(h || '').trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').toLowerCase();

// Últimos videos de una cuenta: [{ id, url, titulo, fecha (s) }], el más nuevo primero.
async function listar(handle, { n = 8, bin = YTDLP } = {}) {
  const out = await correr(bin, ['--flat-playlist', '--playlist-end', String(n), '-J', '--no-warnings', `https://www.tiktok.com/@${limpiarHandle(handle)}`]);
  const j = JSON.parse(out);
  return (j.entries || []).filter(e => e && e.id).map(e => ({ id: String(e.id), url: e.url || `https://www.tiktok.com/@${limpiarHandle(handle)}/video/${e.id}`, titulo: e.title || e.description || '', fecha: e.timestamp || 0, nombre: e.channel || e.uploader || handle }));
}

const PROMPT = `Rol: Editor de un canal de farándula. Te doy la descripción y lo que se dice en un video de TikTok de un creador que cuenta chismes.
Tu trabajo: entender de qué chisme habla para que el canal decida si lo cuenta con su propia versión.

Responde SOLO un objeto JSON:
{
  "chisme": "en una frase, qué pasó (quién, qué)",
  "resumen": "2 o 3 frases con los datos que da el video, sin inventar nada",
  "personas": ["nombres de las personas de las que habla"],
  "historias": [ { "persona": "de quién es la historia/publicación", "usuario": "@usuario si lo dice o se ve en la descripción, si no vacío", "red": "instagram | tiktok | x | facebook | otra", "que": "qué muestra, según el video" } ],
  "puntaje": 1 a 10 (qué tan buen chisme es para versionar: novedad, polémica, gente conocida),
  "porque": "una frase"
}
"historias": SOLO cuando el video dice que algo se vio en una historia, estado, publicación o "lo que subió" alguien. Si no, [].
Español neutro. No inventes nombres ni datos que no estén en el texto.`;

async function entender({ titulo, descripcion, texto, cuenta }, { llamar = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.videoTikTok || g.TAREAS.citasEnVivo); } } = {}) {
  const r = await llamar(PROMPT, `Cuenta: @${cuenta}\nDescripción: ${titulo || ''} ${descripcion || ''}\n\nLo que dice:\n${texto || '(sin voz)'}`);
  const lista = x => (Array.isArray(x) ? x : []);
  return {
    chisme: String(r.chisme || '').trim().slice(0, 300), resumen: String(r.resumen || '').trim().slice(0, 900),
    personas: lista(r.personas).map(x => String(x).trim()).filter(Boolean).slice(0, 8),
    historias: lista(r.historias).filter(h => h && h.persona).map(h => ({ persona: String(h.persona).trim().slice(0, 60), usuario: String(h.usuario || '').trim().replace(/^@?/, '').replace(/[^\w.]/g, '').slice(0, 40), red: String(h.red || 'instagram').toLowerCase(), que: String(h.que || '').trim().slice(0, 200) })).slice(0, 4),
    puntaje: Math.max(0, Math.min(10, Number(r.puntaje) || 0)), porque: String(r.porque || '').trim().slice(0, 200),
  };
}

// Baja el video (para mandarlo a Telegram y para Whisper) con su ficha.
async function bajar(url, carpeta, { bin = YTDLP } = {}) {
  fs.mkdirSync(carpeta, { recursive: true });
  await correr(bin, ['--no-playlist', '--no-warnings', '-f', 'b[height<=1080]/b', '--merge-output-format', 'mp4', '--write-info-json', '-o', path.join(carpeta, 'video.%(ext)s'), url], { timeout: 300000 });
  const v = fs.readdirSync(carpeta).find(f => /^video\.(mp4|mkv|webm|mov)$/i.test(f)); if (!v) throw new Error('yt-dlp no dejó el video');
  let info = {}; try { info = JSON.parse(fs.readFileSync(path.join(carpeta, 'video.info.json'), 'utf8')); } catch { /* sin ficha */ }
  return { video: path.join(carpeta, v), titulo: info.title || '', descripcion: info.description || '', vistas: info.view_count || 0, likes: info.like_count || 0, comentarios: info.comment_count || 0, duracion: info.duration || 0 };
}

module.exports = { listar, entender, bajar, limpiarHandle, PROMPT };
