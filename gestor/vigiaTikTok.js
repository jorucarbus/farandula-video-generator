// Vigía de cuentas de TikTok de chismes (pedido de la dueña, 2026-12-09): cada `cada` min mira si @soyeddynieblas, @dayanechrissel…
// subieron algo; cada video nuevo se baja, se transcribe y se entiende (scripts/tiktok-analizar.js, en segundo plano) y llega a
// Telegram como tarjeta con el video, el resumen y los botones:
//   🎬 Versionar            → si es de un reality conocido, primero busca el momento en su directo (gestor/clipDeChisme.js);
//                             si no, el mismo flujo de mandar un link al bot (pregunta el canal). «⏩ sin clip» (t:<k>:s) salta la búsqueda.
//   📸 Historias de @x      → las historias de esa cuenta, que se guardan SOLAS apenas el video las menciona (duran 24 h).
// Estado en data-motor/tiktok/vigia.json. Botones op 't' (t:<k>:v | t:<k>:h<i>).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const TT = require('../envivo/tiktok');

const MAX_MB_TELEGRAM = 48;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function crearVigia({ DM, enviar, lanzar, vivo, pedirNoticia, historias, buscarClip = async () => null, cancelarClip = () => false, clipActivo = () => false, realityDe = () => null, msgDe = () => null, carpetaDe = () => null, indexar = () => {}, buscarCuenta = async () => null, fuenteDe = async () => null, agruparHistorias = async () => [], videoDeHistorias = async () => null, listar = TT.listar,
  cuentas = ['soyeddynieblas', 'dayanechrissel'], cada = 40, maxA = 2, ahora = () => Date.now(), log = () => {} }) {
  const DIR = path.join(DM, 'tiktok'), F = path.join(DIR, 'vigia.json');
  fs.mkdirSync(DIR, { recursive: true });
  let st; try { st = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { st = {}; }
  st = { vistos: {}, cola: [], tarjetas: {}, ultima: 0, igCache: {}, ...st };
  const guardar = () => { fs.writeFileSync(F + '.tmp', JSON.stringify(st, null, 1)); fs.renameSync(F + '.tmp', F); };
  const regIG = () => { try { return JSON.parse(fs.readFileSync(path.join(DM, 'instagram-personas.json'), 'utf8')); } catch { return {}; } };

  // Usuario de Instagram de quien tiene la historia: el que dijo el video, el ya conocido (instagram-personas.json) o búsqueda web.
  async function usuarioDe(h) {
    if (h.usuario) return h.usuario;
    const r = regIG()[norm(h.persona)]; if (r && r.usuario) return r.usuario;
    const k = norm(h.persona); if (st.igCache[k] !== undefined) return st.igCache[k];
    let u = ''; try { u = (await buscarCuenta(h.persona)) || ''; } catch { return ''; }
    st.igCache[k] = u; guardar(); return u; // también se recuerda el «no tiene»: la búsqueda web cuesta
  }

  // por aviso (gestor/avisosAndroid.js): cada notificación del celular virtual pide mirar SOLO esa cuenta
  const pedidas = new Set();
  const aviso = c => { if (cuentas.includes(c)) pedidas.add(c); };
  async function revisarCuentas(solo = null) {
    for (const c of solo || cuentas) {
      let lista; try { lista = await listar(c, { n: 6 }); } catch (e) { log(`TikTok @${c}: no pude listar (${String(e.message).slice(0, 120)})`); continue; }
      const vistos = new Set(st.vistos[c] || []), primera = !st.vistos[c];
      for (const v of lista) {
        if (vistos.has(v.id)) continue; vistos.add(v.id);
        // la primera vez solo se toma lo de las últimas 24 h (y como mucho uno), para no llenar el teléfono con lo viejo
        if (primera && (st.cola.some(x => x.cuenta === c) || !(v.fecha && ahora() / 1000 - v.fecha < 86400))) continue;
        st.cola.push({ id: v.id, cuenta: c, url: v.url, titulo: v.titulo, carpeta: path.join(DIR, `${c}-${v.id}`), pid: null, desde: 0 });
        log(`TikTok @${c}: video nuevo ${v.id}`);
      }
      st.vistos[c] = [...vistos].slice(-200);
    }
    st.ultima = ahora(); guardar();
  }

  async function tarjeta(x) {
    const a = JSON.parse(fs.readFileSync(path.join(x.carpeta, 'analisis.json'), 'utf8')), k = crypto.randomBytes(3).toString('hex');
    const hs = [];
    for (const h of a.historias || []) if (h.red === 'instagram' || !h.red) { const u = await usuarioDe(h); if (u && !hs.some(y => y.usuario === u)) hs.push({ ...h, usuario: u }); }
    // las historias duran 24 h: se guardan ya, aunque la dueña mire la tarjeta mañana
    for (const h of hs) {
      try { const r = await historias(h.usuario, path.join(x.carpeta, 'historias', h.usuario)); h.archivos = r.ok ? r.archivos : []; h.error = r.ok ? '' : r.error; } catch (e) { h.archivos = []; h.error = e.message; }
      log(`TikTok: historias de @${h.usuario}: ${h.archivos.length ? h.archivos.length + ' guardadas' : h.error}`);
    }
    st.tarjetas[k] = { id: x.id, cuenta: x.cuenta, url: x.url, carpeta: x.carpeta, historias: hs.map(h => ({ persona: h.persona, usuario: h.usuario, que: h.que, archivos: (h.archivos || []).map(f => f.ruta), error: h.error || '' })) };
    const ks = Object.keys(st.tarjetas); if (ks.length > 80) delete st.tarjetas[ks[0]];
    guardar();
    const vistas = a.vistas ? ` · ${a.vistas >= 1000 ? Math.round(a.vistas / 1000) + ' mil' : a.vistas} vistas` : '';
    const txtH = hs.map(h => `📸 Historia de ${h.persona} (@${h.usuario}): ${h.que || ''}${h.archivos.length ? ` — guardé ${h.archivos.length}` : ` — ${h.error || 'no la encontré'}`}`).join('\n');
    const texto = [`📱 @${x.cuenta} subió${vistas} · ${a.puntaje}/10`, `«${a.chisme}»`, a.resumen, a.personas.length ? '👥 ' + a.personas.join(', ') : '', txtH, a.porque ? '💡 ' + a.porque : ''].filter(Boolean).join('\n\n').slice(0, 1024);
    const botones = { inline_keyboard: [[{ text: '🎬 Versionar', callback_data: `t:${k}:v` }], ...hs.filter(h => h.archivos.length).map((h, i) => [{ text: `📸 Ver historias de @${h.usuario}`.slice(0, 60), callback_data: `t:${k}:h${i}` }]),
      ...hs.filter(h => !h.archivos.length).map(h => [{ text: `🔗 Abrir historias de @${h.usuario}`.slice(0, 60), url: `https://www.instagram.com/stories/${h.usuario}/` }])] };
    const v = path.join(x.carpeta, a.video || 'video.mp4');
    const anotarMsg = r => { if (r && r.message_id) { st.tarjetas[k].msg = r.message_id; guardar(); } return r; }; // para reconocer tus respuestas (pistas)
    if (fs.existsSync(v) && fs.statSync(v).size < MAX_MB_TELEGRAM * 1e6) {
      try { return anotarMsg(await enviar('sendVideo', { caption: texto, reply_markup: botones, supports_streaming: true, _archivo: { campo: 'video', ruta: v } })); } catch (e) { log('TikTok: no pude mandar el video: ' + e.message); }
    }
    return anotarMsg(await enviar('sendMessage', { text: texto + '\n\n' + x.url, reply_markup: botones }));
  }

  async function revisarCola() {
    for (const x of [...st.cola]) {
      if (!x.pid) continue;
      if (fs.existsSync(path.join(x.carpeta, 'analisis.json'))) {
        st.cola = st.cola.filter(y => y !== x); guardar();
        try { await tarjeta(x); } catch (e) { log(`TikTok ${x.id}: no pude mandar la tarjeta: ${e.message}`); }
      } else if (!vivo(x.pid) || ahora() - x.desde > 40 * 60000) {
        st.cola = st.cola.filter(y => y !== x); guardar(); log(`TikTok ${x.id}: el análisis falló (ver ${path.join(x.carpeta, 'log.txt')})`);
      }
    }
    for (const x of st.cola.filter(y => !y.pid).slice(0, Math.max(0, maxA - st.cola.filter(y => y.pid).length))) {
      fs.mkdirSync(x.carpeta, { recursive: true });
      x.pid = lanzar([x.url, '--carpeta', x.carpeta, '--cuenta', x.cuenta], path.join(x.carpeta, 'log.txt')); x.desde = ahora(); guardar();
    }
  }

  let ocupado = false;
  async function tick() {
    if (ocupado) return; ocupado = true;
    try {
      if (pedidas.size) { const l = [...pedidas]; pedidas.clear(); await revisarCuentas(l); }
      else if (Number.isFinite(cada) && ahora() - st.ultima >= cada * 60000) await revisarCuentas(); // cada = Infinity: solo por aviso
      await revisarCola();
    } finally { ocupado = false; }
  }

  // Historias de los involucrados que sirven para graficar la versión (envivo/historiasNoticia.js): se bajan y filtran al versionar,
  // quedan en <carpeta>/historias-noticia.json para el video y te llegan al teléfono.
  async function prepararHistorias(t, msg) {
    let a; try { a = JSON.parse(fs.readFileSync(path.join(t.carpeta, 'analisis.json'), 'utf8')); } catch { return null; }
    const HN = require('../envivo/historiasNoticia');
    const r = await HN.paraNoticia({ chisme: a.chisme, personas: a.personas }, path.join(t.carpeta, 'historias'), { usuarioDe: p => usuarioDe({ persona: p }), bajar: historias, log });
    // ¿El TikTok muestra un pedazo de una de esas historias? Entonces esa es la fuente original (envivo/fuenteHistoria.js).
    try { r.fuente = await fuenteDe(t, r.todas || []); } catch (e) { log('TikTok: fuente original: ' + e.message); }
    const hora = f => { const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})_/.exec(path.basename(f.ruta)); return m ? new Date(Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`) - 5 * 3600e3).toISOString().slice(11, 16) : ''; };
    if (r.fuente) {
      const f = r.fuente; if (!r.historias.some(h => h.ruta === f.ruta)) r.historias.unshift({ ruta: f.ruta, usuario: f.usuario, persona: f.persona, tipo: 'video', sirve: true, puntaje: 10, que: 'la historia que muestra el TikTok (fuente original)' });
      await enviar('sendMessage', { reply_to_message_id: msg, text: f.trabajo ? `🎯 Fuente original: el TikTok usa la historia de @${f.usuario} de las ${hora(f)} (hora de Ecuador). Armo la noticia con esa historia y su audio original: trabajo #${f.trabajo}, el guion te llega para aprobar.` : f.escrito ? `🎯 Fuente original: el TikTok usa la historia de @${f.usuario} de las ${hora(f)}. No habla: lo escribió.\n«${f.escrito.slice(0, 600)}»\n\nVersiono con esas palabras textuales y la historia como imagen.` : `🎯 El TikTok usa la historia de @${f.usuario} de las ${hora(f)}, pero no tiene nada que citar: la uso para graficar.` }).catch(() => {});
    }
    // las que sirven entran como clips a la carpeta de cada persona: el motor las etiqueta y las pone en la frase que habla de eso
    if (r.historias.length) { r.biblioteca = HN.aBiblioteca(r.historias, { BIB: path.join(DM, 'biblioteca'), carpetaDe, log }); for (const c of new Set(r.biblioteca.filter(x => !x.ya).map(x => x.carpeta))) indexar(c); }
    fs.writeFileSync(path.join(t.carpeta, 'historias-noticia.json'), JSON.stringify(r, null, 1));
    if (!r.historias.length) { if (r.cuentas.length) await enviar('sendMessage', { reply_to_message_id: msg, text: `📸 Revisé las historias de ${r.cuentas.map(u => '@' + u).join(', ')}: ninguna tiene que ver con este chisme.` }).catch(() => {}); return r; }
    await enviar('sendMessage', { reply_to_message_id: msg, text: `📸 Para graficar la versión: ${r.historias.length} historia(s) que tienen que ver:\n` + r.historias.map(h => `• @${h.usuario}: ${h.que}${h.texto ? ` («${h.texto.slice(0, 80)}»)` : ''}`).join('\n') + ((r.biblioteca || []).length ? `\n\nYa están en la carpeta ${[...new Set(r.biblioteca.map(x => x.carpeta))].join(', ')}: el video las usa donde el guion habla de eso.` : '') }).catch(() => {});
    for (const h of r.historias.slice(0, 6)) {
      const video = h.tipo === 'video';
      try { await enviar(video ? 'sendVideo' : 'sendPhoto', { caption: `@${h.usuario} · ${h.que}`.slice(0, 1000), reply_to_message_id: msg, _archivo: { campo: video ? 'video' : 'photo', ruta: h.ruta } }); } catch (e) { log('TikTok: no pude mandar una historia: ' + e.message); }
    }
    return r;
  }

  async function alBoton(op, [, k, dato], q, responder) {
    if (op !== 't') return false;
    const t = st.tarjetas[k]; if (!t) { await responder('Esa tarjeta ya no sirve'); return true; }
    if (dato === 'v') {
      if (t.pedido) { await responder('Ya lo pediste'); return true; }
      t.pedido = true; guardar(); await responder('Va: primero busco la fuente original');
      // 1) historias de los involucrados: si el TikTok muestra una, la noticia sale con esa fuente y no hace falta más
      let r = null; try { r = await prepararHistorias(t, q.message.message_id); } catch (e) { log('TikTok: historias para graficar: ' + e.message); }
      if (r && r.fuente && r.fuente.trabajo) return true;
      // lo escribió en la historia: esa es la fuente, no hace falta buscar en el directo
      if (r && r.fuente && r.fuente.escrito) { await pedirNoticia(t.url, q.message.message_id, `${pistasDe(t)}${pistasDe(t) ? ' ' : ''}Fuente original: ${r.fuente.persona || '@' + r.fuente.usuario} lo escribió en su historia de Instagram: «${r.fuente.escrito.slice(0, 800)}». Cita esas palabras textuales; lo que cuenta el TikTok es solo contexto.`); return true; }
      // 2) el momento en el directo del reality, si es de uno; 3) versión normal
      let b = null; try { b = await buscarClip(t, q.message.message_id, k); } catch (e) { log('TikTok: no pude buscar el clip: ' + e.message); }
      if (!b) await pedirNoticia(t.url, q.message.message_id, pistasDe(t)); return true;
    }
    // grupo de historias (mismo tema) → un video con todas (envivo/grupoHistorias.js)
    if (/^g\d+$/.test(dato)) {
      const g = (t.grupos || [])[Number(dato.slice(1))]; if (!g) { await responder('Ese grupo ya no está'); return true; }
      if (g.pedido) { await responder('Ya lo pediste'); return true; }
      g.pedido = true; guardar(); await responder('Va: armo el video con esas historias');
      try { const r = await videoDeHistorias(g, q.message.message_id); if (r && r.trabajo) await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: `🎬 «${g.tema}»: alguien habla en las historias, sale con su audio original. Trabajo #${r.trabajo}; el guion te llega para aprobar.` }); }
      catch (e) { g.pedido = false; guardar(); await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: '⚠ No pude armar el video de esas historias: ' + String(e.message).slice(0, 200) }).catch(() => {}); }
      return true;
    }
    if (dato === 's') { if (!cancelarClip(k)) { await responder('Ya no se puede: el clip está en camino'); return true; } await responder('Va sin clip'); await pedirNoticia(t.url, q.message.message_id); return true; }
    const h = t.historias.filter(y => y.archivos.length)[Number(String(dato).slice(1))];
    if (!h) { await responder('No encuentro esas historias'); return true; }
    await responder(`Te mando ${h.archivos.length}`);
    for (const f of h.archivos.slice(0, 10)) {
      if (!fs.existsSync(f)) continue; const video = /\.(mp4|mov|webm)$/i.test(f);
      try { await enviar(video ? 'sendVideo' : 'sendPhoto', { caption: `@${h.usuario}`, reply_to_message_id: q.message.message_id, _archivo: { campo: video ? 'video' : 'photo', ruta: f } }); } catch (e) { log('TikTok: no pude mandar una historia: ' + e.message); }
    }
    // no se quedan como anécdota: se leen, se juntan por tema y cada grupo trae su botón para hacer el video
    try {
      const gs = await agruparHistorias(h.archivos.filter(f => fs.existsSync(f)).map(ruta => ({ ruta, usuario: h.usuario, persona: h.persona })));
      if (gs.length) { const base = (t.grupos || []).length; t.grupos = [...(t.grupos || []), ...gs]; guardar();
        await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: `🧩 Las historias de @${h.usuario} tratan ${gs.length} tema(s):\n` + gs.map(g => `• ${g.tema} (${g.historias.length} historia${g.historias.length > 1 ? 's' : ''}${g.historias.some(x => x.habla) ? ', habla' : ''})`).join('\n'),
          reply_markup: { inline_keyboard: gs.map((g, i) => [{ text: `🎬 Video: ${g.tema}`.slice(0, 60), callback_data: `t:${k}:g${base + i}` }]) } });
      } else await enviar('sendMessage', { reply_to_message_id: q.message.message_id, text: `Ninguna historia de @${h.usuario} tiene chisme para un video.` });
    } catch (e) { log('TikTok: no pude agrupar las historias: ' + e.message); }
    return true;
  }

  // PISTAS (pedido de la dueña, 2026-12-12): lo que respondes a una tarjeta o a cualquier aviso que cuelga de ella («ese fragmento es del
  // en vivo de La Mansión VIP») queda guardado con ese TikTok y se usa: si nombra un reality que la superapp conoce, se busca el momento
  // en su directo; si no, entra como indicación al versionar. raiz(id) sube por el hilo de respuestas hasta la tarjeta.
  function pistasDe(t) { const ps = (t.pistas || []).map(p => p.texto); return ps.length ? `Pistas de la dueña sobre este chisme (son ciertas, úsalas): ${ps.join(' / ')}.` : ''; }
  async function alRespuesta(m, raiz = id => id) {
    const r = m.reply_to_message, texto = String(m.text || '').trim(); if (!r || !texto || /^\//.test(texto) || /https?:\/\//.test(texto)) return false;
    const ids = new Set([r.message_id, raiz(r.message_id)]), k = Object.keys(st.tarjetas).find(x => ids.has(st.tarjetas[x].msg || msgDe(x))); if (!k) return false; // msgDe: tarjetas de antes de guardar su mensaje
    const t = st.tarjetas[k], contestar = { reply_to_message_id: m.message_id };
    t.pistas = [...(t.pistas || []), { texto: texto.slice(0, 500), fecha: new Date(ahora()).toISOString() }].slice(-8); guardar();
    try { fs.writeFileSync(path.join(t.carpeta, 'pistas.json'), JSON.stringify(t.pistas, null, 1)); } catch { /* la carpeta pudo borrarse */ }
    const rea = realityDe(texto);
    if (rea && rea.sinDirecto) { await enviar('sendMessage', { ...contestar, text: `📝 Anotado. Reconozco ${rea.nombre}, pero no tengo su directo en la agenda: agrégalo en «En vivos» (vigilar canal) y vuelve a responder.` }); return true; }
    if (rea) {
      if (clipActivo(k)) { await enviar('sendMessage', { ...contestar, text: `📝 Anotado. Ya estoy buscando ese momento en el directo de ${rea.nombre}.` }); return true; }
      let b = null; try { b = await buscarClip(t, t.msg || r.message_id, k); } catch (e) { log('TikTok: pista: no pude buscar el clip: ' + e.message); }
      if (b) { t.pedido = true; guardar(); await enviar('sendMessage', { ...contestar, text: `🔎 Anotado. Busco ese momento en el directo de ${b.reality}, de hora en hora hacia atrás desde que se subió el TikTok (con la huella de audio). Si aparece, te llegan las citas; si no, lo versiono normal con tu pista.` }); return true; }
      await enviar('sendMessage', { ...contestar, text: `📝 Anotado, pero no puedo buscar en el directo de ${rea.nombre}: el TikTok es de hace más de 4 días y medio (YouTube ya no guarda ese tramo). Al versionar va como indicación.` }); return true;
    }
    await enviar('sendMessage', { ...contestar, text: t.pedido ? '📝 Anotado como pista de este chisme. Ya estaba pedido: si quieres que la use, vuelve a mandar el link del TikTok con tu indicación.' : '📝 Anotado como pista: la uso cuando toques «🎬 Versionar».' });
    return true;
  }

  return { tick, aviso, alBoton, alRespuesta, prepararHistorias, estado: () => st };
}

module.exports = { crearVigia };
