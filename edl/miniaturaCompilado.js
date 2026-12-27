// Miniatura 16:9 del compilado diario: caras de las protagonistas del día + texto corto (1 llamada barata a Gemini) → lienzo/miniatura.js.
// Las caras salen de su carpeta (clip más claro, edl/rostroDeCarpeta.js) o de su Instagram oficial (edl/fotoInstagram.js), nunca de Wikipedia:
// en una miniatura una cara equivocada es peor que una cara menos.
const fs = require('fs');
const path = require('path');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), NOT = path.join(DM, 'noticias');
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const SIMBOLOS = { dinero: 'cash', amor: 'heart', pelea: 'flame', justicia: 'gavel', alerta: 'alert-triangle', triunfo: 'trophy', viaje: 'plane', prohibido: 'ban' };

// Protagonista de cada noticia fuente: { nombre, carpeta } (sin repetir carpeta), en el orden del compilado.
function protagonistas(g) {
  const out = [], vistas = new Set();
  // en el orden en que se cuentan (la más fuerte primero) y solo las que quedaron en el guion (se pueden quitar al aprobarlo)
  const ids = Array.isArray(g.noticias) && g.noticias.length ? g.noticias.map(x => (g.fuentes || [])[(x.n || 0) - 1]).filter(Boolean) : g.fuentes || [];
  for (const id of ids) {
    const r = leerJ(path.join(NOT, id, 'render.json')) || {}, l = leerJ(path.join(NOT, id, 'lectura.json')) || {}, gs = leerJ(path.join(NOT, id, 'guion.json')) || {};
    const carpeta = r.carpeta || null, cr = l.cronica && typeof l.cronica === 'object' ? l.cronica : {};
    const nombre = cr.protagonista || (gs.personas && gs.personas[0] && gs.personas[0].nombre) || (carpeta ? carpeta.replace(/_/g, ' ') : null);
    const k = carpeta || nombre; if (!k || vistas.has(k)) continue; vistas.add(k); out.push({ nombre, carpeta, titulo: gs.titulo || '' });
  }
  return out;
}

// → [{ foto, rostro, nombre }] hasta `max`. Dependencias inyectables (pruebas).
async function caras(lista, { dir, max = 3, deCarpeta = null, deInstagram = null, log = () => {} } = {}) {
  // deCarpeta (cara de la carpeta SIN aprobar) solo si se pasa a propósito: las carpetas mezclan a otras personas, incluso menores.
  // deInstagram solo si se pasa a propósito (pruebas): ya no se adivina la cara en Instagram (pedido de ella 2026-12-27); la que falta se le pide por Telegram.
  const out = [], P = require('./personas');
  for (const p of lista) {
    if (out.length >= max) break;
    let f = null;
    if (P.sinFoto(p.nombre, p.carpeta)) { log(`  ${p.nombre}: marcada "ninguna es"`); continue; }
    const ap = P.fotoAprobada(p.nombre, p.carpeta); // la foto que aprobó la dueña manda
    if (ap) { const an = ap.an || (r => (r.ok ? { rostro: r.rostro } : null))(require('./caraLocal').desdeFotos([ap.ruta])); if (an && an.rostro) { out.push({ foto: ap.ruta, rostro: an.rostro, nombre: p.nombre }); log(`  cara ${out.length}: ${p.nombre} (foto aprobada)`); continue; } }
    if (p.carpeta && deCarpeta) { try { f = deCarpeta(p.carpeta, { salida: path.join(dir, `mini-cara-${out.length}.jpg`) }); } catch { f = null; } }
    if (f) { out.push({ foto: f.ruta, rostro: f.rostro, nombre: p.nombre }); log(`  cara ${out.length}: ${p.nombre} (${f.fuente})`); continue; }
    if (p.nombre && deInstagram) { const i = await deInstagram({ nombre: p.nombre, rol: p.titulo }, { log }).catch(() => null); if (i) { out.push({ foto: i.ruta, rostro: i.an && i.an.rostro, nombre: p.nombre }); log(`  cara ${out.length}: ${p.nombre} (${i.fuente})`); continue; } }
    if (p.nombre) require('./caraLocal').faltaCara(p.nombre, { carpeta: p.carpeta, motivo: 'miniatura del compilado' });
    log(`  sin cara para ${p.nombre || p.carpeta}${p.carpeta ? ` (aprueba su cara de ${p.carpeta} en el gestor → pestaña Caras)` : ''}`);
  }
  return out;
}

