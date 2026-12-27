// ESQUEMA antes de escribir. La lectura de la noticia trae datos sueltos que a veces dicen lo MISMO con otras palabras
// («interpretaron la camisa como embarazo», «surgen rumores de embarazo», «el estreno inició las teorías de embarazo»…). Como el escritor
// tenía que usar TODOS, armaba el guion frase por frase y repetía la idea cuatro veces. Aquí, UNA llamada barata:
//   1) agrupa los datos que cuentan la misma idea (una idea = un grupo de datos),
//   2) ordena las ideas como se cuenta un chisme: primero lo más VENDEDOR de la noticia (no tiene que ser el hecho), luego lo que lo complementa, el contexto al final.
// El escritor recibe las ideas en orden («cuéntalo de corrido, cada idea una vez») y el control de cobertura cuenta por IDEA, no por dato.
const ROLES = new Set(['gancho', 'desarrollo', 'contexto', 'remate']);
const PROMPT = `Preparas el esquema de un guion hablado de chisme (video corto). Te paso los DATOS numerados de la noticia.
1) AGRUPA los datos que cuentan la MISMA idea aunque usen otras palabras (p. ej. «surgen rumores de embarazo» y «interpretaron la camisa como señal de embarazo» son la misma idea: van juntos). Cada dato va en UN solo grupo.
2) ORDENA las ideas como se cuenta un chisme de corrido: la PRIMERA es la MÁS VENDEDORA, la que más engancha y más va a hacer comentar, siempre de ESTA noticia: puede ser el hecho mismo, una frase fuerte que alguien dijo, la reacción o la respuesta más picante, una cifra o un contraste que sorprende (decisión de la dueña, 2026-12-27: no hace falta abrir con «la noticia»). NUNCA abre con antecedentes, contexto viejo o detalles menores. Si la primera NO es el hecho, la segunda idea cuenta el hecho, para que se entienda de qué se habla. Después lo que lo complementa y sube la tensión. Los antecedentes y detalles menores al final.
3) A cada idea dale un rol: gancho (solo la primera), desarrollo, contexto o remate (la última, si cierra la historia), y escribe la idea en una frase corta con tus palabras SIN agregar nada que no esté en sus datos.
Responde SOLO JSON: {"ideas": [{"idea": "...", "datos": [números], "rol": "gancho|desarrollo|contexto|remate"}]}`;
const llamarBarato = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.esquema); };

// Solo los datos de la noticia (no el contexto de internet ni el comentario del narrador). Devuelve { ideas:[{idea, rol, datos:[índices en hechos]}] } o null.
async function armar(hechos, { indicacion = '', llamar = llamarBarato } = {}) {
  const base = hechos.map((h, i) => ({ h, i })).filter(x => !x.h.contexto && !x.h.comentario);
  if (base.length < 4) return null; // con pocos datos no hay nada que agrupar
  let r; try { r = await llamar(PROMPT, `${indicacion ? `ENFOQUE DEL VIDEO (solo para ordenar el desarrollo; no cambia el gancho): ${indicacion}\n\n` : ''}DATOS:\n${base.map((x, k) => `${k + 1}. ${x.h.texto}`).join('\n')}`); } catch { return null; }
  const usados = new Set(), ideas = [];
  for (const it of (r && r.ideas) || []) {
    const datos = [...new Set((it.datos || []).map(n => Number(n) - 1))].filter(k => Number.isInteger(k) && k >= 0 && k < base.length && !usados.has(k));
    if (!datos.length || !String(it.idea || '').trim()) continue; datos.forEach(k => usados.add(k));
    ideas.push({ idea: String(it.idea).trim(), rol: ROLES.has(it.rol) ? it.rol : 'desarrollo', datos: datos.map(k => base[k].i) });
  }
  base.forEach((x, k) => { if (!usados.has(k)) ideas.push({ idea: x.h.texto, rol: 'desarrollo', datos: [x.i] }); }); // ningún dato se pierde
  if (!ideas.length) return null;
  ideas.forEach((x, k) => { if (x.rol === 'gancho' && k > 0) x.rol = 'desarrollo'; }); ideas[0].rol = 'gancho';
  return { ideas };
}

// Marca cada dato con su grupo (para que la cobertura cuente por idea). Devuelve una copia de hechos.
function conGrupos(hechos, esquema) {
  const out = hechos.map(h => { const c = { ...h }; delete c.grupo; return c; }); if (!esquema) return out;
  esquema.ideas.forEach((x, g) => x.datos.forEach(i => { if (out[i]) out[i].grupo = g + 1; }));
  return out;
}

// Bloque para el escritor: las ideas en orden, con sus datos de apoyo.
function bloque(esquema, hechos) {
  return `=== ESQUEMA DEL GUION (OBLIGATORIO: UNA sola historia contada de corrido; la PRIMERA frase cuenta la idea 1, que es el gancho) ===
${esquema.ideas.map((x, k) => `${k + 1}. [${x.rol}] ${x.idea}\n   datos: ${x.datos.map(i => hechos[i].texto + (hechos[i].confirmado === false ? ' [NO CONFIRMADO]' : '')).join(' / ')}`).join('\n')}
CÓMO SE ESCRIBE: cuéntalo como una persona que le cuenta el chisme a una amiga, de corrido, enlazando una idea con la siguiente («y ojo», «pero ahí no acaba», «lo que nadie esperaba…»). NO es una lista: no escribas una frase por dato.
Cada idea se dice UNA sola vez: sus datos de apoyo van juntos en esa misma parte. Prohibido volver a una idea ya contada con otras palabras (ni al final para «resumir»).
=== FIN DEL ESQUEMA ===`;
}
module.exports = { armar, conGrupos, bloque };
