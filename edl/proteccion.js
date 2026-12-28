// Protección del pecho por carpeta (todo local y gratis: herramientas/escote.py). Se activa en el gestor, pestaña de clips, dentro de la carpeta.
//   nivel 'escote'  → solo si la ropa lo deja ver        nivel 'siempre' → siempre que el pecho entre en cuadro, con cualquier ropa
//   modo  'sticker' → figura opaca que sigue al cuerpo   modo  'blur'    → difuminado (las noticias graves usan siempre difuminado)
// Por toma: 1) elegir otra que no muestre  2) encuadre cerrado a cara y hombros  3) cubrir  4) descartar. Si algo falla, la toma se descarta: nunca sale sin proteger.
// Stickers propios: PNG con fondo transparente en data-motor/stickers (uno por persona en todo el video; "<carpeta>.png" es fijo para ella).
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
const F = path.join(DM, 'biblioteca', 'proteccion.json'), CACHE = path.join(DM, 'protegidas'), STICKERS = path.join(DM, 'stickers'), GATITO = path.join(__dirname, '..', 'assets', 'stickers', 'gatito.png');
const NIVELES = ['escote', 'siempre'], MODOS = ['sticker', 'blur'], CAMBIOS = ['normal', 'sticker', 'blur', 'descartar'], LARGO = 3.1, VERSION = 6, DIAS = 15;
const GRAVE = /\b(muri[oó]|muert|fallec|tragedia|tr[aá]gic|asesin|homicid|feminicid|violen|violaci|abus[oa]|agredi|golpiza|accident|hospital|enferm|c[aá]ncer|cirug|quir[oó]fano|infarto|funeral|luto|suicid|secuestr)/i;
const REVELADORA = /(bikini|traje de ba[nñ]o|lencer|ropa interior|escot|desnud|topless|tanga|cors[eé]|top\b|halter|palabra de honor|strapless|hombros descubiertos|transparen|encaje|cierre frontal|cruzado)/i;

const SIN_EDAD = 'falta confirmar en el gestor que es mayor de edad';
const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const config = () => leer(F, {}), de = c => { const x = config()[c]; return x && NIVELES.includes(x.nivel) ? { modo: 'sticker', tomas: {}, ...x, adulta: x.adulta === true } : null; }; // adulta: confirmado en el gestor; sin confirmar no se usa ninguna toma
const carpetaOk = c => typeof c === 'string' && /^[\p{L}\p{N}_ .-]+$/u.test(c) && !c.startsWith('__');
function escribir(c) { fs.mkdirSync(path.dirname(F), { recursive: true }); fs.writeFileSync(F + '.tmp', JSON.stringify(c, null, 1)); fs.renameSync(F + '.tmp', F); }
// nivel null la apaga (se conservan los cambios hechos a mano por toma)
function guardar(carpeta, { nivel, modo, adulta }) {
  if (!carpetaOk(carpeta)) throw new Error('carpeta inválida');
  if (nivel && !NIVELES.includes(nivel)) throw new Error('nivel inválido'); if (modo && !MODOS.includes(modo)) throw new Error('modo inválido');
  const c = config(); c[carpeta] = { ...c[carpeta], nivel: nivel || null, modo: modo || (c[carpeta] || {}).modo || 'sticker', ...(typeof adulta === 'boolean' ? { adulta } : {}) }; escribir(c); return c[carpeta];
}
// decisión a mano sobre un clip: normal (se muestra tal cual), sticker, blur, descartar; null = automático
function cambiarToma(carpeta, id, cambio) {
  if (!carpetaOk(carpeta) || !/^[\w-]+$/.test(id || '')) throw new Error('toma inválida'); if (cambio && !CAMBIOS.includes(cambio)) throw new Error('cambio inválido');
  const c = config(); if (!c[carpeta]) throw new Error('esa carpeta no tiene protección'); const t = { ...c[carpeta].tomas }; if (cambio) t[id] = cambio; else delete t[id]; c[carpeta].tomas = t; escribir(c); return t;
}

function stickerDe(carpeta) {
  let l = []; try { l = fs.readdirSync(STICKERS).filter(f => /\.png$/i.test(f)).sort(); } catch { /* sin carpeta */ }
  const propio = l.find(f => f.toLowerCase() === `${carpeta}.png`.toLowerCase()), libres = l.filter(f => !fs.existsSync(path.join(DM, 'biblioteca', f.replace(/\.png$/i, '') + '.clips.json')));
  const f = propio || (libres.length && libres[[...carpeta].reduce((s, x) => (s * 31 + x.charCodeAt(0)) >>> 0, 7) % libres.length]); return f ? path.join(STICKERS, f) : GATITO;
}