// Texto de la miniatura. Reglas del estudio: entrada chica (1-3 palabras), gancho gigante (1-2 palabras), nombres (≤ 4 palabras), símbolo de una lista cerrada.
async function texto(g, nombres, { llamar = null } = {}) {
  const base = { entrada: 'HOY', gancho: (String(g.titulo || '').split(/\s+/)[0] || 'ESCÁNDALO').toUpperCase().slice(0, 14), nombres: nombres.slice(0, 2).join(' Y ').toUpperCase(), simbolo: null };
  try {
    const gemini = require('../gemini');
    llamar = llamar || ((p, m) => gemini.llamarJSON(p, m, gemini.TAREAS.etiquetaClip));
    const r = await llamar(`Escribe el texto de la MINIATURA de YouTube de un resumen diario de chismes de farándula. Estilo de los canales de chisme que más clics tienen: muy corto, emocional, en MAYÚSCULAS, sin inventar nada que no esté en las noticias.
Responde SOLO JSON: {"entrada":"1 a 3 palabras chicas de arriba (ej. HOY, ÚLTIMA HORA, SE CONFIRMA)","gancho":"1 o 2 palabras gigantes con la emoción o el hecho más fuerte (ej. ACOSO, LA DEJÓ, ¡GANÓ!), máx 14 letras","nombres":"1-2 nombres tomados SOLO de 'personas' (son las que salen en la foto), máx 4 palabras","simbolo":"uno de: ${Object.keys(SIMBOLOS).join(', ')}, ninguno"}`,
      JSON.stringify({ titulo: g.titulo, noticias: (g.noticias || []).map(n => n.titular), personas: nombres }));
    const limpio = (t, max) => String(t || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max);
    const gancho = limpio(r && r.gancho, 16), entrada = limpio(r && r.entrada, 24), nom = limpio(r && r.nombres, 34);
    if (gancho && gancho.split(' ').length <= 2) base.gancho = gancho;
    if (entrada && entrada.split(' ').length <= 3) base.entrada = entrada;
    // la franja SOLO nombra a quien sale en la foto: si el modelo pone a otra persona (sacada del título), se queda la de respaldo
    const sinT = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase(), permitidas = new Set(['Y', 'E', ...nombres.flatMap(n => sinT(n).split(/[^A-Z0-9Ñ]+/))]);
    if (nom && nom.split(' ').length <= 5 && sinT(nom).split(/[^A-Z0-9Ñ]+/).filter(Boolean).every(w => permitidas.has(w))) base.nombres = nom;
    base.simbolo = SIMBOLOS[String(r && r.simbolo || '').toLowerCase()] || null;
  } catch { /* se queda el texto de respaldo */ }
  return base;
}

async function crear({ g, dir, nombre, log = () => {}, llamar = null, deCarpeta = null, deInstagram = null }) {
  const lista = protagonistas(g), cs = await caras(lista, { dir, deCarpeta, deInstagram, log });
  if (!cs.length) { log('Miniatura: no hay ninguna cara confiable; no se hace'); return null; }
  const t = await texto(g, cs.map(c => c.nombre), { llamar });
  const buf = await require('../lienzo/miniatura').dibujarMiniatura({ caras: cs, ...t, canal: g.youtube });
  const jpg = path.join(dir, `${nombre}.miniatura.jpg`); fs.writeFileSync(jpg, buf);
  fs.writeFileSync(path.join(dir, `${nombre}.miniatura.json`), JSON.stringify({ ...t, caras: cs.map(c => c.nombre), hecho: new Date().toISOString() }, null, 1));
  log(`Miniatura: ${jpg} · "${t.entrada} / ${t.gancho} / ${t.nombres}"${t.simbolo ? ' · ' + t.simbolo : ''}`);
  return { jpg, ...t, caras: cs.length };
}

module.exports = { crear, protagonistas, caras, texto, SIMBOLOS };
