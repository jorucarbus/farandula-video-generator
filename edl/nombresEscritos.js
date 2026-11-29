// NOMBRES ESCRITOS: cuando la fuente es un video, los nombres salen de lo que Whisper/Gemini OYE ("Bella Cat" por "Bellakath",
// "Cukis" por "La Cukiss") y por eso se escribían mal. Se juntan los nombres ESCRITOS que hay a mano:
//   1) el texto del post (título, descripción, @menciones, #hashtags, cuenta que lo subió), leído con yt-dlp sin bajar nada
//   2) los nombres de las carpetas de famosos (biblioteca local), que ya están bien escritos
// y se usan dos veces: como glosario para Gemini al leer la transcripción, y para corregir el acta después (por cómo SUENA).
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', 'data-motor', 'biblioteca');
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Clave de cómo SUENA en español: "Bella Cat" y "Bellakath" → "beyakat"; "Mendoza"/"Mendozza" → "mendosa".
function sonido(t) {
  return norm(t).replace(/ /g, '').replace(/ñ/g, 'ni').replace(/ll/g, 'y').replace(/th/g, 't').replace(/ph/g, 'f').replace(/qu/g, 'k').replace(/c(?=[ei])/g, 's').replace(/[cq]/g, 'k')
    .replace(/z/g, 's').replace(/v/g, 'b').replace(/w/g, 'u').replace(/h/g, '').replace(/x/g, 'ks').replace(/y(?=[^aeiou]|$)/g, 'i').replace(/(.)\1+/g, '$1');
}

// "@la.cukiss" → "La Cukiss"; "#BellakathOficial" no se parte (no se sabe dónde): queda tal cual como pista para Gemini.
const deUsuario = u => String(u).replace(/^@/, '').replace(/[._]+/g, ' ').replace(/\d+$/, '').trim().replace(/\b\p{L}/gu, c => c.toUpperCase());

// Texto del post con yt-dlp (--dump-single-json, sin bajar el video). null si no se puede.
async function textoDelPost(url, { ytdlp = null } = {}) {
  try {
    ytdlp = ytdlp || require('../fuentes').ytdlp;
    const { stdout } = await ytdlp(url, { dumpSingleJson: true, skipDownload: true, noWarnings: true });
    const j = JSON.parse(stdout), desc = [j.title, j.description].filter(Boolean).join('\n');
    const menciones = [...new Set((desc.match(/@[\w.]{2,30}/g) || []).concat(j.uploader_id ? ['@' + String(j.uploader_id).replace(/^@/, '')] : []))];
    return { texto: desc.slice(0, 1500), menciones, hashtags: [...new Set(desc.match(/#[\p{L}\p{N}_]{2,40}/gu) || [])], cuenta: j.uploader || j.channel || '' };
  } catch { return null; }
}

function nombresDeCarpetas({ raiz = RAIZ } = {}) {
  // "BELLAKATH" → "Bellakath", "kerly Moran" → "Kerly Moran" (la carpeta da la ortografía, no las mayúsculas)
  const formato = n => (n === n.toUpperCase() ? n.toLowerCase() : n).replace(/(^|\s)(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  try { return fs.readdirSync(raiz).filter(f => f.endsWith('.clips.json')).map(f => formato(f.slice(0, -'.clips.json'.length).replace(/_/g, ' '))); } catch { return []; }
}

// Glosario para Gemini: lo escrito en el post manda; las carpetas son la lista de famosos conocidos.
function glosario(post, carpetas) {
  const partes = [];
  if (post && post.texto) partes.push(`TEXTO ESCRITO DEL POST (nombres bien escritos):\n${post.texto}`);
  if (post && post.menciones && post.menciones.length) partes.push(`Cuentas mencionadas: ${post.menciones.join(', ')}`);
  if (carpetas && carpetas.length) partes.push(`Famosos conocidos (escritura correcta): ${carpetas.join(', ')}`);
  if (!partes.length) return '';
  return `${partes.join('\n')}\n\nREGLA DE NOMBRES: el audio se transcribió de oído y los nombres pueden venir mal escritos. Si un nombre que se oye SUENA como uno de los de arriba, escríbelo EXACTAMENTE como está escrito arriba (ej. "Bella Cat" → "Bellakath"). No agregues personas que no se mencionan en el audio.`;
}

// Corrige el acta: cada persona que SUENA igual a un nombre escrito se reemplaza (en la lista y en los hechos).
function corregirActa(acta, escritos) {
  if (!acta || !escritos || !escritos.length) return { acta, cambios: [] };
  const porSonido = new Map(); for (const e of escritos) { const k = sonido(e); if (k.length >= 4 && !porSonido.has(k)) porSonido.set(k, e); }
  const cambios = [];
  const personas = (acta.personas || []).map(p => {
    const k = sonido(p), e = porSonido.get(k);
    if (e && norm(e) !== norm(p)) { cambios.push([p, e]); return e; }
    return p;
  });
  let hechos = acta.hechos || '';
  for (const [mal, bien] of cambios) hechos = hechos.split(mal).join(bien);
  return { acta: { ...acta, personas, hechos }, cambios };
}

module.exports = { sonido, deUsuario, textoDelPost, nombresDeCarpetas, glosario, corregirActa };
