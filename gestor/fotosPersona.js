// Caras por FOTOS QUE MANDA ELLA en Telegram (pedido de ella 2026-12-27: "que me pida imágenes y no esté adivinando").
// 1) El motor anota la cara que le falta (edl/caraLocal.faltaCara) y aquí se le pide: «📸 Me falta la cara de X… responde con 2-3 fotos».
// 2) Ella responde a ese mensaje con fotos (o manda fotos con el nombre en el pie). Las fotos de un mismo álbum comparten el nombre.
// 3) Unos segundos después de la última foto, la PC elige la cara que se repite (herramientas/cara_fotos.py) y la deja aprobada;
//    le manda el círculo para que vea que es esa persona. Nada de Gemini, Instagram ni Wikipedia.
const fs = require('fs');
const path = require('path');

function crearFotosPersona({ DM, enviar, bajar, carpetaDe = () => null, log = () => {}, espera = 6000, hora = () => new Date().getHours() }) {
  const C = require('../edl/caraLocal'), P = require('../edl/personas');
  const grupos = new Map(), lotes = new Map(); // media_group_id → nombre; norm(nombre) → { nombre, fotos, timer, msg }
  const decir = (text, extra = {}) => enviar('sendMessage', { text, ...extra });

  const fotoDe = m => (m.photo && m.photo.length ? m.photo[m.photo.length - 1] : m.document && /^image\//.test(m.document.mime_type || '') ? m.document : null);
  const pedidoDe = id => Object.values(C.faltan()).find(f => f.msg === id);

  async function procesar(k) {
    const l = lotes.get(k); if (!l) return; lotes.delete(k);
    try {
      const carpeta = carpetaDe(l.nombre), r = C.desdeFotos(l.fotos);
      if (!r.ok) { await decir(`⚠️ ${l.nombre}: ${r.error}.`, { reply_to_message_id: l.msg }); return; }
      const ap = C.aprobar(l.nombre, carpeta, r), circ = path.join(path.dirname(ap.foto), `${ap.slug}_vista.jpg`);
      await P.prepararCirculo(ap.foto, { rostro: r.rostro, mira: r.mira }, { lado: 'izq', salida: circ });
      const pie = `✅ Cara de ${l.nombre} aprobada${r.fotos > 1 ? ` (la misma cara en ${r.coinciden} de ${r.fotos} fotos)` : ''}${carpeta ? ` · carpeta ${carpeta}` : ''}.\nSi no es, mándame otras fotos respondiendo a este mensaje.`;
      await enviar('sendPhoto', { caption: pie, reply_to_message_id: l.msg, _archivo: { campo: 'photo', ruta: circ } }); // responder a este mensaje con fotos nuevas la corrige (se lee el nombre del pie)
      log(`Caras: ${l.nombre} aprobada desde ${l.fotos.length} foto(s) de Telegram`);
    } catch (e) { log('Caras: ' + e.message); await decir(`⚠️ ${l.nombre}: no pude revisar las fotos (${String(e.message).slice(0, 150)}).`).catch(() => {}); }
  }

  async function alMensaje(m) {
    const foto = fotoDe(m); if (!foto) return false;
    const r = m.reply_to_message, pedido = r && pedidoDe(r.message_id);
    let nombre = String(m.caption || '').replace(/\s+/g, ' ').trim();
    if (!nombre && m.media_group_id) nombre = grupos.get(m.media_group_id) || '';
    if (!nombre && pedido) nombre = pedido.nombre;
    if (!nombre && r && /^(✅|📸)/.test(r.caption || r.text || '')) nombre = ((r.caption || r.text).match(/cara de (.+?)(?: aprobada| \(|\.|$)/i) || [])[1] || '';
    if (nombre && m.media_group_id) grupos.set(m.media_group_id, nombre);
    if (!nombre) {
      if (m.media_group_id && grupos.has('aviso:' + m.media_group_id)) return true; grupos.set('aviso:' + (m.media_group_id || m.message_id), 1);
      await decir('¿De quién es? Manda la foto con su NOMBRE en el pie de foto, o respóndeme al mensaje donde te la pedí.', { reply_to_message_id: m.message_id });
      return true;
    }
    if (nombre.length > 60 || !/^[\p{L}][\p{L} .'-]+$/u.test(nombre)) return false; // un pie largo no es un nombre: lo atiende otro (p. ej. un pedido de video)
    const k = P.normalizar(nombre), l = lotes.get(k) || { nombre, fotos: [], msg: m.message_id };
    if (l.fotos.length >= 8) return true;
    const dir = path.join(DM, 'personas', 'fotos-de-ella', P.slug(nombre)); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${m.message_id}${foto.mime_type === 'image/png' ? '.png' : '.jpg'}`);
    try { fs.writeFileSync(f, await bajar(foto.file_id)); } catch (e) { await decir(`⚠️ No pude bajar la foto (${String(e.message).slice(0, 120)}).`, { reply_to_message_id: m.message_id }); return true; }
    l.fotos.push(f); clearTimeout(l.timer); l.timer = setTimeout(() => procesar(k), espera); if (l.timer.unref) l.timer.unref(); lotes.set(k, l);
    return true;
  }

  // Pide por Telegram las caras que el motor anotó como faltantes (de 8 a 22 h; cada una como mucho cada 3 días; 3 por vuelta).
  async function pedirFaltantes() {
    if (hora() < 8 || hora() >= 22) return 0;
    let n = 0;
    for (const f of Object.values(C.faltan())) {
      if (n >= 3) break;
      if (P.fotoAprobada(f.nombre, f.carpeta) || P.sinFoto(f.nombre, f.carpeta)) { C.quitarFalta(f.nombre); continue; }
      if (f.pedida && Date.now() - Date.parse(f.pedida) < 3 * 864e5) continue;
      const m = await decir(`📸 Me falta la cara de ${f.nombre}${f.motivo ? ` (para ${f.motivo})` : ''}. Responde a ESTE mensaje con 2 o 3 fotos donde se le vea bien la cara (de frente, sin lentes oscuros). La PC elige la cara que se repite.`, { reply_markup: { force_reply: true, input_field_placeholder: 'Fotos de ' + f.nombre } });
      if (m && m.message_id) C.marcarPedida(f.nombre, m.message_id); n++;
    }
    return n;
  }

  return { alMensaje, pedirFaltantes, procesar, lotes };
}

module.exports = { crearFotosPersona };
