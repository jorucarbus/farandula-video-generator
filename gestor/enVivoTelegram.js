// Aviso por Telegram cuando termina un en vivo grabado por la agenda: resumen + una tarjeta por cita: el texto exacto y el AUDIO del
// tramo (nota de voz; no hace falta el video para elegir). «➕ Agregar antes/después» y «✂ Quitar del inicio/final» mueven la cita de
// frase en frase sobre la transcripción y mandan la tarjeta de nuevo; el corte del video usa después exactamente ese tramo.
// con botones «🎬 Hacer noticia» / «Descartar». «Hacer noticia» llama al mismo /api/envivo-noticia del gestor (canal + gemelo por
// país) y el guion vuelve a llegar al bot para aprobarlo. Cada cita se puede pedir UNA vez (los botones se apagan al usarse).
// Podcast: cada botón dice a quién se le atribuye la frase («🎬 Lo dijo X»), así pedirla ya es confirmarlo; «✍️ Otra persona» pide el
// nombre y se responde a ese mensaje. Sin nombre no se hace la noticia.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VOC = require('../envivo/voces');
const AJ = require('../envivo/ajusteCita');
const POD = require('../envivo/podcast');

const MAX_TARJETAS = 5;
// Reparto de citas (decisión de la dueña, 2026-12-09): cada cita va a UN canal, no a los dos. Las más impactantes (mayor puntaje)
// al canal que monetiza; las demás a su gemelo. «↔ Mejor a …» la cambia de canal antes de pedirla.
const PRINCIPAL = { ecuador: 'Embajadores del Chisme', mexico: 'Chismex Picante' };
function canalesDe(pais) {
  try { const C = require('../canales'), p = C.obtener(PRINCIPAL[pais] || PRINCIPAL.ecuador), h = p && C.hermanoDe(p.nombre); return p ? { p: p.nombre, g: h ? h.nombre : null } : null; } catch { return null; }
}
// citas ya ordenadas de la más impactante a la menos: la primera mitad (redondeando hacia arriba) al monetizado
function repartir(citas, conGemelo) { const n = Math.ceil(citas.length / 2); return Object.fromEntries(citas.map((c, i) => [c.id, conGemelo && i >= n ? 'g' : 'p'])); }
const NC = () => require('../envivo/noticiaCita');
const recortar = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

// Nombres posibles para una cita de podcast, el más probable primero.
const candidatos = (c, f = {}) => [...new Set([c.habla && c.habla.nombre, ...(c.dialogo || []).map(t => t.n), ...String(f.invitado || '').split(/,|&| y /i)].map(x => String(x || '').trim()).filter(Boolean))].slice(0, 3);

