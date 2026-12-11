// Agenda de en vivos (etapa 4). Vive dentro del gestor y revisa cada minuto:
//  - CANALES vigilados (YouTube): cada `cadaMin` minutos se mira <canal>/live; si hay directo y no se está grabando, se graba.
//  - PROGRAMADOS: un link y una hora; se vigila desde 5 min antes hasta `ventanaMin` después; si es un video ya subido, se graba a la hora.
// Cada grabación es un proceso aparte (scripts/en-vivo-citas.js: graba, Whisper, citas, recortes), separado de la cola de videos
// (un en vivo dura horas y no debe frenar los renders). Va desprendido: si el gestor se reinicia, sigue y se vuelve a seguir por su pid.
//  - PODCASTS (episodios ya publicados): cola aparte, de a uno, que no ocupa los cupos de los directos. Entran a mano o de un canal tipo
//    'podcast': cada hora se mira /videos y se toman solo los episodios nuevos desde que se agregó, de al menos `minDuracion` minutos.
//  - MOMENTOS pasados de un directo que sigue al aire (envivo/rebobinar.js): de a uno, aparte; tipo 'momento' (trae el video) o 'busqueda' (por tema).
// Al terminar avisa (alTerminar) para que Telegram mande las citas. Estado en data-motor/en-vivos/agenda.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const POD = require('./podcast');
const REB = require('./rebobinar');

