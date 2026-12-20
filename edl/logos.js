// LOGOS de lo que se nombra seguido (Miss Grand, La Casa de los Famosos, Ecuavisa, marcas…): reemplazan a los dibujos viejos
// (casita, cartel). Cada guion suma sus menciones al registro; lo que sale en 2 videos o más dentro de 30 días busca su logo
// oficial y, desde ahí, el video lo muestra animado cuando la voz lo nombra.
// Registro: data-motor/logos/registro.json  { clave: { nombre, busqueda, alias:[], videos:{id:fecha}, archivo?, fuente?, intento? } }
// Logo: primero Wikidata (propiedad P154 «logo»), luego la imagen de la página de Wikipedia SOLO si el archivo se llama «logo».
'use strict';
const fs = require('fs'), path = require('path');

const RAIZ = path.join(__dirname, '..');
const DIR = process.env.LOGOS_DIR || path.join(RAIZ, 'data-motor', 'logos'), REG = path.join(DIR, 'registro.json');
const MIN_VIDEOS = 2, DIAS = 30, REINTENTO_DIAS = 14;
const UA = 'farandula-motor/1.0 (logos)';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const clave = s => norm(s);
function leer() { try { return JSON.parse(fs.readFileSync(REG, 'utf8')); } catch { return {}; } }
function guardar(r) { fs.mkdirSync(DIR, { recursive: true }); const tmp = REG + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(r, null, 1)); fs.renameSync(tmp, REG); }

const PROMPT = `Del texto de una noticia de farándula, lista las ENTIDADES con logo propio que se nombran: concursos y certámenes (Miss Grand, Miss Universo), programas y realities de TV, canales y cadenas, radios, periódicos y revistas, marcas, empresas, equipos, festivales y premios, partidos e instituciones.
NO incluyas personas, ciudades, países, redes sociales genéricas (Instagram, TikTok) ni cosas sin logo.
Para cada una da:
- "nombre": cómo se llama oficialmente (ej. "Miss Grand Ecuador")
- "busqueda": el nombre con el que más probablemente tiene artículo en Wikipedia con su logo (ej. para "Miss Grand Ecuador" → "Miss Grand International"; para "La Casa de los Famosos Colombia" → "La casa de los famosos Colombia")
- "alias": las formas EXACTAS como aparece escrita en el texto (copia literal, 1 a 4 formas)
Responde SOLO JSON: {"entidades":[{"nombre":"…","busqueda":"…","alias":["…"]}]}. Si no hay, {"entidades":[]}.`;

// Entidades de un texto (una llamada barata). llamar(prompt, texto) → JSON; por defecto Gemini.
async function entidades(texto, { llamar } = {}) {
  if (!llamar) { const g = require('../gemini'); llamar = (p, m) => g.llamarJSON(p, m, g.TAREAS.logos); }
  const r = await llamar(PROMPT, String(texto).slice(0, 6000));
  const t = norm(texto);
  return ((r && r.entidades) || []).filter(e => e && e.nombre && Array.isArray(e.alias)).map(e => ({ nombre: String(e.nombre).trim().slice(0, 80), busqueda: String(e.busqueda || e.nombre).trim().slice(0, 80), alias: e.alias.map(a => String(a).trim()).filter(a => a.length >= 3 && t.includes(norm(a))).slice(0, 4) })).filter(e => e.alias.length);
}

// Suma las menciones de un video al registro
function anotar(ents, video, { fecha = new Date().toISOString().slice(0, 10), r = leer() } = {}) {
  for (const e of ents) {
    const k = clave(e.nombre); if (!k) continue; const x = r[k] || (r[k] = { nombre: e.nombre, busqueda: e.busqueda, alias: [], videos: {} });
    x.alias = [...new Set([...x.alias, ...e.alias, e.nombre])].slice(0, 10); x.videos[video] = x.videos[video] || fecha; if (!x.busqueda) x.busqueda = e.busqueda;
  }
  return r;
}
const recientes = (x, hoy = Date.now()) => Object.values(x.videos || {}).filter(f => hoy - Date.parse(f) <= DIAS * 864e5).length;
const tieneLogo = x => Boolean(x.archivo && fs.existsSync(path.join(DIR, x.archivo)));
const toca = (x, hoy = Date.now()) => !tieneLogo(x) && !x.descartado && recientes(x, hoy) >= MIN_VIDEOS && (!x.intento || hoy - Date.parse(x.intento) > REINTENTO_DIAS * 864e5);

