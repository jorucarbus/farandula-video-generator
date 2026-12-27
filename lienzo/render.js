// Renderer de escenas: dibuja cada cuadro con canvas (fondo crema + elementos activos + subtítulos arriba) y lo envía
// como video crudo a ffmpeg, que lo codifica y le pone la voz. Sin archivos intermedios por cuadro.
const { spawn } = require('child_process');
const { once } = require('events');
const { createCanvas } = require('@napi-rs/canvas');
const { registrarFuentes, acotar } = require('../overlay/animacion');
const B = require('./base');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mezclar, escribirWav } = require('./sonidos');

// Compresión en la RTX (NVENC) si hay: medido 2026-12-27, 20 s de video 1080x1920 en 2,7 s contra 4,6 s de libx264, calidad igual
// (SSIM 0,987 contra 0,985) y deja el procesador libre para dibujar los cuadros. RENDER_GPU=no vuelve a libx264. Se prueba una vez por proceso.
let NVENC = null;
function hayNvenc(ffmpeg) {
  if (NVENC !== null) return NVENC;
  if (process.env.RENDER_GPU === 'no') return (NVENC = false);
  const r = require('child_process').spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1080x1920:d=0.2', '-c:v', 'h264_nvenc', '-f', 'null', '-'], { windowsHide: true, timeout: 20000 });
  return (NVENC = r.status === 0);
}
const compresion = (ffmpeg, crf) => (hayNvenc(ffmpeg) ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crf + 3), '-b:v', '0', '-spatial-aq', '1'] : ['-c:v', 'libx264', '-crf', String(crf), '-preset', 'veryfast']);

// elementos: salida de lienzo/elementos.js; subtitulos: salida de crearSubtitulos; opciones.alCuadro(i,n) para progreso.
async function renderizar({ musica = null, w = 1080, h = 1920, fps = 30, duracion, audio, salida, estilo, subtitulos, elementos = [], crf = 20, sonidos = true, alCuadro = null, portada = null, ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static') }) {
  registrarFuentes(estilo);
  const u = Math.min(w, h), n = Math.ceil(duracion * fps);
  for (const el of elementos) if (el.preparar) await el.preparar({ w, h, fps });
  await require('./plantillas').cerrarNavegador(); // las plantillas ya quedaron grabadas en caché
  const canvas = createCanvas(w, h), ctx = canvas.getContext('2d');
  const imgPortada = portada ? await require('@napi-rs/canvas').loadImage(Buffer.isBuffer(portada) ? portada : fs.readFileSync(portada)) : null; // PNG 9:16 que se incrusta en el primer cuadro
  // Efectos de sonido: cada elemento declara sus eventos; se sintetiza una pista y se mezcla bajo la voz.
  let wav = null;
  const eventos = sonidos ? elementos.flatMap(e => e.eventos || []).filter(e => e.t >= 0 && e.t < duracion) : [];
  if (eventos.length) wav = escribirWav(path.join(os.tmpdir(), `sfx_${process.pid}_${Date.now()}.wav`), mezclar(eventos, duracion, estilo.sonido || {}));
  const conVoz = Boolean(audio), conSfx = Boolean(wav), conMus = Boolean(musica), nAud = [conVoz, conSfx, conMus].filter(Boolean).length;
  // Entradas de audio en orden: voz (1), efectos (2), música (3) — solo las que existan. Voz y efectos se mezclan sin normalizar (amix normalize=0 no baja la voz); la música llega ya con su ganancia y fundidos.
  const idx = {}; let ia = 1; for (const [k, ok] of [['voz', conVoz], ['sfx', conSfx], ['mus', conMus]]) if (ok) idx[k] = ia++;
  const fc = nAud > 1 ? ['-filter_complex', Object.entries(idx).map(([k, i]) => `[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo[${k}]`).join(';') + ';' + Object.keys(idx).map(k => `[${k}]`).join('') + `amix=inputs=${nAud}:duration=first:dropout_transition=0:normalize=0[a]`, '-map', '0:v', '-map', '[a]'] : [];
  const args = ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', '-',
    ...(conVoz ? ['-i', audio] : []), ...(conSfx ? ['-i', wav] : []), ...(conMus ? ['-i', musica] : []), ...(nAud ? ['-t', String(duracion)] : []), ...fc,
    ...compresion(ffmpeg, crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...(nAud ? ['-c:a', 'aac', '-b:a', '160k'] : []), salida];
  const ff = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = ''; ff.stderr.on('data', d => { err += d; });
  const fin = new Promise((res, rej) => { ff.on('close', c => (c === 0 ? res() : rej(new Error(`ffmpeg: ${err.slice(-500)}`)))); ff.on('error', rej); });
  const T = { dibujo: 0, copia: 0, espera: 0 }, ahora = () => Number(process.hrtime.bigint()) / 1e6, t00 = ahora();
  try {
    for (let i = 0; i < n; i++) {
      const t = i / fps, a0 = ahora();
      B.fondo(ctx, w, h, estilo);
      const fl = estilo.movimiento.flote;
      for (const [k, el] of elementos.entries()) {
        if (t < el.t0 || t >= el.t1) continue;
        const salida_ = acotar((el.t1 - t) / 0.18); // sale con un fundido rápido
        ctx.save(); ctx.globalAlpha = salida_;
        if (fl && el.flota !== false) { // flote: sube/baja + leve giro alrededor del centro del escenario
          const fase = k * 1.9, dy = Math.sin(Math.PI * 2 * (t / fl.periodo) + fase) * fl.amp * u, giro = Math.sin(Math.PI * 2 * (t / (fl.periodo * 1.37)) + fase + 1) * fl.giroGrados * Math.PI / 180;
          ctx.translate(w / 2, h * 0.55 + dy); ctx.rotate(giro); ctx.translate(-w / 2, -h * 0.55);
        }
        await el.dibujar(ctx, { t: t - el.t0, tAbs: t, w, h, u, estilo });
        ctx.restore();
      }
      if (subtitulos) subtitulos.dibujar(ctx, t);
      if (imgPortada && i === 0) ctx.drawImage(imgPortada, 0, 0, w, h); // frame 0: la portada tapa todo
      const a1 = ahora(); const buf = canvas.data(); const a2 = ahora(); // canvas.data() ya devuelve una copia propia: no hace falta copiarla otra vez
      if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
      T.dibujo += a1 - a0; T.copia += a2 - a1; T.espera += ahora() - a2;
      if (alCuadro && i % 30 === 0) alCuadro(i, n);
    }
    ff.stdin.end();
    await fin;
    if (process.env.RENDER_TIEMPOS) console.log(`
TIEMPOS ${n} cuadros: total ${((ahora() - t00) / 1000).toFixed(1)}s · dibujo ${(T.dibujo / 1000).toFixed(1)}s · copia ${(T.copia / 1000).toFixed(1)}s · esperando a ffmpeg ${(T.espera / 1000).toFixed(1)}s`);
  } catch (e) { try { ff.kill(); } catch {} throw e; } finally { for (const el of elementos) if (el.limpiar) el.limpiar(); if (wav) try { fs.unlinkSync(wav); } catch {} }
  return salida;
}

module.exports = { renderizar };
