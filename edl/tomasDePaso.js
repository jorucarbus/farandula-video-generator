// TOMAS DE PASO (pedido de la dueña, 2026-12-11): personas nuevas o con la carpeta flaca. Se buscan videos suyos en YouTube, TikTok
// e Instagram, se cortan los planos LIMPIOS de varios segundos (4-12 s: sin texto encima, nítidos, con ELLA en cámara, confirmada
// contra su cara de referencia) y se guardan enteros en su carpeta (se crea si no existe). Al editar, el motor toma de ahí solo
// los segundos que necesita (nunca más de 3: regla de uso legítimo).
// REGISTRO (data-motor/fuentes-personas.json): dónde se la encontró (su canal de YouTube, su TikTok, su Instagram) y qué videos ya se
// usaron. Una fuente se anota solo cuando su cara se CONFIRMÓ en ese video; la próxima vez se va directo ahí y no se repite nada.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
const F_REG = path.join(DM, 'fuentes-personas.json');
const YTDLP = process.env.YTDLP_BIN || 'yt-dlp', FFMPEG = process.env.FFMPEG || 'ffmpeg';
const COOKIES_TT = path.join(process.env.SELECTOR_DIR || path.join(__dirname, '..', '..', 'selector-videos'), 'datos', 'cookies_tt.txt');
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const correr = (bin, args, { timeout = 600000 } = {}) => new Promise((ok, ko) => execFile(bin, args, { timeout, maxBuffer: 1 << 27, windowsHide: true }, (e, out, err) => (e ? ko(new Error(String(err || e.message).trim().split('\n').pop().slice(0, 200))) : ok(String(out)))));

// ---------- registro
const leerReg = (f = F_REG) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
function anotar(nombre, cambio, f = F_REG) { const r = leerReg(f), k = norm(nombre), x = r[k] || { nombre, usados: [] }; cambio(x); x.actualizado = new Date().toISOString().slice(0, 10); r[k] = x; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(r, null, 1)); fs.renameSync(f + '.tmp', f); return x; }
const deReg = (nombre, f = F_REG) => leerReg(f)[norm(nombre)] || { nombre, usados: [] };
// ¿El canal es de ella? Todas las palabras de su nombre (de 3+ letras) están en el nombre del canal.
const esSuyo = (canal, nombre) => { const c = norm(canal).replace(/ /g, ''), ws = norm(nombre).split(' ').filter(w => w.length >= 3); return ws.length > 0 && ws.every(w => c.includes(w)); };

// ---------- buscar candidatos: [{ fuente, id, url, titulo, canal, canalUrl }]
async function listar(url, { cookies = null, fin = 15 } = {}) {
  const out = await correr(YTDLP, ['--flat-playlist', '-J', '--no-warnings', '--playlist-end', String(fin), '--add-headers', 'Accept-Language:es-419,es;q=0.9', ...(cookies && fs.existsSync(cookies) ? ['--cookies', cookies] : require('./sesionYoutube').args(url)), url], { timeout: 180000 });
  return (JSON.parse(out).entries || []).filter(e => e && e.id);
}
async function deYouTube(nombre, reg) {
  const yt = reg.youtube;
  const es = yt && yt.url ? await listar(yt.url.replace(/\/$/, '') + '/videos').catch(() => []) : [];
  const q = s => listar('https://www.youtube.com/results?search_query=' + encodeURIComponent(s) + '&hl=es').catch(() => []);
  const busqueda = [...await q(`${nombre} entrevista`), ...await q(nombre)];
  // hasta 20 min: bajar solo un tramo de un podcast largo falla en Windows (yt-dlp mata su ffmpeg; las URLs directas dan 403)
  return [...es, ...busqueda].filter(e => e.id.length === 11 && (!e.duration || (e.duration >= 45 && e.duration <= 1200)))
    .map(e => ({ fuente: 'youtube', id: e.id, url: 'https://www.youtube.com/watch?v=' + e.id, titulo: e.title || '', canal: e.channel || e.uploader || '', canalUrl: e.channel_url || (e.channel_id ? 'https://www.youtube.com/channel/' + e.channel_id : ''), duracion: e.duration || 0 }));
}
// TikTok no deja leer un perfil por su nombre: hace falta su código interno (secUid). Sale del registro o de lo que ya escaneó el Selector.
const secDe = (usuario, reg = {}) => { if (reg.tiktokSec) return reg.tiktokSec; try { return JSON.parse(fs.readFileSync(path.join(path.dirname(COOKIES_TT), 'tiktok_secuid.json'), 'utf8'))[String(usuario).toLowerCase()] || null; } catch { return null; } };
async function deTikTok(usuario, reg = {}) {
  const sec = usuario && secDe(usuario, reg); if (!sec) return [];
  return (await listar('tiktokuser:' + sec, { cookies: COOKIES_TT, fin: 15 }).catch(() => [])).map(e => ({ fuente: 'tiktok', id: String(e.id), url: e.url || `https://www.tiktok.com/@${usuario}/video/${e.id}`, titulo: e.title || e.description || '', canal: '@' + usuario }));
}

