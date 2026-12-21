// PROTOCOLO DE CARPETAS (pedido de ella): cada persona que sale en los guiones necesita MÍNIMO 30 tomas buenas para trabajar
// y la META es 60. Toma buena = la persona sola en cuadro, cara confirmada, nítida, sin letras encima, sin ampliar de más
// (calidad ≥ 75 y apta en el índice, y la etiqueta no nombra a otra persona en el cuadro).
// Orden: primero todos hasta 30 (quien más sale en los guiones del último mes va antes), después hasta 60.
// Cada vuelta de una persona = un trabajo de tomas de paso (5 videos nuevos). Si una vuelta no deja nada y ya no quedan
// fuentes nuevas, la persona queda «agotada» 7 días y se le pide a ella más cuentas.
'use strict';
const fs = require('fs'), path = require('path');

const MINIMO = 30, META = 60, CALIDAD_MIN = 75;
const ESPERA_H = 6, AGOTADA_DIAS = 7, MENCIONES_DIAS = 30;

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();

// ¿La toma sirve? (datos de gestor/biblioteca.clipsDeBiblioteca)
function esBuena(c) {
  if (!c || !(c.existe || c.soloDrive)) return false;
  const q = c.calidad; if (!q || q.apto === false || !(q.puntaje >= CALIDAD_MIN)) return false;
  const ps = c.personas || (c.etiqueta && c.etiqueta.personas); if (Array.isArray(ps) && ps.length > 1) return false; // no sale sola
  if (c.letras === 'encima') return false;
  return true;
}
const buenas = clips => (clips || []).filter(esBuena).length;

// Personas nombradas en los guiones de los últimos `dias` (el gemelo cuenta como el mismo video): Map norm → { nombre, n }
function menciones(dirNoticias, { dias = MENCIONES_DIAS, hoy = Date.now() } = {}) {
  const out = new Map(), vistos = new Set();
  let ds = []; try { ds = fs.readdirSync(dirNoticias); } catch { return out; }
  for (const d of ds) {
    const m = d.match(/^gestor-(\d{4}-\d\d-\d\d)-[a-z0-9]+/); if (!m || vistos.has(m[0]) || hoy - Date.parse(m[1]) > dias * 864e5) continue;
    let g; try { g = JSON.parse(fs.readFileSync(path.join(dirNoticias, d, 'guion.json'), 'utf8')); } catch { continue; } vistos.add(m[0]);
    for (const p of new Set((g.personas || []).map(x => (x && x.nombre) || x).filter(Boolean))) { const k = norm(p); if (!k) continue; const x = out.get(k) || { nombre: p, n: 0 }; x.n++; out.set(k, x); }
  }
  return out;
}

// Estado de cada persona: [{ nombre, carpeta, total, buenas, menciones, fase: 'minimo'|'meta'|'lista', agotada, espera }]
function estado({ dirNoticias, reg = {}, carpetaDe, clipsDe, hoy = Date.now(), extras = [] }) {
  const men = menciones(dirNoticias, { hoy }), nombres = new Map();
  for (const [k, x] of men) nombres.set(k, x.nombre);
  for (const [k, x] of Object.entries(reg)) if (x && x.nombre && x.aMano) nombres.set(norm(x.nombre), x.nombre); // las que ella anotó en Artistas
  for (const n of extras) nombres.set(norm(n), n);
  // La misma persona nombrada con apodos distintos ("Cookies" y "La Cukiss", "Jlexis" y "Jay Alexis") es UNA sola: se junta por carpeta
  // (menciones sumadas; espera, agotada y anotada a mano si cualquiera de sus nombres lo está). Sin carpeta, cada nombre va aparte.
  const grupos = new Map();
  for (const [k, nombre] of nombres) {
    const carpeta = carpetaDe(nombre) || null, g = carpeta ? 'c:' + carpeta.toLowerCase() : 'n:' + k;
    const x = reg[k] || {}, pr = x.protocolo || {};
    const it = { nombre, n: (men.get(k) || {}).n || 0, agotada: Boolean(pr.agotada && hoy - Date.parse(pr.agotada) < AGOTADA_DIAS * 864e5),
      espera: Boolean(pr.ultima && hoy - Date.parse(pr.ultima) < ESPERA_H * 3600e3), aMano: Boolean(x.aMano), vueltas: pr.vueltas || 0 };
    const gr = grupos.get(g); if (gr) gr.items.push(it); else grupos.set(g, { carpeta, items: [it] });
  }
  const out = [], compacto = t => norm(String(t).replace(/_/g, ' ')).replace(/ /g, '');
  for (const { carpeta, items } of grupos.values()) {
    // nombre del grupo: el que se parece a la carpeta; si no, el que ya tuvo vueltas; si no, el más nombrado
    const nombre = (carpeta && items.find(i => compacto(i.nombre) === compacto(carpeta)) || [...items].sort((a, b) => b.vueltas - a.vueltas || b.n - a.n)[0]).nombre;
    let clips = []; try { clips = carpeta ? clipsDe(carpeta) : []; } catch { clips = []; }
    const b = buenas(clips);
    out.push({ nombre, carpeta, total: clips.length, buenas: b, menciones: items.reduce((s, i) => s + i.n, 0), fase: b < MINIMO ? 'minimo' : b < META ? 'meta' : 'lista',
      agotada: items.some(i => i.agotada), espera: items.some(i => i.espera), aMano: items.some(i => i.aMano), ...(items.length > 1 ? { apodos: items.map(i => i.nombre).filter(n => n !== nombre) } : {}) });
  }
  return out;
}

