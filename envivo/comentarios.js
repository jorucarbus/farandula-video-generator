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
  return new Promise(ok => execFile(bin, [...require('../edl/sesionYoutube').args(url), ...argsYouTube(url)], { timeout, maxBuffer: 1 << 27, windowsHide: true }, (e, out) => {
    if (e) return ok([]);
    try { ok(elegir(JSON.parse(out).comments, n)); } catch { ok([]); }
  }));
}

async function de(url, o = {}) { return esYouTube(url) ? deYouTube(url, o) : []; }

// TikTok e Instagram no dan comentarios a un programa (TikTok le pone captcha al navegador automático, 2026-12-11). El mismo chisme
// casi siempre está también en YouTube (Shorts de los mismos creadores, otros canales): se busca, Gemini barato elige SOLO los
// videos del mismo hecho y se leen SUS comentarios. → [{ texto, likes, video }] o [] si no hay nada parecido.
function buscarYouTube(q, { bin = YTDLP, timeout = 90000 } = {}) {
  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&sp=CAI%253D&hl=es'; // CAI= : más nuevos primero
  return new Promise(ok => execFile(bin, ['--flat-playlist', '-J', '--no-warnings', '--add-headers', 'Accept-Language:es-419,es;q=0.9', ...require('../edl/sesionYoutube').args(url), url], { timeout, maxBuffer: 1 << 26, windowsHide: true }, (e, out) => {
    if (e) return ok([]); try { ok((JSON.parse(out).entries || []).filter(x => x && x.id && x.id.length === 11 && x.title).slice(0, 15).map(x => ({ id: x.id, titulo: x.title, canal: x.channel || '', vistas: x.view_count || 0 }))); } catch { ok([]); }
  }));
}
const PROMPT_MISMO = `Te paso un chisme y una lista numerada de videos de YouTube (título · canal; algunos títulos vienen traducidos al inglés).
Elige SOLO los que tratan EXACTAMENTE ese mismo hecho (no otros chismes de las mismas personas, ni recopilaciones, ni el en vivo completo).
Responde SOLO JSON: {"mismos":[números]} (vacío si ninguno).`;
async function deTema(chisme, personas = [], { donde = '', buscar = buscarYouTube, leer = deYouTube, llamar, max = 2, n = 12, log = () => {} } = {}) {
  const ps = (personas || []).filter(Boolean).slice(0, 2); if (!chisme || !ps.length) return [];
  // persona + programa (las palabras del hecho traían videos de cualquier cosa); de los más nuevos, Gemini elige los del mismo hecho
  const vs = await buscar([...ps, donde].filter(Boolean).join(' ')); if (!vs.length) return [];
  llamar = llamar || ((p, u) => { const g = require('../gemini'); return g.llamarJSON(p, u, g.TAREAS.historias); });
  const r = await llamar(PROMPT_MISMO, `CHISME: ${chisme}\n\nVIDEOS:\n${vs.map((v, i) => `${i + 1}. ${v.titulo} · ${v.canal}`).join('\n')}`).catch(() => null);
  const elegidos = [...new Set(((r && r.mismos) || []).map(Number))].map(i => vs[i - 1]).filter(Boolean).slice(0, max);
  const out = [];
  for (const v of elegidos) { const cs = await leer('https://www.youtube.com/watch?v=' + v.id, { n }); out.push(...cs.map(c => ({ ...c, video: v.titulo }))); }
  log(`Comentarios del tema en YouTube: ${elegidos.length} video(s) del mismo hecho, ${out.length} comentario(s)${elegidos.length ? ' · ' + elegidos.map(v => '«' + v.titulo.slice(0, 50) + '»').join(', ') : ''}`);
  return out.sort((a, b) => b.likes - a.likes).slice(0, n);
}

// Bloque para el modelo: orienta el ángulo, NO son hechos.
function paraGuion(coms) {
  if (!coms || !coms.length) return '';
  return 'LO QUE MÁS COMENTA LA GENTE en la fuente (comentarios con más likes). Úsalo para elegir qué parte del chisme destacar y qué pregunta responder primero; '
    + 'NO son hechos: no los cites ni los cuentes como datos.\n' + coms.slice(0, 10).map((c, i) => `${i + 1}) «${c.texto}» (${c.likes} likes)`).join('\n');
}

module.exports = { de, deYouTube, deTema, buscarYouTube, elegir, paraGuion, argsYouTube, esYouTube, PROMPT_MISMO };
