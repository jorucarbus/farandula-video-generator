// Comentarios más populares de la fuente de una noticia (pedido de la dueña, 2026-12-09): lo que más le importa a la gente
// orienta el ángulo del guion. YouTube: yt-dlp los da con likes. TikTok/Instagram: yt-dlp devuelve 0 (necesitan navegador real):
// por ahora se devuelve [] sin romper nada.
const { execFile } = require('child_process');

const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
const esYouTube = u => /(?:youtube\.com|youtu\.be)\//i.test(String(u || ''));

function argsYouTube(url, max = 150) {
  return ['--skip-download', '--no-warnings', '--no-playlist', '--write-comments', '--extractor-args', `youtube:max_comments=${max},${max},0,0;comment_sort=top`, '-J', url];
}

// Del JSON de yt-dlp: comentarios de primer nivel, con texto útil, ordenados por likes.
function elegir(comments, n = 12) {
  return (comments || []).filter(c => c && c.text && (!c.parent || c.parent === 'root') && !c.author_is_uploader)
    .map(c => ({ texto: String(c.text).replace(/\s+/g, ' ').trim().slice(0, 280), likes: Number(c.like_count) || 0 }))
    .filter(c => c.texto.replace(/[^\p{L}]/gu, '').length >= 12)
    .sort((a, b) => b.likes - a.likes).slice(0, n);
}

function deYouTube(url, { bin = YTDLP, n = 12, timeout = 120000 } = {}) {
  return new Promise(ok => execFile(bin, argsYouTube(url), { timeout, maxBuffer: 1 << 27, windowsHide: true }, (e, out) => {
    if (e) return ok([]);
    try { ok(elegir(JSON.parse(out).comments, n)); } catch { ok([]); }
  }));
}

async function de(url, o = {}) { return esYouTube(url) ? deYouTube(url, o) : []; }

// Bloque para el modelo: orienta el ángulo, NO son hechos.
function paraGuion(coms) {
  if (!coms || !coms.length) return '';
  return 'LO QUE MÁS COMENTA LA GENTE en la fuente (comentarios con más likes). Úsalo para elegir qué parte del chisme destacar y qué pregunta responder primero; '
    + 'NO son hechos: no los cites ni los cuentes como datos.\n' + coms.slice(0, 10).map((c, i) => `${i + 1}) «${c.texto}» (${c.likes} likes)`).join('\n');
}

module.exports = { de, deYouTube, elegir, paraGuion, argsYouTube, esYouTube };