// Wikimedia frena a quien pregunta rápido: una consulta por segundo y reintento con espera si contesta «too many requests»
let ultima = 0; const dormir = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, intentos = 3) {
  for (let i = 0; i < intentos; i++) {
    const falta = ultima + 1100 - Date.now(); if (falta > 0) await dormir(falta); ultima = Date.now();
    const r = await fetch(url, { headers: { 'user-agent': UA, 'api-user-agent': UA }, signal: AbortSignal.timeout(15000) });
    const txt = await r.text(); if (r.status === 429 || /too many requests/i.test(txt.slice(0, 200))) { await dormir(5000 * (i + 1)); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status); return JSON.parse(txt);
  }
  throw new Error('Wikimedia pidió esperar');
}
const parecido = (a, b) => { const x = norm(a), y = norm(b); return x === y || x.includes(y) || y.includes(x); };
// URL del logo: Wikidata P154 → Wikipedia (en/es) imagen de la página llamada «…logo…»
async function urlDeLogo(busqueda) {
  for (const lang of ['es', 'en']) {
    const s = await getJSON(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(busqueda)}&language=${lang}&uselang=${lang}&format=json&limit=3`).catch(() => null);
    for (const it of (s && s.search) || []) {
      if (!parecido(it.label, busqueda)) continue;
      const c = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${it.id}&property=P154&format=json`).catch(() => null);
      const f = c && c.claims && c.claims.P154 && c.claims.P154[0] && c.claims.P154[0].mainsnak.datavalue && c.claims.P154[0].mainsnak.datavalue.value;
      if (f) return { url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f)}?width=800`, fuente: `wikidata ${it.id} (${f})` };
    }
  }
  for (const lang of ['en', 'es']) {
    const q = await getJSON(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(busqueda)}&srlimit=2&format=json`).catch(() => null);
    for (const h of (q && q.query && q.query.search) || []) {
      if (!parecido(h.title, busqueda)) continue;
      const p = await getJSON(`https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(h.title)}&prop=pageimages|images&piprop=name&pilicense=any&imlimit=40&format=json&redirects=1`).catch(() => null);
      const pg = p && p.query && Object.values(p.query.pages)[0]; if (!pg) continue;
      // la imagen principal si se llama «logo»; si no, la primera imagen de la página con «logo» en el nombre (no los íconos de Wikipedia)
      const esLogo = n => /logo|isotipo|emblem/i.test(n) && !/commons-logo|wikidata|wiki(pedia|quote|news|source)|disambig|question_book|edit-clear|padlock/i.test(n);
      const archivo = pg.pageimage && esLogo(pg.pageimage) ? 'File:' + pg.pageimage : ((pg.images || []).map(i => i.title).find(esLogo) || null);
      if (!archivo) continue;
      const ii = await getJSON(`https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(archivo)}&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json`).catch(() => null);
      const inf = ii && ii.query && Object.values(ii.query.pages)[0].imageinfo; if (!inf || !inf[0]) continue;
      return { url: inf[0].thumburl || inf[0].url, fuente: `wikipedia ${lang}: ${h.title} (${archivo})` };
    }
  }
  return null;
}
// Cualquier imagen (png, jpg, webp, svg) → PNG de 800 px de ancho como máximo
async function aPng(buf) {
  const { loadImage, createCanvas } = require('@napi-rs/canvas'), img = await loadImage(buf), k = Math.min(1, 800 / img.width);
  const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toBuffer('image/png');
}
// Baja el logo a PNG
async function bajarLogo(k, x, { log = () => {} } = {}) {
  const u = await urlDeLogo(x.busqueda || x.nombre); x.intento = new Date().toISOString();
  if (!u) { const a = await logoDeInstagram(k, x, { log }).catch(() => null); if (!a) x.sinLogo = true; return a; }
  const r = await fetch(u.url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status);
  const tipo = r.headers.get('content-type') || ''; if (!/image\//.test(tipo)) throw new Error('no es una imagen: ' + tipo);
  const buf = await aPng(Buffer.from(await r.arrayBuffer()));
  fs.mkdirSync(DIR, { recursive: true }); const archivo = k.replace(/ /g, '-').slice(0, 60) + '.png'; fs.writeFileSync(path.join(DIR, archivo), buf);
  Object.assign(x, { archivo, fuente: u.fuente, sinLogo: false }); return archivo;
}
// Segunda fuente: la foto de perfil de su Instagram oficial. Casi nunca es un logo limpio (afiches, elenco…): Gemini ubica el logo
// dentro de la foto y se recorta; si no hay un logo claro y grande, no se usa.
const PROMPT_LOGO_IG = n => `Esta es la foto de perfil de la cuenta oficial de «${n}». ¿Se ve el LOGO de «${n}» (su nombre en letras de marca o su símbolo)?
Responde SOLO JSON: {"hay":true|false,"caja":[x0,y0,x1,y1]} con la caja que encierra SOLO el logo, en escala 0-1000 sobre el ancho y alto de la imagen. Si no hay logo claro, {"hay":false}.`;
async function cuentaInstagram(nombre) {
  const g = require('../gemini'), FI = require('./fotoInstagram');
  const { texto, grounding } = await g.callGemini('Busca en la web la cuenta OFICIAL de Instagram de este programa, marca, concurso o empresa (la verificada o la que usa la producción). Responde en una línea: el enlace instagram.com/<usuario>. Si no la encuentras con seguridad, responde NINGUNA.', `Nombre: "${nombre}"`, g.TAREAS.contexto, {}, [{ google_search: {} }]);
  if (!(grounding && (grounding.groundingChunks || []).length) || /NINGUNA/i.test(texto)) return null;
  return FI.usuarioEnTexto(texto);
}
async function logoDeInstagram(k, x, { log = () => {} } = {}) {
  const FI = require('./fotoInstagram'), py = FI.python(); if (!py) return null;
  const usuario = x.instagram || await cuentaInstagram(x.nombre); if (!usuario) return null;
  const tmp = path.join(DIR, 'tmp-' + process.pid + '.jpg'); fs.mkdirSync(DIR, { recursive: true });
  let j; try { j = JSON.parse(require('child_process').execFileSync(py, [path.join(RAIZ, 'scripts', 'ig-avatar.py'), usuario, tmp], { encoding: 'utf8', timeout: 240000 }).trim().split('\n').pop()); } catch (e) { return null; }
  if (!j.ok || !fs.existsSync(tmp)) return null;
  if (!FI.coincide(x.nombre, { usuario, nombrePerfil: j.nombre || '' })) { log(`  @${usuario} no parece de «${x.nombre}» (${j.nombre || 'sin nombre'})`); fs.rmSync(tmp, { force: true }); return null; }
  try {
    const g = require('../gemini'), r = await g.llamarJSON(PROMPT_LOGO_IG(x.nombre), [{ inlineData: { mimeType: 'image/jpeg', data: fs.readFileSync(tmp).toString('base64') } }, { text: '¿Dónde está el logo?' }], g.TAREAS.etiquetaClip);
    if (!r || !r.hay || !Array.isArray(r.caja) || r.caja.length !== 4) return null;
    const { loadImage, createCanvas } = require('@napi-rs/canvas'), img = await loadImage(fs.readFileSync(tmp));
    const esc = r.caja.some(v => v > 1.5) ? 1000 : 1, [x0, y0, x1, y1] = r.caja.map(v => Math.max(0, Math.min(1, v / esc)));
    const m = 0.03, a = Math.max(0, x0 - m) * img.width, b = Math.max(0, y0 - m) * img.height, w = (Math.min(1, x1 + m) - Math.max(0, x0 - m)) * img.width, h = (Math.min(1, y1 + m) - Math.max(0, y0 - m)) * img.height;
    if (w < 180 || h < 60) { log(`  el logo de «${x.nombre}» en su Instagram es muy chico (${Math.round(w)}x${Math.round(h)})`); return null; }
    const c = createCanvas(Math.round(w), Math.round(h)); c.getContext('2d').drawImage(img, a, b, w, h, 0, 0, c.width, c.height);
    const archivo = k.replace(/ /g, '-').slice(0, 60) + '.png'; fs.writeFileSync(path.join(DIR, archivo), await aPng(c.toBuffer('image/png')));
    Object.assign(x, { archivo, fuente: 'instagram @' + usuario + ' (recortado de su foto de perfil)', instagram: usuario, sinLogo: false }); return archivo;
  } finally { fs.rmSync(tmp, { force: true }); }
}
// Logos que ella pone a mano: data-motor/logos/a-mano/<Nombre tal cual se dice>.png (mandan sobre todo lo demás)
function aMano(r = leer()) {
  const d = path.join(DIR, 'a-mano'); let fs_ = []; try { fs_ = fs.readdirSync(d).filter(f => /\.(png|jpe?g|webp)$/i.test(f)); } catch { return r; }
  for (const f of fs_) {
    const nombre = f.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' ').trim(), k = clave(nombre); if (!k) continue;
    const x = r[k] || (r[k] = { nombre, busqueda: nombre, alias: [nombre], videos: {} }); x.archivo = path.join('a-mano', f); x.fuente = 'a mano'; x.aMano = true; if (!x.alias.includes(nombre)) x.alias.push(nombre);
  }
  return r;
}
// Cuenta las menciones de este video y baja los logos que ya tocan. Devuelve el registro.
async function aprender(texto, video, { llamar, log = console.log } = {}) {
  const ents = await entidades(texto, { llamar }); const r = aMano(anotar(ents, video));
  for (const [k, x] of Object.entries(r)) if (toca(x)) {
    try { const a = await bajarLogo(k, x, { log }); log(a ? `  logo de «${x.nombre}»: ${x.fuente}` : `  «${x.nombre}» sale seguido pero no encontré su logo oficial`); } catch (e) { log(`  logo de «${x.nombre}»: ${String(e.message).slice(0, 80)}`); }
  }
  guardar(r); return r;
}
// Qué logos van en el video: primera mención de cada entidad con logo, como mucho `max`, separados por `sep` frases.
function logosDelGuion(beats, { r = aMano(leer()), max = 2, sep = 3, saltar = new Set() } = {}) {
  const usados = [], vistos = new Set();
  beats.forEach((b, i) => {
    if (usados.length >= max || saltar.has(i) || usados.some(u => Math.abs(u.beat - i) < sep)) return;
    const f = ' ' + norm(b.frase) + ' ';
    for (const [k, x] of Object.entries(r)) {
      if (vistos.has(k) || !tieneLogo(x)) continue;
      const a = (x.alias || []).filter(Boolean).sort((p, q) => q.length - p.length).find(al => f.includes(' ' + norm(al) + ' '));
      if (!a) continue;
      vistos.add(k); usados.push({ beat: i, nombre: x.nombre, archivo: path.join(DIR, x.archivo), ancla: norm(a).split(' ')[0] }); break;
    }
  });
  return usados;
}

module.exports = { aMano, logoDeInstagram, entidades, anotar, aprender, logosDelGuion, urlDeLogo, bajarLogo, toca, recientes, leer, guardar, norm, DIR, MIN_VIDEOS };