const hash = x => crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12);
const ffmpeg = a => spawnSync(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-v', 'error', ...a], { windowsHide: true, timeout: 120000 }).status === 0;
function correr(args, env = {}) {
  const { cmd, pre } = require('../herramientas/python').pyRostros(), r = spawnSync(cmd, [...pre, path.join(__dirname, '..', 'herramientas', 'escote.py'), ...args], { encoding: 'utf8', windowsHide: true, timeout: 900000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...env } });
  try { return JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { return { estado: 'descartada', motivo: 'no se pudo analizar', fallo: String(r.stderr || r.error || '').slice(-200) }; }
}

// → { estado: normal|cerca|sticker|blur|descartada, motivo, ruta (trozo ya protegido, desde su segundo 0), jpg, cara }. centro: dónde está la cara a lo ancho (0-1), para recortar los horizontales.
function protegerToma({ carpeta, id, ruta, ss, centro = 0.5, nivel, modo, cambio = null, cubrir = false, clave = null, ejecutar = correr, cortar = ffmpeg }) {
  if (cambio === 'normal') return { estado: 'normal', motivo: 'a mano: se muestra tal cual' };
  if (cambio === 'descartar') return { estado: 'descartada', motivo: 'a mano: no usar' };
  const m = cambio || modo, st = m === 'blur' ? 'blur' : stickerDe(carpeta), k = path.join(CACHE, carpeta, `${id}-${hash([VERSION, +ss.toFixed(2), +centro.toFixed(2), nivel, cambio, st, st === 'blur' ? 0 : fs.statSync(st).size, ...(cubrir ? ['cubrir'] : []), ...(clave ? [clave] : [])])}`), previa = leer(k + '.json', null);
  if (previa && (['normal', 'descartada'].includes(previa.estado) || fs.existsSync(k + '.mp4'))) { try { const t = new Date(); for (const e of ['.json', '.mp4', '.jpg']) if (fs.existsSync(k + e)) fs.utimesSync(k + e, t, t); } catch { /* opcional */ } return { ...previa, ruta: k + '.mp4', jpg: k + '.jpg' }; }
  fs.mkdirSync(path.dirname(k), { recursive: true }); const crudo = k + '.crudo.mp4', listo = k + '.tmp.mp4';
  try {
    if (!cortar(['-ss', String(ss), '-t', String(LARGO), '-i', ruta, '-an', '-vf', `crop=w='min(iw,ih*9/16)':h='min(ih,iw*16/9)':x='max(0,min(iw-ow,iw*${centro.toFixed(3)}-ow/2))':y='(ih-oh)/2',scale='trunc(min(1080,iw)/2)*2':-2,fps=30`, '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', crudo])) return { estado: 'descartada', motivo: 'no se pudo leer el trozo' };
    const r = ejecutar([crudo, 'auto', listo, st, cambio ? 'siempre' : nivel, ...(cambio || cubrir ? ['cubrir'] : [])]);
    if (!['normal', 'cerca', 'sticker', 'blur', 'descartada'].includes(r.estado)) return { estado: 'descartada', motivo: 'no se pudo analizar' };
    if (['cerca', 'sticker', 'blur'].includes(r.estado)) { if (!fs.existsSync(listo)) return { estado: 'descartada', motivo: 'no se pudo cubrir' }; fs.renameSync(listo, k + '.mp4'); }
    cortar(['-ss', '1', '-i', fs.existsSync(k + '.mp4') ? k + '.mp4' : crudo, '-frames:v', '1', '-vf', 'scale=180:-2', k + '.jpg']);
    if (!r.fallo && !r.sinVision) fs.writeFileSync(k + '.json', JSON.stringify({ ...r, id, ss: +ss.toFixed(2), fecha: new Date().toISOString() })); // un fallo pasajero no se guarda
    return { ...r, ruta: k + '.mp4', jpg: k + '.jpg' };
  } finally { for (const f of [crudo, listo]) try { fs.unlinkSync(f); } catch { /* no estaba */ } }
}

// Un video: misma configuración para todas sus tomas. Devuelve null si ninguna carpeta está protegida (nada cambia).
// activas: carpetas del video. Las tomas «del episodio» se protegen con el nivel más estricto de esas personas (no se reconoce a nadie por su cara).
function crearSesion({ activas = [], texto = '', log = () => {}, proteger = protegerToma, deCarpeta = de } = {}) {
  const prot = new Map(activas.map(c => [c, deCarpeta(c)]).filter(([, x]) => x)); if (!prot.size) return null;
  const grave = GRAVE.test(texto), estricta = [...prot].sort((a, b) => (b[1].adulta === false) - (a[1].adulta === false) || (b[1].nivel === 'siempre') - (a[1].nivel === 'siempre'))[0], hechas = []; let seguidas = 0, saltadas = 0, tapadas = 0, vistas = 0, rechazos = 0; const yaTapadas = new Set(); // rechazos: tope total; si casi todo el material pide gato, se acepta (antes re-analizaba las mismas tomas, 35 s cada una)
  log(`PROTECCIÓN: ${[...prot].map(([c, x]) => `${c} (${x.nivel === 'siempre' ? 'siempre que se vea el pecho' : 'solo si hay escote'}, ${grave ? 'difuminado: noticia grave' : x.modo})`).join(', ')}`);
  const para = c => (prot.has(c) ? [c, prot.get(c)] : /^_episodio-/.test(c || '') ? estricta : null);
  return {
    hechas, protegida: c => Boolean(para(c)),
    // → undefined: esta toma no se protege; null: descartada; { estado, ruta?, cara? }
    toma({ carpeta, id, ruta, ss, centro, tarjeta = false, clave = null }) { // tarjeta: un mapa o dato tapa la parte baja; el encuadre cerrado dejaría la boca debajo
      const p = para(carpeta); if (!p) { seguidas = 0; return undefined; }
      const cambio = (p[1].tomas || {})[id] || null; if (p[1].adulta === false) { hechas.push({ carpeta, id, ss: +ss.toFixed(2), estado: 'descartada', motivo: SIN_EDAD, jpg: null }); log(`  toma ${id}: descartada (${SIN_EDAD})`); return null; }
      const pide = { ...(clave ? { clave } : {}), carpeta: p[0], id, ruta, ss, centro, nivel: p[1].nivel === 'escote' && tuvoEscote(p[0], id) ? 'siempre' : p[1].nivel, modo: grave ? 'blur' : p[1].modo, cambio: grave && cambio === 'sticker' ? 'blur' : cambio }; const tope = () => tapadas + 1 > Math.ceil((vistas + 1) / 3) && saltadas < 6 && rechazos < 10;
      if (!cambio && yaTapadas.has(id) && tope()) { saltadas++; rechazos++; log(`  toma ${id}: ya salió cubierta, se busca una limpia (sin volver a analizarla)`); return { estado: 'otra' }; }
      let r = proteger(pide);
      if (tarjeta && r.estado === 'cerca') { const x = proteger({ ...pide, cubrir: true }); if (['sticker', 'blur'].includes(x.estado)) r = x; }
      const tapada = ['sticker', 'blur'].includes(r.estado); if (tapada) yaTapadas.add(id);
      if (tapada && p[1].nivel === 'escote' && !cambio && seguidas >= 3 && saltadas < 4 && rechazos < 10) { saltadas++; rechazos++; log(`  toma ${id}: ya van 3 cubiertas seguidas, se busca otra`); return { estado: 'otra' }; }
      // tope (pedido de ella, 2026-12-27: el video parecía del gatito): a lo más 1 de cada 3 tomas cubierta; si hay otra toma limpia, va esa
      if (tapada && !cambio && tope()) { saltadas++; rechazos++; log(`  toma ${id}: ya hay ${tapadas} cubiertas de ${vistas}, se busca una limpia`); return { estado: 'otra' }; }
      if (r.estado !== 'descartada') { vistas++; if (tapada) tapadas++; }
      saltadas = 0; if (r.estado !== 'descartada') seguidas = tapada ? seguidas + 1 : 0;
      hechas.push({ carpeta, id, ss: +ss.toFixed(2), estado: r.estado, motivo: r.motivo, jpg: r.jpg && fs.existsSync(r.jpg) ? path.relative(CACHE, r.jpg).replace(/\\/g, '/') : null }); log(`  toma ${id}: ${r.estado} (${r.motivo})`);
      return r.estado === 'descartada' ? null : r;
    },
    // primero las tomas que ya se sabe que salen limpias o cuya ropa no muestra
    ordenar(carpeta, ids, etiquetas = {}) {
      const p = para(carpeta); if (!p) return ids; const visto = resumen(p[0]), peso = id => { const c = (p[1].tomas || {})[id], v = visto[id]; if (c) return c === 'descartar' ? 9 : 1; if (v) return { normal: 0, cerca: 1, sticker: 6, blur: 6, descartada: 8 }[v.estado]; const t = etiquetas[id] || {}; return (t.personas > 1 ? 6 : 2) + (REVELADORA.test([t.descripcion, ...[].concat(t.vestuario || [])].join(' ')) ? 3 : 0); /* ropa reveladora: al final de la fila */ };
      return ids.map((id, i) => ({ id, i, p: peso(id) })).filter(x => x.p < 9).sort((a, b) => a.p - b.p || a.i - b.i).map(x => x.id);
    },
    // foto de portada → { buffer, foco, radio } ya protegida, o null
    foto(carpeta, f, quien = fotoProtegida) { const p = para(carpeta); if (p && p[1].adulta === false) return null; return p ? quien(f, { carpeta: p[0], nivel: p[1].nivel, modo: grave ? 'blur' : p[1].modo }) : f; },
  };
}

function fotoProtegida(f, { carpeta, nivel, modo, ejecutar = correr }) {
  const b = path.join(CACHE, `portada-${process.pid}-${Date.now()}`), foto = b + '.png', v = b + '.mp4', png = b + '-l.png'; fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(foto, f.buffer);
  try {
    const r = ejecutar([foto, 'auto', v, modo === 'blur' ? 'blur' : stickerDe(carpeta), nivel], { ESCOTE_ANCHO_MIN: '560' }); if (r.estado === 'normal') return f;
    if (!['cerca', 'sticker', 'blur'].includes(r.estado) || !ffmpeg(['-i', v, '-frames:v', '1', png])) return null;
    return { ...f, buffer: fs.readFileSync(png), ...(r.estado === 'cerca' && r.donde ? { foco: { x: r.donde[0], y: r.donde[1] }, radio: r.donde[2] } : {}), proteccion: r.estado };
  } finally { for (const x of [foto, v, png]) try { fs.unlinkSync(x); } catch { /* no estaba */ } }
}

// si en un tramo de este clip ya se vio escote, la ropa es la misma en los demás: se protege siempre
function tuvoEscote(carpeta, id) {
  try { return fs.readdirSync(path.join(CACHE, carpeta)).some(f => f.startsWith(id + '-') && f.endsWith('.json') && ['cerca', 'sticker', 'blur'].includes((leer(path.join(CACHE, carpeta, f), {}) || {}).estado)); } catch { return false; }
}

// lo último que se hizo con cada clip de una carpeta → { id: { estado, motivo, ss, jpg, fecha } }
function resumen(carpeta) {
  const o = {}; if (!carpetaOk(carpeta)) return o; let l = []; try { l = fs.readdirSync(path.join(CACHE, carpeta)).filter(f => f.endsWith('.json')); } catch { return o; }
  for (const f of l) { const j = leer(path.join(CACHE, carpeta, f), null); if (j && j.id && (!o[j.id] || o[j.id].fecha < j.fecha)) o[j.id] = { estado: j.estado, motivo: j.motivo, ss: j.ss, fecha: j.fecha, jpg: `${carpeta}/${f.replace(/json$/, 'jpg')}` }; }
  return o;
}
// los trozos que no se usan en 15 días se borran (se rehacen si hacen falta)
function limpiar(ahora = Date.now()) {
  let n = 0; try { for (const c of fs.readdirSync(CACHE, { withFileTypes: true })) if (c.isDirectory()) for (const f of fs.readdirSync(path.join(CACHE, c.name))) { const r = path.join(CACHE, c.name, f); if (/\.mp4$/.test(f) && ahora - fs.statSync(r).mtimeMs > DIAS * 86400e3) { fs.unlinkSync(r); n++; } } } catch { /* sin caché */ } return n;
}

module.exports = { config, de, guardar, cambiarToma, protegerToma, crearSesion, fotoProtegida, resumen, limpiar, stickerDe, GRAVE, REVELADORA, CACHE, STICKERS };
