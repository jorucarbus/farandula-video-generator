// Empalma la cita del en vivo (video + audio original) en el video narrativo ya renderizado, justo después de la frase que la
// presenta (la que termina en ':'). Lo corre noticia-a-video.js al final cuando el guion trae `cita`.
// Uso: node scripts/insertar-cita.js --guion noticias/<n>/guion.json --palabras noticias/<n>/palabras.json --video renders/<n>.mp4
// Si el video ya tiene la cita (marca <video>.cita.json con el mismo tamaño) no hace nada.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const NC = require('../envivo/noticiaCita'), { tramo } = require('../envivo/recortar');
const RAIZ = path.join(__dirname, '..');
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
const FFMPEG = process.env.FFMPEG_GRABAR || 'ffmpeg';

const g = JSON.parse(fs.readFileSync(arg('--guion'), 'utf8')), voz = JSON.parse(fs.readFileSync(arg('--palabras'), 'utf8')), video = arg('--video');
if (!g.cita) { console.log('El guion no tiene cita: nada que insertar.'); process.exit(0); }
const marca = video + '.cita.json';
try { const m = JSON.parse(fs.readFileSync(marca, 'utf8')); if (m.tam === fs.statSync(video).size) { console.log('La cita ya está insertada en este video.'); process.exit(0); } } catch { /* primera vez */ }

const dEV = path.join(RAIZ, 'data-motor', 'en-vivos', path.basename(g.cita.envivo));
const { cita, tr, fuente, video: grabacion, base } = NC.datosCita(dEV, g.cita.id);
if (!grabacion || !fs.existsSync(grabacion)) throw new Error('ya no está la grabación del en vivo (¿se archivó?): ' + dEV);
const p = NC.puntoDeInsercion(g.script, cita), tc = NC.tiempoDeCorte(g.script, voz, p.palabrasAntes);
const tr2 = tramo(cita.t0, cita.t1, { libreAntes: cita.libreAntes, libreDespues: cita.libreDespues, duracionTotal: tr.duracion });
const palabrasCita = (tr.palabras || []).filter(w => w.s >= cita.t0 - 0.05 && w.e <= cita.t1 + 0.05);
const enArchivo = +Math.max(0, tr2.desde - base).toFixed(3); // un podcast solo tiene el tramo de la cita: su segundo 0 es `base`
console.log(`CITA ${cita.id}: ${tr2.dura.toFixed(1)} s del ${NC.esPodcast(fuente) ? 'podcast' : 'en vivo'}, entra a los ${tc.toFixed(2)} s (${p.motivo}, tras ${p.palabrasAntes} palabras)`);

const tmp = path.join(RAIZ, 'data-motor', 'tmp', 'cita-' + process.pid); fs.mkdirSync(tmp, { recursive: true });
try {
  const salida = path.join(tmp, 'con-cita.mp4');
  let recorte = null;
  try {
    const r = require('child_process').spawnSync(FFMPEG, NC.argsCropdetect(grabacion, enArchivo, tr2.dura, NC.esPodcast(fuente) ? 17 : 24), { encoding: 'utf8', timeout: 120000 });
    const dim = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', grabacion], { encoding: 'utf8' }).trim().split(',').map(Number);
    recorte = NC.recorteDeBordes(r.stderr, dim[0], dim[1], NC.esPodcast(fuente) ? 0.7 : undefined); if (recorte) console.log(`  bordes negros quitados: ${recorte}`);
  } catch { /* sin recorte */ }
  let dimC = null; try { const d = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', grabacion], { encoding: 'utf8' }).trim().split(',').map(Number); const c = recorte && recorte.match(/crop=(\d+):(\d+)/); dimC = c ? [Number(c[1]), Number(c[2])] : d; } catch { /* sin medidas */ }
  fs.writeFileSync(path.join(tmp, 'cita.ass'), NC.assCita(NC.pintarVoces(NC.bloquesCita(palabrasCita, tr2.desde), g.cita.persona), { rotulo: NC.rotuloDe(fuente, g.cita.persona), dura: tr2.dura, margen: NC.margenSubtitulos(...(dimC || [])) }));
  // la cita suena al mismo nivel que la narración (voz + música) del video, no más fuerte
  let nivel = -16; try { const r = require('child_process').spawnSync(FFMPEG, ['-hide_banner', '-i', video, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', timeout: 300000 }); const m = [...String(r.stderr).matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop(); if (m) nivel = Number(m[1]) + 1; } catch { /* nivel por defecto */ }
  console.log(`  nivel de la cita: ${nivel.toFixed(1)} LUFS (narración ${(nivel - 1).toFixed(1)})`);
  execFileSync(FFMPEG, NC.argsEmpalme({ narrado: path.resolve(video), grabacion: path.resolve(grabacion), tc, desde: enArchivo, dura: tr2.dura, ass: 'cita.ass', recorte, nivel, fontsdir: path.relative(tmp, path.join(RAIZ, 'assets', 'fuentes')), salida }), { cwd: tmp, stdio: ['ignore', 'inherit', 'inherit'], timeout: 1800000 });
  fs.copyFileSync(salida, video);
  fs.writeFileSync(marca, JSON.stringify({ tam: fs.statSync(video).size, cita: cita.id, tc, dura: tr2.dura, motivo: p.motivo, fecha: new Date().toISOString() }, null, 1));
  // ya se usó: el archivador puede guardar la grabación en Telegram cuando la dueña lo pida
  fs.writeFileSync(path.join(dEV, 'usado.json'), JSON.stringify({ marcado: new Date().toISOString(), por: path.basename(video), cita: cita.id, persona: g.cita.persona || undefined }));
  console.log(`Cita insertada → ${path.relative(RAIZ, video)}`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
