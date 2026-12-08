// «Bellakath esto. Bellakath lo otro. Bellakath…»: detecta gratis cuándo el guion machaca un nombre y, solo entonces, pide UNA reescritura barata.
// La reescritura se acepta únicamente si mejora de verdad y no cambia datos; si no, queda el guion como estaba.
const llano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const frases = s => (String(s).match(/[^.!?:…]+[.!?:…]+["»”]?\s*|[^.!?:…]+$/g) || []).map(f => f.trim()).filter(Boolean);
const palabras = s => String(s).split(/\s+/).filter(Boolean).length;
const PARTE = /[^a-z0-9ñ]+/;

// Por persona: en cuántas frases sale y cuántas EMPIEZAN con su nombre (nombre de pila o completo). Sobra si abre más de 2 frases, abre dos seguidas o sale en la mitad o más (mínimo 4).
function detectar(script, personas) {
  const F = frases(script).map(f => llano(f).split(PARTE).filter(Boolean)), out = [];
  for (const nombre of [...new Set((personas || []).map(p => String((p && p.nombre) || p || '').trim()).filter(Boolean))]) {
    const pila = llano(nombre).split(PARTE).filter(Boolean)[0]; if (!pila || pila.length < 3) continue;
    const sale = F.map(w => w.includes(pila)), abre = F.map(w => w[0] === pila), n = sale.filter(Boolean).length, a = abre.filter(Boolean).length, seguidas = abre.some((x, i) => x && abre[i + 1]);
    if (a > 2 || seguidas || (n >= 4 && n >= F.length / 2)) out.push({ nombre, frases: n, abre: a, seguidas });
  }
  return out;
}
const peso = d => d.reduce((s, x) => s + x.frases + x.abre * 2 + (x.seguidas ? 2 : 0), 0);

const PROMPT = `Corriges el guion hablado de un video corto de chisme en español neutro latino. Repite demasiado los nombres que te indico y suena a lista.
Reescríbelo para que suene contado por una persona: une frases, cambia el arranque de cada una, deja el sujeto sobreentendido y usa «ella», «él» o «la otra» SOLO si no hay duda de quién es. Nunca cambies el nombre por un oficio («la cantante», «la intérprete»). Prohibido «la primera», «la segunda», «a lo que», «ante esto» y «por último»: es chisme hablado, no un informe.
Cada nombre indicado: máximo 3 veces en todo el guion, nunca al inicio de dos frases seguidas, y siempre presente en la primera frase en que sale esa persona y cuando cambia el sujeto.
Conserva TODOS los datos, su orden, quién hizo o dijo qué, el tono y casi el mismo largo. No agregues datos, reacciones, profesiones ni apodos. Si la última frase termina en dos puntos, la tuya también. Responde SOLO JSON: {"guion": "..."}`;
const llamarBarato = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.citasEnVivo); };

async function variar(script, personas, { llamar = llamarBarato } = {}) {
  const antes = detectar(script, personas); if (!antes.length) return { script, cambiado: false, antes };
  const r = await llamar(PROMPT, `NOMBRES QUE SE REPITEN: ${antes.map(x => `${x.nombre} (en ${x.frases} frases)`).join(', ')}\n\nGUION:\n${script}`), s = String((r && r.guion) || '').replace(/\s+/g, ' ').trim();
  const no = motivo => ({ script, cambiado: false, antes, motivo }), n0 = palabras(script), n = palabras(s);
  if (!s || n < n0 * 0.75 || n > n0 * 1.2) return no('cambió mucho el largo');
  if (/:$/.test(script.trim()) !== /:$/.test(s)) return no('cambió el cierre');
  const cifras = t => (t.match(/\d+/g) || []).sort().join(' '); if (cifras(script) !== cifras(s)) return no('cambió cifras');
  const base = new Set(llano(script).split(PARTE)), propios = [...s.matchAll(/[\p{L}»,] ([\p{Lu}][\p{L}]+)/gu)].map(m => llano(m[1])); if (propios.some(w => !base.has(w))) return no('agregó un nombre');
  const OFICIO = /(interprete|cantante|artista|influencer|famos[ao]|modelo|conductor[a]?|actriz|actor|presentador[a]?|primera|segunda)/g; if ((llano(s).match(OFICIO) || []).some(w => !base.has(w))) return no('cambió un nombre por un oficio');
  if (antes.some(x => !llano(s).includes(llano(x.nombre).split(PARTE)[0]))) return no('borró un nombre');
  return peso(detectar(s, personas)) < peso(antes) ? { script: s, cambiado: true, antes } : no('no mejoró');
}
module.exports = { detectar, variar };
