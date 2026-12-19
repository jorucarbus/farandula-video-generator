// TUS LINKS: en la pausa del guion pegas un link (TikTok, Instagram, YouTube…) y lo sueltas sobre una palabra.
// Se guarda en guion.json → insertos: [{ id, url, palabra, cerca, desde }]. Al hacer el video se baja una vez
// (noticias/<video>/insertos/<id>.mp4) y entra como la toma de la frase donde cae esa palabra (manda sobre la elegida;
// como toda toma ajena, el ensamblador la deja en 3 s como máximo).
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const palabras = t => (norm(t).match(/[\p{L}\p{N}]+/gu) || []);
const idDe = url => 'link-' + crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 10);
const esLink = u => /^https?:\/\/[^\s]+$/i.test(String(u || '').trim());

// Limpia lo que llega de la pantalla. palabra = índice en las palabras del guion (sin marcas); cerca = esa palabra y las 3 siguientes.
function limpiar(lista, script = '') {
  const w = palabras(script);
  return (Array.isArray(lista) ? lista : []).slice(0, 12).filter(x => x && esLink(x.url)).map(x => {
    const url = String(x.url).trim(), palabra = Math.max(0, Math.min(w.length - 1, Math.round(Number(x.palabra) || 0)));
    const desde = Math.max(0, Math.min(3600, Number(x.desde) || 0));
    return { id: idDe(url + '#' + palabra), url, palabra, cerca: x.cerca ? String(x.cerca).slice(0, 80) : w.slice(palabra, palabra + 4).join(' '), desde };
  });
}

// Frase (índice de beat) donde cae el link: primero por las palabras de alrededor (sobrevive a ediciones), si no por la posición.
function frasePara(beats, x) {
  const porFrase = beats.map(b => palabras(b.frase)), todas = porFrase.flat(), c = palabras(x.cerca);
  const buscar = sec => { for (let i = 0; i + sec.length <= todas.length; i++) if (sec.every((p, k) => todas[i + k] === p)) return i; return -1; };
  let pos = -1; for (let n = c.length; n >= 2 && pos < 0; n--) pos = buscar(c.slice(0, n));
  if (pos < 0) pos = Math.min(todas.length - 1, x.palabra || 0);
  let acum = 0; for (let i = 0; i < porFrase.length; i++) { acum += porFrase[i].length; if (pos < acum) return i; }
  return beats.length - 1;
}

// Baja (una vez) y devuelve [{ frase, id, ruta, url, desde, duracion }]. Un link que no baja se avisa y se salta: no frena el video.
async function preparar(g, dirNoticia, { log = console.log, bajar = null, duracionDe = null } = {}) {
  const lista = Array.isArray(g.insertos) ? g.insertos : []; if (!lista.length || !(g.beats || []).length) return [];
  const dir = path.join(dirNoticia, 'insertos'), out = []; fs.mkdirSync(dir, { recursive: true });
  bajar = bajar || (url => require('../fuentes').descargarVideo(url)); duracionDe = duracionDe || (f => require('../video').obtenerDuracion(f));
  for (const x of lista) {
    const f = path.join(dir, x.id + '.mp4');
    try {
      if (!fs.existsSync(f)) { log(`  tu link: bajando ${x.url}`); const tmp = await bajar(x.url); fs.copyFileSync(tmp, f); try { fs.unlinkSync(tmp); } catch { /* temporal */ } }
      const duracion = await duracionDe(f), frase = frasePara(g.beats, x);
      out.push({ frase, id: x.id, ruta: f, url: x.url, desde: Math.min(x.desde || 0, Math.max(0, duracion - 1)), duracion });
    } catch (e) { log(`  tu link no se pudo bajar (${x.url}): ${String(e.message).slice(0, 140)} — el video sigue sin él`); }
  }
  return out;
}

module.exports = { limpiar, frasePara, preparar, idDe, palabras };