const PROMPT_ELEGIR = `Busco videos donde una persona aparezca EN CÁMARA un buen rato (entrevista, podcast, vlog suyo, programa donde sale), para sacar tomas de ella.
Te paso su nombre y una lista numerada (título · canal). Descarta recopilaciones de otros temas, reacciones de terceros, canciones con portada fija,
noticieros donde solo la nombran y videos de otra persona con nombre parecido.
Responde SOLO JSON: {"elegidos":[números, los mejores primero, máximo 4]}`;
async function elegirVideos(nombre, cands, { llamar, max = 3, usados = [] } = {}) {
  const libres = cands.filter((c, i) => !usados.includes(c.fuente + ':' + c.id) && cands.findIndex(x => x.id === c.id) === i).slice(0, 25);
  if (!libres.length) return [];
  const r = await llamar(PROMPT_ELEGIR, `PERSONA: ${nombre}\n\n${libres.map((c, i) => `${i + 1}. ${c.titulo.slice(0, 120)} · ${c.canal}`).join('\n')}`).catch(() => null);
  return [...new Set(((r && r.elegidos) || []).map(Number))].map(i => libres[i - 1]).filter(Boolean).slice(0, max);
}

// ---------- planos: cortes de escena → tramos de 4 a 12 s (los largos se parten), repartidos por todo el video
// porEscena: un plano largo y quieto da tomas casi iguales; se toman como mucho 2 de cada escena.
function tramos(cortes, dura, { min = 4, max = 12, hasta = 16, porEscena = 2 } = {}) {
  const bordes = [0, ...cortes.filter(t => t > 0.3 && t < dura - 0.3).sort((a, b) => a - b), dura], out = [];
  for (let i = 0; i + 1 < bordes.length; i++) {
    const a = bordes[i] + 0.3, b = bordes[i + 1] - 0.3; if (b - a < min) continue;
    const trozos = []; for (let t = a; b - t >= min; t += max) trozos.push({ a: +t.toFixed(2), b: +Math.min(b, t + max).toFixed(2) });
    out.push(...(trozos.length <= porEscena ? trozos : [trozos[0], trozos[Math.floor(trozos.length / 2)]]));
  }
  if (out.length <= hasta) return out;
  const paso = out.length / hasta; return Array.from({ length: hasta }, (_, i) => out[Math.floor(i * paso)]);
}
async function cortesDe(video) {
  const err = await new Promise(ok => execFile(FFMPEG, ['-hide_banner', '-i', video, '-vf', "scale=320:-2,select='gt(scene,0.32)',showinfo", '-an', '-f', 'null', '-'], { timeout: 900000, maxBuffer: 1 << 27, windowsHide: true }, (e, o, er) => ok(String(er))));
  const dur = Number((/Duration: (\d+):(\d+):([\d.]+)/.exec(err) || []).slice(1).reduce((s, x, i) => s + Number(x) * [3600, 60, 1][i], 0)) || 0;
  return { dura: dur, cortes: [...err.matchAll(/pts_time:([\d.]+)/g)].map(m => Number(m[1])) };
}