function tarjeta(c, k, f = {}, dest = null) {
  const texto = `🗣 ${c.id} · ${Math.round(c.duracion)} s${c.ajustada ? ' (ajustada)' : ''} · ${recortar(String(c.tema || ''), 120)}\n💬 De qué habla: ${recortar(c.deQue || 'no se sabe; escucha el audio', 180)}\n${c.esDialogo ? recortar(VOC.textoDialogo(c.dialogo), 420) : `«${recortar(String(c.texto || ''), f.tipo === 'podcast' ? 380 : 600)}»`}${c.motivo ? '\n\n' + recortar(c.motivo, 200) : ''}`;
  const n = c.id.replace(/^cita-/, ''), dirigir = [{ text: '✍️ Decir por dónde va', callback_data: `i:${k}:${n}` }];
  const canal = dest && dest.canales && (dest.lado === 'g' ? dest.canales.g : dest.canales.p), otro = dest && dest.canales && dest.canales.g ? (dest.lado === 'g' ? dest.canales.p : dest.canales.g) : null;
  const destino = canal ? `\n📺 Va a ${canal}${dest.lado === 'p' ? ' (monetiza)' : ''}` : '', cambiar = otro ? [[{ text: recortar(`↔ Mejor a ${otro}`, 60), callback_data: `w:${k}:${n}` }]] : [];
  const largo = [[{ text: '➕ Agregar antes', callback_data: `l:${k}:${n}:i-` }, { text: '✂ Quitar del inicio', callback_data: `l:${k}:${n}:i+` }], [{ text: '✂ Quitar del final', callback_data: `l:${k}:${n}:f-` }, { text: '➕ Agregar después', callback_data: `l:${k}:${n}:f+` }]];
  if (f.tipo === 'podcast') {
    const h = c.habla || {}, quien = candidatos(c, f);
    const cuando = require('../envivo/noticiaCita').fechaLarga(f.publicado);
    return { texto: texto + `\n\n🕒 ${c.tiempo === 'coyuntural' ? 'Coyuntural (si ya no es reciente, se ubica en su momento)' : 'Atemporal (sin fecha en el video)'}${cuando ? `. Episodio del ${cuando}` : ''}\n👤 ${h.seguro ? `${c.esDialogo ? 'Lo principal parece decirlo' : 'Parece que habla'} ${h.nombre}` : `No está claro quién habla${h.rol && h.rol !== 'no_claro' ? ` (parece ${h.rol})` : ''}`}. Escucha el audio y confírmalo al elegir.${destino}`,
      botones: { inline_keyboard: [...quien.map((q, i) => [{ text: recortar(`🎬 Lo dijo ${q}`, 60), callback_data: `n:${k}:${n}:${i}` }]), [{ text: quien.length ? '✍️ Otra persona' : '🎬 Escribir quién habla', callback_data: `q:${k}:${n}` }, { text: 'Descartar', callback_data: `x:${k}:${n}` }], ...cambiar, ...largo, dirigir] } };
  }
  return { texto: texto + destino, botones: { inline_keyboard: [[{ text: canal ? recortar(`🎬 Hacer noticia → ${canal}`, 60) : '🎬 Hacer noticia', callback_data: `n:${k}:${n}` }, { text: 'Descartar', callback_data: `x:${k}:${n}` }], ...cambiar, ...largo, dirigir] } };
}

