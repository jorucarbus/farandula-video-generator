// Aprobar el guion también desde Telegram (bot propio, Bot API con long polling; sin servidor público).
// Mismo trabajo, dos puertas: el guion queda «por aprobar» en el gestor Y llega al bot. Lo que se apruebe primero vale; el otro
// lado se actualiza solo (los botones viejos se apagan y el mensaje dice qué pasó y dónde). Las acciones del bot llaman a los
// MISMOS endpoints del gestor (/api/aprobar-guion, /api/rehacer-guion), que se niegan si el trabajo ya no espera: no hay doble aprobación.
// Desde Telegram: Aprobar, Otra versión, y corregir el texto RESPONDIENDO al mensaje del guion (se guarda y se aplica al aprobar).
// .env: TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID (solo ese chat manda). Nunca se imprimen. Vincular: scripts/telegram-vincular.js.
const fs = require('fs');

const MAX_TG = 4000;

function llamadaReal(token) {
  return async (metodo, cuerpo, { timeoutMs = 40000 } = {}) => {
    let r;
    try {
      // cuerpo._archivo = { campo, ruta }: se manda como formulario (subir un video, p. ej. el recorte de una cita)
      let opciones;
      if (cuerpo && cuerpo._archivo) {
        const fd = new FormData(), { campo, ruta } = cuerpo._archivo;
        for (const [k, v] of Object.entries(cuerpo)) if (k !== '_archivo') fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
        fd.append(campo, await fs.openAsBlob(ruta), require('path').basename(ruta));
        opciones = { method: 'POST', body: fd, signal: AbortSignal.timeout(Math.max(timeoutMs, 180000)) };
      } else opciones = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo || {}), signal: AbortSignal.timeout(timeoutMs) };
      r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, opciones);
    } catch (e) { throw new Error(`Telegram ${metodo}: ${String(e.message).split(token).join('***')}`); }
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`Telegram ${metodo}: ${String(j.description || r.status).split(token).join('***')}`);
    return j.result;
  };
}

const esperandoGuion = t => t && t.estado === 'por aprobar' && t.pausa === 'guion' && Array.isArray(t.nombres) && t.nombres.length;

function textoGuion(t, g, i, n) {
  const cab = `📝 Guion por aprobar · #${t.id}${n > 1 ? ` (${i + 1}/${n})` : ''}\n${g.canal || ''}${g.titulo ? ' · ' + g.titulo : ''}\n\n`;
  const pie = `\n\n(${g.palabras || '?'} palabras. Para corregirlo, RESPONDE a este mensaje con el texto completo corregido.${g.cita === 'partes' ? ' [GANCHO], [CONTEXTO] y [REMATE] marcan dónde entra cada clip original: puedes moverlos; si borras [CONTEXTO], sale sin él.' : g.cita ? ' [CITA] marca dónde entra el clip del en vivo; si la mueves, entra ahí.' : ''})`;
  const cuerpo = String(g.script || '');
  return cab + (cuerpo.length > MAX_TG - cab.length - pie.length ? cuerpo.slice(0, MAX_TG - cab.length - pie.length - 1) + '…' : cuerpo) + pie;
}

function resultadoDesdeEstado(t) {
  if (!t) return '✖ El trabajo ya no existe';
  if (t.estado === 'descartado') return '✖ Descartado en el PC';
  if (t.fase === 0) return '↻ Otra versión pedida en el PC';
  return '✔ Aprobado en el PC' + (t.tg && Object.keys(t.tg.ediciones || {}).length ? ' (sin la corrección que mandaste por Telegram)' : '');
}