// ---------- juez: cara de referencia + un cuadro del medio de cada tramo
const PROMPT_JUEZ = `La PRIMERA imagen es la cara de referencia de {{NOMBRE}}. Las demás son cuadros numerados (en orden) de tomas de un video.
Para cada cuadro di si sirve como toma de paso de {{NOMBRE}}:
- "es": true solo si {{NOMBRE}} aparece y se le ve bien la cara (misma persona que la referencia; si dudas, false).
- "despejada": false si manos, lentes oscuros, pelo u objetos le tapan buena parte de la cara.
- "letras": texto PUESTO ENCIMA del video (subtítulos, títulos, stickers de texto, usuario, logo de otra cuenta). Los letreros del lugar y la ropa NO cuentan.
    "ninguna" = sin texto puesto encima;
    "borde" = el texto está solo en la franja de arriba o de abajo y su cara (y el centro del cuadro) quedan libres;
    "encima" = el texto tapa o toca su cara, cruza el centro, o es texto a pantalla completa.
- "limpia": true si NO hay marcos, pantalla dividida, collage ni pantalla de celular grabada.
- "nitida": true si no está borrosa, oscura ni pixelada.
- "sola": true solo si {{NOMBRE}} es la ÚNICA persona que se ve en el cuadro (otras caras de fondo, borrosas y chiquitas no cuentan). Si comparte el cuadro con otra persona visible, false.
- "vertical": si el cuadro es HORIZONTAL, true solo si un recorte vertical angosto (9:16, un tercio del ancho) alrededor de su cara la muestra bien
  (no queda cortada ni comparte el centro con otra persona). En cuadros verticales, siempre true.
Responde SOLO JSON: {"tomas":[{"n":1,"es":true,"despejada":true,"letras":"ninguna","limpia":true,"nitida":true,"sola":true,"vertical":true}]}`;
async function juzgar(nombre, refB64, cuadrosB64, { llamar }) {
  const partes = [{ text: 'Referencia:' }, { inlineData: { mimeType: 'image/jpeg', data: refB64 } }, ...cuadrosB64.flatMap((d, i) => [{ text: `Cuadro ${i + 1}:` }, { inlineData: { mimeType: 'image/jpeg', data: d } }])];
  const r = await llamar(PROMPT_JUEZ.replace(/\{\{NOMBRE\}\}/g, nombre), partes); const ts = (r && r.tomas) || [];
  return cuadrosB64.map((_, i) => { const t = ts.find(x => Number(x.n) === i + 1) || {}; return { es: t.es === true, despejada: t.despejada !== false, vertical: t.vertical !== false, letras: ['ninguna', 'borde', 'encima'].includes(t.letras) ? t.letras : 'encima', limpia: t.limpia === true, nitida: t.nitida !== false, sola: t.sola !== false }; });
}
// Juez LOCAL (pedido de ella 2026-12-27: lo hace la PC, sin Gemini): herramientas/juez_tomas.py compara cada cuadro con la cara de
// referencia (OpenCV YuNet + SFace) y lee las letras con el OCR de Windows. Mismo formato que juzgar(). ref y cuadros: rutas de JPG.
async function juzgarLocal(refRuta, cuadros, { correrPy = null } = {}) {
  if (!cuadros.length) return [];
  const pedido = path.join(require('os').tmpdir(), `juez-${process.pid}-${Date.now()}.json`); fs.writeFileSync(pedido, JSON.stringify({ ref: refRuta, cuadros }));
  try {
    const py = require('../herramientas/python').pyRostros(), script = path.join(__dirname, '..', 'herramientas', 'juez_tomas.py');
    const out = correrPy ? await correrPy(pedido) : await correr(py.cmd, [...py.pre, script, pedido], { timeout: 900000 });
    const ts = (JSON.parse(String(out).trim().split('\n').pop()).tomas) || [];
    return cuadros.map((_, i) => { const t = ts[i] || {}; return { es: t.es === true, sim: t.sim || 0, despejada: t.despejada !== false, vertical: t.vertical !== false, letras: ['ninguna', 'borde', 'encima'].includes(t.letras) ? t.letras : 'ninguna', limpia: t.limpia !== false, nitida: t.nitida !== false, sola: t.sola !== false }; });
  } finally { fs.rmSync(pedido, { force: true }); }
}
// Elegir videos SIN Gemini: los que nombran a la persona en el título o son de su cuenta, sin recopilaciones, reacciones ni canciones.
const MALOS = /\b(recopilaci[oó]n|compilado|reacci[oó]n|reacciona|reaccionando|lyrics?|letra|karaoke|cover|audio oficial|official audio|noticiero|resumen)\b/i;
function elegirLocal(nombre, cands, { max = 3, usados = [] } = {}) {
  const pal = norm(nombre).split(' ').filter(x => x.length > 2), libres = cands.filter((c, i) => !usados.includes(c.fuente + ':' + c.id) && cands.findIndex(x => x.id === c.id) === i);
  const nota = c => { const t = norm(c.titulo || ''), suyas = pal.filter(x => t.includes(x)).length; return (c.fuente === 'tiktok' ? 3 : 0) + (esSuyo(c.canal, nombre) ? 3 : 0) + (suyas === pal.length ? 3 : suyas ? 1 : 0) - (MALOS.test(c.titulo || '') ? 4 : 0); };
  return libres.map((c, i) => ({ c, n: nota(c), i })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, max).map(x => x.c);
}
// Los videos del canal son verticales: un horizontal se muestra recortado a 9:16 alrededor de su cara, así que ella tiene que caber ahí.
// Letras en el borde sí sirven: al editar, edl/letrasEnToma.js (OCR local) busca otro momento sin letras o un encuadre que las deja fuera.
// Letras encima de la cara o en el centro no tienen arreglo: se bota.
const sirve = j => j.es && j.sola !== false && j.despejada !== false && j.vertical !== false && (j.letras || 'ninguna') !== 'encima' && j.limpia && j.nitida;

