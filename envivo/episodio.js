// «Del episodio»: trozos del propio podcast o en vivo para ilustrar al narrador cuando no hay carpeta de quien se habla ni de quien dice la cita.
// Es una carpeta más de la biblioteca (data-motor/biblioteca/_episodio-…), armada en local y gratis: tomas verticales de 3 s con una captura cada una,
// así pasa por la misma aprobación de carpetas y de distribución y por la misma regla de 3 s por toma.
// Solo entran planos de quien dice la cita: se juntan los planos por cámara (colores del cuadro) y se quedan las cámaras que salen mientras habla.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ENC = require('./encuadre'), POD = require('./podcast');
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), BIB = path.join(DM, 'biblioteca');
const PRE = '_episodio-', TOMA = 3, MAXT = 20, VIGENCIA = 30 * 864e5;
const es = c => String(c || '').startsWith(PRE);
const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const carpetaDe = (dir, id) => PRE + `${path.basename(dir)}-${id}`.replace(/[^\p{L}\p{N}_.-]+/gu, '_');
const claveFrase = t => String(t || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ''); // la escena va con el texto de la frase: si la frase cambia, la escena deja de valer
const rotulo = fuente => (fuente && fuente.tipo === 'podcast' ? 'Del episodio' : 'Del en vivo');

// Tramos de video que se miran: los ya bajados (el de la cita primero) o, con la grabación completa, los minutos alrededor de la cita.
function ventanas(dir, cita, { radio = 150, trozo = 60 } = {}) {
  const v = POD.videosDe(dir).find(x => /^video\./.test(path.basename(x))), o = [];
  if (v) for (let a = Math.max(0, cita.t0 - radio); a < cita.t1 + radio; a += trozo) o.push({ ruta: v, base: 0, t0: a, dura: trozo });
  else for (const t of Object.values(POD.leerTramos(dir))) { const r = path.join(dir, 'tramos', t.archivo); if (fs.existsSync(r)) o.push({ ruta: r, base: t.desde, t0: t.desde, dura: 60 }); }
  const lejos = x => Math.max(0, x.t0 - cita.t1, cita.t0 - x.t0 - x.dura); return o.sort((a, b) => lejos(a) - lejos(b));
}

// Cámaras: planos con colores parecidos. Cada una trae cuánto de su tiempo habla la persona de la cita.
const distancia = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
function camaras(planos, limite = 16) {
  const g = [];
  for (const p of planos) { const q = p.firma && g.map(x => [distancia(x.firma, p.firma), x]).sort((a, b) => a[0] - b[0])[0]; if (q && q[0] < limite) q[1].planos.push(p); else g.push({ firma: p.firma, planos: [p] }); }
  for (const c of g) { const t = c.planos.reduce((s, p) => s + p.voz, 0); c.total = t; c.suyo = t ? c.planos.reduce((s, p) => s + p.suya, 0) / t : 0; }
  return g;
}
// Segundos hablados dentro de [a, b] y cuántos son de la voz pedida (sin voces separadas, lo que cae dentro de la cita).
function habla(palabras, a, b, voz, cita) {
  let total = 0, suya = 0;
  for (const p of palabras) { const d = Math.min(b, p.e) - Math.max(a, p.s); if (d <= 0) continue; if (voz ? !p.v : false) continue; total += d; if (voz ? p.v === voz : p.s >= cita.t0 && p.e <= cita.t1) suya += d; }
  return { voz: total, suya };
}
const vozDe = (palabras, cita) => { const n = {}; for (const p of palabras) if (p.v && p.s >= cita.t0 && p.e <= cita.t1) n[p.v] = (n[p.v] || 0) + p.e - p.s; return (Object.entries(n).sort((a, b) => b[1] - a[1])[0] || [null])[0]; };