// alMensaje(m): respuestas que no son a un guion (p. ej. quién habla en un podcast). Devuelve true si lo atendió.
// alBoton(op, partes, q, responder): botones que no son del guion (p. ej. las tarjetas de citas de un en vivo). Devuelve true si lo atendió.
function crearBot({ token, chat, trabajos, leerGuiones, accion, guardar = () => {}, estadoArchivo = null, llamar = null, log = () => {}, alBoton = null, alMensaje = null }) {
  const tg = llamar || llamadaReal(token), CHAT = String(chat);
  let offset = 0;
  if (estadoArchivo) { try { offset = JSON.parse(fs.readFileSync(estadoArchivo, 'utf8')).offset || 0; } catch { /* primera vez */ } }
  const guardarOffset = () => { if (estadoArchivo) try { fs.writeFileSync(estadoArchivo, JSON.stringify({ offset })); } catch { /* sin estado */ } };

  async function cerrar(t, resultado) {
    const s = t.tg; if (!s || !s.mensajes) return;
    t.tg = { vez: s.vez, cerrado: resultado }; guardar(); // primero se marca: nunca se cierra (ni se aprueba) dos veces
    const ult = s.mensajes[s.mensajes.length - 1];
    try { await tg('editMessageText', { chat_id: CHAT, message_id: ult.msg, text: (ult.texto + '\n\n— ' + resultado).slice(0, 4096) }); }
    catch (e) { try { await tg('editMessageReplyMarkup', { chat_id: CHAT, message_id: ult.msg, reply_markup: { inline_keyboard: [] } }); } catch { /* ya no existe */ } log('Telegram: no pude cerrar el mensaje:', e.message); }
  }

  // Manda los guiones pendientes que aún no salieron y cierra los que ya se resolvieron (en el PC o en Telegram).
  async function revisar() {
    for (const t of trabajos) {
      const abierto = t.tg && t.tg.mensajes;
      if (abierto && !esperandoGuion(t)) { await cerrar(t, t.tg.resultado || resultadoDesdeEstado(t)); continue; }
      if (!esperandoGuion(t) || abierto) continue;
      let gs; try { gs = leerGuiones(t); } catch (e) { log('Telegram: no pude leer el guion de #' + t.id + ':', e.message); continue; }
      const vez = ((t.tg && t.tg.vez) || 0) + 1, mensajes = [];
      t.tg = { vez, mensajes, ediciones: {} }; // marcado antes de mandar: si algo falla a medias no se manda dos veces
      try {
        for (let i = 0; i < gs.length; i++) {
          const texto = textoGuion(t, gs[i], i, gs.length), ultimo = i === gs.length - 1;
          const m = await tg('sendMessage', { chat_id: CHAT, text: texto, ...(ultimo ? { reply_markup: botones(t.id, vez) } : {}) });
          mensajes.push({ msg: m.message_id, nombre: gs[i].nombre, canal: gs[i].canal || gs[i].nombre, texto });
        }
      } catch (e) { log('Telegram: no pude mandar el guion de #' + t.id + ':', e.message); if (!mensajes.length) t.tg = { vez }; }
      guardar();
    }
  }
  const botones = (id, vez) => ({ inline_keyboard: [[{ text: '✅ Aprobar', callback_data: `a:${id}:${vez}` }, { text: '↻ Otra versión', callback_data: `r:${id}:${vez}` }]] });

  async function atender(u) {
    if (u.callback_query) {
      const q = u.callback_query, de = q.message && q.message.chat && String(q.message.chat.id);
      if (de !== CHAT) return;
      const partes = String(q.data || '').split(':'), [op, id, vez] = partes, t = trabajos.find(x => x.id === Number(id));
      const responder = text => tg('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: false }).catch(() => {});
      if (op !== 'a' && op !== 'r' && alBoton) { try { if (await alBoton(op, partes, q, responder)) return; } catch (e) { return responder(('No se pudo: ' + e.message).slice(0, 190)); } }
      if (!t || !t.tg || t.tg.vez !== Number(vez) || !t.tg.mensajes || !esperandoGuion(t)) return responder('Ya no está pendiente (se resolvió en otro lado).');
      try {
        // el resultado se anota ANTES de llamar: si el gestor cierra el mensaje mientras tanto, dice lo correcto
        if (op === 'a') {
          const ed = t.tg.ediciones || {}, n = Object.keys(ed).length;
          t.tg.resultado = '✔ Aprobado desde Telegram' + (n ? ` (con ${n} corrección(es) tuya(s))` : '');
          await accion('/api/aprobar-guion', { id: t.id, guiones: ed });
          await responder('Aprobado'); await cerrar(t, t.tg.resultado);
        } else if (op === 'r') {
          t.tg.resultado = '↻ Otra versión pedida desde Telegram (te llega cuando esté)';
          await accion('/api/rehacer-guion', { id: t.id });
          await responder('Escribiendo otra versión'); await cerrar(t, t.tg.resultado);
        } else return responder('Botón desconocido');
      } catch (e) { if (t.tg) delete t.tg.resultado; await responder(('No se pudo: ' + e.message).slice(0, 190)); }
      return;
    }
    const m = u.message; if (!m || String(m.chat && m.chat.id) !== CHAT) return;
    const r = m.reply_to_message;
    const t = r && trabajos.find(x => x.tg && x.tg.mensajes && x.tg.mensajes.some(y => y.msg === r.message_id));
    if (!t && alMensaje && await alMensaje(m)) return;
    if (!r || !t) {
      if (/^\/(start|ayuda|pendientes)/.test(m.text || '')) {
        const pend = trabajos.filter(esperandoGuion);
        return tg('sendMessage', { chat_id: CHAT, text: pend.length ? `Guiones por aprobar: ${pend.map(x => '#' + x.id).join(', ')}. Te llegan aquí con sus botones.` : 'No hay guiones por aprobar ahora.' });
      }
      return;
    }
    const destino = t.tg.mensajes.find(y => y.msg === r.message_id), texto = String(m.text || '').replace(/\s+/g, ' ').trim();
    if (!esperandoGuion(t)) return tg('sendMessage', { chat_id: CHAT, reply_to_message_id: m.message_id, text: 'Ese guion ya no está pendiente: la corrección no se aplicó.' });
    if (texto.length < 80 || texto.length > 3500) return tg('sendMessage', { chat_id: CHAT, reply_to_message_id: m.message_id, text: 'La corrección debe ser el guion COMPLETO (entre 80 y 3500 letras). No se guardó.' });
    t.tg.ediciones = { ...(t.tg.ediciones || {}), [destino.nombre]: texto }; guardar();
    return tg('sendMessage', { chat_id: CHAT, reply_to_message_id: m.message_id, text: `Corrección guardada para ${destino.canal}. Pulsa ✅ Aprobar para usarla (u ↻ Otra versión para descartarla).` });
  }

  let vivo = false;
  async function bucle() {
    vivo = true;
    let espera = 2000;
    while (vivo) {
      try {
        const us = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] });
        for (const u of us) { offset = u.update_id + 1; guardarOffset(); try { await atender(u); } catch (e) { log('Telegram: error al atender:', e.message); } }
        espera = 2000;
      } catch (e) { log(e.message); await new Promise(r => setTimeout(r, espera)); espera = Math.min(espera * 2, 60000); }
    }
  }
  return { revisar, atender, bucle, enviar: (m, c) => tg(m, { chat_id: CHAT, ...c }), parar: () => { vivo = false; } };
}

module.exports = { crearBot, textoGuion, resultadoDesdeEstado, esperandoGuion };
