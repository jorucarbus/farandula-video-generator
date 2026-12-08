// Aviso por Telegram cuando termina un en vivo grabado por la agenda: resumen + una tarjeta por cita (con su recorte si existe)
// con botones «🎬 Hacer noticia» / «Descartar». «Hacer noticia» llama al mismo /api/envivo-noticia del gestor (canal + gemelo por
// país) y el guion vuelve a llegar al bot para aprobarlo. Cada cita se puede pedir UNA vez (los botones se apagan al usarse).
// Podcast: cada botón dice a quién se le atribuye la frase («🎬 Lo dijo X»), así pedirla ya es confirmarlo; «✍️ Otra persona» pide el
// nombre y se responde a ese mensaje. Sin nombre no se hace la noticia.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VOC = require('../envivo/voces');

const MAX_TARJETAS = 5;
const recortar = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

// Nombres posibles para una cita de podcast, el más probable primero.
const candidatos = (c, f = {}) => [...new Set([c.habla && c.habla.nombre, ...(c.dialogo || []).map(t => t.n), ...String(f.invitado || '').split(/,|&| y /i)].map(x => String(x || '').trim()).filter(Boolean))].slice(0, 3);

function tarjeta(c, k, f = {}) {
  const texto = `🗣 ${c.id} · ${Math.round(c.duracion)} s · ${recortar(String(c.tema || ''), 120)}\n💬 De qué habla: ${recortar(c.deQue || 'no se sabe; escucha el clip', 180)}\n${c.esDialogo ? recortar(VOC.textoDialogo(c.dialogo), 420) : `«${recortar(String(c.texto || ''), f.tipo === 'podcast' ? 380 : 600)}»`}${c.motivo ? '\n\n' + recortar(c.motivo, 200) : ''}`;
  const n = c.id.replace(/^cita-/, ''), dirigir = [{ text: '✍️ Decir por dónde va', callback_data: `i:${k}:${n}` }];
  if (f.tipo === 'podcast') {
    const h = c.habla || {}, quien = candidatos(c, f);
    const cuando = require('../envivo/noticiaCita').fechaLarga(f.publicado);
    return { texto: texto + `\n\n🕒 ${c.tiempo === 'coyuntural' ? 'Coyuntural (si ya no es reciente, se ubica en su momento)' : 'Atemporal (sin fecha en el video)'}${cuando ? `. Episodio del ${cuando}` : ''}\n👤 ${h.seguro ? `${c.esDialogo ? 'Lo principal parece decirlo' : 'Parece que habla'} ${h.nombre}` : `No está claro quién habla${h.rol && h.rol !== 'no_claro' ? ` (parece ${h.rol})` : ''}`}. Escucha el clip y confírmalo al elegir.`,
      botones: { inline_keyboard: [...quien.map((q, i) => [{ text: recortar(`🎬 Lo dijo ${q}`, 60), callback_data: `n:${k}:${n}:${i}` }]), [{ text: quien.length ? '✍️ Otra persona' : '🎬 Escribir quién habla', callback_data: `q:${k}:${n}` }, { text: 'Descartar', callback_data: `x:${k}:${n}` }], dirigir] } };
  }
  return { texto, botones: { inline_keyboard: [[{ text: '🎬 Hacer noticia', callback_data: `n:${k}:${n}` }, { text: 'Descartar', callback_data: `x:${k}:${n}` }], dirigir] } };
}