const ff = a => { const r = spawnSync(process.env.FFMPEG_GRABAR || 'ffmpeg', ['-y', '-v', 'error', ...a], { encoding: 'utf8', windowsHide: true, timeout: 180000 }); if (r.status !== 0) throw new Error((r.stderr || 'ffmpeg falló').slice(-200)); };
const med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const limitar = (x, a, b) => Math.max(a, Math.min(b, x));
// Rostros del video original → coordenadas de la toma vertical ya recortada (solo en modo 'uno')
function carasEnToma(muestras, plano, fps, inicio) {
  const q = plano.modo === 'uno' && plano.cajas[0]; if (!q) return [];
  return muestras.map(m => ({ t: +((m.f - inicio) / fps).toFixed(2), caras: m.caras.filter(c => c.p >= 0.7).map(c => ({ cx: (c.cx - q.x) / q.w, cy: (c.cy - q.y) / q.h, w: c.w / q.w, h: c.h / q.h, p: c.p })).filter(c => c.cx > 0.05 && c.cx < 0.95 && c.cy > 0 && c.cy < 1) }));
}

// Escribe una toma (mp4 de 3 s sin sonido + captura jpg) y devuelve sus fichas para la biblioteca.
function escribirToma(destino, id, v, d, t, extra = {}) {
  const ruta = path.join(destino, `src_loc_${id}.mp4`), jpg = path.join(destino, `${id}.jpg`), a = Math.round(t.desde * d.fps), b = a + Math.round(t.dura * d.fps);
  const f = ENC.filtros({ planos: [{ ...t.plano, a: 0, b: b - a }], dim: v.dim, recorte: med(d.muestras.filter(m => m.f >= a && m.f < b).map(m => m.luz)) < 65 ? 'eq=gamma=1.55:saturation=1.2' : '' }, 0, { fps: 30 }).map(x => x.replace('[1:v]', '[0:v]'));
  ff(['-ss', String(+(v.t0 - v.base + t.desde).toFixed(3)), '-t', String(t.dura), '-i', v.ruta, '-filter_complex', f.join(';'), '-map', '[b0]', '-an', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', ruta]);
  ff(['-ss', String(limitar(t.cuadro - t.desde, 0, t.dura - 0.1)), '-i', ruta, '-frames:v', '1', '-vf', 'scale=270:-2', jpg]);
  const cuadros = carasEnToma(d.muestras.filter(m => m.f >= a && m.f < b), t.plano, d.fps, a), mejor = cuadros.filter(c => c.caras.length).sort((x, y) => Math.max(...y.caras.map(c => c.p)) - Math.max(...x.caras.map(c => c.p)))[0], cara = mejor && [...mejor.caras].sort((x, y) => y.w - x.w)[0];
  const personas = Math.max(1, ENC.personasDePlano(d.muestras.filter(m => m.f >= a && m.f < b)).length);
  return { id: `loc_${id}`, ruta, jpg: `${id}.jpg`, t0: +(v.t0 + t.desde).toFixed(2), cuadros, personas, rostro: cara ? { t: 0, cx: cara.cx, cy: cara.cy, r: +(cara.w / 2).toFixed(3) } : null, ...extra };
}
function guardar(carpeta, tomas, datos) {
  const W = (s, o) => fs.writeFileSync(path.join(BIB, `${carpeta}.${s}.json`), JSON.stringify(o, null, 1)), hoy = new Date().toISOString().slice(0, 10), por = f => Object.fromEntries(tomas.map(t => [t.id, f(t)]));
  W('clips', tomas.map(t => ({ id: t.id, name: `${t.id}.mp4`, ruta: t.ruta, duracion: TOMA, fecha: hoy })));
  W('etiquetas', por(t => ({ id: t.id, name: `${t.id}.mp4`, fecha: hoy, duracion: TOMA, descripcion: t.descripcion || 'habla en el episodio', tipo: 'otro', vestuario: [], lugar: '', personas: t.personas, texto_en_pantalla: '', dice: t.dice || '', rostro: t.rostro, ...(t.escena ? { escena: t.escena, marca: Boolean(t.marca) } : {}) })));
  W('calidad', por(t => ({ puntaje: 90, apto: true, motivos: [], avisos: [], ancho: 1080, alto: 1920, fps: 30, duracion: TOMA, medido: hoy })));
  W('rostros', por(t => ({ ancho: 1080, alto: 1920, cuadros: t.cuadros })));
  fs.writeFileSync(path.join(BIB, carpeta, 'episodio.json'), JSON.stringify({ ...datos, creado: new Date().toISOString(), tomas: tomas.map(({ cuadros, ruta, ...t }) => t) }, null, 1));
}
// Lo que se arma aquí se puede volver a armar: lo de más de 30 días se borra solo.
function limpiar(ahora = Date.now()) {
  if (!fs.existsSync(BIB)) return; for (const c of fs.readdirSync(BIB).filter(f => es(f) && f.endsWith('.clips.json'))) { const f = path.join(BIB, c), n = c.replace(/\.clips\.json$/, ''); try { if (ahora - fs.statSync(f).mtimeMs < VIGENCIA) continue; fs.rmSync(path.join(BIB, n), { recursive: true, force: true }); for (const s of ['clips', 'etiquetas', 'calidad', 'rostros']) fs.rmSync(path.join(BIB, `${n}.${s}.json`), { force: true }); } catch { /* en uso */ } }
}

// ---- escenas: lo que cuenta la frase, buscado en la transcripción del en vivo
const VACIAS = new Set('para pero como cuando donde desde hasta sobre entre ante bajo tras este esta esto estos estas ella ellos ellas unos unas todo toda todos todas otro otra otros otras mucho mucha muchos muchas porque aunque mientras durante tambien despues antes luego ahora entonces solo cada mismo misma nada algo alguien quien cual cuales estaba estaban estar habia haber hacer hizo hace tiene tenia tener dijo dice decir fue eran seria sido siendo sido sus vivo transmision reality programa momento noche persona personas gente'.split(' '));
const raices = t => [...new Set(String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(w => w.length >= 4 && !VACIAS.has(w)).map(w => w.slice(0, w.length > 5 ? 5 : 4)))];
// Momento del que habla la frase, o null si no es claro: al menos 3 palabras de contenido juntas en 14 s (2 si son raras) y ningún otro momento parecido.
function ubicar(frase, palabras, { ignorar = [], largo = 14 } = {}) {
  const no = new Set(raices(ignorar.join(' '))), Q = raices(frase).filter(r => !no.has(r)), W = palabras.map(p => ({ s: p.s, e: p.e, r: raices(p.w)[0] })).filter(p => p.r && Q.includes(p.r)); if (Q.length < 2 || !W.length) return null;
  const veces = {}; for (const p of W) veces[p.r] = (veces[p.r] || 0) + 1; const peso = r => 1 / Math.sqrt(veces[r]);
  const V = W.map((p, i) => { const m = []; for (let j = i; j < W.length && W[j].e <= p.s + largo; j++) m.push(W[j]); const d = [...new Set(m.map(x => x.r))]; return { t0: p.s, t1: m.length ? m[m.length - 1].e : p.e, n: d.length, puntos: d.reduce((s, r) => s + peso(r), 0), palabras: d }; }).sort((a, b) => b.puntos - a.puntos || (a.t1 - a.t0) - (b.t1 - b.t0));
  const A = V[0], B = V.find(x => x.t0 > A.t1 + largo || x.t1 < A.t0 - largo);
  return (A.n >= 3 && A.puntos >= 1.2 || A.n === 2 && A.puntos >= 1.7) && (!B || A.puntos >= B.puntos * 1.4) ? A : null;
}
// Toma de ese momento con alguien a la vista. Marca solo si hay UNA persona, grande y de frente en toda la toma: con varias no se sabe de quién se habla.
// flexible: el momento ya lo ubicó Gemini en la transcripción (envivo/momentos.js): basta gente a la vista aunque esté más lejos (cámaras de una casa)
function escenaEn(dir, m, mirar, { flexible = false } = {}) {
  const hMin = flexible ? 0.06 : 0.1, estable = flexible ? 0.6 : 0.85;
  const v = ventanas(dir, { t0: m.t0, t1: m.t1 }, { radio: 0, trozo: 1 }).find(x => x.base === 0 || (m.t0 >= x.base && m.t1 <= x.base + x.dura)); if (!v) return null;
  const t0 = Math.max(v.base, m.t0 - 1.5), d = mirar(v.ruta, +(t0 - v.base).toFixed(3), +(m.t1 - t0 + 4).toFixed(2), { cada: 5 }); if (!d) return null;
  const medio = (m.t0 + m.t1) / 2 - t0, T = ENC.trozos(d, { max: TOMA, min: TOMA, sinRostro: true }).map(t => { const M = d.muestras.filter(x => x.f >= t.desde * d.fps && x.f < (t.desde + t.dura) * d.fps); return { ...t, M, P: ENC.personasDePlano(M) }; }).filter(t => t.P.some(p => p.h >= hMin && t.M.filter(x => x.caras.some(c => c.p >= 0.7 && Math.abs(c.cx - p.cx) < 0.08)).length >= t.M.length * estable)); // rostro que se ve y que no parpadea: una silla a veces parece una cara
  const t = T.sort((a, b) => b.P.length - a.P.length && (b.P.some(p => p.h > 0.12) - a.P.some(p => p.h > 0.12)) || Math.abs(a.desde + 1.5 - medio) - Math.abs(b.desde + 1.5 - medio))[0]; if (!t) return null;
  if (t.P.length > 2) t.plano = { ...t.plano, modo: 'ancho', cajas: [] }; // varias personas: se ve el cuadro entero, sin escoger a nadie
  else if (t.modo === 'ancho' && d.ancho > d.alto) { const w = d.alto / d.ancho, x = t.P.reduce((s, p) => s + p.cx * p.h, 0) / t.P.reduce((s, p) => s + p.h, 0); t.plano = { ...t.plano, foco: { x: limitar(x - w / 2, 0, 1 - w), y: 0, w, h: 1 } }; } // plano abierto: se acerca a donde están los rostros
  const marca = t.modo === 'uno' && t.P.length === 1 && t.P[0].h >= 0.12 && t.M.every(x => x.caras.length <= 1) && t.M.filter(x => x.caras.length).length >= t.M.length * 0.8;
  return { v: { ...v, t0, dim: medidas(v.ruta) }, d, t, marca };
}

const medidas = r => { const s = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', r], { encoding: 'utf8', windowsHide: true }); return s.stdout.trim().split(',').slice(0, 2).map(Number); };
// cita {t0, t1}; partes = trozos que ya suenan como clip (no se repiten bajo el narrador). Devuelve { carpeta, tomas } o null si no hay nada que sirva.
// momentos: { k: { t0, t1 } } dónde pasa lo de la frase k (envivo/momentos.js, Gemini sobre la transcripción); sin él, solo palabras literales (ubicar)
function preparar(dir, idCita, { cita, palabras, fuente = {}, partes = [], beats = [], personas = [], momentos = null, rehacer = false, log = () => {}, mirar = ENC.mirar } = {}) {
  const carpeta = carpetaDe(dir, idCita), destino = path.join(BIB, carpeta), ya = leer(path.join(destino, 'episodio.json'), null);
  // en vivo: escena de lo que cuenta cada frase. Se buscan aunque las tomas ya estén (el guion pudo cambiar); en un podcast el suceso es la charla misma.
  const escenas = {}, nuevas = []; if (fuente.tipo !== 'podcast') for (const [i, b] of beats.entries()) { const k = claveFrase(b.frase), m = (momentos && momentos[i]) || ubicar(b.frase, palabras, { ignorar: personas }); if (ya && !rehacer && (ya.escenas || {})[k]) continue; const e = m && escenaEn(dir, m, mirar, { flexible: Boolean(momentos && momentos[i]) }); if (e) { nuevas.push({ ...e, k, frase: b.frase }); log(`  escena a los ${Math.round(m.t0)} s (${m.palabras ? m.palabras.join(', ') : m.motivo || ''}): «${b.frase.slice(0, 60)}»${e.marca ? ' + marca' : ''}`); } }
  const ponerEscenas = tomas => { nuevas.forEach(e => { const id = 'e' + require('crypto').createHash('sha1').update(carpeta + e.k).digest('hex').slice(0, 9); try { const t = escribirToma(destino, id, e.v, e.d, e.t, { escena: e.frase.slice(0, 90), descripcion: 'escena: ' + e.frase.slice(0, 90), marca: e.marca }); tomas.push(t); escenas[e.k] = t.id; } catch (x) { log('  escena omitida: ' + x.message.slice(0, 100)); } }); return tomas; };
  if (ya && !rehacer) {
    if (nuevas.length) { const ros = leer(path.join(BIB, `${carpeta}.rostros.json`), {}), clips = leer(path.join(BIB, `${carpeta}.clips.json`), []); guardar(carpeta, ponerEscenas(ya.tomas.map(t => ({ ...t, ruta: (clips.find(c => c.id === t.id) || {}).ruta, cuadros: (ros[t.id] || {}).cuadros || [] }))), { rotulo: ya.rotulo, envivo: ya.envivo, cita: ya.cita, escenas: { ...ya.escenas, ...escenas } }); }
    return { carpeta, tomas: ya.tomas.filter(t => !t.escena).length, escenas: nuevas.length, reutilizada: true };
  }
  limpiar(); const voz = vozDe(palabras, cita), L = []; let vistos = 0;
  for (const v of ventanas(dir, cita)) {
    const d = mirar(v.ruta, +(v.t0 - v.base).toFixed(3), v.dura, { cada: 15 }); if (!d) continue; vistos += d.n / d.fps; v.dim = medidas(v.ruta);
    const P = ENC.planear(d).map(p => ({ ...p, v, firma: ENC.firmaDe(d, p), ...habla(palabras, v.t0 + p.a / d.fps, v.t0 + p.b / d.fps, voz, cita) })), T = ENC.trozos(d, { max: TOMA, min: TOMA });
    for (const p of P) L.push({ ...p, d, trozos: T.filter(t => Math.round(t.desde * d.fps) >= p.a && Math.round(t.desde * d.fps) < p.b) });
    if (L.reduce((s, p) => s + p.trozos.length, 0) > MAXT * 4) break;
  }
  const G = camaras(L), una = p => p.modo === 'uno' && ENC.personasDePlano(p.d.muestras.filter(m => m.f >= p.a && m.f < p.b)).length === 1;
  // su cámara: la que sale sobre todo mientras habla; si ninguna llega, no se adivina quién es
  const buenas = G.filter(c => c.total >= 4 && c.suyo >= (voz ? 0.6 : 0.5) && c.planos.some(una)).sort((a, b) => b.suyo * Math.min(b.total, 30) - a.suyo * Math.min(a.total, 30));
  const usado = (v, t) => partes.some(p => p && v.t0 + t.desde < p.t1 && v.t0 + t.desde + t.dura > p.t0);
  const cand = buenas.flatMap(c => c.planos.filter(una).flatMap(p => p.trozos.map(t => ({ p, t, libre: !usado(p.v, t) })))).sort((a, b) => b.libre - a.libre), eleg = cand.filter(c => c.libre).sort((a, b) => b.t.puntos - a.t.puntos).slice(0, MAXT);
  log(`  ${Math.round(vistos)} s de video mirados, ${G.length} cámara(s), ${buenas.length} de quien habla, ${eleg.length} toma(s)`);
  if (!eleg.length && !nuevas.length) return null;
  fs.rmSync(destino, { recursive: true, force: true }); fs.mkdirSync(destino, { recursive: true });
  const tomas = []; eleg.sort((a, b) => a.p.v.t0 + a.t.desde - b.p.v.t0 - b.t.desde).forEach(({ p, t }, i) => {
    const a = p.v.t0 + t.desde, dice = palabras.filter(w => w.s >= a - 0.3 && w.e <= a + t.dura + 0.3).map(w => w.w.trim()).join(' ');
    try { tomas.push(escribirToma(destino, `${require('crypto').createHash('sha1').update(carpeta).digest('hex').slice(0, 6)}_${String(i + 1).padStart(2, '0')}`, p.v, p.d, t, { dice })); } catch (e) { log('  toma omitida: ' + e.message.slice(0, 100)); }
  });
  const base = tomas.length; ponerEscenas(tomas); if (!tomas.length) return null;
  guardar(carpeta, tomas, { rotulo: rotulo(fuente), envivo: path.basename(dir), cita: idCita, escenas }); return { carpeta, tomas: base, escenas: tomas.length - base };
}
const datos = carpeta => (es(carpeta) && /^[\p{L}\p{N}_.-]+$/u.test(carpeta) ? leer(path.join(BIB, carpeta, 'episodio.json'), null) : null);
const captura = (carpeta, jpg) => { const d = datos(carpeta); return d && d.tomas.some(t => t.jpg === jpg) ? path.join(BIB, carpeta, jpg) : null; };

module.exports = { ubicar, escenaEn, MIN_PRINCIPAL: 4, claveFrase, es, carpetaDe, rotulo, ventanas, camaras, habla, vozDe, carasEnToma, preparar, datos, captura, limpiar };
