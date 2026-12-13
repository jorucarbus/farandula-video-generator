// Horas como se dicen en Ecuador: "a las 07:00" → "a las siete de la mañana" (pedido de ella 2026-12-12:
// "diecisiete cero cero rompe con la noticia"). Se aplica al guion antes de la voz, así voz, subtítulos y
// frases dicen lo mismo.
const UNIDADES = ['cero', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = { 3: 'treinta', 4: 'cuarenta', 5: 'cincuenta' };
const minutos = m => m < 30 ? (m === 1 ? 'uno' : UNIDADES[m]) : DECENAS[Math.floor(m / 10)] + (m % 10 ? ' y ' + (m % 10 === 1 ? 'uno' : UNIDADES[m % 10]) : '');

// h 0-23, m 0-59, ampm 'am'|'pm'|null (si viene, h está en 1-12)
function horaHablada(h, m = 0, ampm = null) {
  if (ampm === 'pm' && h < 12) h += 12; if (ampm === 'am' && h === 12) h = 0;
  if (h === 0 && m === 0) return { art: 'la', txt: 'medianoche' };
  if (h === 12 && m === 0) return { art: 'el', txt: 'mediodía' };
  const h12 = h % 12 || 12;
  const parte = h < 6 ? 'de la madrugada' : h < 12 ? 'de la mañana' : h < 13 ? 'del mediodía' : h < 19 ? 'de la tarde' : 'de la noche';
  const min = m === 0 ? '' : m === 15 ? ' y cuarto' : m === 30 ? ' y media' : ' y ' + minutos(m);
  return { art: h12 === 1 ? 'la' : 'las', txt: `${UNIDADES[h12]}${min} ${parte}` };
}

// "a las 07:00", "las 17h30", "desde las 9:00 a. m.", "a las 7 pm", "19:00 horas", "a la 1:00"
const RE = /(\b(?:a|desde|hasta|de|para|entre|por)\s+)?(\b(?:las?|el)\s+)?\b([01]?\d|2[0-3])(?:[:h.]([0-5]\d)|(?=\s*(?:a\.?\s?m\.?|p\.?\s?m\.?)(?![\p{L}])))(?:\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![\p{L}]))?(?:\s*(?:horas|hrs?\.?|h)\b)?(\s+(?:de\s+la\s+(?:mañana|tarde|noche|madrugada)|del\s+mediodía))?/giu;

function horasHabladas(texto) {
  return String(texto || '').replace(RE, (todo, prep = '', art = '', hh, mm, ap, dicha) => {
    let h = Number(hh), m = Number(mm || 0), ampm = ap ? (/^p/i.test(ap) ? 'pm' : 'am') : null;
    if (ampm && (h < 1 || h > 12)) return todo;
    if (!mm && !ampm) return todo;
    // "07.30" sin "las" puede ser una cifra (7.30 millones): solo se toca si hay artículo o el separador es ":"/"h"
    if (!art && !/[:h]/i.test(todo.slice(String(prep).length).replace(/^\D*\d+/, '').charAt(0)) && !ampm) return todo;
    if (dicha && !ampm && h < 12 && /tarde|noche/i.test(dicha)) h += 12;
    const r = horaHablada(h, m, ampm);
    if (dicha) r.txt = r.txt.replace(/ (de la|del) \S+$/, '') + dicha; // ya decía "de la tarde": no se repite
    const conArt = art || prep ? `${art ? (art.trim()[0] === art.trim()[0].toUpperCase() ? r.art[0].toUpperCase() + r.art.slice(1) : r.art) + ' ' : r.art + ' '}` : '';
    let p = prep;
    if (r.art === 'el' && /^de\s+$/i.test(p)) return (prep[0] === 'D' ? 'Del ' : 'del ') + r.txt; // "de el mediodía" → "del mediodía"
    if (r.art === 'el' && /^a\s+$/i.test(p)) { p = ''; return (prep[0] === 'A' ? 'Al ' : 'al ') + r.txt; }
    return `${p}${conArt}${r.txt}`;
  });
}

// Pasa las horas a palabras en el guion (script y frases de los beats). Devuelve true si cambió algo.
function horasEnGuion(g) {
  let cambio = false;
  const f = t => { const n = horasHabladas(t); if (n !== t) cambio = true; return n; };
  if (typeof g.script === 'string') g.script = f(g.script);
  for (const b of g.beats || []) if (typeof b.frase === 'string') b.frase = f(b.frase);
  return cambio;
}

module.exports = { horasHabladas, horaHablada, horasEnGuion };
