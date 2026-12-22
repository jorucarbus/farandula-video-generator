// Control remoto del gestor por Telegram (encima de telegramBot.js, que ya trae los guiones por aprobar):
//  - Mandar un link (o el texto de la noticia) → elegir canal → se crea el video. Lo que se escriba junto al link es la indicación.
//  - Carpetas y reparto por frase: se aprueban con un toque, o se responde con la carpeta que debe ir.
//  - Video terminado: llega el archivo, su ficha para copiar y pegar, y «Ya lo publiqué». Si falla: el motivo, Reanudar y Cancelar.
//  - /estado dice qué corre, qué espera y deja parar o cancelar (siempre pregunta antes).
//  - Un link de YouTube se mira antes de preguntar: si es un en vivo se ofrece grabarlo; si dura 20 min o más, sacar citas como podcast. Nunca se decide solo.
// Todo pasa por los MISMOS endpoints del gestor, que se niegan si el trabajo ya no espera: lo que se haga primero (PC o teléfono) vale.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ESPERA_PC = 3 * 60e3; // si el guion se aprobó en la PC, probablemente sigue sentada ahí: las carpetas llegan al teléfono solo si pasan 3 min
const MAX_VIDEO = 49 * 1048576; // tope de la Bot API
const YT = /^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\//i, MIN_PODCAST = 20 * 60;
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');
const corto = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : String(t));

