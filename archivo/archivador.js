// Archivo en Telegram (disco de farándula, disco-farandula/server.py en 127.0.0.1:8095).
// Qué se archiva: (1) renders ya publicados (estado-publicacion.json publicado=true) → carpeta del canal de su ficha;
// (2) grabaciones de en vivos ya usadas (usado.json en su carpeta) → canal principal de su país.
// Orden estricto: subir → el disco verifica cada pieza en el canal → recién ahí se borra la copia local y se manda la
// de Drive a la papelera. Si algo falla, no se borra nada. Registro en data-motor/archivo.json.
const fs = require('fs');
const path = require('path');

const DISCO_URL = process.env.DISCO_FARANDULA_URL || 'http://127.0.0.1:8095';
const CARPETAS = { chismexpicante: 'Chismex Picante', supelupe: 'Supe Lupe', embajadoresdelchisme: 'Embajadores del Chisme', lanaple: 'La Naple' };
const POR_PAIS = { ecuador: 'embajadoresdelchisme', mexico: 'chismexpicante' };
const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function registro(DM) { return leerJ(path.join(DM, 'archivo.json')) || {}; }
function guardarRegistro(DM, r) { const f = path.join(DM, 'archivo.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(r, null, 1)); fs.renameSync(f + '.tmp', f); }

// Renders publicados que siguen en disco. Un render sin canal conocido no se toca (se informa por qué).
function candidatosRenders(DM) {
  const dir = path.join(DM, 'renders'), est = leerJ(path.join(dir, 'estado-publicacion.json')) || {}, reg = registro(DM), out = [];
  for (const [archivo, e] of Object.entries(est)) {
    if (!e || !e.publicado || !/\.mp4$/i.test(archivo)) continue;
    const it = itemRender(DM, archivo, e, reg); if (it) out.push(it);
  }
  return out;
}

// Un render como pieza para el disco (sin exigir que esté publicado). null si no existe o ya se borró tras archivarlo.
function itemRender(DM, archivo, e = {}, reg = registro(DM)) {
  const dir = path.join(DM, 'renders'), mp4 = path.join(dir, archivo);
  if (!fs.existsSync(mp4)) return null;
  const base = archivo.replace(/\.mp4$/i, ''), clave = 'render:' + archivo;
  if (reg[clave] && reg[clave].borradoLocal) return null;
  const g = leerJ(path.join(DM, 'noticias', base, 'guion.json')) || {}, drive = leerJ(path.join(dir, base + '.drive.json'));
  const carpeta = CARPETAS[slug(g.canal)] ? slug(g.canal) : (drive && CARPETAS[slug(drive.carpeta)] ? slug(drive.carpeta) : null);
  const extras = ['.portada.jpg', '.portada.png', '.drive.json', '.mp4.cita.json'].map(x => path.join(dir, base + x)).filter(f => fs.existsSync(f));
  const guion = path.join(DM, 'noticias', base, 'guion.json');
  return { clave, tipo: 'render', ruta: mp4, carpeta, titulo: g.titulo || (drive && drive.nombreArchivo) || base, tam: fs.statSync(mp4).size,
    motivoNo: carpeta ? null : 'sin canal en su ficha', publicado: e.fecha || null,
    adjuntos: [guion, ...extras.filter(f => /\.portada\.jpg$/.test(f))].filter(f => fs.existsSync(f)),
    borrables: [mp4, ...extras], papelera: drive ? [drive.driveId, drive.portadaId].filter(Boolean) : [],
    meta: { linkPost: e.linkPost || '', driveLink: drive && drive.link || null, nombreDrive: drive && drive.nombreArchivo || null } };
}

// En vivos ya usados: carpeta con usado.json (lo pone el gestor o la etapa de noticias). Se borra el video y el audio; la
// transcripción, las citas y los recortes se quedan (son livianos y los usa el motor), y además viajan como adjuntos.
function candidatosEnVivos(DM) {
  const dir = path.join(DM, 'en-vivos'), reg = registro(DM), out = [];
  let ds = []; try { ds = fs.readdirSync(dir); } catch { return out; }
  for (const d of ds) {
    const c = path.join(dir, d); if (!fs.existsSync(path.join(c, 'usado.json'))) continue;
    const videos = require('../envivo/podcast').videosDe(c); if (!videos.length) continue;
    const clave = 'envivo:' + d; if (reg[clave] && reg[clave].borradoLocal) continue;
    const t = leerJ(path.join(c, 'transcripcion.json')) || {}, f = t.fuente || {};
    // podcast sin grabación completa: va el tramo de la cita usada, y los demás tramos como adjuntos (el disco también los verifica)
    const usada = (require('../envivo/podcast').videoDeCita(c, (leerJ(path.join(c, 'usado.json')) || {}).cita) || {}).ruta, video = usada || videos[0], otros = videos.filter(v => v !== video);
    const carpeta = POR_PAIS[slug(f.pais)] || POR_PAIS.ecuador;
    out.push({ clave, tipo: 'envivo', ruta: video, carpeta, titulo: `${f.tipo === 'podcast' ? 'Podcast' : 'En vivo'} ${f.nombre || d}${f.titulo ? ' — ' + f.titulo : ''}`.slice(0, 200),
      tam: videos.reduce((s, v) => s + fs.statSync(v).size, 0), motivoNo: null,
      adjuntos: [...['transcripcion.json', 'citas.json', 'tramos.json', 'voces.json'].map(x => path.join(c, x)).filter(x => fs.existsSync(x)), ...otros],
      borrables: [...videos, path.join(c, 'audio.wav')].filter(x => fs.existsSync(x)), papelera: [],
      meta: { url: f.url || null, pais: f.pais || null } });
  }
  return out;
}

const candidatos = DM => [...candidatosRenders(DM), ...candidatosEnVivos(DM)];

async function pedirDisco(ruta, cuerpo, { url = DISCO_URL, pedir = fetch } = {}) {
  const r = await pedir(url + ruta, cuerpo ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `disco ${r.status}`);
  return j;
}

async function salud(op = {}) { try { return await pedirDisco('/api/salud', null, op); } catch { return null; } }

// Sube uno, espera, exige verificación, y recién entonces borra. dormir/papelera/borrar inyectables (pruebas).
async function archivarUno(item, DM, { disco = pedirDisco, papelera = null, borrar = true, dormir = ms => new Promise(r => setTimeout(r, ms)), log = () => {}, maxEspera = 12 * 3600e3 } = {}) {
  if (!item.carpeta) throw new Error(item.motivoNo || 'sin carpeta');
  const t0 = Date.now();
  let t = await disco('/api/archivar', { ruta: item.ruta, carpeta: item.carpeta, titulo: item.titulo, clave: item.clave, origen: item.tipo, adjuntos: item.adjuntos, meta: item.meta });
  let ultimo = '';
  while (t.estado === 'en_cola' || t.estado === 'trabajando') {
    if (Date.now() - t0 > maxEspera) throw new Error('el disco no terminó a tiempo');
    await dormir(3000);
    t = await disco('/api/trabajos/' + t.id);
    const linea = `${t.fase || t.estado}${t.total ? ` ${Math.round(100 * (t.hecho || 0) / t.total)} %` : ''}`;
    if (linea !== ultimo) { ultimo = linea; log(`  ${item.titulo.slice(0, 60)}: ${linea}`); }
  }
  if (t.estado !== 'listo') throw new Error(t.error || 'el disco no pudo archivarlo');
  const uid = t.resultado && t.resultado.uid;
  // Doble seguridad: se vuelve a preguntar al canal antes de borrar (también cubre "ya estaba").
  const v = await disco('/api/verificar', { uid });
  if (!v.ok) throw new Error('verificación fallida: ' + (v.problemas || []).join('; '));
  const reg = registro(DM), r = { uid, carpeta: item.carpeta, titulo: item.titulo, tipo: item.tipo, tam: item.tam, archivado: new Date().toISOString(), meta: item.meta, borradoLocal: false, papelera: [], fallos: [] };
  if (borrar) {
    for (const f of item.borrables) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') r.fallos.push(`${path.basename(f)}: ${e.message}`); } }
    r.borradoLocal = !r.fallos.length;
    for (const id of item.papelera) {
      try { await (papelera || require('../drive').enviarAPapelera)(id); r.papelera.push(id); } catch (e) { r.fallos.push(`Drive ${id}: ${String(e.message).slice(0, 120)}`); }
    }
  }
  reg[item.clave] = r; guardarRegistro(DM, reg);
  log(`  ✔ ${item.titulo.slice(0, 60)} → ${CARPETAS[item.carpeta]} (${uid})${borrar ? `, local borrado${item.papelera.length ? `, ${r.papelera.length} a la papelera de Drive` : ''}` : ''}`);
  return r;
}

// Al terminar el render: copia al canal de archivo de su marca SIN borrar nada (aún falta publicarlo). Misma clave que
// el archivado tras publicar: entonces el disco responde «ya estaba» y solo se borra lo local. Devuelve el link al mensaje.
async function archivarRender(DM, archivo, op = {}) {
  const item = itemRender(DM, archivo);
  if (!item) throw new Error('no encuentro el render ' + archivo);
  if (!item.carpeta) throw new Error(item.motivoNo);
  const r = await archivarUno(item, DM, { ...op, borrar: false });
  let link = null;
  try {
    const v = ((await (op.disco || pedirDisco)('/api/videos?carpeta=' + item.carpeta)) || []).find(x => x.uid === r.uid), p = v && v.piezas && v.piezas[0];
    if (p && p.canal && p.msg) link = `https://t.me/c/${String(p.canal).replace(/^-100/, '')}/${p.msg}`;
  } catch { /* sin link: igual quedó archivado */ }
  return { uid: r.uid, carpeta: item.carpeta, nombre: CARPETAS[item.carpeta], link };
}

module.exports = { candidatos, itemRender, archivarRender, candidatosRenders, candidatosEnVivos, archivarUno, salud, pedirDisco, registro, CARPETAS, POR_PAIS, DISCO_URL };