const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'en-vivo';
const nuevoId = () => crypto.randomBytes(4).toString('hex');
const pais = p => (String(p || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === 'mexico' ? 'mexico' : 'ecuador');

// Link de canal → su página /live (YouTube). Un link de video se deja igual.
function urlEnVivo(url) {
  const u = String(url || '').trim().replace(/\/+$/, '');
  if (/youtube\.com\/(@[^/?#]+|channel\/[^/?#]+|c\/[^/?#]+|user\/[^/?#]+)$/i.test(u)) return u + '/live';
  return u;
}
const validarUrl = u => { if (!/^https?:\/\/\S+$/i.test(String(u || '').trim())) throw new Error('pon un link que empiece con https://'); return String(u).trim(); };

function crearAgenda({ DM, infoDe, lanzar, vivo, detener, alTerminar = async () => {}, log = () => {}, ahora = () => Date.now(), maxSimultaneas = 2, horasTope = 6, alPasoSeg = 180, listar = POD.listarEpisodios }) {
  const DIR = path.join(DM, 'en-vivos'), F = path.join(DIR, 'agenda.json');
  let st = { canales: [], programados: [], grabaciones: [], vistos: {}, cola: [] };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch { /* primera vez */ }
  const guardar = () => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(F + '.tmp', JSON.stringify(st, null, 1)); fs.renameSync(F + '.tmp', F); };
  const activas = () => st.grabaciones.filter(g => g.estado === 'grabando');
  const pasado = g => g.tipo === 'momento' || g.tipo === 'busqueda', directos = () => activas().filter(g => g.tipo !== 'podcast' && !pasado(g)), podcastActivo = () => activas().find(g => g.tipo === 'podcast');
  // Nunca se recorta de la lista una grabación en curso (se perdería su pid).
  const recortarLista = () => { const sobran = st.grabaciones.length - 60; if (sobran > 0) { let n = sobran; st.grabaciones = st.grabaciones.filter(g => g.estado === 'grabando' || n-- <= 0); } };
  const analizado = id => { try { return fs.readdirSync(DIR).some(d => d.endsWith('-' + id) && fs.existsSync(path.join(DIR, d, 'citas.json'))); } catch { return false; } };
  let ocupado = false;

  function iniciar({ url, nombre, pais: p, info, origen }) {
    if (activas().some(g => g.videoId === info.id && !pasado(g))) return null;
    if (directos().length >= maxSimultaneas) { log(`Agenda: ya hay ${maxSimultaneas} grabaciones; ${nombre} espera`); return null; }
    const id = nuevoId(), carpeta = path.join(DIR, `${new Date(ahora()).toLocaleDateString('sv')}-${slug(nombre)}-${info.id}`);
    fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true });
    const g = { id, url, videoId: info.id, titulo: info.titulo || '', nombre, pais: pais(p), origen, enVivo: Boolean(info.enVivo), carpeta: path.basename(carpeta),
      log: path.join(DIR, 'logs', `${path.basename(carpeta)}.log`), parar: path.join(DIR, 'logs', `${id}.parar`), inicio: new Date(ahora()).toISOString(), estado: 'grabando' };
    // Un directo que empezó hace más de horasTope (reality 24/7) se graba desde AHORA: desde el inicio bajaría horas de hace días.
    g.desdeAhora = Boolean(info.enVivo && info.inicio && ahora() - info.inicio > horasTope * 3600e3);
    const args = [url, '--nombre', nombre, '--pais', g.pais, '--carpeta', carpeta, '--recortes', '5', '--parar-si', g.parar, ...(info.enVivo ? ['--al-paso', String(alPasoSeg)] : []), ...(info.enVivo ? [...(g.desdeAhora ? [] : ['--desde-inicio']), '--hasta-minutos', String(horasTope * 60)] : [])];
    g.pid = lanzar(args, g.log);
    st.grabaciones.push(g); st.vistos[info.id] = g.inicio; recortarLista(); guardar();
    log(`Agenda: grabando ${nombre} — ${g.titulo} (${g.enVivo ? 'en vivo' + (g.desdeAhora ? ', desde ahora' : '') : 'video'})`);
    return g;
  }

  // ---- podcasts
  function encolarPodcast({ id, nombre, invitado, pais: p, titulo, origen }) {
    if (st.cola.some(x => x.videoId === id) || activas().some(g => g.videoId === id)) return 'ya está en la cola';
    if (analizado(id)) return 'ya está analizado';
    st.cola.push({ id: nuevoId(), videoId: id, url: POD.urlDeVideo(id), titulo: titulo || '', nombre: String(nombre || '').trim().slice(0, 60), invitado: String(invitado || '').trim().slice(0, 60), pais: pais(p), origen, intentos: 0, agregado: new Date(ahora()).toISOString() });
    guardar(); return null;
  }

  // Lanza el siguiente episodio si no hay otro en análisis. Un estreno o directo en curso se queda esperando sin frenar a los demás.
  async function avanzarCola() {
    while (!podcastActivo()) {
      const x = st.cola.find(q => !q.noAntes || q.noAntes <= ahora()); if (!x) return;
      let info;
      try {
        info = await infoDe(x.url);
        if (!POD.publicado(info.estado) || info.enVivo) { x.estado = 'esperando que termine el estreno o directo'; x.noAntes = ahora() + 30 * 60000; guardar(); continue; }
      } catch (e) { reintentar(x, 'error: ' + String(e.message).slice(-120)); continue; }
      if (!st.cola.includes(x)) continue; // la quitaron mientras se consultaba
      const nombre = x.nombre || info.canal || 'Podcast', carpeta = x.carpeta || `${new Date(ahora()).toLocaleDateString('sv')}-${slug(nombre)}-${x.videoId}`;
      fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true });
      const g = { id: nuevoId(), tipo: 'podcast', url: x.url, videoId: x.videoId, titulo: info.titulo || x.titulo, nombre, invitado: x.invitado, pais: x.pais, origen: x.origen, enVivo: false, publicado: info.publicado || null, carpeta, intentos: x.intentos,
        log: path.join(DIR, 'logs', `${carpeta}.log`), parar: path.join(DIR, 'logs', `${x.id}.parar`), inicio: new Date(ahora()).toISOString(), estado: 'grabando' };
      g.pid = lanzar([x.url, '--podcast', '--nombre', nombre, ...(x.invitado ? ['--invitado', x.invitado] : []), '--pais', g.pais, '--carpeta', path.join(DIR, carpeta), '--recortes', '10'], g.log);
      st.cola = st.cola.filter(q => q !== x); st.grabaciones.push(g); st.vistos[x.videoId] = g.inicio; recortarLista(); guardar();
      log(`Agenda: analizando el podcast ${nombre} — ${g.titulo}`);
    }
  }
  // Hasta 3 intentos, con 10 min entre ellos; después se quita y queda como fallido. Devuelve true si se volverá a intentar.
  function reintentar(x, motivo) {
    x.intentos = (x.intentos || 0) + 1; x.estado = motivo;
    if (x.intentos < 3) { x.noAntes = ahora() + 10 * 60000; guardar(); return true; }
    st.cola = st.cola.filter(q => q !== x);
    st.grabaciones.push({ id: nuevoId(), tipo: 'podcast', url: x.url, videoId: x.videoId, titulo: `${x.titulo || ''} (${motivo})`.trim(), nombre: x.nombre || 'Podcast', pais: x.pais, carpeta: x.carpeta || '', log: path.join(DIR, 'logs', 'no-existe.log'), inicio: new Date(ahora()).toISOString(), estado: 'falló' });
    recortarLista(); guardar(); log(`Agenda: no pude analizar ${x.url}: ${motivo}`); return false;
  }

  async function revisarCanalPodcast(c) {
    c.ultimoChequeo = new Date(ahora()).toISOString();
    try {
      const eps = await listar(c.url), nuevos = eps.filter(e => !c.conocidos.includes(e.id)).reverse(), desde = new Date(Date.parse(c.agregado) - 864e5).toISOString().slice(0, 10);
      let n = 0, espera = 0; c.errores = c.errores || {};
      for (const e of nuevos) {
        if (!POD.publicado(e.estado)) { espera++; continue; } // estreno o directo: se vuelve a mirar cuando termine
        const min = c.minDuracion * 60;
        if (e.duracion && e.duracion < min) { c.conocidos.push(e.id); continue; }
        try {
          const info = await infoDe(POD.urlDeVideo(e.id));
          if (!POD.publicado(info.estado) || info.enVivo) { espera++; continue; }
          c.conocidos.push(e.id); delete c.errores[e.id];
          // un video viejo puede «aparecer» en la lista si borran otros: solo valen los publicados desde que se agregó el canal
          if ((info.duracion || 0) < min || (info.publicado && info.publicado < desde)) continue;
          if (!encolarPodcast({ id: e.id, nombre: c.nombre, pais: c.pais, titulo: info.titulo, origen: 'canal ' + c.nombre })) n++;
        } catch (err) { c.errores[e.id] = (c.errores[e.id] || 0) + 1; if (c.errores[e.id] >= 5) { c.conocidos.push(e.id); delete c.errores[e.id]; log(`Agenda: no pude leer ${e.id} de ${c.nombre}: ${err.message}`); } }
      }
      c.conocidos = c.conocidos.slice(-400);
      c.ultimoEstado = n ? `${n} episodio(s) nuevo(s) en cola` : espera ? `${espera} estreno(s) o directo(s) por terminar` : 'sin episodios nuevos';
    } catch (e) { c.ultimoEstado = 'error: ' + String(e.message).slice(-120); }
  }

  async function revisarCanal(c) {
    if (c.tipo === 'podcast') return revisarCanalPodcast(c);
    c.ultimoChequeo = new Date(ahora()).toISOString();
    try {
      const info = await infoDe(urlEnVivo(c.url));
      c.ultimoEstado = info.enVivo ? `en vivo: ${info.titulo}` : (info.estado === 'is_upcoming' ? 'programado (aún no empieza)' : 'sin directo');
      if (info.enVivo && !st.vistos[info.id]) iniciar({ url: `https://www.youtube.com/watch?v=${info.id}`, nombre: c.nombre, pais: c.pais, info, origen: 'canal ' + c.nombre });
    } catch (e) { c.ultimoEstado = /not currently live|no.*live|does not exist|upcoming|will begin/i.test(e.message) ? 'sin directo' : 'error: ' + String(e.message).slice(-120); }
  }

  async function revisarProgramado(p) {
    const h = Date.parse(p.hora), t = ahora();
    if (t < h - 5 * 60000) return;
    if (t > h + (p.ventanaMin || 90) * 60000) { p.estado = 'vencido (no empezó)'; return; }
    if (p.ultimoChequeo && t - Date.parse(p.ultimoChequeo) < 2 * 60000) return;
    p.ultimoChequeo = new Date(t).toISOString();
    try {
      const info = await infoDe(urlEnVivo(p.url));
      if (info.enVivo || (info.estado !== 'is_upcoming' && !info.enVivo && t >= h)) {
        if (st.vistos[info.id]) { p.estado = 'ya grabado'; return; }
        const g = iniciar({ url: info.enVivo ? `https://www.youtube.com/watch?v=${info.id}` : p.url, nombre: p.nombre, pais: p.pais, info, origen: 'programado' });
        if (g) { p.estado = 'grabando'; p.grabacion = g.id; }
      } else p.ultimoEstado = 'esperando que empiece';
    } catch (e) { p.ultimoEstado = 'esperando (' + String(e.message).slice(-80) + ')'; }
  }

  async function revisarGrabaciones() {
    for (const g of activas()) {
      if (vivo(g.pid)) continue;
      const dir = path.join(DIR, g.carpeta), hay = f => fs.existsSync(path.join(dir, f));
      g.fin = new Date(ahora()).toISOString();
      if (g.tipo === 'busqueda') { try { g.momentos = JSON.parse(fs.readFileSync(path.join(dir, 'momentos.json'), 'utf8')).momentos; } catch { /* falló */ } }
      g.estado = g.tipo === 'busqueda' ? (g.momentos ? 'listo' : 'falló') : hay('citas.json') ? 'listo' : hay('transcripcion.json') ? 'sin citas' : 'falló';
      try { fs.unlinkSync(g.parar); } catch { /* no estaba */ }
      if (g.tipo === 'podcast' && g.estado !== 'listo') { // sin citas.json no terminó: sigue donde quedó, hasta 3 intentos, y solo avisa el último
        g.estado = 'falló'; g.intentos = (g.intentos || 0) + 1;
        if (g.intentos < 3) { st.cola.push({ id: nuevoId(), videoId: g.videoId, url: g.url, titulo: g.titulo, nombre: g.nombre, invitado: g.invitado || '', pais: g.pais, origen: g.origen, carpeta: g.carpeta, intentos: g.intentos, estado: `reintento ${g.intentos + 1} de 3`, noAntes: ahora() + 10 * 60000 }); guardar(); continue; }
      } else
      // falló sin que nadie la detuviera (red, yt-dlp…): se reintenta en la próxima revisión, hasta 3 veces
      if (g.estado === 'falló' && !g.detenida && !pasado(g)) { st.fallos = st.fallos || {}; st.fallos[g.videoId] = (st.fallos[g.videoId] || 0) + 1; if (st.fallos[g.videoId] < 3) delete st.vistos[g.videoId]; }
      guardar();
      log(`Agenda: terminó ${g.nombre} (${g.estado})`);
      try { await alTerminar(g); } catch (e) { log('Agenda: aviso fallido: ' + e.message); }
    }
  }

  async function tick() {
    if (ocupado) return; ocupado = true;
    try {
      await revisarGrabaciones();
      const t = ahora();
      for (const c of st.canales) if (c.activo && (!c.ultimoChequeo || t - Date.parse(c.ultimoChequeo) >= (c.cadaMin || 4) * 60000)) await revisarCanal(c);
      await avanzarCola();
      for (const p of st.programados) if (p.estado === 'pendiente') await revisarProgramado(p);
      guardar();
    } finally { ocupado = false; }
  }

  // Hay algo que exige la PC despierta: una grabación, un canal vigilado, o un programado en las próximas 12 h.
  // Un canal de podcast NO la exige: el episodio sigue publicado cuando la PC vuelva.
  const necesitaDespierta = () => activas().length > 0 || st.cola.some(x => !x.noAntes || x.noAntes - ahora() < 3600e3) || st.canales.some(c => c.activo && c.tipo !== 'podcast') || st.programados.some(p => p.estado === 'pendiente' && Date.parse(p.hora) - ahora() < 12 * 3600e3);

  return {
    estado: () => st, tick, necesitaDespierta, guardar,
    agregarCanal({ url, nombre, pais: p, cadaMin }) { const u = validarUrl(url); if (st.canales.some(c => c.url === u && c.tipo !== 'podcast')) throw new Error('ese canal ya está en la agenda'); const c = { id: nuevoId(), url: u, nombre: String(nombre || '').trim().slice(0, 60) || u.split('/').pop(), pais: pais(p), activo: true, cadaMin: Math.min(30, Math.max(2, Number(cadaMin) || 4)) }; st.canales.push(c); guardar(); return c; },
    // Lo que ya está publicado al agregarlo queda como conocido (no se baja el historial); un estreno pendiente sí cuenta como nuevo.
    async agregarCanalPodcast({ url, nombre, pais: p, minDuracion }) {
      const u = POD.urlCanal(url); if (!u) throw new Error('pon el link del canal de YouTube (https://www.youtube.com/@canal), no el de un video o lista');
      const repetido = () => { if (st.canales.some(c => c.tipo === 'podcast' && c.url.toLowerCase() === u.toLowerCase())) throw new Error('ese podcast ya está en la agenda'); };
      repetido(); const eps = await listar(u); repetido();
      const t = new Date(ahora()).toISOString(), md = Number(minDuracion);
      const c = { id: nuevoId(), tipo: 'podcast', url: u, nombre: String(nombre || '').trim().slice(0, 60) || u.split('/').pop(), pais: pais(p), activo: true, cadaMin: 60, minDuracion: Math.min(600, Math.max(1, md || 20)), agregado: t, ultimoChequeo: t, ultimoEstado: 'esperando episodios nuevos', conocidos: eps.filter(e => POD.publicado(e.estado)).map(e => e.id) };
      st.canales.push(c); guardar(); return c;
    },
    async episodios(url) { return (await listar(url)).map(e => ({ ...e, publicado: POD.publicado(e.estado), analizado: analizado(e.id), enCola: st.cola.some(x => x.videoId === e.id) || activas().some(g => g.videoId === e.id) })); },
    // episodios: [{ id, invitado, titulo }]. Devuelve cuántos entraron y por qué no los demás.
    analizarPodcasts({ episodios, nombre, pais: p }) {
      const omitidos = []; let n = 0;
      for (const e of episodios.slice(0, 50)) { const no = encolarPodcast({ ...e, nombre, pais: p, origen: 'a mano' }); if (no) omitidos.push(`${e.titulo || e.id}: ${no}`); else n++; }
      return { encolados: n, omitidos };
    },
    // Esconde de la lista las que ya terminaron; su registro sigue disponible.
    limpiarTerminadas() { let n = 0; for (const g of st.grabaciones) if (g.estado !== 'grabando' && !g.oculta) { g.oculta = true; n++; } guardar(); return n; },
    quitarDeCola(id) { st.cola = st.cola.filter(x => x.id !== id); guardar(); },
    quitarCanal(id) { st.canales = st.canales.filter(c => c.id !== id); guardar(); },
    activarCanal(id, si) { const c = st.canales.find(x => x.id === id); if (!c) throw new Error('canal desconocido'); c.activo = Boolean(si); guardar(); return c; },
    programar({ url, nombre, pais: p, hora, ventanaMin }) { const u = validarUrl(url), h = Date.parse(hora); if (!h) throw new Error('hora inválida'); if (h < ahora() - 3600e3) throw new Error('esa hora ya pasó'); const x = { id: nuevoId(), url: u, nombre: String(nombre || '').trim().slice(0, 60) || 'en vivo', pais: pais(p), hora: new Date(h).toISOString(), ventanaMin: Math.min(360, Math.max(10, Number(ventanaMin) || 90)), estado: 'pendiente' }; st.programados.push(x); guardar(); return x; },
    quitarProgramado(id) { st.programados = st.programados.filter(p => p.id !== id); guardar(); },
    async grabarAhora({ url, nombre, pais: p }) { const u = validarUrl(url), info = await infoDe(urlEnVivo(u)); const g = iniciar({ url: info.enVivo ? `https://www.youtube.com/watch?v=${info.id}` : u, nombre: String(nombre || info.canal || 'en vivo').slice(0, 60), pais: p, info, origen: 'a mano' }); if (!g) throw new Error(activas().some(x => x.videoId === info.id) ? 'ya se está grabando' : 'hay demasiadas grabaciones a la vez'); return g; },
    // hora: «2026-12-05T03:40» en la hora de `zona`; con tema solo busca en el audio, sin tema trae el video.
    async momento({ url, nombre, pais: p, hora, zona, minutos, tema, cadena, instruccion, huella }) {
      const u = validarUrl(url), q = String(tema || '').replace(/\s+/g, ' ').replace(/^-+/, '').trim().slice(0, 200), z = pais(zona || p);
      const m = REB.instante(hora, z, minutos, { ahora: ahora(), max: q ? REB.MAX_AUDIO : REB.MAX_VIDEO });
      const libre = () => { if (activas().some(pasado)) throw new Error('ya se está trayendo otro momento: espera a que termine'); };
      libre(); const info = await infoDe(urlEnVivo(u)); libre();
      if (!info.enVivo) throw new Error('ese directo ya no está al aire: usa el video publicado');
      const n = String(nombre || info.canal || 'en vivo').trim().slice(0, 60), carpeta = `${hora.slice(0, 10)}-${slug(n)}-${info.id}-${q ? 'busqueda-' : ''}${hora.slice(11).replace(':', '')}-${m.minutos}m${z === 'mexico' ? 'mx' : 'ec'}`;
      fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true });
      const g = { id: nuevoId(), tipo: q ? 'busqueda' : 'momento', url: `https://www.youtube.com/watch?v=${info.id}`, videoId: info.id, titulo: q ? `buscar «${q}»` : info.titulo || '', nombre: n, pais: pais(p), zona: z, hora, minutos: m.minutos, ...(q ? { tema: q } : {}), ...(cadena ? { cadena: String(cadena) } : {}), ...(instruccion ? { instruccion: String(instruccion).slice(0, 1500) } : {}), origen: cadena ? 'clip de chisme' : 'momento pasado', carpeta,
        log: path.join(DIR, 'logs', `${carpeta}.log`), parar: path.join(DIR, 'logs', 'momento.parar'), inicio: new Date(ahora()).toISOString(), estado: 'grabando' };
      g.pid = lanzar([g.url, '--nombre', n, '--pais', g.pais, '--carpeta', path.join(DIR, carpeta), '--momento', m.iso, '--minutos', String(m.minutos), ...(q ? ['--buscar', q, ...(huella ? ['--huella', String(huella)] : [])] : ['--recortes', '5'])], g.log);
      st.grabaciones.push(g); recortarLista(); guardar(); return g;
    },
    detener(id) { const g = st.grabaciones.find(x => x.id === id && x.estado === 'grabando' && x.tipo !== 'podcast' && !pasado(x)); if (!g) throw new Error('esa grabación no está en curso'); fs.writeFileSync(g.parar, new Date(ahora()).toISOString()); g.detenida = true; guardar(); return g; },
    cancelar(id) { const g = st.grabaciones.find(x => x.id === id && x.estado === 'grabando'); if (!g) throw new Error('esa grabación no está en curso'); detener(g.pid); g.estado = 'cancelada'; g.fin = new Date(ahora()).toISOString(); guardar(); return g; },
  };
}

module.exports = { crearAgenda, urlEnVivo, slug };
