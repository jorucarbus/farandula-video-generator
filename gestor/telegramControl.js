// Control remoto del gestor por Telegram (encima de telegramBot.js, que ya trae los guiones por aprobar):
//  - Mandar un link (o el texto de la noticia) → elegir canal → se crea el video. Lo que se escriba junto al link es la indicación.
//  - Carpetas y reparto por frase: se aprueban con un toque, o se responde con la carpeta que debe ir.
//  - Video terminado: llega el archivo, su ficha para copiar y pegar, y «Ya lo publiqué». Si falla: el motivo, Reanudar y Cancelar.
//  - /estado dice qué corre, qué espera y deja parar o cancelar (siempre pregunta antes).
// Todo pasa por los MISMOS endpoints del gestor, que se niegan si el trabajo ya no espera: lo que se haga primero (PC o teléfono) vale.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ESPERA_PC = 3 * 60e3; // si el guion se aprobó en la PC, probablemente sigue sentada ahí: las carpetas llegan al teléfono solo si pasan 3 min
const MAX_VIDEO = 49 * 1048576; // tope de la Bot API
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');
const corto = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : String(t));

// Mensaje suelto → { fuentes, indicacion } o null si no alcanza para un video.
function leerPedido(texto) {
  const t = String(texto || '').trim(), links = [...new Set(t.match(/https?:\/\/\S+/gi) || [])];
  if (links.length) return { fuentes: links.join('\n'), n: links.length, indicacion: t.replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim() };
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
function crearControl({ trabajos, guardar = () => {}, enviar, accion, leer, canales, ficha, renders, estadoArchivo, log = () => {}, ahora = () => Date.now() }) {
  const pedidos = new Map(), visto = new Map();
  let desde = null; try { desde = JSON.parse(fs.readFileSync(estadoArchivo, 'utf8')).desde; } catch { /* primera vez */ }
  if (!desde) { desde = new Date(ahora()).toISOString(); try { fs.writeFileSync(estadoArchivo, JSON.stringify({ desde })); } catch { /* sin estado */ } } // solo se avisa de lo que termine de aquí en adelante
  const decir = (text, extra = {}) => enviar('sendMessage', { text: corto(text, 4000), disable_web_page_preview: true, ...extra });
  const teclado = filas => ({ reply_markup: { inline_keyboard: filas } });
  const opciones = () => { const l = canales(), de = k => l.find(c => c.clave === k); return [...l.filter(c => c.monetiza && c.hermano && de(c.hermano)).map(c => ({ canal: c.nombre, gemelo: true, texto: `${c.nombre} + ${de(c.hermano).nombre}` })), ...l.map(c => ({ canal: c.nombre, gemelo: false, texto: `Solo ${c.nombre}` }))]; };

  // ---------------------------------------------------------------- carpetas y reparto
  const textoCarpetas = (t, vs) => `📁 Carpetas · #${t.id}\n${corto(t.titulo, 150)}\n\n${vs.map(v => `${v.canal || v.nombre}: ${v.protagonista ? v.protagonista + (v.otras.length ? ' + ' + v.otras.join(', ') : '') + (v.segura ? '' : ' ⚠️ revísala, puede no ser') : '❓ no encontré carpeta'}`).join('\n')}\n\nPara cambiarlas, RESPONDE a este mensaje con la principal y, si quieres, otras separadas por coma.`;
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
  async function entregar(t) {
    for (const n of t.nombres) {
      const f = path.join(renders, n + '.mp4'), x = ficha(n) || {}; let drive = null; try { drive = JSON.parse(fs.readFileSync(path.join(renders, n + '.drive.json'), 'utf8')).link; } catch { /* no se subió */ }
      const pie = `🎬 Listo · #${t.id} · ${x.canal || ''}\n${x.titulo || n}${drive ? '\n' + drive : '\n⚠️ No se subió a Drive'}`, boton = teclado([[{ text: '✔ Ya lo publiqué', callback_data: `v:${t.id}:${t.nombres.indexOf(n)}` }]]);
      let ok = false;
      if (fs.existsSync(f) && fs.statSync(f).size < MAX_VIDEO) try { await enviar('sendVideo', { caption: corto(pie, 1024), supports_streaming: true, width: 1080, height: 1920, ...boton, _archivo: { campo: 'video', ruta: f } }); ok = true; } catch (e) { log('Telegram: no pude mandar el video ' + n + ': ' + e.message); }
      if (!ok) await decir(pie, boton);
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
    const pausa = t.estado === 'por aprobar' && t.nombres && ['carpetas', 'distribucion'].includes(t.pausa) ? t.pausa : null;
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
    if (!['c', 'p', 'v', 's', 'z', 'k'].includes(op)) return false;
    const apagar = () => enviar('editMessageReplyMarkup', { message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (op === 'c') { // c:<pedido>:<opción | x | i>
      const p = pedidos.get(id); if (!p) { await apagar(); await responder('Ese pedido ya se usó o se perdió: manda el link otra vez'); return true; }
      if (dato === 'x') { pedidos.delete(id); await apagar(); await responder('Cancelado'); return true; }
      if (dato === 'i') { p.indicacion = ''; await enviar('editMessageText', { message_id: q.message.message_id, ...preguntaCanal(id, p) }); await responder('Sin indicación'); return true; }
      const o = opciones()[Number(dato)]; if (!o) { await responder('Opción desconocida'); return true; }
      pedidos.delete(id); // antes de llamar: dos toques no hacen dos videos
      let r; try { r = await accion('/api/crear-video', { fuentes: p.fuentes, canal: o.canal, gemelo: o.gemelo, carpeta: 'auto', instruccion: p.indicacion }); } catch (e) { pedidos.set(id, p); throw e; }
      await responder('En cola'); await enviar('editMessageText', { message_id: q.message.message_id, text: `🎬 En cola · #${r.id} · ${o.texto}${p.indicacion ? `\nIndicación: «${corto(p.indicacion, 300)}»` : ''}\nEl guion te llega aquí para aprobarlo.`, ...teclado([[{ text: '✖ Cancelar', callback_data: `z:${r.id}` }]]) }).catch(() => {});
      return true;
    }
    const t = trabajos.find(x => x.id === Number(id)); if (!t) { await apagar(); await responder('Ese trabajo ya no existe'); return true; }
    if (op === 'p') {
      const c = t.tgc; if (!c || c.clave !== dato || t.estado !== 'por aprobar' || t.pausa !== c.pausa || c.enviando) { await responder('Ya no está pendiente'); return true; }
      c.enviando = true; c.resultado = '✔ Aprobado desde Telegram. Te mando el video cuando esté.'; // antes de llamar: si la revisión cierra el mensaje mientras tanto, dice lo correcto
      try {
        if (c.pausa === 'carpetas') { t.tgReparto = true; await accion('/api/aprobar-carpetas', { id: t.id, carpetas: Object.fromEntries(c.videos.map(v => [v.nombre, { protagonista: v.protagonista, otras: v.otras }])) }); } else await accion('/api/aprobar-distribucion', { id: t.id });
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

  // ---------------------------------------------------------------- mensajes
  function preguntaCanal(k, p) {
    const o = opciones(), pares = o.map((x, i) => ({ text: x.texto, callback_data: `c:${k}:${i}` })), solos = pares.filter((_, i) => !o[i].gemelo), filas = pares.filter((_, i) => o[i].gemelo).map(x => [x]);
    for (let i = 0; i < solos.length; i += 2) filas.push(solos.slice(i, i + 2));
    return { text: `¿Para qué canal? (${p.n ? `${p.n} link${p.n > 1 ? 's' : ''}` : 'texto pegado'})${p.indicacion ? `\n\nIndicación para el guion: «${corto(p.indicacion, 600)}»` : ''}`, disable_web_page_preview: true, ...teclado([...filas, [...(p.indicacion ? [{ text: 'Quitar indicación', callback_data: `c:${k}:i` }] : []), { text: 'Cancelar', callback_data: `c:${k}:x` }]]) };
  }
  async function estado() {
    const linea = t => `#${t.id} ${corto(t.titulo, 90)}`, en = e => trabajos.filter(t => t.estado === e), corre = en('corriendo')[0], esperan = en('por aprobar'), cola = en('en cola'), parados = [...en('falló'), ...en('interrumpido'), ...en('pausado')].filter(t => ahora() - new Date(t.fin || t.inicio || t.creado) < 2 * 864e5);
    const partes = [corre ? `▶ Haciendo: ${linea(corre)}${corre.etapa ? `\n   (${corre.etapa})` : ''}` : '💤 Nada corriendo', cola.length && `⏳ En cola:\n${cola.map(linea).join('\n')}`, esperan.length && `✋ Te esperan:\n${esperan.map(t => `${linea(t)} → ${ESPERA[t.pausa] || t.pausa}`).join('\n')}`, parados.length && `⚠️ Parados:\n${parados.map(t => `${linea(t)} (${t.estado})`).join('\n')}`].filter(Boolean);
    return decir(partes.join('\n\n'), teclado([...(corre ? [[{ text: `⏸ Parar #${corre.id}`, callback_data: `k:${corre.id}` }, { text: `✖ Cancelar #${corre.id}`, callback_data: `z:${corre.id}` }]] : []), ...[...cola, ...esperan].slice(-6).map(t => [{ text: `✖ Cancelar #${t.id}`, callback_data: `z:${t.id}` }]), ...parados.slice(-5).map(t => [{ text: `▶ Reanudar #${t.id}`, callback_data: `s:${t.id}` }, { text: `✖ Cancelar #${t.id}`, callback_data: `z:${t.id}` }])]));
  }
  const AYUDA = '📱 Control remoto\n\n• Manda un LINK y elige el canal: se hace el video. Lo que escribas junto al link es la indicación para el guion.\n• También puedes pegar el texto de una noticia.\n• Aquí te llegan el guion, las carpetas y el video terminado.\n\n/estado: qué se está haciendo y qué te espera\n/cancelar: cancelar un trabajo\n\nLa PC debe estar encendida con la Superapp abierta.';
  async function alMensaje(m) {
    const texto = String(m.text || m.caption || '').trim(), r = m.reply_to_message, contestar = { reply_to_message_id: m.message_id };
    const t = r && trabajos.find(x => x.tgc && x.tgc.pausa === 'carpetas' && x.tgc.msg === r.message_id);
    if (t) {
      try {
        const { todas } = await leer(`/api/carpetas-pendiente?id=${t.id}`), [principal, ...otras] = buscarCarpetas(texto, todas.map(c => c.nombre)); if (!principal) throw new Error('escribe el nombre de la carpeta');
        const vs = t.tgc.videos.map(v => ({ ...v, protagonista: principal, segura: true, otras: [...new Set(otras)].filter(x => x !== principal) })), vieja = t.tgc.msg;
        t.tgc = { pausa: 'carpetas', clave: crypto.randomBytes(3).toString('hex'), videos: vs }; const n = await decir(textoCarpetas(t, vs), tecladoCarpetas(t, vs)); t.tgc.msg = n.message_id; guardar();
        await enviar('editMessageReplyMarkup', { message_id: vieja, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      } catch (e) { await decir('No se cambió: ' + corto(e.message, 400), contestar); }
      return true;
    }
    if (r && /^(📁|🎞)/.test(r.text || '')) { await decir('Eso ya no está pendiente: no se cambió nada.', contestar); return true; }
    if (/^\/(estado|pendientes|cancelar)\b/i.test(texto)) { await estado(); return true; }
    if (/^\//.test(texto)) { await decir(AYUDA); return true; }
    if (r && !/https?:\/\//i.test(texto)) return false; // respuesta a otra cosa (un guion viejo): no es una noticia nueva
    const p = leerPedido(texto); if (!p) { await decir(AYUDA); return true; }
    const k = crypto.randomBytes(3).toString('hex'); pedidos.set(k, p); if (pedidos.size > 30) pedidos.delete(pedidos.keys().next().value);
    await enviar('sendMessage', { ...preguntaCanal(k, p), ...contestar }); return true;
  }
  const comandos = () => enviar('setMyCommands', { commands: [{ command: 'estado', description: 'Qué se está haciendo y qué te espera' }, { command: 'cancelar', description: 'Cancelar un trabajo' }, { command: 'ayuda', description: 'Cómo pedir un video' }] }).catch(() => {});
  return { revisar, alBoton, alMensaje, comandos };
}

module.exports = { crearControl, leerPedido, buscarCarpetas, motivoDeFallo };
