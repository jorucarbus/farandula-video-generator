// Agenda de en vivos (etapa 4). Vive dentro del gestor y revisa cada minuto:
//  - CANALES vigilados (YouTube): cada `cadaMin` minutos se mira <canal>/live; si hay directo y no se está grabando, se graba.
//  - PROGRAMADOS: un link y una hora; se vigila desde 5 min antes hasta `ventanaMin` después; si es un video ya subido, se graba a la hora.
// Cada grabación es un proceso aparte (scripts/en-vivo-citas.js: graba, Whisper, citas, recortes), separado de la cola de videos
// (un en vivo dura horas y no debe frenar los renders). Va desprendido: si el gestor se reinicia, sigue y se vuelve a seguir por su pid.
// Al terminar avisa (alTerminar) para que Telegram mande las citas. Estado en data-motor/en-vivos/agenda.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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

function crearAgenda({ DM, infoDe, lanzar, vivo, detener, alTerminar = async () => {}, log = () => {}, ahora = () => Date.now(), maxSimultaneas = 2, horasTope = 6 }) {
  const DIR = path.join(DM, 'en-vivos'), F = path.join(DIR, 'agenda.json');
  let st = { canales: [], programados: [], grabaciones: [], vistos: {} };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch { /* primera vez */ }
  const guardar = () => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(F + '.tmp', JSON.stringify(st, null, 1)); fs.renameSync(F + '.tmp', F); };
  const activas = () => st.grabaciones.filter(g => g.estado === 'grabando');
  let ocupado = false;

  function iniciar({ url, nombre, pais: p, info, origen }) {
    if (activas().some(g => g.videoId === info.id)) return null;
    if (activas().length >= maxSimultaneas) { log(`Agenda: ya hay ${maxSimultaneas} grabaciones; ${nombre} espera`); return null; }
    const id = nuevoId(), carpeta = path.join(DIR, `${new Date(ahora()).toLocaleDateString('sv')}-${slug(nombre)}-${info.id}`);
    fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true });
    const g = { id, url, videoId: info.id, titulo: info.titulo || '', nombre, pais: pais(p), origen, enVivo: Boolean(info.enVivo), carpeta: path.basename(carpeta),
      log: path.join(DIR, 'logs', `${path.basename(carpeta)}.log`), parar: path.join(DIR, 'logs', `${id}.parar`), inicio: new Date(ahora()).toISOString(), estado: 'grabando' };
    const args = [url, '--nombre', nombre, '--pais', g.pais, '--carpeta', carpeta, '--recortes', '5', '--parar-si', g.parar, ...(info.enVivo ? ['--desde-inicio', '--hasta-minutos', String(horasTope * 60)] : [])];
    g.pid = lanzar(args, g.log);
    st.grabaciones.push(g); st.vistos[info.id] = g.inicio; st.grabaciones = st.grabaciones.slice(-60); guardar();
    log(`Agenda: grabando ${nombre} — ${g.titulo} (${g.enVivo ? 'en vivo' : 'video'})`);
    return g;
  }

  async function revisarCanal(c) {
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
      g.estado = hay('citas.json') ? 'listo' : hay('transcripcion.json') ? 'sin citas' : 'falló';
      try { fs.unlinkSync(g.parar); } catch { /* no estaba */ }
      // falló sin que nadie la detuviera (red, yt-dlp…): se reintenta en la próxima revisión, hasta 3 veces
      if (g.estado === 'falló' && !g.detenida) { st.fallos = st.fallos || {}; st.fallos[g.videoId] = (st.fallos[g.videoId] || 0) + 1; if (st.fallos[g.videoId] < 3) delete st.vistos[g.videoId]; }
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
      for (const p of st.programados) if (p.estado === 'pendiente') await revisarProgramado(p);
      guardar();
    } finally { ocupado = false; }
  }

  // Hay algo que exige la PC despierta: una grabación, un canal vigilado, o un programado en las próximas 12 h.
  const necesitaDespierta = () => activas().length > 0 || st.canales.some(c => c.activo) || st.programados.some(p => p.estado === 'pendiente' && Date.parse(p.hora) - ahora() < 12 * 3600e3);

  return {
    estado: () => st, tick, necesitaDespierta, guardar,
    agregarCanal({ url, nombre, pais: p, cadaMin }) { const u = validarUrl(url); if (st.canales.some(c => c.url === u)) throw new Error('ese canal ya está en la agenda'); const c = { id: nuevoId(), url: u, nombre: String(nombre || '').trim().slice(0, 60) || u.split('/').pop(), pais: pais(p), activo: true, cadaMin: Math.min(30, Math.max(2, Number(cadaMin) || 4)) }; st.canales.push(c); guardar(); return c; },
    quitarCanal(id) { st.canales = st.canales.filter(c => c.id !== id); guardar(); },
    activarCanal(id, si) { const c = st.canales.find(x => x.id === id); if (!c) throw new Error('canal desconocido'); c.activo = Boolean(si); guardar(); return c; },
    programar({ url, nombre, pais: p, hora, ventanaMin }) { const u = validarUrl(url), h = Date.parse(hora); if (!h) throw new Error('hora inválida'); if (h < ahora() - 3600e3) throw new Error('esa hora ya pasó'); const x = { id: nuevoId(), url: u, nombre: String(nombre || '').trim().slice(0, 60) || 'en vivo', pais: pais(p), hora: new Date(h).toISOString(), ventanaMin: Math.min(360, Math.max(10, Number(ventanaMin) || 90)), estado: 'pendiente' }; st.programados.push(x); guardar(); return x; },
    quitarProgramado(id) { st.programados = st.programados.filter(p => p.id !== id); guardar(); },
    async grabarAhora({ url, nombre, pais: p }) { const u = validarUrl(url), info = await infoDe(urlEnVivo(u)); const g = iniciar({ url: info.enVivo ? `https://www.youtube.com/watch?v=${info.id}` : u, nombre: String(nombre || info.canal || 'en vivo').slice(0, 60), pais: p, info, origen: 'a mano' }); if (!g) throw new Error(activas().some(x => x.videoId === info.id) ? 'ya se está grabando' : 'hay demasiadas grabaciones a la vez'); return g; },
    detener(id) { const g = st.grabaciones.find(x => x.id === id && x.estado === 'grabando'); if (!g) throw new Error('esa grabación no está en curso'); fs.writeFileSync(g.parar, new Date(ahora()).toISOString()); g.detenida = true; guardar(); return g; },
    cancelar(id) { const g = st.grabaciones.find(x => x.id === id && x.estado === 'grabando'); if (!g) throw new Error('esa grabación no está en curso'); detener(g.pid); g.estado = 'cancelada'; g.fin = new Date(ahora()).toISOString(); guardar(); return g; },
  };
}

module.exports = { crearAgenda, urlEnVivo, slug };
