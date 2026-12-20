// «Camisa holgada → posible embarazo», «surgieron rumores por la foto», «por esa prenda suelta, rumores de embarazo»: la MISMA idea con otras palabras.
// pautaGuion.quitarDuplicadas solo ve frases con las mismas palabras; esto pide a un modelo barato que señale (por número) las frases que repiten
// una idea ya dicha, y las quita aquí, sin dejar que el modelo reescriba nada (no puede inventar). Si el modelo falla, el guion queda igual.
const llano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const partir = s => String(s).replace(/\s+/g, ' ').trim().split(/(?<=[.!?…»])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«"“0-9])/).filter(Boolean);
const palabras = s => String(s).split(/\s+/).filter(Boolean).length;

const PROMPT = `Eres editor de guiones hablados de videos cortos de chisme. Te paso un guion con sus frases numeradas.
Señala las frases que REPITEN una idea que ya se dijo en una frase ANTERIOR, aunque sea con otras palabras (sinónimos, otro orden, «surgieron rumores» vs «nacieron especulaciones», «camisa holgada» vs «prenda suelta»).
Una frase NO es repetida si agrega un dato nuevo (quién, qué, cuándo, dónde, una cifra, una reacción distinta, una consecuencia) o si es una pregunta al público.
Del par repetido, señala siempre la que va DESPUÉS. Sé estricto: solo repeticiones claras, que un oyente notaría («ya lo dijo»).
Responde SOLO JSON: {"repetidas": [{"n": <número de la frase que sobra>, "repite": <número de la anterior>, "idea": "<la idea en 3-6 palabras>"}]}`;
const llamarBarato = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.citasEnVivo); };

// Frases que nunca se quitan: preguntas, citas, la que termina en ':' (presenta un clip) y las que traen una cifra o un nombre propio que no queda en el resto.
function intocable(fr, i, todas) {
  const f = fr[i]; if (/[?«»"“”:]\s*$/.test(f) || /[«»"“”]/.test(f) || /\?/.test(f)) return true;
  const resto = llano(todas.filter((_, j) => j !== i).join(' '));
  if ((f.match(/\d+/g) || []).some(n => !resto.includes(n))) return true;
  return [...f.matchAll(/(?<=\S\s)([\p{Lu}][\p{L}]{2,})/gu)].map(m => llano(m[1])).some(w => !resto.includes(w));
}

// Candado: una frase con una palabra de los DATOS de la noticia que no queda en ninguna otra frase trae información propia: no se quita.
const PAL = t => llano(t).split(/[^a-z0-9ñ]+/).filter(w => w.length >= 5);
function traeDato(f, otras, hechos) { if (!hechos || !hechos.length) return false; const dat = new Set(hechos.flatMap(h => PAL(h.texto || h))), resto = new Set(PAL(otras.join(' '))); return PAL(f).some(w => dat.has(w) && !resto.has(w)); }

async function quitar(script, { llamar = llamarBarato, maxParte = 0.3, hechos = [] } = {}) {
  const fr = partir(script); if (fr.length < 5) return { script, quitadas: [] };
  let r; try { r = await llamar(PROMPT, fr.map((f, i) => `${i + 1}. ${f}`).join('\n')); } catch (e) { return { script, quitadas: [], motivo: 'sin modelo: ' + String(e.message).slice(0, 80) }; }
  const marcadas = [...new Map(((r && r.repetidas) || []).map(x => [Number(x.n) - 1, x])).values()]
    .filter(x => Number.isInteger(Number(x.n) - 1) && Number(x.n) - 1 > 0 && Number(x.n) - 1 < fr.length && Number(x.repite) < Number(x.n));
  const fuera = new Set(); const rechazadas = [];
  for (const x of marcadas.sort((a, b) => a.n - b.n)) { const i = Number(x.n) - 1; if (intocable(fr, i, fr) || traeDato(fr[i], fr.filter((_, j) => j !== i && !fuera.has(j)), hechos)) rechazadas.push(fr[i]); else fuera.add(i); }
  if (!fuera.size) return { script, quitadas: [], rechazadas };
  if (fuera.size > Math.floor(fr.length * maxParte)) return { script, quitadas: [], rechazadas, motivo: `marcó ${fuera.size} de ${fr.length} frases: demasiadas, no se toca` };
  const quedan = fr.filter((_, i) => !fuera.has(i));
  return { script: quedan.join(' '), quitadas: fr.filter((_, i) => fuera.has(i)), ideas: marcadas.filter(x => fuera.has(Number(x.n) - 1)).map(x => x.idea), rechazadas, antes: palabras(script), despues: palabras(quedan.join(' ')) };
}
module.exports = { quitar, partir, intocable };
