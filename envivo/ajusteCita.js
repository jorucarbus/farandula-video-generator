// Alargar o acortar una cita ya elegida, de frase en frase, sobre las palabras de Whisper (con su tiempo exacto).
// Lo que se escucha en la tarjeta de Telegram es EXACTAMENTE el tramo que después se corta: los dos usan recortar.tramo().
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { inicioReal, finReal } = require('./citas');
const { tramo } = require('./recortar');

const PAUSA = 0.35, MIN_PALABRAS = 4;
const finDeFrase = w => /[.?!…;:,]["»”)]?$/.test(String(w || '').trim());

// Índices de la primera y la última palabra de la cita en la transcripción completa (por tiempo, no por índice guardado:
// citas.json se arma sobre una lista filtrada).
function indices(palabras, cita) {
  let a = palabras.findIndex(p => (p.s + p.e) / 2 >= cita.t0 - 0.05), b = -1;
  for (let i = palabras.length - 1; i >= 0; i--) if ((palabras[i].s + palabras[i].e) / 2 <= cita.t1 + 0.05) { b = i; break; }
  if (a < 0 || b < a) return null;
  return { a, b };
}

// ¿Empieza una frase en la palabra i? (pausa antes o la anterior cierra con puntuación)
const empieza = (P, i) => i <= 0 || finDeFrase(P[i - 1].w) || P[i].s - P[i - 1].e >= PAUSA;

// lado 'ini' | 'fin', paso -1 (hacia atrás en el tiempo) | +1 (hacia adelante). Se mueve hasta el próximo borde de frase,
// al menos 2 palabras, sin pasarse de `desde`/`hasta` (segundos de video disponibles) ni dejar la cita con menos de 4 palabras.
function ajustar(palabras, cita, lado, paso, { desde = 0, hasta = Infinity } = {}) {
  const P = palabras.filter(p => p.w && Number.isFinite(p.s)), ix = indices(P, cita); if (!ix) throw new Error('no ubico la cita en la transcripción');
  let { a, b } = ix;
  const ok = i => i >= 0 && i < P.length && P[i].s - 0.4 >= desde && P[i].e + 0.5 <= hasta; // con el margen del corte
  const termina = i => i + 1 >= P.length || finDeFrase(P[i].w) || P[i + 1].s - P[i].e >= PAUSA;
  // avanza de a una palabra mientras se pueda; se detiene en el primer borde de frase después de al menos 2 palabras
  const mover = (i, d, puede, para) => { let n = 0; for (;;) { const j = i + d; if (!puede(j)) break; i = j; n++; if (n >= 2 && para(i)) break; } return { i, n }; };
  let r;
  if (lado === 'ini' && paso < 0) { r = mover(a, -1, ok, i => empieza(P, i)); if (!r.n) throw new Error(a > 0 ? 'no hay más grabado antes' : 'ya empieza al inicio'); a = r.i; }
  else if (lado === 'ini') { r = mover(a, 1, j => b - j + 1 >= MIN_PALABRAS, i => empieza(P, i)); if (!r.n) throw new Error('ya está en lo mínimo'); a = r.i; }
  else if (paso > 0) { r = mover(b, 1, ok, termina); if (!r.n) throw new Error(b + 1 < P.length ? 'no hay más grabado después' : 'ya termina al final'); b = r.i; }
  else { r = mover(b, -1, j => j - a + 1 >= MIN_PALABRAS, termina); if (!r.n) throw new Error('ya está en lo mínimo'); b = r.i; }
  const t0 = inicioReal(P[a]), t1 = finReal(P[b]);
  return { t0, t1, duracion: +(t1 - t0).toFixed(2), libreAntes: a > 0 ? P[a - 1].e : 0, libreDespues: b + 1 < P.length ? P[b + 1].s : null,
    texto: P.slice(a, b + 1).map(p => p.w).join(' ').replace(/\s+/g, ' ').trim() };
}

// Aplica el ajuste en la cita (guarda el original la primera vez).
function aplicar(cita, nuevo) {
  if (!cita.original) cita.original = { t0: cita.t0, t1: cita.t1, texto: cita.texto, duracion: cita.duracion };
  Object.assign(cita, nuevo, { ajustada: true });
  return cita;
}

// Segundos del episodio que cubre el archivo de video (un podcast solo tiene el tramo bajado alrededor de la cita).
function cobertura(video, base, { ffprobe = process.env.FFPROBE || 'ffprobe' } = {}) {
  try {
    const d = Number(require('child_process').execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).trim());
    return Number.isFinite(d) && d > 0 ? { desde: base, hasta: base + d } : { desde: base, hasta: Infinity };
  } catch { return { desde: base, hasta: Infinity }; }
}

// Audio de la cita (nota de voz, opus): mismo tramo y mismos márgenes que el corte del video.
function argsAudio(video, salida, { desde, dura }) {
  return ['-y', '-v', 'error', '-ss', String(desde), '-i', video, '-t', String(dura), '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', salida];
}
function audioCita(video, base, cita, salida, { ffmpeg = process.env.FFMPEG_GRABAR || 'ffmpeg', duracionTotal = null } = {}) {
  const t = tramo(cita.t0, cita.t1, { libreAntes: cita.libreAntes, libreDespues: cita.libreDespues, duracionTotal });
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  return new Promise((ok, mal) => execFile(ffmpeg, argsAudio(video, salida, { desde: +Math.max(0, t.desde - base).toFixed(3), dura: t.dura }), { timeout: 120000, windowsHide: true },
    (e, _o, se) => (e || !fs.existsSync(salida) ? mal(new Error('ffmpeg audio: ' + String(se || (e && e.message)).slice(-200))) : ok({ salida, ...t }))));
}

module.exports = { ajustar, aplicar, indices, cobertura, audioCita, argsAudio, finDeFrase };
