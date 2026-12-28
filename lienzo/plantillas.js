// PLANTILLAS animadas (pedido de ella 2026-12-13: "desarrollar las plantillas, no algo nuevo cada noticia").
// Cada plantilla es una carpeta plantillas/<id>/ con:
//   ficha.json      qué pieza del motor reemplaza (tipo: insignia | sello | cifra | marco), tamaño de su caja en px de un
//                   video de 1080, dónde cae el punto de anclaje, sonidos y un ejemplo para la galería
//   plantilla.html  HTML + CSS + GSAP: define window.armar(datos) y devuelve un timeline de GSAP en pausa
// Edge invisible (playwright-core) graba la ENTRADA cuadro a cuadro con fondo transparente; los cuadros quedan en
// caché (misma plantilla + mismos datos = no se vuelve a grabar). Después de la entrada se sostiene el último cuadro
// con un flote leve. Solo se usan las plantillas que ella APROBÓ en la galería (data-motor/plantillas-estado.json);
// si no hay ninguna aprobada para un tipo, el motor dibuja la pieza de siempre.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const RAIZ = path.join(__dirname, '..'), DIR = path.join(RAIZ, 'plantillas');
const CACHE = path.join(RAIZ, 'data-motor', 'cache', 'plantillas'), ESTADO = process.env.PLANTILLAS_ESTADO || path.join(RAIZ, 'data-motor', 'plantillas-estado.json'); // las pruebas usan uno vacío
const ESTILO = require('../estilos/capitol');

function catalogo() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter(d => !d.startsWith('_') && fs.existsSync(path.join(DIR, d, 'ficha.json'))).map(d => {
    try { return { id: d, dir: path.join(DIR, d), ...JSON.parse(fs.readFileSync(path.join(DIR, d, 'ficha.json'), 'utf8')) }; } catch { return null; }
  }).filter(Boolean);
}
const ficha = id => catalogo().find(f => f.id === id) || null;
function estados() { try { return JSON.parse(fs.readFileSync(ESTADO, 'utf8')); } catch { return {}; } }
function fijarEstado(id, estado) {
  if (!ficha(id)) throw new Error('plantilla desconocida: ' + id);
  if (!['aprobada', 'rechazada', 'por aprobar'].includes(estado)) throw new Error('estado inválido');
  const e = estados(); e[id] = { estado, fecha: new Date().toISOString() }; fs.mkdirSync(path.dirname(ESTADO), { recursive: true }); fs.writeFileSync(ESTADO, JSON.stringify(e, null, 1)); return e[id];
}
const estadoDe = id => (estados()[id] || {}).estado || 'por aprobar';
// PLANTILLAS_PRUEBA=1: también las que esperan aprobación (solo para probar renders; nunca en producción)
const aprobadas = tipo => catalogo().filter(f => f.tipo === tipo && (estadoDe(f.id) === 'aprobada' || (process.env.PLANTILLAS_PRUEBA === '1' && estadoDe(f.id) === 'por aprobar')));

// Rotación: dentro de un video, la piel menos usada; el empate se rompe con la semilla del video (cada video empieza distinto).
const hash = s => parseInt(crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8), 16);
function elegir(tipo, usadas, semilla = '', lista = aprobadas(tipo)) {
  if (!lista.length) return null;
  const orden = lista.map((f, i) => ({ f, n: usadas.get(f.id) || 0, k: (hash(semilla + tipo) + i) % lista.length })).sort((a, b) => a.n - b.n || a.k - b.k);
  const id = orden[0].f.id; usadas.set(id, (usadas.get(id) || 0) + 1); return id;
}

let nav = null;
function navegador() {
  if (!nav) {
    const { chromium } = require('playwright-core');
    nav = chromium.launch({ channel: process.env.PLANTILLAS_NAVEGADOR || 'msedge', headless: true, args: ['--allow-file-access-from-files'] /* texturas de los mapas */ }).catch(e => { nav = null; throw new Error('no pude abrir Edge para grabar plantillas: ' + e.message.split('\n')[0]); });
  }
  return nav;
}
async function cerrarNavegador() { if (!nav) return; const n = nav; nav = null; try { await (await n).close(); } catch { /* ya cerrado */ } }

