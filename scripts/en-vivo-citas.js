// En vivo → citas (etapa 1). Graba un video o en vivo de YouTube en la mejor calidad, lo transcribe con Whisper LOCAL
// (palabras con tiempo), le pide a Gemini (solo texto) las citas con más potencial y recorta las primeras.
// Uso: node -r dotenv/config scripts/en-vivo-citas.js <link> [--nombre "X"] [--pais ecuador|mexico] [--recortes 3]
//        [--max 10] [--modelo large-v3-turbo] [--hasta-minutos N] [--desde-inicio] [--vad] [--carpeta <ruta>] [--sin-citas] [--parar-si <archivo>]
// --podcast [--invitado "X"]: episodio YA publicado. Baja solo el audio, saca las citas y baja en video únicamente el tramo de cada una
// (envivo/podcast.js); si algún tramo no calza con el audio del episodio, baja el video completo (hasta 1080p).
// --al-paso <s>: en un directo, cada <s> segundos transcribe lo nuevo y avisa al gestor las citas fuertes (envivo/alPaso.js).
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
      // Huella: el fragmento que mostró el TikTok, buscado por cómo suena (sirve con gritos o música, sin palabras).
      const h = tiene('huella') ? require('../envivo/huella').buscar(op('huella'), fA, { log }) : null;
      if (h && h.hallado) {
        const ms = [{ t0: h.desde, t1: h.hasta, puntaje: 10, orden: 10, huella: true, frase: `suena igual que el fragmento del TikTok (${Math.round(h.hasta - h.desde)} s, ${h.votos} coincidencias)`, inicio: new Date(Date.parse(momento) + h.desde * 1000).toISOString() }];
        fs.writeFileSync(fM, JSON.stringify({ tema, momentos: ms }, null, 1)); fs.rmSync(fA, { force: true });
        return log(`Listo en ${Math.round((Date.now() - t0) / 1000)} s: el fragmento del TikTok está en ${ms[0].inicio}.`);
      }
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
  const modeloW = op('modelo', process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo'), dispW = process.env.WHISPER_DEVICE || 'auto';
  const fuenteViva = { url, titulo: info.titulo, canal: info.canal, nombre, pais };
  // Al paso: solo en un directo que se está grabando ahora (no podcast, ni momento pasado, ni búsqueda).
  const alPaso = info.enVivo && !podcast && !momento && Number(op('al-paso', 0)) > 0 && !archivoGrabado(path.join(carpeta, 'video')) ? require('../envivo/alPaso').crearAlPaso({
    carpeta, cada: Number(op('al-paso')), fuente: fuenteViva, log,
    archivo: () => archivoGrabado(path.join(carpeta, 'video')),
    transcribir: wav => ejecutarWhisper(wav, { modelo: modeloW, dispositivo: dispW, vad: true, timeout: 900000 }).then(t => ({ palabras: ficha ? VOC.grafiasEnPalabras(t.palabras, FICHA.grafias(ficha)) : t.palabras })),
    buscar: t => extraerCitas(t, { max: 4, nombre, pais, elenco: FICHA.paraModelo(ficha) }),
    avisar: ids => fetch(`http://127.0.0.1:${process.env.GESTOR_PUERTO || 3100}/api/envivo-al-paso`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ carpeta: path.basename(carpeta), ids }), signal: AbortSignal.timeout(60000) }).then(r => { if (!r.ok) throw new Error('gestor ' + r.status); }),
  }).empezar() : null;
  if (alPaso) log(`Citas al paso: cada ${op('al-paso')} s se revisa lo nuevo`);
  let video = archivoGrabado(path.join(carpeta, 'video')) || (podcast ? null : await grabar(url, path.join(carpeta, 'video'),
    { enVivo: info.enVivo, desdeInicio: tiene('desde-inicio'), hastaMinutos: hasta, log, parar: op('parar-si') ? () => fs.existsSync(op('parar-si')) : null }));
  if (alPaso) await alPaso.parar();
  let cal = video ? await calidadDe(video) : null;
  if (video) log(`Video: ${path.basename(video)}${cal ? ` — ${cal.ancho}x${cal.alto} ${cal.fps} fps ${cal.codec}, ${Math.round(cal.duracion || 0)} s` : ''}`);

  // 2) Audio + Whisper (GPU si carga; si no, CPU)
  const fTrans = path.join(carpeta, 'transcripcion.json');
  const audio = () => { if (!podcast || video) return extraerAudio(video, path.join(carpeta, 'audio.wav')); log('Bajando el audio…'); return POD.bajarAudio(url, carpeta); };
  const previa = fs.existsSync(fTrans) ? JSON.parse(fs.readFileSync(fTrans, 'utf8')) : null;
  const wav = (podcast || (previa && previa.parcial)) && previa ? null : await audio();
  let trans;
  if (previa && previa.parcial && video) {
    // lo acumulado al paso + solo lo que faltó al final (no se vuelve a transcribir el directo entero)
    const AP = require('../envivo/alPaso'), cola = path.join(carpeta, 'cola.wav');
    await new Promise((ok, mal) => require('child_process').execFile(process.env.FFMPEG_GRABAR || 'ffmpeg', AP.argsTrozo(video, previa.hasta, cola), { timeout: 600000 }, e => (e ? mal(e) : ok())));
    const dura = Math.max(0, (fs.statSync(cola).size - 44) / 32000), t = dura > 1 ? await ejecutarWhisper(cola, { modelo: modeloW, dispositivo: dispW, vad: true, timeout: 3600000 }) : { palabras: [] };
    const r = AP.sumarTrozo(previa.palabras, (ficha ? VOC.grafiasEnPalabras(t.palabras, FICHA.grafias(ficha)) : t.palabras), previa.hasta, dura + 1);
    fs.rmSync(cola, { force: true });
    trans = { ...previa, palabras: r.palabras, duracion: cal && cal.duracion || r.hasta, fuente: { ...fuenteViva, ...(previa.fuente || {}) }, dispositivo: t.dispositivo || previa.dispositivo };
    delete trans.parcial; delete trans.hasta; fs.writeFileSync(fTrans, JSON.stringify(trans));
    log(`  transcripción al paso + cola de ${Math.round(dura)} s: ${trans.palabras.length} palabras`);
  } else if (previa) trans = previa;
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
  const yaCitas = fs.existsSync(fCitas) ? JSON.parse(fs.readFileSync(fCitas, 'utf8')) : null;
  if ((yaCitas && !yaCitas.alPaso) || (podcast && !yaCitas && fs.existsSync(fParcial))) r = yaCitas || JSON.parse(fs.readFileSync(fParcial, 'utf8'));
  else {
    // Podcast: quién habla en cada parte, en la PC y gratis. Si no está instalado o falla, el análisis sigue sin voces.
    if (podcast && !(VOC.leer(carpeta) || {}).porPalabra) {
      if (!VOC.disponible()) log('Sin separación de voces (no está instalada).');
      else { log('Separando las voces (local)…'); try { await VOC.separar(carpeta, { audio: video ? null : (wav || await audio()), tr: trans, log }); } catch (e) { log('  no se pudieron separar las voces: ' + e.message); } }
    }
    if (podcast) VOC.preparar(trans, carpeta); else if (ficha) trans.palabras = VOC.grafiasEnPalabras(trans.palabras, FICHA.grafias(ficha));
    // PREFILTRO LOCAL (envivo/prefiltro.js, Qwen3 8B en Ollama, gratis): en vivos de 30 min o más (realitys, transmisiones largas) solo
    // los bloques de 60 s con algo citable (umbral 6, medido en docs/informe-local-2026-12-06.md) van a Gemini. Sin Ollama, va todo como antes.
    // PREFILTRO=0 lo apaga. Los podcasts no pasan por aquí: una entrevista es casi toda citable.
    let transG = trans;
    if (!podcast && process.env.PREFILTRO !== '0' && (trans.duracion || 0) >= 1800 && await require('../memoria/ollama').disponible('qwen3:8b')) {
      try {
        const PF = require('../envivo/prefiltro'), bs = PF.bloques(trans.palabras), t0 = Date.now(); log(`Prefiltro local: ${bs.length} bloques de 60 s…`);
        const el = PF.elegir(await PF.puntuar(bs), { umbral: 6 }), pal = PF.palabrasEn(trans.palabras, el.tramos);
        if (pal.length >= 20) { transG = { ...trans, palabras: pal }; log(`  queda ${Math.round(el.fraccionQueda * 100)} % del en vivo (${el.tramos.length} tramos) en ${Math.round((Date.now() - t0) / 1000)} s; el resto no va a Gemini`); }
        else log('  el prefiltro no dejó casi nada: va todo a Gemini');
      } catch (e) { log('  prefiltro falló (' + e.message + '): va todo a Gemini'); }
    }
    log('Buscando citas (Gemini, solo texto)…');
    const x = await extraerCitas(transG, { max: Number(op('max', 10)), nombre, pais, log, elenco: FICHA.paraModelo(ficha), podcast: podcast ? { invitado, titulo: info.titulo, descripcion: info.descripcion, publicado: info.publicado } : null });
    r = { fuente: trans.fuente, video: video ? path.basename(video) : null, calidad: cal, creado: new Date().toISOString(), ...x };
    if (yaCitas && yaCitas.alPaso) { r.citas = require('../envivo/alPaso').unirFinal(yaCitas.citas, x.citas, Number(op('max', 10))); log(`  ${yaCitas.citas.length} ya avisada(s) durante el directo; total ${r.citas.length}`); }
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
  await Promise.all(r.citas.slice(0, n).map(async c => { // en paralelo: cada audio es un ffmpeg aparte
    const sal = path.join(carpeta, 'recortes', `${c.id}.ogg`);
    if (fs.existsSync(sal) || fs.existsSync(path.join(carpeta, 'recortes', `${c.id}.mp4`))) return;
    const v = podcast ? POD.videoDeCita(carpeta, c.id) : { ruta: video, base: 0 }; if (!v || !v.ruta) return;
    try { const x = await require('../envivo/ajusteCita').audioCita(v.ruta, v.base, c, sal, { duracionTotal: podcast ? trans.duracion : cal && cal.duracion }); log(`  audio ${path.basename(sal)}: ${x.dura} s desde ${x.desde} s`); } catch (e) { log(`  audio ${c.id}: ${e.message}`); }
  }));
  if (podcast) { fs.writeFileSync(fCitas, JSON.stringify(r, null, 2)); for (const f of ['audio.wav', 'citas.parcial.json']) fs.rmSync(path.join(carpeta, f), { force: true }); }
  log(`Listo en ${Math.round((Date.now() - t0) / 1000)} s.`);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