function crearAvisos({ DM, estado, guardar, enviar, accion, log = () => {} }) {
  const DIR = path.join(DM, 'en-vivos');
  const mapa = () => { const st = estado(); st.tg = st.tg || {}; return st.tg; };

  async function avisar(g) {
    if (g.tipo === 'busqueda') return enviar('sendMessage', { text: `🔎 ${g.nombre}: ${g.estado !== 'listo' ? 'falló la búsqueda de' : g.momentos.length ? `encontré ${g.momentos.length} momento(s) sobre` : 'no encontré nada sobre'} «${g.tema}». ${g.estado === 'listo' && g.momentos.length ? 'Elige cuál bajar en el gestor, pestaña En vivos.' : ''}`.trim() });
    const dir = path.join(DIR, g.carpeta);
    let c = null; try { c = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')); } catch { /* sin citas */ }
    const quien = `${g.nombre}${g.titulo ? ' — ' + g.titulo : ''}`, pais = g.pais === 'mexico' ? 'México' : 'Ecuador', pod = g.tipo === 'podcast', que = pod ? 'podcast' : 'en vivo', f = pod ? { ...((c && c.fuente) || {}), tipo: 'podcast' } : {};
    if (g.estado !== 'listo' || !c) return enviar('sendMessage', { text: `⚠️ El ${que} de ${quien} (${pais}) terminó sin citas (${g.estado}). Revisa el registro en la pestaña En vivos y podcasts.` });
    if (!(c.citas || []).length && pod) return enviar('sendMessage', { text: `🎙 Analicé el podcast ${quien} (${pais}): no salió ninguna cita aprovechable.` });
    const citas = (pod ? VOC.decorar(dir, c.citas) : c.citas || []).slice().sort((a, b) => (b.puntaje || 0) - (a.puntaje || 0)).slice(0, MAX_TARJETAS);
    await enviar('sendMessage', { text: `${pod ? '🎙 Listo el podcast' : '📺 Terminó el en vivo de'} ${quien} (${pais})${pod && f.publicado ? `, publicado el ${require('../envivo/noticiaCita').fechaLarga(f.publicado)}` : ''}. ${c.citas.length} cita(s)${citas.length < c.citas.length ? `; te mando las ${citas.length} mejores` : ''}. Elige cuál se vuelve noticia.` });
    const k = crypto.randomBytes(3).toString('hex'); mapa()[k] = { carpeta: g.carpeta, hechas: [], ...(pod ? { quien: Object.fromEntries(citas.map(x => [x.id, candidatos(x, f)])) } : {}) }; guardar();
    for (const x of citas) {
      const t = tarjeta(x, k, f), rec = path.join(dir, 'recortes', x.id + '.mp4');
      try {
        if (fs.existsSync(rec) && fs.statSync(rec).size < 45 * 1048576) await enviar('sendVideo', { caption: t.texto.slice(0, 1024), reply_markup: t.botones, supports_streaming: true, _archivo: { campo: 'video', ruta: rec } });
        else await enviar('sendMessage', { text: t.texto, reply_markup: t.botones });
      } catch (e) { log('Telegram: no pude mandar la tarjeta de ' + x.id + ': ' + e.message); try { await enviar('sendMessage', { text: t.texto, reply_markup: t.botones }); } catch { /* sin aviso */ } }
    }
  }

  // Botones de las tarjetas (para crearBot({ alBoton })).
  async function alBoton(op, [, k, n, i], q, responder) {
    if (!['n', 'x', 'q', 'i'].includes(op)) return false;
    const m = mapa()[k], idCita = 'cita-' + String(n || '').replace(/\D/g, '').padStart(2, '0');
    const apagar = () => enviar('editMessageReplyMarkup', { message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (!m) { await responder('Esa tarjeta ya no sirve'); return true; }
    if (m.hechas.includes(idCita)) { await responder('Ya la pediste'); await apagar(); return true; }
    if (op === 'x') { m.hechas.push(idCita); guardar(); await apagar(); await responder('Descartada'); return true; }
    if (op === 'i') {
      const p = await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: `✍️ ¿Por dónde quieres que vaya la noticia de la ${idCita}? Responde a este mensaje.`, reply_markup: { force_reply: true } });
      m.preguntas = { ...(m.preguntas || {}), [p.message_id]: { cita: idCita, tarjeta: q.message.message_id, indicacion: true, botones: q.message.reply_markup || null } }; guardar(); await responder('Escribe por dónde va'); return true;
    }
    if (op === 'q') {
      const p = await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: `¿Quién dice la ${idCita}? Responde a este mensaje con el nombre.`, reply_markup: { force_reply: true } });
      m.preguntas = { ...(m.preguntas || {}), [p.message_id]: { cita: idCita, tarjeta: q.message.message_id } }; guardar(); await responder('Escribe el nombre'); return true;
    }
    const persona = m.quien ? (m.quien[idCita] || [])[Number(i)] : undefined;
    if (m.quien && !persona) { await responder('Falta decir quién habla'); return true; }
    await pedirNoticia(m, idCita, q.message.message_id, persona); await responder('En cola');
    return true;
  }

  async function pedirNoticia(m, idCita, msg, persona) {
    if (m.hechas.includes(idCita)) return;
    m.hechas.push(idCita); // antes de llamar: dos toques seguidos no hacen dos videos
    let r; try { r = await accion('/api/envivo-noticia', { envivo: m.carpeta, cita: idCita, ...(persona ? { persona } : {}) }); } catch (e) { m.hechas = m.hechas.filter(x => x !== idCita); throw e; }
    guardar(); await enviar('editMessageReplyMarkup', { message_id: msg, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    await enviar('sendMessage', { reply_to_message_id: msg, text: `🎬 Noticia en cola (trabajo #${r.id}: ${(r.canales || []).join(' + ')}). ${persona ? `La frase va como dicha por ${persona}. ` : ''}El guion te llega aquí para aprobarlo.` });
  }

  // Respuesta con el nombre de quien habla (para crearBot({ alMensaje })). Devuelve true si era para una cita.
  async function alMensaje(msg) {
    const r = msg.reply_to_message; if (!r) return false;
    const m = Object.values(mapa()).find(x => x.preguntas && x.preguntas[r.message_id]); if (!m) return false;
    const p = m.preguntas[r.message_id], nombre = String(msg.text || '').replace(/\s+/g, ' ').trim(), decir = text => enviar('sendMessage', { reply_to_message_id: msg.message_id, text });
    if (m.hechas.includes(p.cita)) { await decir('Esa cita ya se pidió o se descartó.'); return true; }
    if (p.indicacion) {
      const t = String(msg.text || '').trim(); if (t.length < 3) { await decir('Escribe por dónde va, respondiendo al mismo mensaje.'); return true; }
      try { await accion('/api/envivo-cita-texto', { envivo: m.carpeta, cita: p.cita, campo: 'indicacion', texto: t }); } catch (e) { await decir(('No se pudo: ' + e.message).slice(0, 300)); return true; }
      await enviar('sendMessage', { reply_to_message_id: msg.message_id, text: `Guardado para la ${p.cita}. ${m.quien ? 'Elige quién lo dijo para hacer la noticia con eso.' : 'Pulsa para hacer la noticia con eso.'}`, ...(p.botones ? { reply_markup: p.botones } : {}) }); return true;
    }
    if (nombre.length < 2 || nombre.length > 60) { await decir('Escribe solo el nombre (2 a 60 letras), respondiendo al mismo mensaje.'); return true; }
    try { await pedirNoticia(m, p.cita, p.tarjeta, nombre); } catch (e) { await decir(('No se pudo: ' + e.message).slice(0, 300)); }
    return true;
  }

  return { avisar, alBoton, alMensaje };
}

module.exports = { crearAvisos, tarjeta, MAX_TARJETAS };
