// Cliente mínimo de Ollama local (http://localhost:11434, OLLAMA_URL lo cambia). Gratis, privado; usa la GPU de la PC.
// Cada llamada se anota en el registro de costos como GPU local ($0, con su equivalente en RunPod).
const URL_BASE = () => (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/+$/, '');
const costos = require('../costos/registro');

async function pedir(ruta, cuerpo, timeoutMs = 300000) {
  const r = await fetch(URL_BASE() + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`Ollama ${ruta}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// Vectores (embeddings) de varios textos. bge-m3: multilingüe, 1024 dimensiones.
async function embeber(textos, { modelo = process.env.OLLAMA_EMBED || 'bge-m3', tarea = 'embeddings' } = {}) {
  const t0 = Date.now(), j = await pedir('/api/embed', { model: modelo, input: [].concat(textos) });
  costos.gpuLocal({ tarea, modelo, segundos: (Date.now() - t0) / 1000 });
  return j.embeddings;
}

// Chat con salida JSON (format: 'json' o un esquema). think:false: sin razonamiento (más rápido, el JSON sale limpio).
async function json(sistema, usuario, { modelo = process.env.OLLAMA_LLM || 'qwen3:8b', tarea = 'ollama', esquema = 'json', imagenes, temperatura = 0.2, contexto = 8192 } = {}) {
  const t0 = Date.now();
  const j = await pedir('/api/chat', { model: modelo, stream: false, think: false, format: esquema, options: { temperature: temperatura, num_ctx: contexto },
    messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario, ...(imagenes ? { images: imagenes } : {}) }] });
  costos.gpuLocal({ tarea, modelo, segundos: (Date.now() - t0) / 1000 });
  const texto = String(j.message && j.message.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  try { return JSON.parse(texto); } catch { const m = texto.match(/[[{][\s\S]*[\]}]/); if (m) return JSON.parse(m[0]); throw new Error('Ollama devolvió JSON inválido: ' + texto.slice(0, 200)); }
}

async function disponible(modelo) { try { const r = await fetch(URL_BASE() + '/api/tags', { signal: AbortSignal.timeout(3000) }); const j = await r.json(); return !modelo || j.models.some(m => m.name === modelo || m.name === modelo + ':latest'); } catch { return false; } }

module.exports = { embeber, json, disponible, pedir };
