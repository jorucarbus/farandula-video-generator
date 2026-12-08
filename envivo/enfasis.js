// Énfasis de los clips de cita, local y gratis: en qué frases se acerca la toma y cómo se ven sus subtítulos (la tarjeta de los videos horizontales).
const { spawn, spawnSync } = require('child_process');
const norma = t => String(t || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const VACIAS = new Set('para porque como esto esta este pero cuando donde quiero tiene entonces igual bueno verdad nada todo todos ellos ella eres sabes decir dice digo osea'.split(' '));

// Palabras de la transcripción (s, e en segundos de la grabación) → las de la tarjeta, relativas al clip. Una tarjeta nunca mezcla dos voces ni cruza una pausa.
function palabrasDeTarjeta(pal, desde, pausa = 0.45) {
  const w = pal.filter(p => p.w.trim()).map((p, i, P) => { const q = P[i + 1]; return { palabra: p.w.trim(), t0: Math.max(0, p.s - desde), t1: p.e - desde, n: p.n || '', pausa: !!q && (q.s - p.e > pausa || (q.v || '') !== (p.v || '')) }; });
  // cada tarjeta es una frase; la de más de 6 palabras se parte en trozos parejos («a mí me parece» / «la mejor opción»)
  for (const f of frases(w)) { const n = f.b - f.a + 1, k = Math.ceil(n / 6); for (let j = 1; j <= k; j++) w[f.a + Math.ceil(n * j / k) - 1].corte = true; }
  return w;
}

// Frases: cierran en pausa, cambio de voz, signo, o donde Whisper empieza otra con mayúscula; con 3 palabras como mínimo.
function frases(w) {
  const out = []; let a = 0;
  w.forEach((p, i) => { const q = w[i + 1], n = i - a + 1; if (!q || p.pausa || (n >= 3 && (/[.,;:!?…]$/.test(p.palabra) || /^[¿¡]?\p{Lu}/u.test(q.palabra)))) { out.push({ i: out.length, n: w[a].n, a, b: i, t0: w[a].t0, t1: p.t1, texto: w.slice(a, i + 1).map(x => x.palabra).join(' ') }); a = i + 1; } });
  return out;
}

// Los acercamientos: la frase del gancho, las que se dicen más fuerte y las cifras. Nunca dos frases seguidas ni más de uno cada 3,5 s: si todo se acerca, nada resalta.
// volumen(t0, t1) → dB. Devuelve [{ t0, t1, z, palabra }]; `palabra` = índice de la que lleva el marcador de color.
function elegir(w, { gancho = '', persona = '', volumen = () => null, dura }) {
  const todas = frases(w), conocida = persona && todas.some(f => f.n === persona), F = todas.filter(f => !conocida || f.n === persona); // con las voces separadas, solo las de quien protagoniza
  const vs = F.map(f => volumen(f.t0, f.t1)), ok = vs.filter(Number.isFinite), media = ok.length ? ok.reduce((x, y) => x + y, 0) / ok.length : 0;
  const G = ` ${norma(gancho)} `, esGancho = f => { const t = norma(f.texto).split(' ').filter(x => x.length > 3); return t.length > 0 && t.filter(x => G.includes(` ${x} `)).length >= t.length * 0.6; };
  F.forEach((f, i) => { f.p = (esGancho(f) ? 3 : 0) + (Number.isFinite(vs[i]) ? Math.max(-1.5, Math.min(2, (vs[i] - media) / 2)) : 0) + (/\d|\b(dos|tres|cuatro|cinco|diez|cien|mil|nunca|jamas|siempre)\b/.test(norma(f.texto)) ? 1 : 0) + (i === F.length - 1 && F.length > 2 ? 0.8 : 0); });
  const sel = [], max = Math.max(1, Math.floor(dura / 3.5));
  for (const f of F.filter(x => x.p >= 0.8 && x.t1 - x.t0 >= 0.5).sort((x, y) => y.p - x.p)) if (sel.length < max && sel.every(s => Math.abs(s.i - f.i) > 1)) sel.push(f);
  return sel.map((f, k) => {
    let palabra = -1, largo = 4; for (let i = f.a; i <= f.b; i++) { const n = norma(w[i].palabra); if (n.length >= largo && !VACIAS.has(n)) { largo = n.length; palabra = i; } }
    return { t0: Math.max(0, f.t0 - 0.05), t1: Math.min(dura, Math.max(f.t1 + 0.15, f.t0 + 0.9)), z: k ? 1.18 : 1.3, palabra };
  }).sort((x, y) => x.t0 - y.t0);
}

// Volumen (dB) por tramo del clip, medido sobre su propio audio.
function medirVolumen(ffmpeg, video, desde, dura) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-ss', String(desde), '-t', String(dura), '-i', video, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 28, windowsHide: true, timeout: 120000 }), b = r.stdout || Buffer.alloc(0), n = b.length >> 1;
  return (t0, t1) => { const a = Math.max(0, Math.floor(t0 * 8000)), z = Math.min(n, Math.floor(t1 * 8000)); if (z <= a) return null; let s = 0; for (let i = a; i < z; i++) { const x = b.readInt16LE(i * 2) / 32768; s += x * x; } return 10 * Math.log10(s / (z - a) + 1e-9); };
}