function crearAvisos({ DM, estado, guardar, enviar, accion, log = () => {}, canales = canalesDe }) {
  const dest = (m, id) => (m && m.reparto ? { canales: m.reparto.canales, lado: m.reparto.lado[id] || 'p' } : null);
  const DIR = path.join(DM, 'en-vivos');
  const mapa = () => { const st = estado(); st.tg = st.tg || {}; return st.tg; };

  // Datos de una carpeta: citas (decoradas si es podcast) y la fuente para las tarjetas.
  function cargar(carpeta) {
    const dir = path.join(DIR, carpeta), c = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')), pod = NC().esPodcast(c.fuente || {}) || fs.existsSync(path.join(dir, 'tramos.json'));
    return { dir, c, pod, f: pod ? { ...(c.fuente || {}), tipo: 'podcast' } : {}, citas: pod ? VOC.decorar(dir, c.citas || []) : c.citas || [] };
  }
  // Tarjeta = nota de voz con el tramo exacto + texto y botones. Sin video, solo el texto.
  async function mandarTarjeta(dir, x, k, f) {
    const t = tarjeta(x, k, f, dest(mapa()[k], x.id)), v = POD.videoDeCita(dir, x.id), ogg = path.join(dir, 'recortes', x.id + '.ogg');
    try {
      if (v) { await AJ.audioCita(v.ruta, v.base, x, ogg); return await enviar('sendVoice', { caption: t.texto.slice(0, 1024), reply_markup: t.botones, _archivo: { campo: 'voice', ruta: ogg } }); }
    } catch (e) { log('Telegram: no pude mandar el audio de ' + x.id + ': ' + e.message); }
    return enviar('sendMessage', { text: t.texto, reply_markup: t.botones });
  }

  async function avisar(g) {
    if (g.tipo === 'busqueda') return enviar('sendMessage', { text: `🔎 ${g.nombre}: ${g.estado !== 'listo' ? 'falló la búsqueda de' : g.momentos.length ? `encontré ${g.momentos.length} momento(s) sobre` : 'no encontré nada sobre'} «${g.tema}». ${g.estado === 'listo' && g.momentos.length ? 'Elige cuál bajar en el gestor, pestaña En vivos.' : ''}`.trim() });
    const dir = path.join(DIR, g.carpeta);
    let c = null; try { c = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')); } catch { /* sin citas */ }
    const quien = `${g.nombre}${g.titulo ? ' — ' + g.titulo : ''}`, pais = g.pais === 'mexico' ? 'México' : 'Ecuador', pod = g.tipo === 'podcast', que = pod ? 'podcast' : 'en vivo', f = pod ? { ...((c && c.fuente) || {}), tipo: 'podcast' } : {};
    if (g.estado !== 'listo' || !c) return enviar('sendMessage', { text: `⚠️ El ${que} de ${quien} (${pais}) terminó sin citas (${g.estado}). Revisa el registro en la pestaña En vivos y podcasts.` });
    if (!(c.citas || []).length && pod) return enviar('sendMessage', { text: `🎙 Analicé el podcast ${quien} (${pais}): no salió ninguna cita aprovechable.` });
    const avisadas = (c.citas || []).filter(x => x.avisada).length;
    const citas = (pod ? VOC.decorar(dir, c.citas) : c.citas || []).filter(x => !x.avisada).sort((a, b) => (b.puntaje || 0) - (a.puntaje || 0)).slice(0, MAX_TARJETAS);
    await enviar('sendMessage', { text: `${pod ? '🎙 Listo el podcast' : '📺 Terminó el en vivo de'} ${quien} (${pais})${pod && f.publicado ? `, publicado el ${require('../envivo/noticiaCita').fechaLarga(f.publicado)}` : ''}. ${c.citas.length} cita(s)${avisadas ? ` (${avisadas} ya te las mandé durante el directo)` : ''}${citas.length < c.citas.length - avisadas ? `; te mando las ${citas.length} mejores` : ''}.${citas.length ? ' Elige cuál se vuelve noticia.' : ''}` });
    const k = crypto.randomBytes(3).toString('hex'), cs = canales(g.pais === 'mexico' ? 'mexico' : 'ecuador');
    mapa()[k] = { carpeta: g.carpeta, hechas: [], ...(g.instruccion ? { instruccion: g.instruccion } : {}), ...(cs ? { reparto: { canales: cs, lado: repartir(citas, Boolean(cs.g)) } } : {}), ...(pod ? { quien: Object.fromEntries(citas.map(x => [x.id, candidatos(x, f)])) } : {}) }; guardar();
    for (const x of citas) {
      try { await mandarTarjeta(dir, x, k, f); } catch (e) { log('Telegram: no pude mandar la tarjeta de ' + x.id + ': ' + e.message); }
    }
  }

  // Citas fuertes durante un directo (envivo/alPaso.js las encuentra; el script llama a /api/envivo-al-paso). Un solo grupo de
  // botones por directo; las fuertes de verdad (9-10) van al canal que monetiza y las de 8 al gemelo (se cambia con «↔»).
  async function avisarAlPaso(carpeta, ids) {
    const { dir, c, f, citas } = cargar(carpeta), m0 = Object.entries(mapa()).find(([, x]) => x.carpeta === carpeta && x.alPaso);
    let k = m0 && m0[0];
    if (!k) {
      const fu = c.fuente || {}, cs = canales(fu.pais === 'mexico' ? 'mexico' : 'ecuador');
      k = crypto.randomBytes(3).toString('hex'); mapa()[k] = { carpeta, hechas: [], alPaso: true, ...(cs ? { reparto: { canales: cs, lado: {} } } : {}) };
      await enviar('sendMessage', { text: `🔴 En vivo de ${fu.nombre || carpeta}${fu.titulo ? ' — ' + fu.titulo : ''}: te mando las citas fuertes apenas salen, sin esperar a que termine.` });
    }
    const m = mapa()[k];
    for (const id of ids) {
      const x = citas.find(y => y.id === id); if (!x) continue;
      if (m.reparto) m.reparto.lado[id] = m.reparto.canales.g && (x.puntaje || 0) < 9 ? 'g' : 'p';
      guardar();
      try { await mandarTarjeta(dir, x, k, f); } catch (e) { log('Telegram: no pude mandar la cita al paso ' + id + ': ' + e.message); }
    }
  }

  // Botones de las tarjetas (para crearBot({ alBoton })).
  async function alBoton(op, [, k, n, i], q, responder) {
    if (!['n', 'x', 'q', 'i', 'l', 'w'].includes(op)) return false;
    const m = mapa()[k], idCita = 'cita-' + String(n || '').replace(/\D/g, '').padStart(2, '0');
    const apagar = () => enviar('editMessageReplyMarkup', { message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (!m) { await responder('Esa tarjeta ya no sirve'); return true; }
    if (m.hechas.includes(idCita)) { await responder('Ya la pediste'); await apagar(); return true; }
    if (op === 'w') {
      if (m.hechas.includes(idCita)) { await responder('Esa cita ya se pidió o se descartó'); return true; }
      if (!m.reparto || !m.reparto.canales.g) { await responder('No hay otro canal'); return true; }
      m.reparto.lado[idCita] = m.reparto.lado[idCita] === 'g' ? 'p' : 'g'; guardar();
      const { f, citas } = cargar(m.carpeta), x = citas.find(y => y.id === idCita), t = tarjeta(x, k, f, dest(m, idCita));
      if (q.message.voice || q.message.audio) await enviar('editMessageCaption', { message_id: q.message.message_id, caption: t.texto.slice(0, 1024), reply_markup: t.botones });
      else await enviar('editMessageText', { message_id: q.message.message_id, text: t.texto, reply_markup: t.botones });
      const d = dest(m, idCita); await responder('Ahora va a ' + (d.lado === 'g' ? d.canales.g : d.canales.p)); return true;
    }
    if (op === 'l') {
      if (m.hechas.includes(idCita)) { await responder('Esa cita ya se pidió o se descartó'); return true; }
      const lado = String(i || '').startsWith('i') ? 'ini' : 'fin', paso = String(i || '').endsWith('-') ? -1 : 1;
      const { dir, f } = cargar(m.carpeta), v = POD.videoDeCita(dir, idCita); if (!v) { await responder('La grabación ya no está'); return true; }
      const tr = JSON.parse(fs.readFileSync(path.join(dir, 'transcripcion.json'), 'utf8')), cob = AJ.cobertura(v.ruta, v.base);
      let nuevo; try { nuevo = AJ.ajustar(tr.palabras || [], cargar(m.carpeta).c.citas.find(x => x.id === idCita), lado, paso, cob); } catch (e) { await responder(e.message); return true; }
      require('../envivo/temaCita').cambiarCita(dir, idCita, x => AJ.aplicar(x, nuevo));
      const x = cargar(m.carpeta).citas.find(y => y.id === idCita);
      await mandarTarjeta(dir, x, k, f);
      await enviar('deleteMessage', { message_id: q.message.message_id }).catch(() => apagar());
      await responder(`Ahora dura ${Math.round(x.duracion)} s`); return true;
    }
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
    const d = dest(m, idCita), canal = d && (d.lado === 'g' ? d.canales.g : d.canales.p);
    let r; try { r = await accion('/api/envivo-noticia', { envivo: m.carpeta, cita: idCita, ...(m.instruccion ? { instruccion: m.instruccion } : {}), ...(persona ? { persona } : {}), ...(canal ? { canal, gemelo: false } : {}) }); } catch (e) { m.hechas = m.hechas.filter(x => x !== idCita); throw e; }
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

  return { avisar, avisarAlPaso, alBoton, alMensaje };
}

module.exports = { crearAvisos, tarjeta, repartir, canalesDe, MAX_TARJETAS };
