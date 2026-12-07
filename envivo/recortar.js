// Recorta una cita del video grabado con un margen corto (para no comerse la primera ni la última sílaba).
// Re-codifica: cortar con "-c copy" salta al keyframe más cercano y mueve el inicio hasta varios segundos.
const fs = require('fs');
const { execFile } = require('child_process');
const FFMPEG = process.env.FFMPEG_GRABAR || 'ffmpeg';

// libreAntes/libreDespues: fin de la palabra anterior / inicio de la siguiente (de citas.js). El margen no las cruza,
// pero siempre deja al menos `minimo` s para no comerse la sílaba que Whisper marcó justo en el borde.
function tramo(t0, t1, { antes = 0.35, despues = 0.5, minimo = 0.12, duracionTotal = null, libreAntes = null, libreDespues = null } = {}) {
  let a = t0 - antes, b = t1 + despues;
  if (libreAntes != null) a = Math.max(a, Math.min(libreAntes, t0 - minimo));
  if (libreDespues != null) b = Math.min(b, Math.max(libreDespues, t1 + minimo));
  a = Math.max(0, a); if (duracionTotal) b = Math.min(duracionTotal, b);
  return { desde: +a.toFixed(3), dura: +(b - a).toFixed(3) };
}

function argsRecorte(video, salida, { desde, dura }) {
  return ['-y', '-v', 'error', '-ss', String(desde), '-i', video, '-t', String(dura),
    '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', salida];
}

// base: segundo de la grabación original en que empieza `video` (los tramos de podcast no empiezan en 0).
function recortar(video, salida, t0, t1, { ffmpeg = FFMPEG, base = 0, ...op } = {}) {
  const tr = tramo(t0, t1, op);
  return new Promise((resolve, reject) => execFile(ffmpeg, argsRecorte(video, salida, { ...tr, desde: +Math.max(0, tr.desde - base).toFixed(3) }), { timeout: 600000 },
    (err, _o, stderr) => (err || !fs.existsSync(salida)) ? reject(new Error('ffmpeg recorte: ' + String(stderr || (err && err.message)).slice(-300))) : resolve({ salida, ...tr })));
}

module.exports = { tramo, argsRecorte, recortar };