function iconoSvg(icono) {
  const f = path.join(RAIZ, 'assets', 'iconos', `${icono}.svg`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '') : '';
}
const mtime = f => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0);

// LÍMITES DE TEXTO por tipo (protocolo de diseño, 2026-12-27): un texto más largo que esto no cabe con buena letra en su cuadro.
// Se recorta por palabras enteras antes de grabar; scripts/revisar-plantillas.js comprueba que cada plantilla cabe en el límite.
const LIMITES = {
  letras: { texto: 30, cambio: 16, etiqueta: 14 }, insignia: { etiqueta: 18 }, sello: { texto: 26 }, urgente: { texto: 24 },
  tiempo: { titulo: 22, items: 14 }, antes: { items: 30 }, lista: { titulo: 26, items: 42 }, lupa: { etiqueta: 18 },
  retrato: { nombre: 22 }, polemica: { texto: 14 }, cita: { autor: 24 }, historia: { etiqueta: 30 }, escena: { etiqueta: 24 },
  recorrido: { desde: 16, hasta: 16 }, vs: { nombreA: 14, nombreB: 14 }, mapa: { lugarNombre: 20 },
};
function recortar(t, max) {
  t = String(t).trim(); if (t.length <= max) return t;
  const ps = t.split(/\s+/); let r = ps[0];
  for (const p of ps.slice(1)) { if ((r + ' ' + p).length > max) break; r += ' ' + p; }
  return r.replace(/[,;:]+$/, '');
}
function aLimite(id, datos) {
  const f = ficha(id), L = f && LIMITES[f.tipo]; if (!L) return datos; const d = { ...datos };
  for (const [k, max] of Object.entries(L)) {
    if (k === 'items' && Array.isArray(d.items)) d.items = d.items.map(i => (i && typeof i.texto === 'string' ? { ...i, texto: recortar(i.texto, max) } : i));
    else if (k === 'lugarNombre' && d.lugar && typeof d.lugar.nombre === 'string') d.lugar = { ...d.lugar, nombre: recortar(d.lugar.nombre, max) };
    else if (typeof d[k] === 'string') d[k] = recortar(d[k], max);
  }
  return d;
}