// Cuánto hay que ampliar el video para llenar la tarjeta del motor (665x1183, 9:16) recortado "cover": misma cuenta que edl/calidadClip.js.
// Más de 1,6× se ve pastoso y calidadClip lo descarta: no vale la pena guardarlo ni subirlo.
const AMPLIACION_MAX = 1.6;
const ampliacion = (ancho, alto) => { const w = Math.min(ancho, alto * 9 / 16), h = w * 16 / 9; return +Math.max(1, 665 / w, 1183 / h).toFixed(2); };

// id estable de un link de video de Facebook (reel/ID, watch?v=ID, /videos/ID; si no, un resumen del link)
const idFb = u => { const m = /(?:\/reel\/|[?&]v=|\/videos\/(?:[^/?#]+\/)?|\/share\/[rv]\/|fb\.watch\/)([\w-]+)/.exec(String(u)); return m ? m[1] : require('crypto').createHash('md5').update(String(u)).digest('hex').slice(0, 12); };

module.exports = { AMPLIACION_MAX, ampliacion, secDe, F_REG, COOKIES_TT, leerReg, anotar, deReg, esSuyo, listar, deYouTube, deTikTok, elegirVideos, elegirLocal, tramos, cortesDe, juzgar, juzgarLocal, sirve, correr, norm, PROMPT_JUEZ, PROMPT_ELEGIR, idFb };