// Carpeta de un nombre: por sus palabras (clipsDeOtros.buscarCarpeta), por el registro de apodos (alias-personas.json)
// o escrito junto ("HotSpanish" → Hot_Spanish). `alias`: { nombreNormalizado: { carpeta } | carpeta }.
function carpetaDeNombre(nombre, carpetas, alias = {}) {
  const CO = require('./clipsDeOtros'), d = CO.buscarCarpeta(nombre, carpetas); if (d) return d;
  const a = alias[norm(nombre)], ca = a && (a.carpeta || a); if (ca && carpetas.includes(ca)) return ca;
  const c = norm(nombre).replace(/ /g, ''); if (c.length < 5) return null;
  const j = carpetas.filter(x => norm(String(x).replace(/_/g, ' ')).replace(/ /g, '') === c); return j.length === 1 ? j[0] : null;
}

// La siguiente persona a trabajar (o null): primero las que no llegan a 30, por menciones; luego hasta 60.
// Solo personas mencionadas en el último mes o anotadas por ella (no se llena a gente que ya no sale).
function siguiente(lista) {
  const cand = lista.filter(p => p.fase !== 'lista' && !p.agotada && !p.espera && (p.menciones > 0 || p.aMano));
  cand.sort((a, b) => (a.fase === 'minimo' ? 0 : 1) - (b.fase === 'minimo' ? 0 : 1) || b.menciones - a.menciones || a.buenas - b.buenas);
  return cand[0] || null;
}

// Resultado de una vuelta (lo anota scripts/tomas-de-paso.js en el registro de fuentes)
function anotarVuelta(x, { guardadas, libres, hoy = new Date().toISOString() }) {
  const pr = x.protocolo || {}; pr.ultima = hoy; pr.vueltas = (pr.vueltas || 0) + 1; pr.ultimasGuardadas = guardadas;
  if (!guardadas && !libres) pr.agotada = hoy; else if (guardadas) delete pr.agotada;
  x.protocolo = pr; return x;
}

// Texto corto para Telegram / la superapp
function resumen(lista) {
  const bajo = lista.filter(p => p.fase === 'minimo' && (p.menciones > 0 || p.aMano)).sort((a, b) => b.menciones - a.menciones);
  const agot = bajo.filter(p => p.agotada);
  const l = [`📁 Carpetas: ${lista.filter(p => p.fase === 'lista').length} con 60+, ${lista.filter(p => p.fase === 'meta').length} entre 30 y 59, ${bajo.length} bajo 30.`];
  if (bajo.length) l.push('Bajo 30 (las más nombradas): ' + bajo.slice(0, 8).map(p => `${p.nombre} ${p.buenas}`).join(', '));
  if (agot.length) l.push('⚠ Sin fuentes nuevas, me faltan cuentas de: ' + agot.slice(0, 8).map(p => p.nombre).join(', '));
  return l.join('\n');
}

module.exports = { MINIMO, META, CALIDAD_MIN, esBuena, buenas, menciones, estado, carpetaDeNombre, siguiente, anotarVuelta, resumen, norm };