// Graba la entrada de una plantilla. escala = lado corto del video / 1080. Devuelve { dir, n, fps, ancho, alto }.
async function grabar(id, datos = {}, { escala = 1, fps = 30 } = {}) {
  const f = ficha(id); if (!f) throw new Error('plantilla desconocida: ' + id); datos = aLimite(id, datos);
  const html = path.join(f.dir, 'plantilla.html'), comun = path.join(DIR, '_comun', 'base.css');
  const caja = { ancho: Math.round((datos.caja && datos.caja.ancho) || f.ancho), alto: Math.round((datos.caja && datos.caja.alto) || f.alto) };
  const clave = crypto.createHash('sha1').update(JSON.stringify([id, datos, escala, fps, caja, mtime(html), mtime(path.join(f.dir, 'ficha.json')), mtime(comun), mtime(path.join(DIR, '_comun', 'comun.js'))])).digest('hex').slice(0, 16);
  const dir = path.join(CACHE, `${id}-${clave}`), listo = path.join(dir, 'listo.json');
  if (fs.existsSync(listo)) return { dir, ...JSON.parse(fs.readFileSync(listo, 'utf8')) };
  const b = await navegador(), pg = await b.newPage({ viewport: { width: caja.ancho, height: caja.alto }, deviceScaleFactor: escala });
  try {
    await pg.goto('file:///' + html.replace(/\\/g, '/'));
    const dur = await pg.evaluate(async d => { await document.fonts.ready; let r = window.armar(d); if (r instanceof Promise) r = (await r).tl; window.tl = r; if (d.ambiente && d.ambiente !== 'neutro' && window.luz && !d.sinLuz) window.luz(d, window.tl); /* un timeline de GSAP es "thenable": nunca hacerle await (espera a que termine y cuelga Edge); armar asíncrono devuelve { tl } */ window.tl.pause(0); return window.tl.duration(); },
      { ...datos, ...caja, colores: ESTILO.colores, svg: datos.icono ? iconoSvg(datos.icono) : '' });
    const n = Math.max(1, Math.ceil(dur * fps) + 1);
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < n; i++) {
      await pg.evaluate(t => { window.tl.seek(t, false); }, Math.min(dur, i / fps)); // sin devolver el timeline: serializarlo tumba a Edge
      fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.png`), await pg.screenshot({ omitBackground: true, type: 'png' }));
    }
    const info = { n, fps, ancho: caja.ancho * escala, alto: caja.alto * escala, dur };
    fs.writeFileSync(listo, JSON.stringify(info)); return { dir, ...info };
  } finally { await pg.close().catch(() => {}); }
}

// Las fotos (ruta o Buffer) entran a la plantilla como file:///; si junto a la foto está su <nombre>.rostro.json, va como foco (cara al centro).
function fotosComoArchivo(datos) {
  const d = { ...datos };
  for (const [k, kf] of [['foto', 'foco'], ['fotoA', 'focoA'], ['fotoB', 'focoB']]) {
    let v = d[k]; if (!v) continue;
    if (Buffer.isBuffer(v)) { const dir = path.join(CACHE, '_fotos'), r = path.join(dir, crypto.createHash('sha1').update(v).digest('hex').slice(0, 16) + '.jpg'); fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(r)) fs.writeFileSync(r, v); v = r; }
    v = path.resolve(RAIZ, String(v));
    if (!d[kf]) { const rj = v.replace(/\.[a-z]+$/i, '.rostro.json'); try { const j = JSON.parse(fs.readFileSync(rj, 'utf8')); if (j.rostro) d[kf] = j.rostro; } catch { /* sin foco: la foto ya viene centrada */ } }
    d[k] = 'file:///' + v.replace(/\\/g, '/') + '?m=' + Math.round(mtime(v));
  }
  return d;
}

// Pieza del motor (misma forma que las de lienzo/): cx, cy = dónde cae el ANCLA de la ficha, en fracción de la pantalla.
function pieza({ id, datos = {}, cx = 0.5, cy = 0.5, t0, t1, eventos = null, flota = true }) {
  const f = ficha(id); let cuadros = [], g = null;
  const sonidos = eventos || (f && f.sonidos || []).map(s => ({ ...s, t: t0 + (s.t || 0) }));
  return {
    t0, t1, eventos: sonidos, plantilla: id, flota: false,
    async preparar({ w, h, fps }) {
      const { loadImage } = require('@napi-rs/canvas');
      const escala = Math.min(w, h) / 1080, d = fotosComoArchivo(typeof datos.caja === 'function' ? { ...datos, caja: datos.caja({ w, h, escala }) } : datos);
      g = await grabar(id, d, { escala, fps });
      cuadros = await Promise.all(Array.from({ length: g.n }, (_, i) => loadImage(fs.readFileSync(path.join(g.dir, `${String(i).padStart(4, '0')}.png`)))));
    },
    dibujar(ctx, { t, w, h, u }) {
      if (!g || !cuadros.length) return;
      const i = Math.min(cuadros.length - 1, Math.floor(t * g.fps)), a = f.ancla || { x: 0.5, y: 0.5 };
      const bob = flota && f.flota !== false && t > g.dur ? Math.sin((t - g.dur) * 1.8) * u * 0.003 : 0;
      const sal = acotar((t1 - t0 - t) / 0.15); // salida corta: se desvanece en los últimos 0,15 s
      ctx.save(); ctx.globalAlpha *= sal; ctx.drawImage(cuadros[i], Math.round(w * cx - a.x * g.ancho), Math.round(h * cy - a.y * g.alto + bob), g.ancho, g.alto); ctx.restore();
    },
    limpiar() { cuadros = []; },
  };
}
const acotar = x => Math.max(0, Math.min(1, x));

module.exports = { LIMITES, recortar, aLimite, fotosComoArchivo, catalogo, ficha, estados, estadoDe, fijarEstado, aprobadas, elegir, grabar, pieza, cerrarNavegador, DIR, CACHE };
