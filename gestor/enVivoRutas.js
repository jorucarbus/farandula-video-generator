// Pestaña «En vivos»: las citas que salieron de cada en vivo grabado (scripts/en-vivo-citas.js), oírlas y «Hacer noticia».
// La noticia se arma alrededor de la cita (envivo/noticiaCita.js): canal + gemelo según el país, con la tubería de siempre.
const fs = require('fs');
const path = require('path');
const NC = require('../envivo/noticiaCita');
const POD = require('../envivo/podcast');
const VOC = require('../envivo/voces');
const CRONO = require('../envivo/cronologia');
const FICHA = require('../envivo/ficha');
const { lanzarOculto } = require('../herramientas/lanzar-oculto');

const PRINCIPAL = { ecuador: 'Embajadores del Chisme', mexico: 'Chismex Picante' };
const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');

module.exports = function rutasEnVivo(app, { DM, encolar, armarVideo, canales, ok, mal, agenda = null, despierto = null }) {
  const DIR = path.join(DM, 'en-vivos');
  const carpetaEV = d => { const b = path.basename(String(d || '')), c = path.join(DIR, b); if (!b || !fs.existsSync(path.join(c, 'citas.json'))) throw new Error('en vivo desconocido'); return c; };
  const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

  const separando = e => { if (!e || !e.pid) return false; try { process.kill(e.pid, 0); return Date.now() - e.desde < 3 * 3600000; } catch { return false; } };

  app.get('/api/envivos', (req, res) => {
    try {
      let ds = []; try { ds = fs.readdirSync(DIR); } catch { /* sin en vivos */ }
      const out = ds.filter(d => fs.existsSync(path.join(DIR, d, 'citas.json'))).sort().reverse().map(d => {
        const c = leerJ(path.join(DIR, d, 'citas.json')) || {}, f = c.fuente || {}, usado = leerJ(path.join(DIR, d, 'usado.json'));
        const dE = path.join(DIR, d), vz = NC.esPodcast(f) ? VOC.leer(dE) : null, est = leerJ(path.join(dE, 'voces.estado.json'));
        const hayVideo = POD.videosDe(path.join(DIR, d)).length > 0;
        return { carpeta: d, tipo: f.tipo || 'envivo', publicado: f.publicado || null, invitado: f.invitado || '', avisoVideo: c.avisoVideo || null, nombre: f.nombre || d, titulo: f.titulo || '', pais: f.pais || 'ecuador', url: f.url || '', calidad: c.calidad || null, hayVideo, oculto: fs.existsSync(path.join(dE, 'oculto.json')), usado: Boolean(usado), hechas: (usado && usado.cita) ? [usado.cita] : [],
          ...(NC.esPodcast(f) ? { participantes: VOC.participantesDe(dE, f, vz), grafias: VOC.grafiasDe(dE, f.nombre), voces: ((vz && vz.voces) || []).map(({ huella, ...x }) => x), separadas: Boolean(vz && vz.porPalabra), separando: separando(est), errorVoces: (est && est.error) || '' } : {}),
          citas: (NC.esPodcast(f) ? VOC.decorar(dE, c.citas || [], vz) : c.citas || []).map(x => ({ id: x.id, dialogo: x.dialogo || null, esDialogo: Boolean(x.esDialogo), tiempo: x.tiempo || 'atemporal', habla: x.habla || null, hayVideo: Boolean(POD.videoDeCita(path.join(DIR, d), x.id)), texto: x.texto, duracion: x.duracion, deQue: x.deQue || '', sugerencias: x.sugerencias || [], indicacion: x.indicacion || '', tema: x.tema, motivo: x.motivo, personas: x.personas || [], recorte: fs.existsSync(path.join(DIR, d, 'recortes', x.id + '.mp4')) || fs.existsSync(path.join(DIR, d, 'recortes', x.id + '.ogg')), ajustada: Boolean(x.ajustada) })) };
      });
      ok(res, out);
    } catch (e) { mal(res, e); }
  });
  // Limpiar la lista: solo la esconde (oculto.json en la carpeta); grabación, citas y recortes quedan.
  const ocultar = (c, si) => { const f = path.join(c, 'oculto.json'); if (si) fs.writeFileSync(f, JSON.stringify({ desde: new Date().toISOString() })); else fs.rmSync(f, { force: true }); };
  app.post('/api/envivo-ocultar', (req, res) => { try { ocultar(carpetaEV(req.body.envivo), req.body.si !== false); ok(res, { ok: true }); } catch (e) { mal(res, e); } });
  // De una vez: los ya usados, los que no dieron citas y los que ya no tienen grabación.
  app.post('/api/envivos-limpiar', (req, res) => {
    try {
      let n = 0;
      for (const d of fs.readdirSync(DIR)) {
        const c = path.join(DIR, d), j = leerJ(path.join(c, 'citas.json')); if (!j || fs.existsSync(path.join(c, 'oculto.json'))) continue;
        if (fs.existsSync(path.join(c, 'usado.json')) || !(j.citas || []).length || !POD.videosDe(c).length) { ocultar(c, true); n++; }
      }
      ok(res, { ocultos: n });
    } catch (e) { mal(res, e); }
  });
  app.get('/api/cronologia', (req, res) => { try { ok(res, CRONO.armar(DM, { buscar: String(req.query.buscar || '').slice(0, 100), dias: Math.min(60, Number(req.query.dias) || 0) }).slice(0, 400)); } catch (e) { mal(res, e); } });
  app.get('/api/envivo-recorte', (req, res) => {
    try { const c = carpetaEV(req.query.d), id = String(req.query.id || ''); if (!/^cita-\d{2}$/.test(id)) throw new Error('cita inválida'); const f = ['.ogg', '.mp4'].map(x => path.join(c, 'recortes', id + x)).find(x => fs.existsSync(x)); if (!f) throw new Error('sin recorte'); res.sendFile(f); } catch (e) { mal(res, e, 404); }
  });
  // ---- voces de un podcast: participantes, muestras, nombres y correcciones (envivo/voces.js)
  const podcastDe = d => { const c = carpetaEV(d); if (!NC.esPodcast(VOC.fuenteDe(c))) throw new Error('no es un podcast'); return c; };
  const conVoces = fn => (req, res) => { try { ok(res, fn(req.body || {}) || { ok: true }); } catch (e) { mal(res, e); } };
  app.get('/api/voces/muestra', (req, res) => { try { const f = String(req.query.f || ''); if (!/^[A-H]-\d\.mp3$/.test(f)) throw new Error('muestra inválida'); const r = path.join(podcastDe(req.query.d), 'voces', f); if (!fs.existsSync(r)) throw new Error('sin muestra'); res.sendFile(r); } catch (e) { mal(res, e, 404); } });
  app.get('/api/voces/podcast', (req, res) => ok(res, { conductores: VOC.memoriaDe(path.join(DIR, 'x'), String(req.query.nombre || '')).conductores }));
  app.post('/api/voces/conductores', conVoces(b => { if (!String(b.nombre || '').trim()) throw new Error('pon el nombre del podcast para recordar a sus conductores'); VOC.cambiarMemoria(path.join(DIR, 'x'), String(b.nombre).trim(), p => { p.conductores = VOC.nombres(b.conductores); }); }));
  app.post('/api/voces/participantes', conVoces(b => { const c = podcastDe(b.envivo); if (b.grafias != null) VOC.cambiarMemoria(c, VOC.fuenteDe(c).nombre, p => { p.grafias = VOC.leerGrafias(b.grafias); }); return VOC.ponerParticipantes(c, b); }));
  app.post('/api/voces/nombrar', conVoces(b => { VOC.nombrar(podcastDe(b.envivo), String(b.voz), b.nombre); }));
  app.post('/api/voces/parte', conVoces(b => { VOC.corregirParte(podcastDe(b.envivo), b.desde, b.hasta, String(b.voz)); }));
  app.post('/api/voces/separar', conVoces(b => {
    const c = podcastDe(b.envivo), f = path.join(c, 'voces.estado.json'); if (separando(leerJ(f))) throw new Error('ya se están separando'); if (!VOC.disponible()) throw new Error('la separación de voces no está instalada en esta PC');
    fs.rmSync(f, { force: true }); const h = lanzarOculto(process.execPath, [path.join(__dirname, '..', 'envivo', 'voces.js'), c]); fs.writeFileSync(f, JSON.stringify({ pid: h.pid, desde: Date.now() }));
  }));
  // Cambiar si una cita de podcast es atemporal o coyuntural: queda en citas.json, así también vale si la noticia se pide por Telegram.
  app.post('/api/envivo-cita-tiempo', (req, res) => {
    try {
      const f = path.join(carpetaEV(req.body.envivo), 'citas.json'), c = JSON.parse(fs.readFileSync(f, 'utf8')), x = (c.citas || []).find(y => y.id === req.body.cita), t = req.body.tiempo;
      if (!x || !NC.esPodcast(c.fuente)) throw new Error('cita de podcast desconocida'); if (!['atemporal', 'coyuntural'].includes(t)) throw new Error('tipo inválido');
      x.tiempo = t; fs.writeFileSync(f + '.tmp', JSON.stringify(c, null, 2)); fs.renameSync(f + '.tmp', f); ok(res, { ok: true });
    } catch (e) { mal(res, e); }
  });
  // «¿Por dónde quieres que vaya?» y «De qué habla», por cita. Se guardan mientras escribe.
  app.post('/api/envivo-cita-texto', (req, res) => {
    try {
      const b = req.body || {}, t = String(b.texto || '').trim().slice(0, 4000); if (!['indicacion', 'deQue'].includes(b.campo)) throw new Error('campo inválido');
      require('../envivo/temaCita').cambiarCita(carpetaEV(b.envivo), String(b.cita), x => { if (b.campo === 'deQue') { x.deQue = t.slice(0, 400); x.deQueEditado = Boolean(t); } else x.indicacion = t; }); ok(res, { ok: true });
    } catch (e) { mal(res, e); }
  });
  // Alargar o acortar la cita de frase en frase (lado ini|fin, paso -1|1) y rehacer su audio: lo que se oye es lo que se corta.
  app.post('/api/envivo-cita-ajustar', async (req, res) => {
    try {
      const b = req.body || {}, dEV = carpetaEV(b.envivo), id = String(b.cita || ''), AJ = require('../envivo/ajusteCita'), v = POD.videoDeCita(dEV, id); if (!v) throw new Error('la grabación ya no está');
      const tr = JSON.parse(fs.readFileSync(path.join(dEV, 'transcripcion.json'), 'utf8')), c = JSON.parse(fs.readFileSync(path.join(dEV, 'citas.json'), 'utf8')).citas.find(x => x.id === id); if (!c) throw new Error('cita desconocida');
      const nuevo = AJ.ajustar(tr.palabras || [], c, b.lado === 'ini' ? 'ini' : 'fin', Number(b.paso) < 0 ? -1 : 1, AJ.cobertura(v.ruta, v.base));
      const x = require('../envivo/temaCita').cambiarCita(dEV, id, y => AJ.aplicar(y, nuevo));
      fs.rmSync(path.join(dEV, 'recortes', id + '.mp4'), { force: true }); await AJ.audioCita(v.ruta, v.base, x, path.join(dEV, 'recortes', id + '.ogg'));
      ok(res, { texto: x.texto, duracion: x.duracion });
    } catch (e) { mal(res, e); }
  });
  app.post('/api/envivo-noticia', (req, res) => {
    try {
      const { envivo, cita: idCita, persona, gemelo = true, revisarGuion = true, revisarCarpetas = true, instruccion } = req.body || {};
      const dEV = carpetaEV(envivo), { cita, tr, fuente, video } = NC.datosCita(dEV, String(idCita || ''));
      if (!video) throw new Error('la grabación de este en vivo ya no está (se archivó): no se puede recortar la cita');
      const pais = slug(req.body.pais || fuente.pais) === 'mexico' ? 'mexico' : 'ecuador';
      if (['atemporal', 'coyuntural'].includes(req.body.tiempo)) cita.tiempo = req.body.tiempo;
      const ficha = canales.obtener(req.body.canal || PRINCIPAL[pais]); if (!ficha) throw new Error('canal desconocido');
      const hermano = gemelo ? canales.hermanoDe(ficha.nombre) : null; if (gemelo && !hermano) throw new Error(`"${ficha.nombre}" no tiene canal hermano en canales.json`);
      // Podcast: quién habla SIEMPRE lo confirma la dueña; ni el programa ni la sugerencia del análisis valen por defecto.
      const podcast = NC.esPodcast(fuente), quien = String(persona || (podcast ? '' : fuente.nombre) || '').slice(0, 60).trim();
      if (podcast && !quien) throw new Error('falta confirmar quién dice esta cita: escucha el recorte y escribe quién habla');
      const reality = podcast ? null : FICHA.para(fuente, DM), texto = NC.textoFuente(tr, cita, podcast ? { persona: quien, ventana: 80 } : {});
      const nombre = `gestor-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36)}`, tmpP = path.join(DM, 'tmp'); fs.mkdirSync(tmpP, { recursive: true });
      const fPedido = path.join(tmpP, `pedido-${nombre}.json`), carpeta = 'auto';
      fs.writeFileSync(fPedido, JSON.stringify({ fuentes: [{ tipo: 'texto', contenido: texto + FICHA.contexto(reality, `${quien} ${cita.texto} ${texto}`, { hasta: fuente.momento ? String(fuente.fecha) : '' }) }], instruccion: String(instruccion ?? cita.indicacion ?? '').slice(0, 4000), web: false, canal: ficha.nombre, carpeta, gemelo: Boolean(hermano), revisarGuion: revisarGuion !== false, revisarCarpetas: revisarCarpetas !== false,
        cita: { envivo: path.basename(dEV), id: cita.id, persona: quien, instruccion: NC.instruccionCita(cita, quien, fuente, undefined, VOC.turnos(VOC.deCita(tr.palabras, cita))), ...(podcast ? { podcast: fuente.nombre, grafias: VOC.grafiasDe(dEV, fuente.nombre), momento: NC.momentoDe(cita, fuente) } : reality ? { grafias: FICHA.grafias(reality), elenco: FICHA.contexto(reality, `${quien} ${cita.texto} ${texto}`, { hasta: fuente.momento ? String(fuente.fecha) : '' }) } : {}), texto: cita.texto, duracion: cita.duracion } }));
      const v = armarVideo({ nombre, fPedido, canalesDe: [ficha].concat(hermano ? [hermano] : []), carpeta, gemelo: Boolean(hermano), revG: revisarGuion !== false, revC: revisarCarpetas !== false });
      const t = encolar(`Video de ${podcast ? 'podcast' : 'en vivo'}: ${ficha.nombre}${hermano ? ' + gemelo' : ''} · ${quien || path.basename(dEV)} · ${cita.id} (${Math.round(cita.duracion)} s)`, v.fases[0].pasos, { fases: v.fases, nombres: v.nombres, carpetaElegida: carpeta, canales: v.canales });
      ok(res, { id: t.id, nombres: v.nombres, canales: v.canales });
    } catch (e) { mal(res, e); }
  });

  // ---- fichas de realitys
  const conFicha = fn => (req, res) => { try { const b = req.body || {}, f = FICHA.leerTodas(DM).find(x => x.id === b.id); if (!f) throw new Error('reality desconocido'); fn(f, b); FICHA.guardar(f, DM); ok(res, { ok: true }); } catch (e) { mal(res, e); } };
  app.get('/api/realitys', (req, res) => ok(res, FICHA.leerTodas(DM).map(({ vistos, ...f }) => ({ ...f, vigente: FICHA.activa(f), grafias: FICHA.grafias(f) }))));
  app.post('/api/reality/hecho', conFicha((f, b) => { FICHA.marcar(f, String(b.hecho), b.estado); }));
  app.post('/api/reality/activo', conFicha((f, b) => { f.activo = Boolean(b.si); }));
  app.post('/api/reality/grafias', conFicha((f, b) => { f.elenco.forEach(p => { p.oido = {}; }); f.oido = VOC.leerGrafias(b.grafias); }));
  // Una vez al día por reality activo; si falla (Ollama apagado, sin red) se reintenta a la hora. `ya` = botón «Actualizar ahora».
  let intento = 0;
  const actualizarFichas = (ya = false) => {
    const t = Date.now(); if (t - intento < (ya ? 120e3 : 3600e3)) return false;
    if (!FICHA.leerTodas(DM).some(f => FICHA.activa(f) && (ya || !f.actualizado || t - Date.parse(f.actualizado) > 22 * 3600e3))) return false;
    intento = t; fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true }); const fd = fs.openSync(path.join(DIR, 'logs', 'fichas.log'), 'a'), raiz = path.join(__dirname, '..');
    try { lanzarOculto(process.execPath, ['-r', 'dotenv/config', path.join(raiz, 'scripts', 'ficha-reality.js')], { cwd: raiz, salida: fd, env: { ...process.env, DATA_MOTOR_DIR: DM } }); } finally { fs.closeSync(fd); } return true;
  };
  app.post('/api/reality/actualizar', (req, res) => { try { if (!actualizarFichas(true)) throw new Error('no hay un reality activo o ya se está actualizando'); ok(res, { ok: true }); } catch (e) { mal(res, e); } });
  if (!process.env.SIN_AGENDA) setInterval(() => { try { actualizarFichas(); } catch { /* se reintenta */ } }, 600e3).unref();

  // ---- agenda (etapa 4)
  if (agenda) {
    const conAgenda = fn => async (req, res) => { try { const r = await fn(req.body || {}); if (despierto) despierto.poner(agenda.necesitaDespierta()); ok(res, r || { ok: true }); } catch (e) { mal(res, e); } };
    app.get('/api/agenda', (req, res) => { const st = agenda.estado(); ok(res, { canales: st.canales.map(({ conocidos, errores, ...c }) => c), cola: st.cola, programados: st.programados.slice(-30).reverse(), grabaciones: st.grabaciones.slice(-20).reverse(), despierta: despierto ? despierto.activo() : false }); });
    app.post('/api/agenda/canal', conAgenda(b => agenda.agregarCanal(b)));
    app.post('/api/podcast/canal', conAgenda(async b => { const { conocidos, ...c } = await agenda.agregarCanalPodcast(b); return c; }));
    app.get('/api/podcast/episodios', async (req, res) => { try { ok(res, await agenda.episodios(String(req.query.url || ''))); } catch (e) { mal(res, e); } });
    app.post('/api/podcast/quitar', conAgenda(b => agenda.quitarDeCola(String(b.id))));
    // links: texto («link» o «link | invitado» por línea) o episodios: [{ id, invitado, titulo }] elegidos de la lista del canal
    app.post('/api/podcast/analizar', conAgenda(b => {
      const eps = Array.isArray(b.episodios) ? b.episodios.map(e => { if (!/^[\w-]{11}$/.test(String(e && e.id))) throw new Error('episodio inválido'); return { id: e.id, invitado: e.invitado, titulo: String(e.titulo || '').slice(0, 200) }; }) : POD.leerLineas(b.links);
      if (!eps.length) throw new Error('pon al menos un link');
      if (b.invitado && eps.length === 1 && !eps[0].invitado) eps[0].invitado = b.invitado;
      else if (b.invitado && eps.length > 1) throw new Error('con varios links, pon el invitado de cada uno en su línea: link | invitado');
      const r = agenda.analizarPodcasts({ episodios: eps, nombre: b.nombre, pais: b.pais });
      if (!process.env.SIN_AGENDA) agenda.tick().catch(() => {}); return r;
    }));
    app.post('/api/agenda/canal-quitar', conAgenda(b => agenda.quitarCanal(String(b.id))));
    app.post('/api/agenda/canal-activo', conAgenda(b => agenda.activarCanal(String(b.id), b.si)));
    app.post('/api/agenda/programar', conAgenda(b => agenda.programar(b)));
    app.post('/api/agenda/programa-quitar', conAgenda(b => agenda.quitarProgramado(String(b.id))));
    app.post('/api/agenda/grabar', conAgenda(b => agenda.grabarAhora(b)));
    app.post('/api/agenda/momento', conAgenda(b => agenda.momento(b)));
    app.post('/api/agenda/detener', conAgenda(b => agenda.detener(String(b.id))));
    app.post('/api/agenda/cancelar', conAgenda(b => agenda.cancelar(String(b.id))));
    app.post('/api/agenda/limpiar', conAgenda(() => ({ ocultas: agenda.limpiarTerminadas() })));
    app.post('/api/agenda/revisar', conAgenda(() => agenda.tick()));
    app.get('/api/agenda/log', (req, res) => { try { const g = agenda.estado().grabaciones.find(x => x.id === String(req.query.id)); if (!g) throw new Error('grabación desconocida'); res.type('text/plain').send(fs.existsSync(g.log) ? fs.readFileSync(g.log, 'utf8').slice(-6000) : '(sin registro)'); } catch (e) { mal(res, e, 404); } });
  }
};
