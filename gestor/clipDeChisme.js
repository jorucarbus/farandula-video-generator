// Clip del chisme (pedido de la dueña, 2026-12-10): al versionar un TikTok que habla de un reality que la superapp conoce (ficha en
// data-motor/realitys, p. ej. La Mansión VIP) y cuyo directo de YouTube sigue al aire, se busca EL MOMENTO en el directo y la noticia
// se arma con ese clip como cita. La búsqueda va de hora en hora hacia atrás desde que se publicó el TikTok (no 12 h de golpe):
// cada hora es una 'busqueda' de la agenda (audio + Whisper local + buscador por tema, gratis). Al encontrarlo (puntaje ≥ 7) se trae
// el video de ese tramo como 'momento' y llegan las tarjetas de citas de siempre; «Hacer noticia» lleva el resumen del TikTok como
// indicación. Si no aparece en `maxHoras`, se versiona normal. Estado en data-motor/tiktok/clips.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const FICHA = require('../envivo/ficha');
const { ZONAS } = require('../envivo/rebobinar');

const llano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ');
const minZona = z => { const m = /([+-])(\d\d):(\d\d)/.exec(ZONAS[z] || ZONAS.ecuador); return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])); };
// instante (ms) → «2026-12-05T03:40» en la hora de la zona (lo que pide agenda.momento)
const horaLocal = (ms, zona) => new Date(ms + minZona(zona) * 60000).toISOString().slice(0, 16);

// Reality del chisme: por su nombre/alias o por al menos dos participantes nombrados (uno solo puede ser otra noticia de esa persona).
function realityDe(texto, fichas) {
  const t = ' ' + llano(texto) + ' ';
  for (const f of fichas.filter(x => x.activo !== false)) {
    if ([f.nombre, ...(f.alias || [])].some(a => a && t.includes(' ' + llano(a).trim() + ' '))) return f;
    if (FICHA.personasEn(f, texto).length >= 2) return f;
  }
  return null;
}
// Directo de YouTube del reality: un canal vigilado en la agenda cuyo último estado lo nombra, o `directo` en la ficha.
function directoDe(ficha, canalesAgenda) {
  if (ficha.directo) return ficha.directo;
  const ns = [ficha.nombre, ...(ficha.alias || [])].map(a => llano(a).trim()).filter(Boolean);
  const c = (canalesAgenda || []).find(x => x.activo !== false && ns.some(n => llano(`${x.nombre} ${x.ultimoEstado}`).includes(n)));
  return c ? c.url : null;
}

