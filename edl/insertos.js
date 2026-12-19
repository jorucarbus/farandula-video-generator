// TUS LINKS: en la pausa del guion pegas un link (TikTok, Instagram, YouTube…), eliges QUÉ PARTE de ese video va (desde),
// CUÁNTO DURA (dura, máx. 3 s: regla de clip ajeno), DÓNDE entra en la voz (palabra) y QUÉ POSICIÓN ocupa en pantalla (pos).
// Se guarda en guion.json → insertos: [{ id, url, palabra, cerca, desde, dura, pos }]. El video se baja una sola vez por link
// (noticias/<video>/insertos/src-<hash>.mp4), ya al pegarlo, para verlo en la pantalla; al armar el video entra encima de lo demás
// justo en el segundo de esa palabra.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const POS = ['tarjeta', 'completa', 'arriba-izq', 'arriba-der'];
const DURA_MAX = 3, DURA_MIN = 0.5, DURA_DEF = 2.5;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const palabras = t => (norm(t).match(/[\p{L}\p{N}]+/gu) || []);
const hash = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 10);
const idDe = url => 'link-' + hash(url);
const archivoDe = url => 'src-' + hash(String(url).trim()) + '.mp4';
const esLink = u => /^https?:\/\/[^\s]+$/i.test(String(u || '').trim());
const num = (v, a, b, d) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

// Limpia lo que llega de la pantalla. palabra = índice en las palabras del guion (sin marcas); cerca = esa palabra y las 3 siguientes.
function limpiar(lista, script = '') {
  const w = palabras(script);
  return (Array.isArray(lista) ? lista : []).slice(0, 12).filter(x => x && esLink(x.url)).map((x, i) => {
    const url = String(x.url).trim(), palabra = Math.max(0, Math.min(Math.max(0, w.length - 1), Math.round(Number(x.palabra) || 0)));
    return {
      id: /^link-[0-9a-f]{10}$/.test(x.id || '') ? x.id : idDe(url + '#' + i + '#' + Date.now()), url, palabra,
      cerca: x.cerca ? String(x.cerca).slice(0, 80) : w.slice(palabra, palabra + 4).join(' '),
      desde: Math.round(num(x.desde, 0, 3600, 0) * 10) / 10, dura: Math.round(num(x.dura, DURA_MIN, DURA_MAX, DURA_DEF) * 10) / 10,
      pos: POS.includes(x.pos) ? x.pos : 'tarjeta',
    };
  });
}

// Índice de la palabra (en `lista`, de textos) donde cae el link: por las palabras de alrededor (sobrevive a ediciones), la
// aparición más cercana a donde lo pusiste; si no aparecen, por la posición.
function indicePara(lista, x) {
  const todas = lista.map(t => palabras(t).join('')), c = palabras(x.cerca), cerca = [];
  for (let n = c.length; n >= 2 && !cerca.length; n--) { const sec = c.slice(0, n); for (let i = 0; i + n <= todas.length; i++) if (sec.every((p, k) => todas[i + k] === p)) cerca.push(i); }
  const quiero = Math.min(Math.max(0, todas.length - 1), x.palabra || 0);
  return cerca.length ? cerca.reduce((a, b) => (Math.abs(b - quiero) < Math.abs(a - quiero) ? b : a)) : quiero;
}
// Frase (índice de beat) donde cae el link
function frasePara(beats, x) {
  const porFrase = beats.map(b => palabras(b.frase)), pos = indicePara(porFrase.flat(), x);
  let acum = 0; for (let i = 0; i < porFrase.length; i++) { acum += porFrase[i].length; if (pos < acum) return i; }
  return beats.length - 1;
}
// Segundo exacto del video donde entra: el comienzo de esa palabra en la voz final (pals = [{ palabra, t0 }])
function tiempoPara(pals, x) {
  if (!pals.length) return 0; const k = indicePara(pals.map(p => p.palabra), x), p = pals[Math.min(k, pals.length - 1)];
  return Math.max(0, Number(p.t0) || 0);
}

// Baja el video de un link (una vez; las llamadas a la vez esperan la misma bajada). Si no es H.264 se convierte, para que se
// vea en la pantalla del gestor. Devuelve { ruta, archivo, duracion }.
const enCurso = new Map();
function bajarUno(dirNoticia, url, { log = () => {}, bajar = null, duracionDe = null, convertir = null } = {}) {
  const archivo = archivoDe(url), dir = path.join(dirNoticia, 'insertos'), f = path.join(dir, archivo);
  duracionDe = duracionDe || (r => require('../video').obtenerDuracion(r));
  if (fs.existsSync(f)) return Promise.resolve(duracionDe(f)).then(duracion => ({ ruta: f, archivo, duracion }));
  if (enCurso.has(f)) return enCurso.get(f);
  bajar = bajar || (u => require('../fuentes').descargarVideo(u)); convertir = convertir || aH264;
  const p = (async () => {
    fs.mkdirSync(dir, { recursive: true }); log(`  tu link: bajando ${url}`);
    const tmp = await bajar(String(url).trim());
    try { await convertir(tmp, f + '.tmp.mp4'); fs.renameSync(f + '.tmp.mp4', f); } finally { try { fs.unlinkSync(tmp); } catch { /* temporal */ } }
    return { ruta: f, archivo, duracion: await duracionDe(f) };
  })().finally(() => enCurso.delete(f));
  enCurso.set(f, p); return p;
}
function aH264(origen, destino) {
  const { execFile } = require('child_process'), FF = process.env.FFMPEG_BIN || require('ffmpeg-static');
  const probe = () => new Promise(res => execFile(FF, ['-hide_banner', '-i', origen], (e, so, se) => res(String(se || ''))));
  return probe().then(info => new Promise((res, rej) => {
    const ya = /Video: h264/i.test(info) && /\.mp4$/i.test(origen);
    const args = ya ? ['-y', '-loglevel', 'error', '-i', origen, '-c', 'copy', '-movflags', '+faststart', destino]
      : ['-y', '-loglevel', 'error', '-i', origen, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', destino];
    execFile(FF, args, { timeout: 300000 }, e => (e ? rej(e) : res()));
  }));
}

// Al armar el video: baja lo que falte y devuelve [{ id, ruta, url, desde, dura, pos, duracion, x }]. Un link que falla se avisa y se salta.
async function preparar(g, dirNoticia, { log = console.log, bajar = null, duracionDe = null, convertir = null } = {}) {
  const lista = Array.isArray(g.insertos) ? g.insertos : []; if (!lista.length) return [];
  const out = [];
  for (const x of lista) {
    try {
      const b = await bajarUno(dirNoticia, x.url, { log, bajar, duracionDe, convertir }), duracion = Number(b.duracion) || 0;
      const desde = Math.max(0, Math.min(Number(x.desde) || 0, Math.max(0, duracion - DURA_MIN)));
      const dura = Math.min(num(x.dura, DURA_MIN, DURA_MAX, DURA_DEF), duracion ? Math.max(DURA_MIN, duracion - desde) : DURA_MAX);
      out.push({ id: x.id, ruta: b.ruta, url: x.url, desde, dura, pos: POS.includes(x.pos) ? x.pos : 'tarjeta', duracion, x });
    } catch (e) { log(`  tu link no se pudo bajar (${x.url}): ${String(e.message).slice(0, 140)} — el video sigue sin él`); }
  }
  return out;
}

module.exports = { limpiar, frasePara, tiempoPara, indicePara, preparar, bajarUno, archivoDe, idDe, palabras, aH264, POS, DURA_MAX, DURA_MIN, DURA_DEF };
