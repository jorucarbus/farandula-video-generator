// En vivo → citas (etapa 1). Graba un video o en vivo de YouTube en la mejor calidad, lo transcribe con Whisper LOCAL
// (palabras con tiempo), le pide a Gemini (solo texto) las citas con más potencial y recorta las primeras.
// Uso: node -r dotenv/config scripts/en-vivo-citas.js <link> [--nombre "X"] [--pais ecuador|mexico] [--recortes 3]
//        [--max 10] [--modelo large-v3-turbo] [--hasta-minutos N] [--desde-inicio] [--vad] [--carpeta <ruta>] [--sin-citas] [--parar-si <archivo>]
// --podcast [--invitado "X"]: episodio YA publicado. Baja solo el audio, saca las citas y baja en video únicamente el tramo de cada una
// (envivo/podcast.js); si algún tramo no calza con el audio del episodio, baja el video completo (hasta 1080p).
// --momento <ISO con zona> --minutos N: tramo PASADO de un directo que sigue al aire (envivo/rebobinar.js); luego, igual que un en vivo.
// --momento … --minutos N --buscar "tema": solo el audio de esa ventana; deja en momentos.json los minutos que hablan del tema.
// Cada paso se salta si su archivo ya existe (se puede volver a correr tras un corte). Deja todo en
// data-motor/en-vivos/<fecha>-<nombre>/: video.*, audio.wav, transcripcion.json, citas.json, recortes/.
const fs = require('fs'), path = require('path');
const { infoDe, grabar, extraerAudio, archivoGrabado, calidadDe } = require('../envivo/grabar');
const { extraerCitas, mmss } = require('../envivo/citas');
const { recortar } = require('../envivo/recortar');
const POD = require('../envivo/podcast');
const FICHA = require('../envivo/ficha');
const REB = require('../envivo/rebobinar');
const VOC = require('../envivo/voces');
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

  const podcast = tiene('podcast'), invitado = op('invitado', '') || '';
  if (podcast && !POD.publicado(info.estado)) throw new Error('el episodio todavía no está publicado (estreno o directo en curso)');

  const ficha = podcast ? null : FICHA.para({ nombre, titulo: info.titulo }); // reality conocido: nombres bien escritos
  const momento = op('momento'), minutos = Number(op('minutos', 0));
  if (tiene('buscar')) {
    const tema = op('buscar'), fT = path.join(carpeta, 'transcripcion.json'), fA = path.join(carpeta, 'ventana.m4a'), fM = path.join(carpeta, 'momentos.json');
    if (!momento || !minutos || !tema) throw new Error('faltan --momento, --minutos o el tema');
    fs.rmSync(fM, { force: true });
    let t; try { t = JSON.parse(fs.readFileSync(fT, 'utf8')); } catch { /* primera búsqueda en esta ventana */ }
    if (!t) {
      log(`Bajando ${minutos} min de audio…`); await REB.bajar(url, 'audio', momento, minutos, fA + '.tmp', { log }); fs.renameSync(fA + '.tmp', fA);
      log('Transcribiendo con Whisper…'); t = await ejecutarWhisper(await extraerAudio(fA, path.join(carpeta, 'ventana.wav')), { modelo: process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo', dispositivo: process.env.WHISPER_DEVICE || 'auto', vad: true, timeout: 3 * 3600000 });
      t.fuente = { url, titulo: info.titulo, canal: info.canal, nombre, pais, momento }; fs.writeFileSync(fT, JSON.stringify(t));
    }
    for (const f of [fA, path.join(carpeta, 'ventana.wav')]) fs.rmSync(f, { force: true });
    log(`Buscando «${tema}» en ${t.palabras.length} palabras (modelo local)…`);
    const ms = (await REB.buscarTema(VOC.grafiasEnPalabras(t.palabras, FICHA.grafias(ficha)), tema, { log, contexto: FICHA.paraModelo(ficha) })).map(m => ({ ...m, inicio: new Date(Date.parse(momento) + m.t0 * 1000).toISOString() }));
    fs.writeFileSync(fM, JSON.stringify({ tema, momentos: ms }, null, 1));
    ms.forEach(m => log(`  ${m.inicio} (${Math.round((m.t1 - m.t0) / 60)} min, ${m.puntaje}/10) «${m.frase}»`));
    return log(`Listo en ${Math.round((Date.now() - t0) / 1000)} s: ${ms.length} momento(s).`);
  }

  // 1) Grabar (podcast: solo el audio, si aún hace falta)
  if (momento && !archivoGrabado(path.join(carpeta, 'video'))) { log(`Bajando ${minutos} min desde ${momento}…`); await REB.bajarVideo(url, momento, minutos, carpeta, { log }); }
  const hasta = op('hasta-minutos') ? Number(op('hasta-minutos')) : null;
  let video = archivoGrabado(path.join(carpeta, 'video')) || (podcast ? null : await grabar(url, path.join(carpeta, 'video'),
    { enVivo: info.enVivo, desdeInicio: tiene('desde-inicio'), hastaMinutos: hasta, log, parar: op('parar-si') ? () => fs.existsSync(op('parar-si')) : null }));
  let cal = video ? await calidadDe(video) : null;
  if (video) log(`Video: ${path.basename(video)}${cal ? ` — ${cal.ancho}x${cal.alto} ${cal.fps} fps ${cal.codec}, ${Math.round(cal.duracion || 0)} s` : ''}`);

  // 2) Audio + Whisper (GPU si carga; si no, CPU)
  const fTrans = path.join(carpeta, 'transcripcion.json');
  const audio = () => { if (!podcast || video) return extraerAudio(video, path.join(carpeta, 'audio.wav')); log('Bajando el audio…'); return POD.bajarAudio(url, carpeta); };
  const wav = podcast && fs.existsSync(fTrans) ? null : await audio();
  let trans;
  if (fs.existsSync(fTrans)) trans = JSON.parse(fs.readFileSync(fTrans, 'utf8'));
  else {
    const tw = Date.now(); log(`Transcribiendo con Whisper (${op('modelo', process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo')})…`);
    trans = await ejecutarWhisper(wav, { modelo: op('modelo', process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo'), dispositivo: process.env.WHISPER_DEVICE || 'auto',
      vad: tiene('vad'), timeout: 6 * 3600000 });
    trans.fuente = { url, titulo: info.titulo, canal: info.canal, nombre, pais, ...(momento ? { momento, fecha: momento.slice(0, 10) } : {}), ...(podcast ? { tipo: 'podcast', publicado: info.publicado, invitado } : {}) };
    fs.writeFileSync(fTrans, JSON.stringify(trans));
    log(`  ${trans.palabras.length} palabras en ${Math.round((Date.now() - tw) / 1000)} s (${trans.dispositivo})`);
  }
  if (tiene('sin-citas')) return log('Listo (sin citas).');

  // 3) Citas (Gemini solo con el texto)
  // podcast: las citas esperan en citas.parcial.json hasta tener su video (si se corta, los tramos ya bajados siguen siendo de esas citas)
  const fCitas = path.join(carpeta, 'citas.json'), fParcial = path.join(carpeta, 'citas.parcial.json');
  let r;
  if (fs.existsSync(fCitas) || (podcast && fs.existsSync(fParcial))) r = JSON.parse(fs.readFileSync(fs.existsSync(fCitas) ? fCitas : fParcial, 'utf8'));
  else {
    // Podcast: quién habla en cada parte, en la PC y gratis. Si no está instalado o falla, el análisis sigue sin voces.
    if (podcast && !(VOC.leer(carpeta) || {}).porPalabra) {
      if (!VOC.disponible()) log('Sin separación de voces (no está instalada).');
      else { log('Separando las voces (local)…'); try { await VOC.separar(carpeta, { audio: video ? null : (wav || await audio()), tr: trans, log }); } catch (e) { log('  no se pudieron separar las voces: ' + e.message); } }
    }
    if (podcast) VOC.preparar(trans, carpeta); else if (ficha) trans.palabras = VOC.grafiasEnPalabras(trans.palabras, FICHA.grafias(ficha));
    log('Buscando citas (Gemini, solo texto)…');
    const x = await extraerCitas(trans, { max: Number(op('max', 10)), nombre, pais, log, elenco: FICHA.paraModelo(ficha), podcast: podcast ? { invitado, titulo: info.titulo, descripcion: info.descripcion, publicado: info.publicado } : null });
    r = { fuente: trans.fuente, video: video ? path.basename(video) : null, calidad: cal, creado: new Date().toISOString(), ...x };
    fs.writeFileSync(podcast ? fParcial : fCitas, JSON.stringify(r, null, 2));
  }
  r.citas.forEach(c => log(`  ${c.id} [${mmss(c.t0)}-${mmss(c.t1)}] (${c.puntaje}) ${c.habla ? `[${c.habla.rol}${c.habla.nombre ? ': ' + c.habla.nombre : ''}${c.habla.seguro ? '' : ', por confirmar'}] ` : ''}${c.tema}\n      «${c.texto.slice(0, 160)}»`));
  if (r.aviso) log('  aviso: ' + r.aviso);

  // 3b) Podcast: el video de cada cita
  if (podcast && !video && r.citas.length) {
    log('Bajando el video de cada cita…');
    const faltan = r.citas.some(c => !POD.videoDeCita(carpeta, c.id));
    const malas = faltan ? await POD.bajarTramos(url, carpeta, r.citas, await audio(), { duracion: trans.duracion, log }) : [];
    if (malas.length) {
      r.avisoVideo = `${malas.length} tramo(s) no fiables: se bajó el video completo`; log('  ' + r.avisoVideo);
      video = await grabar(url, path.join(carpeta, 'video'), { log, formato: POD.FORMATO }); r.video = path.basename(video);
    }
    r.calidad = cal = await calidadDe(POD.videoDeCita(carpeta, r.citas[0].id).ruta);
  }

  // 4) Audio de cada cita para elegir (nota de voz: rápido y liviano; el video se corta recién al pedir la noticia, con el tramo ya ajustado)
  const n = Number(op('recortes', 3));
  for (const c of r.citas.slice(0, n)) {
    const sal = path.join(carpeta, 'recortes', `${c.id}.ogg`);
    if (fs.existsSync(sal) || fs.existsSync(path.join(carpeta, 'recortes', `${c.id}.mp4`))) continue;
    const v = podcast ? POD.videoDeCita(carpeta, c.id) : { ruta: video, base: 0 }; if (!v || !v.ruta) continue;
    try { const x = await require('../envivo/ajusteCita').audioCita(v.ruta, v.base, c, sal, { duracionTotal: podcast ? trans.duracion : cal && cal.duracion }); log(`  audio ${path.basename(sal)}: ${x.dura} s desde ${x.desde} s`); } catch (e) { log(`  audio ${c.id}: ${e.message}`); }
  }
  if (podcast) { fs.writeFileSync(fCitas, JSON.stringify(r, null, 2)); for (const f of ['audio.wav', 'citas.parcial.json']) fs.rmSync(path.join(carpeta, f), { force: true }); }
  log(`Listo en ${Math.round((Date.now() - t0) / 1000)} s.`);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