function crearBuscadorClip({ DM, agenda, enviar, versionarNormal, hacerNoticia = null, minimo = 7, maxHoras = 12, margenMin = 0, ahora = () => Date.now(), log = () => {} }) {
  const F = path.join(DM, 'tiktok', 'clips.json');
  let st; try { st = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { st = {}; }
  st = { busquedas: {}, ...st };
  const guardar = () => { fs.mkdirSync(path.dirname(F), { recursive: true }); fs.writeFileSync(F + '.tmp', JSON.stringify(st, null, 1)); fs.renameSync(F + '.tmp', F); };
  const decir = (b, text, extra = {}) => enviar('sendMessage', { text, ...(b.msg ? { reply_to_message_id: b.msg } : {}), ...extra }).catch(e => log('Clip: no pude avisar: ' + e.message));

  // a: { chisme, resumen, personas, titulo }, publicado: s epoch del TikTok, url del TikTok, msg: tarjeta a la que se responde.
  // → la búsqueda creada, o null si no aplica (entonces se versiona normal).
  function iniciar({ a, publicado, url, msg, clave, video = null }) {
    const texto = [a.titulo, a.chisme, a.resumen, ...(a.personas || []), a.pista].join(' '); // pista: lo que la dueña respondió («es del en vivo de La Mansión VIP»)
    const ficha = realityDe(texto, FICHA.leerTodas(DM)); if (!ficha) return null;
    const directo = directoDe(ficha, (agenda.estado().canales || [])); if (!directo) return null;
    const fin = Math.min(ahora(), (publicado || ahora() / 1000) * 1000) - margenMin * 60000;
    if (ahora() - fin > 4.5 * 864e5) return null; // YouTube ya no guarda ese tramo
    const id = clave || crypto.randomBytes(3).toString('hex');
    const b = { id, reality: ficha.nombre, pais: ficha.pais === 'mexico' ? 'mexico' : 'ecuador', directo, url, msg, tema: String(a.chisme || '').slice(0, 200),
      instruccion: `Versión de este chisme (de un TikTok): ${a.chisme}. ${a.resumen || ''}${a.pista ? ` Pista de la dueña: ${a.pista}` : ''}`.slice(0, 1500), fin, hora: 0, mejor: null, estado: 'esperando', creado: ahora(), ...(video ? { huella: video } : {}) };
    st.busquedas[id] = b; guardar(); return b;
  }

  const zona = b => b.pais;
  // Lanza la búsqueda de la siguiente hora (si la agenda está libre: un momento a la vez).
  async function lanzarHora(b) {
    const hasta = b.fin - b.hora * 3600e3, desde = hasta - 3600e3;
    try {
      const g = await agenda.momento({ url: b.directo, nombre: b.reality, pais: b.pais, zona: zona(b), hora: horaLocal(desde, zona(b)), minutos: 60, tema: b.tema, cadena: b.id, ...(b.huella && fs.existsSync(b.huella) ? { huella: b.huella } : {}) });
      b.estado = 'buscando'; b.agendaId = g.id; guardar();
      // Un solo mensaje que se va actualizando con la hora que se revisa (cada hora tarda unos 3 min).
      const texto = `🔎 Es de ${b.reality}: busco el momento en el directo, de hora en hora hacia atrás (hora de ${b.pais === 'mexico' ? 'México' : 'Ecuador'}). Si aparece, armo la noticia con ese clip; si no, la versiono normal.\n\nHora ${b.hora + 1} de ${maxHoras}: revisando ${horaLocal(desde, zona(b)).slice(11)}–${horaLocal(hasta, zona(b)).slice(11)} (unos 3 min por hora).`;
      const boton = { reply_markup: { inline_keyboard: [[{ text: '⏩ Versionar sin clip', callback_data: `t:${b.id}:s` }]] } };
      if (b.aviso) await enviar('editMessageText', { message_id: b.aviso, text: texto, ...boton }).catch(e => log('Clip: no pude actualizar el aviso: ' + e.message));
      else { const r = await decir(b, texto, boton); if (r && r.message_id) { b.aviso = r.message_id; guardar(); } }
      log(`Clip: ${b.reality}, hora ${b.hora + 1} (${horaLocal(desde, zona(b))})`);
    } catch (e) {
      if (/otro momento/.test(e.message)) return; // ocupado: se reintenta en el próximo tick
      b.estado = 'fallo'; guardar(); log('Clip: no pude buscar: ' + e.message);
      await decir(b, `No pude buscar en el directo de ${b.reality} (${e.message}). Lo versiono normal.`); await versionarNormal(b.url, b.msg);
    }
  }

  async function tick() {
    for (const b of Object.values(st.busquedas)) if (b.estado === 'esperando') { await lanzarHora(b); if (b.estado === 'esperando') break; }
    const ks = Object.keys(st.busquedas); if (ks.length > 60) { delete st.busquedas[ks[0]]; guardar(); }
  }

  // De agenda.alTerminar. true = ya se atendió (no mandar el aviso de siempre).
  async function alTerminar(g) {
    const b = g.cadena && st.busquedas[g.cadena]; if (!b) return false;
    if (g.tipo === 'momento') { // el video del momento: llegan las tarjetas de siempre (avisar), con la indicación del TikTok
      b.estado = 'listo'; guardar();
      if (g.estado === 'listo' && hacerNoticia) {
        try {
          const r = await hacerNoticia(g, b);
          if (r) { await decir(b, `🎬 Encontré el momento de ${b.reality} y ya armo la noticia con ese clip (${r.cita.id}: «${String(r.cita.texto || '').slice(0, 120)}»). Trabajo #${r.id}: el guion te llega para aprobar.`); return true; }
          await decir(b, `Bajé el momento de ${b.reality} pero no salió ninguna cita. Lo versiono normal.`); await versionarNormal(b.url, b.msg); return true;
        } catch (e) { log('Clip: no pude armar la noticia: ' + e.message); }
      }
      await decir(b, g.estado === 'listo' ? `🎯 Momento de ${b.reality} encontrado y bajado: te mando sus citas. «Hacer noticia» la arma con el clip y lo que contó el TikTok.` : `Encontré el momento pero no pude bajar el video (${g.estado}). Lo versiono normal.`);
      if (g.estado !== 'listo') { await versionarNormal(b.url, b.msg); return true; }
      return false;
    }
    if (b.estado === 'cancelado') return true;
    const ms = (g.momentos || []).filter(m => m.puntaje >= 5).sort((x, y) => y.puntaje - x.puntaje || y.orden - x.orden);
    if (ms[0] && (!b.mejor || ms[0].puntaje > b.mejor.puntaje)) b.mejor = { ...ms[0], hora: g.hora, zona: g.zona };
    const hallado = b.mejor && b.mejor.puntaje >= minimo, ultima = b.hora + 1 >= maxHoras || ahora() - (b.fin - (b.hora + 2) * 3600e3) > 4.5 * 864e5;
    if (!hallado && !ultima && g.estado === 'listo') { b.hora++; b.estado = 'esperando'; guardar(); await lanzarHora(b); return true; }
    if (hallado) { // traer el video de ese tramo, con un minuto de aire a cada lado
      const m = b.mejor, t0 = Date.parse(`${m.hora}:00${ZONAS[m.zona] || ZONAS.ecuador}`) + (m.t0 - 60) * 1000, mins = Math.min(30, Math.ceil((m.t1 - m.t0) / 60) + 2);
      log(`Clip: ${b.reality} en ${horaLocal(t0, m.zona)} (${m.puntaje}/10) «${m.frase.slice(0, 80)}»`);
      try { const v = await agenda.momento({ url: b.directo, nombre: b.reality, pais: b.pais, zona: m.zona, hora: horaLocal(t0, m.zona), minutos: mins, cadena: b.id, instruccion: b.instruccion }); b.estado = 'bajando'; b.agendaId = v.id; guardar(); }
      catch (e) { b.estado = 'fallo'; guardar(); await decir(b, `Encontré el momento (${horaLocal(t0, m.zona).slice(11)}) pero no pude bajarlo: ${e.message}. Lo versiono normal.`); await versionarNormal(b.url, b.msg); }
      return true;
    }
    b.estado = 'sin momento'; guardar();
    await decir(b, `No encontré el momento en ${b.hora + 1} hora(s) del directo de ${b.reality}${g.estado !== 'listo' ? ' (falló la búsqueda)' : b.mejor ? ` (lo más parecido fue ${b.mejor.puntaje}/10, muy flojo)` : ''}. Lo versiono normal.`);
    await versionarNormal(b.url, b.msg); return true;
  }

  function cancelar(id) { const b = st.busquedas[id]; if (!b || ['listo', 'bajando', 'cancelado'].includes(b.estado)) return false; b.estado = 'cancelado'; guardar(); return true; }

  const activa = id => { const b = st.busquedas[id]; return Boolean(b && ['esperando', 'buscando', 'bajando'].includes(b.estado)); };
  return { iniciar, tick, alTerminar, cancelar, activa, estado: () => st };
}

module.exports = { crearBuscadorClip, realityDe, directoDe, horaLocal };
