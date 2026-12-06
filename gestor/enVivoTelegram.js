// Aviso por Telegram cuando termina un en vivo grabado por la agenda: resumen + una tarjeta por cita (con su recorte si existe)
// con botones «🎬 Hacer noticia» / «Descartar». «Hacer noticia» llama al mismo /api/envivo-noticia del gestor (canal + gemelo por
// país) y el guion vuelve a llegar al bot para aprobarlo. Cada cita se puede pedir UNA vez (los botones se apagan al usarse).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_TARJETAS = 5;
const recortar = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

function tarjeta(c, k) {
  const texto = `🗣 ${c.id} · ${Math.round(c.duracion)} s · ${c.tema || ''}\n«${recortar(String(c.texto || ''), 700)}»${c.motivo ? '\n\n' + recortar(c.motivo, 200) : ''}`;
  const n = c.id.replace(/^cita-/, '');
  return { texto, botones: { inline_keyboard: [[{ text: '🎬 Hacer noticia', callback_data: `n:${k}:${n}` }, { text: 'Descartar', callback_data: `x:${k}:${n}` }]] } };
}

function crearAvisos({ DM, estado, guardar, enviar, accion, log = () => {} }) {
  const DIR = path.join(DM, 'en-vivos');
  const mapa = () => { const st = estado(); st.tg = st.tg || {}; return st.tg; };

  async function avisar(g) {
    const dir = path.join(DIR, g.carpeta);
    let c = null; try { c = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')); } catch { /* sin citas */ }
    const quien = `${g.nombre}${g.titulo ? ' — ' + g.titulo : ''}`, pais = g.pais === 'mexico' ? 'México' : 'Ecuador';
    if (g.estado !== 'listo' || !c) return enviar('sendMessage', { text: `⚠️ El en vivo de ${quien} (${pais}) terminó sin citas (${g.estado}). Revisa el registro en la pestaña En vivos.` });
    const citas = (c.citas || []).slice().sort((a, b) => (b.puntaje || 0) - (a.puntaje || 0)).slice(0, MAX_TARJETAS);
    await enviar('sendMessage', { text: `📺 Terminó el en vivo de ${quien} (${pais}). ${c.citas.length} cita(s)${citas.length < c.citas.length ? `; te mando las ${citas.length} mejores` : ''}. Elige cuál se vuelve noticia.` });
    const k = crypto.randomBytes(3).toString('hex'); mapa()[k] = { carpeta: g.carpeta, hechas: [] }; guardar();
    for (const x of citas) {
      const t = tarjeta(x, k), rec = path.join(dir, 'recortes', x.id + '.mp4');
      try {
        if (fs.existsSync(rec) && fs.statSync(rec).size < 45 * 1048576) await enviar('sendVideo', { caption: recortar(t.texto, 1000), reply_markup: t.botones, supports_streaming: true, _archivo: { campo: 'video', ruta: rec } });
        else await enviar('sendMessage', { text: t.texto, reply_markup: t.botones });
      } catch (e) { log('Telegram: no pude mandar la tarjeta de ' + x.id + ': ' + e.message); try { await enviar('sendMessage', { text: t.texto, reply_markup: t.botones }); } catch { /* sin aviso */ } }
    }
  }

  // Botones de las tarjetas (para crearBot({ alBoton })).
  async function alBoton(op, [, k, n], q, responder) {
    if (op !== 'n' && op !== 'x') return false;
    const m = mapa()[k], idCita = 'cita-' + String(n || '').replace(/\D/g, '').padStart(2, '0');
    const apagar = () => enviar('editMessageReplyMarkup', { message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (!m) { await responder('Esa tarjeta ya no sirve'); return true; }
    if (m.hechas.includes(idCita)) { await responder('Ya la pediste'); await apagar(); return true; }
    if (op === 'x') { m.hechas.push(idCita); guardar(); await apagar(); await responder('Descartada'); return true; }
    const r = await accion('/api/envivo-noticia', { envivo: m.carpeta, cita: idCita });
    m.hechas.push(idCita); guardar(); await apagar(); await responder('En cola');
    await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: `🎬 Noticia en cola (trabajo #${r.id}: ${(r.canales || []).join(' + ')}). El guion te llega aquí para aprobarlo.` });
    return true;
  }

  return { avisar, alBoton };
}

module.exports = { crearAvisos, tarjeta, MAX_TARJETAS };