// Tarjeta transparente con los subtítulos (la misma función que los videos horizontales). El borde inferior de la tarjeta queda en y = ALTO - BAJO (en reposo).
// Flota: sube, baja y se inclina apenas, sin parar (ciclos distintos para que no se note la repetición).
const ANCHO = 900, ALTO = 420, BAJO = 70;
const flotar = t => ({ x: 7 * Math.sin(t * 1.5 + 1), y: 13 * Math.sin(t * 2.3), giro: 0.016 * Math.sin(t * 1.8 + 0.6) });
async function dibujarTarjetas(ffmpeg, { palabras, marcadas, dura, acento, salida, fps = 30, sinTarjeta = true }) {
  const { createCanvas } = require('@napi-rs/canvas'), CP = require('../lienzo/compilado'), estilo = require('../estilos/capitol');
  const s = CP.crearSubtitulos({ palabras, estilo, acento, claves: marcadas, anchoTexto: sinTarjeta ? 600 : 720, maxLineas: 2, ajustar: true, sinTarjeta, columna: () => ({ cx: ANCHO / 2, dy: ALTO - BAJO - CP.FOND, alpha: 1 }) });
  const c = createCanvas(ANCHO, ALTO), ctx = c.getContext('2d'), p = spawn(ffmpeg, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${ANCHO}x${ALTO}`, '-r', String(fps), '-i', '-', '-c:v', 'qtrle', '-pix_fmt', 'argb', salida], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let err = ''; p.stderr.on('data', d => { err += d; }); p.stdin.on('error', () => {});
  const fin = new Promise((ok, mal) => { p.on('error', mal); p.on('close', k => (k ? mal(new Error('subtítulos de la cita: ' + err.slice(0, 300))) : ok())); });
  for (let i = 0; i < Math.ceil(dura * fps) && p.exitCode === null; i++) {
    ctx.clearRect(0, 0, ANCHO, ALTO); const q = flotar(i / fps); ctx.save(); ctx.translate(ANCHO / 2 + q.x, ALTO - BAJO - 80 + q.y); ctx.rotate(q.giro); if (sinTarjeta) ctx.scale(1.3, 1.3); ctx.translate(-ANCHO / 2, -(ALTO - BAJO - 80)); s.dibujar(ctx, i / fps); ctx.restore();
    if (!p.stdin.write(Buffer.from(ctx.getImageData(0, 0, ANCHO, ALTO).data))) await Promise.race([new Promise(r => p.stdin.once('drain', r)), fin.catch(() => {})]);
  }
  p.stdin.end(); await fin; return salida;
}

module.exports = { palabrasDeTarjeta, frases, elegir, medirVolumen, dibujarTarjetas, flotar, ANCHO, ALTO, BAJO };
