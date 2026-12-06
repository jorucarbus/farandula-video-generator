// PREFILTRO LOCAL de en vivos largos (reality 24/7, transmisiones de horas): antes de mandarle el texto a Gemini para sacar citas,
// un modelo local (Qwen3 8B en Ollama, gratis) le pone a cada bloque de ~60 s un puntaje de 0 a 10 según si tiene algo citable para
// farándula. Solo los bloques que pasan el umbral (con uno de margen a cada lado, para no cortar una frase) siguen a Gemini.
// Si Ollama no responde, NO se filtra nada (todo sigue a Gemini, como antes): degradar, nunca perder una cita.
const { bloquesDeTexto } = require('./citas');

const SISTEMA = `Eres editor de un canal de farándula (Ecuador y México). Te paso un tramo de la transcripción automática de un en vivo,
un programa o un reality. Decide si en ESTE tramo hay algo que valga la pena citar en un video corto: una confesión, una pelea o
discusión, una acusación o crítica a otra persona con nombre, un anuncio (relación, ruptura, embarazo, proyecto), una reacción
emocional fuerte, o una frase textual polémica o graciosa dicha por un famoso o participante.
NO valen: saludos, publicidad, lectura de comentarios sin contenido, música, relleno del presentador, explicar reglas del programa.
Responde SOLO JSON: {"puntaje": 0-10, "motivo": "máx 15 palabras", "personas": ["nombres que aparecen"]}.
Puntaje: 0-2 nada; 3-4 dato menor; 5-6 citable; 7-8 muy buena; 9-10 explosiva.`;

function bloques(palabras, { seg = 60 } = {}) { return bloquesDeTexto(palabras, { cada: seg }).filter(b => b.texto.split(' ').length >= 8); }

// llm(sistema, usuario) → objeto. Devuelve los bloques con puntaje (null si el modelo falló en ese bloque).
async function puntuar(bs, { llm = (s, u) => require('../memoria/ollama').json(s, u, { tarea: 'prefiltro:envivo' }), alAvanzar = () => {} } = {}) {
  const out = [];
  for (let i = 0; i < bs.length; i++) {
    let r = null;
    try { r = await llm(SISTEMA, bs[i].texto.slice(0, 4000)); } catch { /* bloque sin puntaje: se conserva */ }
    const p = r && Number.isFinite(Number(r.puntaje)) ? Math.max(0, Math.min(10, Number(r.puntaje))) : null;
    out.push({ ...bs[i], puntaje: p, motivo: r && String(r.motivo || '').slice(0, 160), personas: (r && Array.isArray(r.personas) ? r.personas : []).slice(0, 6) });
    alAvanzar(i + 1, bs.length);
  }
  return out;
}

// Qué bloques siguen: puntaje ≥ umbral o sin puntaje (falló), más `margen` vecinos. Devuelve índices y tramos [t0,t1] fusionados.
function elegir(puntuados, { umbral = 5, margen = 1 } = {}) {
  const sigue = new Set();
  puntuados.forEach((b, i) => { if (b.puntaje == null || b.puntaje >= umbral) for (let j = i - margen; j <= i + margen; j++) if (j >= 0 && j < puntuados.length) sigue.add(j); });
  const idx = [...sigue].sort((a, b) => a - b), tramos = [];
  for (const i of idx) { const b = puntuados[i], u = tramos[tramos.length - 1]; if (u && u.hasta === i - 1) { u.t1 = b.t1; u.hasta = i; } else tramos.push({ t0: b.t0, t1: b.t1, desde: i, hasta: i }); }
  const dur = b => b.t1 - b.t0, total = puntuados.reduce((s, b) => s + dur(b), 0), queda = idx.reduce((s, i) => s + dur(puntuados[i]), 0);
  return { indices: idx, tramos, fraccionQueda: total ? +(queda / total).toFixed(3) : 1 };
}

// Palabras de la transcripción que caen en los tramos elegidos (lo que se le pasaría a extraerCitas).
const palabrasEn = (palabras, tramos) => palabras.filter(p => tramos.some(t => p.s >= t.t0 - 0.01 && p.e <= t.t1 + 0.01));

module.exports = { bloques, puntuar, elegir, palabrasEn, SISTEMA };