// Mensaje suelto → { fuentes, indicacion } o null si no alcanza para un video.
const LINK = /(?:https?:\/\/|www\.)\S+|(?<![\w@.-])(?:[a-z0-9-]+\.)+[a-z]{2,}\/\S+/gi, hayLink = t => (String(t).match(LINK) || []).length > 0; // también «youtu.be/…» sin https
// Texto del mensaje + los links que Telegram trae aparte (texto con enlace, vista previa, botones de un reenviado). Un comando delante de un link sobra.
function textoDe(m) {
  let t = String(m.text || m.caption || '').trim();
  if (!hayLink(t)) { const u = [...(m.entities || m.caption_entities || []).map(e => e.url), m.link_preview_options && m.link_preview_options.url, ...((m.reply_markup && m.reply_markup.inline_keyboard) || []).flat().map(b => b.url)].find(x => /^https?:\/\//i.test(x || '')); if (u) t = `${u}\n${t}`; }
  return hayLink(t) ? t.replace(/^\/(?:[a-z_]+(?:@\w+)?\s+|\s*(?=https?:|www\.))/i, '').trim() : t;
}
function leerPedido(texto) {
  const t = String(texto || '').trim(), links = [...new Set((t.match(LINK) || []).map(u => (/^https?:/i.test(u) ? u : 'https://' + u).replace(/[)\],.;»"']+$/, '')))];
  if (links.length) return { fuentes: links.join('\n'), n: links.length, indicacion: t.replace(LINK, ' ').replace(/\s+/g, ' ').trim() };
  return t.length >= 80 ? { fuentes: t, n: 0, indicacion: '' } : null;
}

// «Bellakath, Alejandra Gaxiola» → carpetas reales. Exacta primero; si no, la única que lo contenga. Lanza si no existe o hay varias.
function buscarCarpetas(texto, todas) {
  return String(texto).split(/[,\n]/).map(x => x.trim()).filter(Boolean).map(q => {
    const k = norm(q), exacta = todas.filter(c => norm(c) === k), parecidas = k.length >= 3 ? todas.filter(c => norm(c).includes(k)) : [];
    if (exacta.length) return exacta[0];
    if (parecidas.length === 1) return parecidas[0];
    throw new Error(parecidas.length ? `hay varias carpetas parecidas a «${q}»: ${parecidas.slice(0, 6).join(', ')}. Escríbela completa.` : `no encuentro una carpeta para «${q}»`);
  });
}

// La línea del registro que dice por qué falló (no «terminó con código 1», que no dice nada).
function motivoDeFallo(log) {
  const l = String(log || '').split('\n').map(x => x.trim()).filter(x => x && !/terminó con código|^▶|^at |^\^|^Node\.js/.test(x));
  return corto([...l].reverse().find(x => /FALLO|error|falló|no pude|no encontr|falta|créditos|⚠/i.test(x)) || l[l.length - 1] || 'sin detalle', 500);
}

const vivo = t => !['listo', 'descartado'].includes(t.estado);
const ESPERA = { guion: 'el guion', carpetas: 'las carpetas', distribucion: 'el reparto', compilado: 'el guion del resumen (se aprueba en la PC)' };

// accion(ruta, cuerpo) = POST al gestor; leer(ruta) = GET; canales() = fichas; ficha(nombre) = { titulo, descripcion, hashtags, canal }; renders = carpeta.
function crearControl({ trabajos, guardar = () => {}, enviar, accion, leer, canales, ficha, renders, estadoArchivo, archivar = null, info = async () => null, log = () => {}, ahora = () => Date.now() }) {
  let pedidos = new Map(); const visto = new Map();
  let desde = null, nombres = {}; try { const e = JSON.parse(fs.readFileSync(estadoArchivo, 'utf8')); ({ desde, nombres = {} } = e); pedidos = new Map(e.pedidos || []); } catch { /* primera vez */ } // nombres: canal de YouTube → cómo se llama su podcast
  const guardarEstado = () => { try { fs.writeFileSync(estadoArchivo, JSON.stringify({ desde, nombres, pedidos: [...pedidos] })); } catch { /* sin estado */ } };
  if (!desde) { desde = new Date(ahora()).toISOString(); guardarEstado(); } // solo se avisa de lo que termine de aquí en adelante
  const decir = (text, extra = {}) => enviar('sendMessage', { text: corto(text, 4000), disable_web_page_preview: true, ...extra });
  const teclado = filas => ({ reply_markup: { inline_keyboard: filas } });
  const opciones = () => { const l = canales(), de = k => l.find(c => c.clave === k); return [...l.filter(c => c.monetiza && c.hermano && de(c.hermano)).map(c => ({ canal: c.nombre, gemelo: true, texto: `${c.nombre} + ${de(c.hermano).nombre}` })), ...l.map(c => ({ canal: c.nombre, gemelo: false, texto: `Solo ${c.nombre}` }))]; };

  // ---------------------------------------------------------------- carpetas y reparto
  const textoCarpetas = (t, vs) => `📁 Carpetas · #${t.id}\n${corto(t.titulo, 150)}\n\n${vs.map(v => `${v.canal || v.nombre}: ${v.protagonista ? v.protagonista + (v.otras.length ? ' + ' + v.otras.join(', ') : '') + (v.segura ? '' : ' ⚠️ revísala, puede no ser') : '❓ no encontré carpeta'}`).join('\n')}\n\nPara cambiarlas, RESPONDE a este mensaje con la principal y, si quieres, otras separadas por coma.${t.tgc && t.tgc.evento ? `\n\n🎥 Evento: ${t.tgc.evento} (saco tomas de ahí antes del video)` : '\nSi el evento está en YouTube, responde con su link y saco tomas de ahí.'}`;
  const tecladoCarpetas = (t, vs) => teclado([[...(vs.every(v => v.protagonista) ? [{ text: '✅ Hacer el video', callback_data: `p:${t.id}:${t.tgc.clave}` }] : []), { text: '✖ Cancelar', callback_data: `z:${t.id}` }]]);
  async function pedirCarpetas(t) {
    const r = await leer(`/api/carpetas-pendiente?id=${t.id}`);
    const videos = r.videos.map(v => ({ nombre: v.nombre, canal: v.canal, protagonista: v.propuesta.protagonista ? v.propuesta.protagonista.carpeta : null, segura: Boolean(v.propuesta.protagonista && v.propuesta.protagonista.segura !== false), otras: (v.propuesta.otras || []).filter(o => o.segura).map(o => o.carpeta) }));
    t.tgc = { pausa: 'carpetas', clave: crypto.randomBytes(3).toString('hex'), videos }; const m = await decir(textoCarpetas(t, videos), tecladoCarpetas(t, videos)); t.tgc.msg = m.message_id; guardar();
  }
  async function pedirReparto(t) {
    const r = await leer(`/api/distribucion-pendiente?id=${t.id}`), cuenta = v => Object.entries(v.frases.reduce((o, f) => ({ ...o, [f.carpeta]: (o[f.carpeta] || 0) + 1 }), {})).map(([c, n]) => `${c}: ${n} frase(s)`).join(', ');
    t.tgc = { pausa: 'distribucion', clave: crypto.randomBytes(3).toString('hex') };
    const m = await decir(`🎞 Reparto de tomas · #${t.id}\n${corto(t.titulo, 150)}\n\n${r.videos.map(v => `${v.canal || v.nombre}: ${cuenta(v)}`).join('\n')}`, teclado([[{ text: '✅ Hacer el video', callback_data: `p:${t.id}:${t.tgc.clave}` }, { text: '✖ Cancelar', callback_data: `z:${t.id}` }]])); t.tgc.msg = m.message_id; guardar();
  }
  const cerrarPregunta = async (t, resultado) => { const c = t.tgc; delete t.tgc; guardar(); if (c && c.msg) await enviar('editMessageText', { message_id: c.msg, text: `📁 #${t.id} · ${resultado}` }).catch(() => {}); };

  // ---------------------------------------------------------------- video listo / fallo
  // Con archivar(archivo): el MP4 va al canal de archivo de su marca y aquí solo llega el aviso con el link (este chat es
  // para armar). Si el canal falla, el video llega aquí como antes.
  const subiendo = new Set();
  async function alCanal(n, f, pie, boton, msg) {
    try {
      const r = await archivar(n + '.mp4');
      await enviar('editMessageText', { message_id: msg, text: corto(`${pie}\n📦 En el canal ${r.nombre}${r.link ? ': ' + r.link : ''}`, 4000), disable_web_page_preview: true, ...boton }).catch(() => {});
    } catch (e) {
      log('Telegram: no pude archivar ' + n + ' en su canal: ' + e.message);
      await enviar('editMessageText', { message_id: msg, text: corto(`${pie}\n⚠️ No pude subirlo al canal de archivo (${corto(e.message, 150)}): te lo mando aquí.`, 4000), disable_web_page_preview: true, ...boton }).catch(() => {});
      if (fs.existsSync(f) && fs.statSync(f).size < MAX_VIDEO) await enviar('sendVideo', { caption: corto(pie, 1024), supports_streaming: true, width: 1080, height: 1920, _archivo: { campo: 'video', ruta: f } }).catch(x => log('Telegram: no pude mandar el video ' + n + ': ' + x.message));
    }
  }
  async function entregar(t) {
    for (const n of t.nombres) {
      const f = path.join(renders, n + '.mp4'), x = ficha(n) || {}; let drive = null; try { drive = JSON.parse(fs.readFileSync(path.join(renders, n + '.drive.json'), 'utf8')).link; } catch { /* no se subió */ }
      const pie = `🎬 Listo · #${t.id} · ${x.canal || ''}\n${x.titulo || n}${drive ? '\n' + drive : '\n⚠️ No se subió a Drive'}`, boton = teclado([[{ text: '✔ Ya lo publiqué', callback_data: `v:${t.id}:${t.nombres.indexOf(n)}` }]]);
      if (archivar && fs.existsSync(f)) {
        const m = await decir(pie + '\n📦 Subiendo al canal de archivo…', boton);
        const p = alCanal(n, f, pie, boton, m.message_id); subiendo.add(p); p.finally(() => subiendo.delete(p));
      } else {
        let ok = false;
        if (fs.existsSync(f) && fs.statSync(f).size < MAX_VIDEO) try { await enviar('sendVideo', { caption: corto(pie, 1024), supports_streaming: true, width: 1080, height: 1920, ...boton, _archivo: { campo: 'video', ruta: f } }); ok = true; } catch (e) { log('Telegram: no pude mandar el video ' + n + ': ' + e.message); }
        if (!ok) await decir(pie, boton);
      }
      const pegar = [x.titulo, x.descripcion, (x.hashtags || []).map(h => (/^#/.test(h) ? h : '#' + h)).join(' ')].filter(Boolean).join('\n\n'); if (pegar) await decir(pegar); // solo: se copia manteniendo apretado
    }
  }
  const botonesFallo = t => teclado([[{ text: '▶ Reanudar', callback_data: `s:${t.id}` }, { text: '✖ Cancelar', callback_data: `z:${t.id}` }]]);

  async function revisarUno(t) {
    const fin = `${t.estado}:${t.fin || t.inicio || ''}`;
    if (['listo', 'falló', 'interrumpido'].includes(t.estado) && (t.nombres || t.compilado) && (t.fin || t.inicio || '') > desde && t.tgFin !== fin) {
      t.tgFin = fin; guardar(); // marcado antes de mandar: un video no llega dos veces
      if (t.estado !== 'listo') return decir(`${t.estado === 'falló' ? '⚠️ Falló' : '⏸ Quedó a medias (la PC o el gestor se cerró)'} · #${t.id}\n${corto(t.titulo, 200)}${t.estado === 'falló' ? '\n\n' + motivoDeFallo(t.log) : ''}\n\nLo ya hecho se reutiliza al reanudar.`, botonesFallo(t));
      if (t.compilado) return decir(`🎬 Listo el resumen de YouTube · #${t.id}\n${corto(t.titulo, 200)}\nEstá en la PC y en Drive.`);
      return entregar(t);
    }
    const pausa = t.estado === 'por aprobar' && t.nombres && ['carpetas', 'distribucion'].includes(t.pausa) && !(require('./creyente').activo() && t.creyente !== `${t.pausa}:${t.fase}`) ? t.pausa : null; // modo creyente: lo aprueba solo
    if (t.tgc && t.tgc.pausa !== pausa) await cerrarPregunta(t, t.tgc.resultado || (t.estado === 'descartado' ? '✖ Descartado en la PC' : 'Resuelto en la PC'));
    if (!pausa) { visto.delete(t.id); return; }
    if (pausa === 'distribucion' && t.tgReparto) { // pulsó «Hacer el video» en las carpetas: el reparto propuesto va incluido
      delete t.tgReparto; guardar();
      try { await accion('/api/aprobar-distribucion', { id: t.id }); return; } catch (e) { await decir(`⚠️ #${t.id}: no pude aprobar el reparto (${corto(e.message, 200)}).`); }
    }
    const k = visto.get(t.id), v = k && k.pausa === pausa ? k : { pausa, t: ahora(), fallos: 0 }; visto.set(t.id, v);
    const enTelefono = /desde Telegram/.test((t.tg && t.tg.cerrado) || '');
    if (t.tgc || v.fallos >= 3 || (!enTelefono && ahora() - v.t < ESPERA_PC)) return;
    try { await (pausa === 'carpetas' ? pedirCarpetas(t) : pedirReparto(t)); } catch (e) { delete t.tgc; if (++v.fallos === 3) await decir(`⚠️ #${t.id} espera ${ESPERA[pausa]}, pero no pude leerlo: ${corto(e.message, 200)}. Apruébalo en la PC.`).catch(() => {}); throw e; }
  }
  let ocupado = false;
  async function revisar() { if (ocupado) return; ocupado = true; try { for (const t of [...trabajos]) try { await revisarUno(t); } catch (e) { log(`Telegram: #${t.id}: ${e.message}`); } } finally { ocupado = false; } }

  // ---------------------------------------------------------------- botones
  async function alBoton(op, [, id, dato], q, responder) {
    if (op === 'g') return botonAnalisis(id, dato, q, responder);
    if (op === 'y') { const v = await accion('/api/creyente', { activo: dato === 'on', por: 'telegram' }); await responder(v.activo ? 'Creyente prendido' : 'Creyente apagado'); await enviar('editMessageText', { message_id: q.message.message_id, ...textoCreyente(v) }).catch(() => {}); return true; }
    if (!['c', 'p', 'v', 's', 'z', 'k'].includes(op)) return false;
    const apagar = () => enviar('editMessageReplyMarkup', { message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (op === 'c') { // c:<pedido>:<opción | x | i>
      const p = pedidos.get(id); if (!p) { await apagar(); await responder('Ese pedido ya se usó o se perdió: manda el link otra vez'); return true; }
      if (dato === 'x') { pedidos.delete(id); guardarEstado(); await apagar(); await responder('Cancelado'); return true; }
      if (dato === 'i') { p.indicacion = ''; await enviar('editMessageText', { message_id: q.message.message_id, ...preguntaCanal(id, p) }); await responder('Sin indicación'); return true; }
      if (dato === 'n' || dato === 't') { if (dato === 't' && !p.yt) p.yt = {}; const m = { message_id: q.message.message_id, ...(dato === 'n' ? preguntaCanal(id, p) : preguntaTipo(id, p)) }; p.msg = m.message_id; await enviar('editMessageText', m); await responder(''); return true; }
      if (dato === 'e' || dato === 'm') {
        const y = p.yt || {}, pais = dato === 'm' ? 'mexico' : 'ecuador', nombre = y.nombre || ''; pedidos.delete(id); guardarEstado(); let r;
        try { r = y.enVivo ? await accion('/api/agenda/grabar', { url: p.fuentes, nombre, pais }) : await accion('/api/podcast/analizar', { links: p.fuentes, invitado: y.invitado || '', nombre, pais }); } catch (e) { pedidos.set(id, p); guardarEstado(); throw e; }
        const no = !y.enVivo && !r.encolados, vid = y.id || r.videoId;
        await responder(no ? 'No se agregó' : 'En marcha'); await enviar('editMessageText', { message_id: q.message.message_id, text: no ? `🎙 No se agregó: ${(r.omitidos || []).join(', ')}. Sus citas están en la PC, en «En vivos y podcasts».` : `${y.enVivo ? '🔴 Grabando' : '🎙 Analizando'}: ${corto(y.titulo || nombre || 'podcast', 150)} · ${pais === 'mexico' ? 'México' : 'Ecuador'}\nCuando termine te mando las mejores citas y eliges de cuáles hacer noticia.`, ...(no || !vid ? {} : teclado([[...(y.enVivo ? [{ text: '⏹ Parar y sacar citas', callback_data: `g:${vid}:fin` }] : []), { text: '✖ Cancelar', callback_data: `g:${vid}` }]])) }).catch(() => {});
        return true;
      }
      const o = opciones()[Number(dato)]; if (!o) { await responder('Opción desconocida'); return true; }
      pedidos.delete(id); guardarEstado(); // antes de llamar: dos toques no hacen dos videos
      let r; try { r = await accion('/api/crear-video', { fuentes: p.fuentes, canal: o.canal, gemelo: o.gemelo, carpeta: 'auto', instruccion: p.indicacion }); } catch (e) { pedidos.set(id, p); guardarEstado(); throw e; }
      await responder('En cola'); await enviar('editMessageText', { message_id: q.message.message_id, text: `🎬 En cola · #${r.id} · ${o.texto}${p.indicacion ? `\nIndicación: «${corto(p.indicacion, 300)}»` : ''}\nEl guion te llega aquí para aprobarlo.`, ...teclado([[{ text: '✖ Cancelar', callback_data: `z:${r.id}` }]]) }).catch(() => {});
      return true;
    }
    const t = trabajos.find(x => x.id === Number(id)); if (!t) { await apagar(); await responder('Ese trabajo ya no existe'); return true; }
    if (op === 'p') {
      const c = t.tgc; if (!c || c.clave !== dato || t.estado !== 'por aprobar' || t.pausa !== c.pausa || c.enviando) { await responder('Ya no está pendiente'); return true; }
      c.enviando = true; c.resultado = '✔ Aprobado desde Telegram. Te mando el video cuando esté.'; // antes de llamar: si la revisión cierra el mensaje mientras tanto, dice lo correcto
      try {
        if (c.pausa === 'carpetas') { t.tgReparto = true; await accion('/api/aprobar-carpetas', { id: t.id, carpetas: Object.fromEntries(c.videos.map(v => [v.nombre, { protagonista: v.protagonista, otras: v.otras }])), ...(c.evento ? { evento: c.evento } : {}) }); } else await accion('/api/aprobar-distribucion', { id: t.id });
      } catch (e) { delete c.enviando; delete c.resultado; delete t.tgReparto; throw e; }
      await responder('Haciendo el video'); if (t.tgc === c) await cerrarPregunta(t, c.resultado); return true;
    }
    if (op === 'v') { const n = (t.nombres || [])[Number(dato)]; await accion('/api/render-publicado', { nombre: n + '.mp4', publicado: true }); await apagar(); await responder('Anotado como publicado'); return true; }
    if (op === 's') { await accion('/api/reanudar', { id: t.id }); await apagar(); await responder('Reanudado'); return true; }
    if (op === 'k') { await accion('/api/parar', { id: t.id }); await apagar(); await responder('Parando'); await decir(`⏸ #${t.id} parado. Lo ya hecho se reutiliza.`, botonesFallo(t)); return true; }
// z:<id> pregunta en un mensaje aparte (los botones del original siguen sirviendo si dice que no)
    if (dato === 'no') { await enviar('editMessageText', { message_id: q.message.message_id, text: `👍 #${t.id} sigue como estaba.` }); await responder('No se canceló'); return true; }
    if (dato !== 'si') {
      if (!vivo(t)) { await responder(t.estado === 'listo' ? 'Ese ya terminó' : 'Ese ya está cancelado'); return true; }
      await decir(`¿Cancelar #${t.id}?\n${corto(t.titulo, 200)}${t.corregir ? '\n(El video ya hecho queda como estaba)' : ''}`, teclado([[{ text: '✖ Sí, cancelar', callback_data: `z:${t.id}:si` }, { text: 'No', callback_data: `z:${t.id}:no` }]])); await responder('¿Seguro?'); return true;
    }
    for (const x of [t.tg && t.tg.mensajes && t.tg, t.tgc]) if (x) x.resultado = '✖ Cancelado desde Telegram';
    await accion('/api/cancelar', { id: t.id }); await responder('Cancelado'); await enviar('editMessageText', { message_id: q.message.message_id, text: `✖ Cancelado · #${t.id}\n${corto(t.titulo, 200)}` }).catch(() => {}); return true;
  }

  // g:<video>[:si|:no|:fin] → un podcast o en vivo pedido desde aquí: cancelarlo (pregunta antes) o cortar el en vivo y sacar sus citas
  async function botonAnalisis(vid, dato, q, responder) {
    const a = await leer('/api/agenda'), enCola = a.cola.find(x => x.videoId === vid), g = a.grabaciones.find(x => x.videoId === vid && x.estado === 'grabando'), x = enCola || g;
    if (dato === 'no') { await enviar('editMessageText', { message_id: q.message.message_id, text: '👍 Sigue como estaba.' }); await responder('No se canceló'); return true; }
    if (!x) { await responder('Ese ya terminó o ya se canceló'); return true; }
    if (dato === 'fin') { if (!g) throw new Error('todavía no está grabando'); await accion('/api/agenda/detener', { id: g.id }); await responder('Cortando y sacando citas'); return true; }
    if (dato !== 'si') { await decir(`¿Cancelar «${corto(x.titulo || x.nombre || 'podcast', 150)}» sin sacar citas?`, teclado([[{ text: '✖ Sí, cancelar', callback_data: `g:${vid}:si` }, { text: 'No', callback_data: `g:${vid}:no` }]])); await responder('¿Seguro?'); return true; }
    await accion(enCola ? '/api/podcast/quitar' : '/api/agenda/cancelar', { id: x.id }); await responder('Cancelado'); await enviar('editMessageText', { message_id: q.message.message_id, text: `✖ Cancelado · ${corto(x.titulo || x.nombre || 'podcast', 150)}` }).catch(() => {}); return true;
  }

  // ---------------------------------------------------------------- mensajes
  function preguntaTipo(k, p) {
    const y = p.yt, quien = y.nombre || y.canal, min = Math.round((y.duracion || 0) / 60);
    return { disable_web_page_preview: true, text: `${y.enVivo ? '🔴 Es un EN VIVO' : min ? `🎙 Dura ${min} min${min >= 20 ? ': parece un podcast' : ''}` : '🎙 Sacar citas'}${y.titulo ? '\n' + corto(y.titulo, 200) : ''}\n\n${y.enVivo ? 'Quién' : 'Podcast'}: ${quien || 'nombre del canal'}${y.invitado ? '\nInvitado: ' + y.invitado : ''}\n\n¿Qué hago? Las citas van al canal del país que elijas y a su gemelo.\nPara corregir el nombre, RESPONDE a este mensaje con: ${y.enVivo ? 'nombre' : 'nombre del podcast | invitado'}`,
      ...teclado([[{ text: `${y.enVivo ? '🔴 Grabar' : '🎙 Citas'} · Ecuador`, callback_data: `c:${k}:e` }, { text: `${y.enVivo ? '🔴 Grabar' : '🎙 Citas'} · México`, callback_data: `c:${k}:m` }], [...(y.enVivo ? [] : [{ text: '📰 Una noticia de todo', callback_data: `c:${k}:n` }]), { text: 'Cancelar', callback_data: `c:${k}:x` }]]) };
  }
  function preguntaCanal(k, p) {
    const o = opciones(), pares = o.map((x, i) => ({ text: x.texto, callback_data: `c:${k}:${i}` })), solos = pares.filter((_, i) => !o[i].gemelo), filas = pares.filter((_, i) => o[i].gemelo).map(x => [x]);
    for (let i = 0; i < solos.length; i += 2) filas.push(solos.slice(i, i + 2));
    return { text: `¿Para qué canal? (${p.n ? `${p.n} link${p.n > 1 ? 's' : ''}` : 'texto pegado'})${p.indicacion ? `\n\nIndicación para el guion: «${corto(p.indicacion, 600)}»` : ''}`, disable_web_page_preview: true, ...teclado([...filas, ...(p.n === 1 && YT.test(p.fuentes) ? [[{ text: '🎙 Mejor sacar citas', callback_data: `c:${k}:t` }]] : []), [...(p.indicacion ? [{ text: 'Quitar indicación', callback_data: `c:${k}:i` }] : []), { text: 'Cancelar', callback_data: `c:${k}:x` }]]) };
  }
  // ---------------------------------------------------------------- modo creyente (gestor/creyente.js)
  const textoCreyente = v => ({ text: v.activo ? '🙏 Modo CREYENTE prendido: apruebo todo solo (guion, carpetas, reparto) y la voz es siempre la gratis.' : '👀 Modo creyente apagado: cada guion y carpeta espera tu aprobación.', ...teclado([[{ text: v.activo ? '👀 Apagar creyente' : '🙏 Prender creyente', callback_data: `y:0:${v.activo ? 'off' : 'on'}` }]]) });
  async function decirCreyente() { const v = await leer('/api/creyente'); const x = textoCreyente(v); return decir(x.text, { reply_markup: x.reply_markup }); }
  const creyenteBoton = v => ({ text: v && v.activo ? '🙏 Creyente: PRENDIDO (tocar para apagar)' : '👀 Creyente: apagado (tocar para prender)', callback_data: `y:0:${v && v.activo ? 'off' : 'on'}` });
  async function estado() {
    let cy = null; try { cy = await leer('/api/creyente'); } catch { /* sin dato */ }
    const linea = t => `#${t.id} ${corto(t.titulo, 90)}`, en = e => trabajos.filter(t => t.estado === e), corren = en('corriendo'), esperan = en('por aprobar'), cola = en('en cola'), parados = [...en('falló'), ...en('interrumpido'), ...en('pausado')].filter(t => ahora() - new Date(t.fin || t.inicio || t.creado) < 2 * 864e5);
    let a = null; try { a = await leer('/api/agenda'); } catch { /* sin agenda */ } const analisis = a && a.cola ? [...a.grabaciones.filter(g => g.estado === 'grabando'), ...a.cola] : [];
    const partes = [corren.length ? corren.map(corre => `▶ Haciendo: ${linea(corre)}${corre.etapa ? `\n   (${corre.etapa})` : ''}`).join('\n') : '💤 Nada corriendo', analisis.length && `🎙 Podcasts y en vivos:\n${analisis.map(x => `${corto(x.titulo || x.nombre || 'podcast', 90)} (${x.estado === 'grabando' ? (x.tipo === 'podcast' ? 'analizando' : 'en curso') : 'en cola'})`).join('\n')}`, cola.length && `⏳ En cola:\n${cola.map(linea).join('\n')}`, esperan.length && `✋ Te esperan:\n${esperan.map(t => `${linea(t)} → ${ESPERA[t.pausa] || t.pausa}`).join('\n')}`, parados.length && `⚠️ Parados:\n${parados.map(t => `${linea(t)} (${t.estado})`).join('\n')}`].filter(Boolean);
    return decir(partes.join('\n\n'), teclado([...corren.map(corre => [{ text: `⏸ Parar #${corre.id}`, callback_data: `k:${corre.id}` }, { text: `✖ Cancelar #${corre.id}`, callback_data: `z:${corre.id}` }]), ...[...cola, ...esperan].slice(-6).map(t => [{ text: `✖ Cancelar #${t.id}`, callback_data: `z:${t.id}` }]), ...analisis.slice(0, 5).map(x => [{ text: `✖ Cancelar ${corto(x.titulo || x.nombre || 'podcast', 30)}`, callback_data: `g:${x.videoId}` }]), ...parados.slice(-5).map(t => [{ text: `▶ Reanudar #${t.id}`, callback_data: `s:${t.id}` }, { text: `✖ Cancelar #${t.id}`, callback_data: `z:${t.id}` }]), [creyenteBoton(cy)]]));
  }
  const AYUDA = '📱 Control remoto\n\n• Manda un LINK y elige el canal: se hace el video. Lo que escribas junto al link es la indicación para el guion.\n• Si es un PODCAST o un EN VIVO de YouTube, lo reconozco y te ofrezco sacar las mejores citas.\n• También puedes pegar el texto de una noticia.\n• Aquí te llegan el guion, las carpetas y el video terminado.\n\n/estado: qué se está haciendo y qué te espera\n/cancelar: cancelar un trabajo\n\nLa PC debe estar encendida con la Superapp abierta.';
  async function alMensaje(m) {
    const texto = textoDe(m), r = m.reply_to_message, contestar = { reply_to_message_id: m.message_id };
    const t = r && trabajos.find(x => x.tgc && x.tgc.pausa === 'carpetas' && x.tgc.msg === r.message_id);
    const ytEv = t && /https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/\S+/i.exec(texto);
    if (ytEv) { // link del evento: se guarda y la pregunta se vuelve a mandar con él (las carpetas no cambian)
      t.tgc = { ...t.tgc, evento: ytEv[0], clave: crypto.randomBytes(3).toString('hex') }; const vieja = t.tgc.msg, n = await decir(textoCarpetas(t, t.tgc.videos), tecladoCarpetas(t, t.tgc.videos)); t.tgc.msg = n.message_id; guardar();
      await enviar('editMessageReplyMarkup', { message_id: vieja, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      return true;
    }
    if (t) {
      try {
        const { todas } = await leer(`/api/carpetas-pendiente?id=${t.id}`), [principal, ...otras] = buscarCarpetas(texto, todas.map(c => c.nombre)); if (!principal) throw new Error('escribe el nombre de la carpeta');
        const vs = t.tgc.videos.map(v => ({ ...v, protagonista: principal, segura: true, otras: [...new Set(otras)].filter(x => x !== principal) })), vieja = t.tgc.msg;
        t.tgc = { pausa: 'carpetas', clave: crypto.randomBytes(3).toString('hex'), videos: vs, ...(t.tgc.evento ? { evento: t.tgc.evento } : {}) }; const n = await decir(textoCarpetas(t, vs), tecladoCarpetas(t, vs)); t.tgc.msg = n.message_id; guardar();
        await enviar('editMessageReplyMarkup', { message_id: vieja, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      } catch (e) { await decir('No se cambió: ' + corto(e.message, 400), contestar); }
      return true;
    }
    const kp = r && [...pedidos.keys()].find(k => pedidos.get(k).msg === r.message_id && pedidos.get(k).yt), esTipo = kp && !/¿Para qué canal/.test(r.text || '');
    if (esTipo && !hayLink(texto)) {
      const p = pedidos.get(kp), [n, inv] = texto.split('|').map(x => x.trim().slice(0, 60)); if (n) { p.yt.nombre = n; if (p.yt.canal) { nombres[p.yt.canal] = n; guardarEstado(); } } if (inv) p.yt.invitado = inv;
      const m = await enviar('sendMessage', { ...preguntaTipo(kp, p), ...contestar }), vieja = p.msg; p.msg = m.message_id; guardarEstado(); await enviar('editMessageReplyMarkup', { message_id: vieja, reply_markup: { inline_keyboard: [] } }).catch(() => {}); return true;
    }
    if (r && /^(📁|🎞)/.test(r.text || '')) { await decir('Eso ya no está pendiente: no se cambió nada.', contestar); return true; }
    if (/^\/(estado|pendientes|cancelar)\b/i.test(texto)) { await estado(); return true; }
    if (/^\/creyente\b/i.test(texto)) { await decirCreyente(); return true; }
    // /tomas Nombre: tomas de paso de esa persona (YouTube, TikTok, Instagram) a su carpeta, creándola si no existe
    { const mt = /^\/tomas(?:@\w+)?\s+(.{3,60})$/i.exec(texto); if (mt) { try { const r = await accion('/api/tomas-de-paso', { persona: mt[1].trim() }); await decir(`🎞 Busco tomas de paso de ${mt[1].trim()}: trabajo #${r.id}. Quedan en su carpeta ${r.carpeta}${r.nueva ? ' (nueva)' : ''}.`, contestar); } catch (e) { await decir('No pude: ' + corto(e.message, 300), contestar); } return true; } }
    if (/^\//.test(texto)) { await decir(AYUDA); return true; }
    if (r && !hayLink(texto)) return false; // respuesta a otra cosa (un guion viejo): no es una noticia nueva
    const p = leerPedido(texto); if (!p) { log(`Telegram: mensaje sin link reconocible (${Object.keys(m).join(', ')}): «${corto(texto, 120)}»`); await decir(`No encontré un link en tu mensaje${texto ? ` («${corto(texto, 80)}»)` : ''}.\n\n${AYUDA}`); return true; }
    enviar('sendChatAction', { action: 'typing' }).catch(() => {}); // mirar el link tarda unos segundos
    const k = crypto.randomBytes(3).toString('hex'); pedidos.set(k, p); if (pedidos.size > 30) pedidos.delete(pedidos.keys().next().value);
    let y = null; if (p.n === 1 && YT.test(p.fuentes)) { let reloj; try { y = await Promise.race([info(p.fuentes), new Promise((_, no) => { reloj = setTimeout(() => no(new Error('tardó demasiado')), 25000); })]); } catch (e) { log('Telegram: no pude mirar el link: ' + e.message); } finally { clearTimeout(reloj); } }
    if (y) { const canal = String(y.canal || '').trim(); p.yt = { id: y.id, titulo: y.titulo, canal, duracion: y.duracion, enVivo: y.enVivo, nombre: y.enVivo ? canal : nombres[canal] || canal }; }
    const env = await enviar('sendMessage', { ...(y && (y.enVivo || y.duracion >= MIN_PODCAST) ? preguntaTipo(k, p) : preguntaCanal(k, p)), ...contestar }); p.msg = env.message_id; guardarEstado(); return true; // guardado: un reinicio del gestor no inutiliza los botones
  }
  const comandos = () => enviar('setMyCommands', { commands: [{ command: 'estado', description: 'Qué se está haciendo y qué te espera' }, { command: 'creyente', description: 'Aprobar todo solo, con voz gratis (prender/apagar)' }, { command: 'cancelar', description: 'Cancelar un trabajo' }, { command: 'ayuda', description: 'Cómo pedir un video' }] }).catch(() => {});
  return { revisar, alBoton, alMensaje, comandos, esperarArchivo: () => Promise.all([...subiendo]) };
}

module.exports = { crearControl, textoDe, leerPedido, buscarCarpetas, motivoDeFallo };
