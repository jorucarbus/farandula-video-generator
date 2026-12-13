// Dónde pasa (o se cuenta) lo de cada frase del guion dentro de un video ya transcrito: una llamada barata a Gemini sobre la
// transcripción en BLOQUES numerados. La usan scripts/tomas-de-evento.js (eventos de YouTube) y envivo/episodio.js (escenas
// del en vivo para cada frase). El guion parafrasea lo que se dijo en el directo, así que buscar palabras literales no basta.
const { bloquesDeTexto } = require('./citas');

const PROMPT = `Te paso las FRASES de un guion de farándula y la transcripción de un video (evento o transmisión en vivo), en BLOQUES numerados.
Para cada frase, di en qué bloques ocurre o se ve lo que cuenta esa frase (el momento exacto: la entrega, la reacción, el reclamo, el anuncio…).
Reglas: solo bloques donde de verdad pasa eso; máximo 3 bloques por frase; si una frase no tiene momento en el video, no la pongas.
Frases genéricas (contexto, opinión del canal, cifras de redes, preguntas al público) casi nunca tienen momento.
Responde SOLO JSON: {"momentos":[{"frase":n,"bloques":[i,...],"motivo":"qué se ve/oye ahí, máx 12 palabras"}]}`;

const reloj = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// palabras [{w,s,e}], frases [texto] → [{ a, b, frases:[k], motivo }] (a/b en segundos del video, con margen; se juntan los que se pisan)
async function momentosDeFrases(palabras, frases, { cada = 20, margen = 5, juntar = true, llamar = null, log = () => {} } = {}) {
  const pal = (palabras || []).filter(p => p.w && Number.isFinite(p.s));
  if (pal.length < 30 || !frases.length) return [];
  if (!llamar) { const g = require('../gemini'); llamar = (p, u) => g.llamarJSON(p, u, g.TAREAS.historias); }
  const bs = bloquesDeTexto(pal, { cada });
  const lista = frases.map((f, k) => `${k + 1}. ${f}`).join('\n'), lineas = bs.map((b, i) => `[${i + 1}] (${reloj(b.t0)}) ${b.texto}`);
  // un video de horas no cabe en una llamada: ventanas de ~100 mil letras (la numeración de bloques es la misma en todas)
  const ventanas = [[]]; let n = 0; for (const l of lineas) { if (n + l.length > 100000) { ventanas.push([]); n = 0; } ventanas[ventanas.length - 1].push(l); n += l.length + 1; }
  const todos = [];
  for (const v of ventanas) {
    const r = await llamar(PROMPT + (ventanas.length > 1 ? '\nEsta es SOLO una parte del video: si la frase no pasa en esta parte, no la pongas.' : ''), [{ text: `FRASES:\n${lista}\n\nBLOQUES (de ${cada} s):\n${v.join('\n')}` }]);
    todos.push(...((r && r.momentos) || []));
  }
  const out = [];
  for (const m of todos) {
    const k = Number(m.frase) - 1, ids = (m.bloques || []).map(Number).filter(i => i >= 1 && i <= bs.length).sort((a, b) => a - b); if (!frases[k] || !ids.length) continue;
    const a = Math.max(0, bs[ids[0] - 1].t0 - margen), b = bs[ids[ids.length - 1] - 1].t1 + margen, motivo = String(m.motivo || '').slice(0, 100);
    const ya = juntar && out.find(x => a < x.b && x.a < b); if (ya) { ya.a = Math.min(ya.a, a); ya.b = Math.max(ya.b, b); ya.frases.push(k); } else out.push({ a, b, frases: [k], motivo });
    log(`  frase ${k + 1} → ${Math.round(a)}-${Math.round(b)} s: ${motivo}`);
  }
  return out;
}

// para escenas sueltas: frase k → { t0, t1, motivo } (el tramo propio de esa frase, sin juntar con otras)
async function momentoPorFrase(palabras, frases, opciones = {}) {
  const ms = await momentosDeFrases(palabras, frases, { cada: 10, margen: 1, juntar: false, ...opciones }), out = {};
  for (const m of ms) for (const k of m.frases) if (!out[k]) out[k] = { t0: m.a, t1: m.b, motivo: m.motivo };
  return out;
}

module.exports = { momentosDeFrases, momentoPorFrase, PROMPT };
