// En vivo → citas (etapa 1). Graba un video o en vivo de YouTube en la mejor calidad, lo transcribe con Whisper LOCAL
// (palabras con tiempo), le pide a Gemini (solo texto) las citas con más potencial y recorta las primeras.
// Uso: node -r dotenv/config scripts/en-vivo-citas.js <link> [--nombre "X"] [--pais ecuador|mexico] [--recortes 3]
//        [--max 10] [--modelo large-v3-turbo] [--hasta-minutos N] [--desde-inicio] [--vad] [--carpeta <ruta>] [--sin-citas] [--parar-si <archivo>]
// Cada paso se salta si su archivo ya existe (se puede volver a correr tras un corte). Deja todo en
// data-motor/en-vivos/<fecha>-<nombre>/: video.*, audio.wav, transcripcion.json, citas.json, recortes/.
const fs = require('fs'), path = require('path');
const { infoDe, grabar, extraerAudio, archivoGrabado, calidadDe } = require('../envivo/grabar');
const { extraerCitas, mmss } = require('../envivo/citas');
const { recortar } = require('../envivo/recortar');
const { ejecutarWhisper } = require('../edl/tiemposPalabras');

const args = process.argv.slice(2);
const op = (k, d = null) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const tiene = k => args.includes('--' + k);
const url = args.find(a => /^https?:\/\//.test(a));
if (!url) { console.error('Uso: node -r dotenv/config scripts/en-vivo-citas.js <link> [--nombre X] [--pais ecuador|mexico] [--recortes 3] [--hasta-minutos N]'); process.exit(1); }

const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'en-vivo';
const log = (...a) => console.log(...a);

(async () => {
  const t0 = Date.now();
  log('Consultando el link…');
  const info = await infoDe(url);
  const nombre = op('nombre', info.canal || info.titulo);
  const pais = (op('pais', '') || '').toLowerCase();
  const carpeta = op('carpeta') || path.join(__dirname, '..', 'data-motor', 'en-vivos', `${new Date().toLocaleDateString('sv')}-${slug(nombre)}-${info.id}`);
  fs.mkdirSync(path.join(carpeta, 'recortes'), { recursive: true });
  log(`"${info.titulo}" de ${info.canal} — ${info.enVivo ? 'EN VIVO' : 'grabado'}${info.altura ? `, hasta ${info.altura}p` : ''}`);
  log('Carpeta: ' + carpeta);

  // 1) Grabar
  const hasta = op('hasta-minutos') ? Number(op('hasta-minutos')) : null;
  const video = archivoGrabado(path.join(carpeta, 'video')) || await grabar(url, path.join(carpeta, 'video'),
    { enVivo: info.enVivo, desdeInicio: tiene('desde-inicio'), hastaMinutos: hasta, log, parar: op('parar-si') ? () => fs.existsSync(op('parar-si')) : null });
  const cal = await calidadDe(video);
  log(`Video: ${path.basename(video)}${cal ? ` — ${cal.ancho}x${cal.alto} ${cal.fps} fps ${cal.codec}, ${Math.round(cal.duracion || 0)} s` : ''}`);

  // 2) Audio + Whisper (GPU si carga; si no, CPU)
  const wav = await extraerAudio(video, path.join(carpeta, 'audio.wav'));
  const fTrans = path.join(carpeta, 'transcripcion.json');
  let trans;
  if (fs.existsSync(fTrans)) trans = JSON.parse(fs.readFileSync(fTrans, 'utf8'));
  else {
    const tw = Date.now(); log(`Transcribiendo con Whisper (${op('modelo', process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo')})…`);
    trans = await ejecutarWhisper(wav, { modelo: op('modelo', process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo'), dispositivo: process.env.WHISPER_DEVICE || 'auto',
      vad: tiene('vad'), timeout: 6 * 3600000 });
    trans.fuente = { url, titulo: info.titulo, canal: info.canal, nombre, pais };
    fs.writeFileSync(fTrans, JSON.stringify(trans));
    log(`  ${trans.palabras.length} palabras en ${Math.round((Date.now() - tw) / 1000)} s (${trans.dispositivo})`);
  }
  if (tiene('sin-citas')) return log('Listo (sin citas).');

  // 3) Citas (Gemini solo con el texto)
  const fCitas = path.join(carpeta, 'citas.json');
  let r;
  if (fs.existsSync(fCitas)) r = JSON.parse(fs.readFileSync(fCitas, 'utf8'));
  else {
    log('Buscando citas (Gemini, solo texto)…');
    const x = await extraerCitas(trans, { max: Number(op('max', 10)), nombre, pais, log });
    r = { fuente: trans.fuente, video: path.basename(video), calidad: cal, creado: new Date().toISOString(), ...x };
    fs.writeFileSync(fCitas, JSON.stringify(r, null, 2));
  }
  r.citas.forEach(c => log(`  ${c.id} [${mmss(c.t0)}-${mmss(c.t1)}] (${c.puntaje}) ${c.tema}\n      «${c.texto.slice(0, 160)}»`));
  if (r.aviso) log('  aviso: ' + r.aviso);

  // 4) Recortes de prueba
  const n = Number(op('recortes', 3));
  for (const c of r.citas.slice(0, n)) {
    const sal = path.join(carpeta, 'recortes', `${c.id}.mp4`);
    if (fs.existsSync(sal)) continue;
    const x = await recortar(video, sal, c.t0, c.t1, { duracionTotal: cal && cal.duracion, libreAntes: c.libreAntes, libreDespues: c.libreDespues });
    log(`  recorte ${path.basename(sal)}: ${x.dura} s desde ${x.desde} s`);
  }
  log(`Listo en ${Math.round((Date.now() - t0) / 1000)} s.`);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
