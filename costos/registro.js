// Registro de gasto por llamada (Gemini, ElevenLabs, búsqueda de Google, RunPod) y tiempo de GPU local (Whisper, Ollama).
// Una línea JSON por evento en data-motor/costos/AAAA-MM.jsonl (COSTOS_DIR la cambia). El USD se calcula al anotar con
// costos/precios.json, así un cambio de precio no reescribe la historia. Lo local cuesta 0 pero guarda cuánto costaría en
// RunPod serverless (`usdRunpod`) para comparar. A qué se carga: COSTO_TRABAJO (id del trabajo del gestor) y COSTO_ETIQUETA
// (p. ej. envivo:<carpeta>), que heredan los procesos hijos. Nunca lanza: un fallo del registro no frena un video.
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const dir = () => process.env.COSTOS_DIR || path.join(RAIZ, 'data-motor', 'costos');
// Durante `node --test` no se escribe nada salvo que la prueba fije COSTOS_DIR.
const apagado = () => process.env.SIN_COSTOS === '1' || (process.env.NODE_TEST_CONTEXT && !process.env.COSTOS_DIR);
let PRECIOS = null;
const precios = () => PRECIOS || (PRECIOS = JSON.parse(fs.readFileSync(path.join(__dirname, 'precios.json'), 'utf8')));
const r6 = n => Math.round(n * 1e6) / 1e6;

function tramoGemini(modelo, fecha = new Date()) {
  const tabla = precios().gemini, base = String(modelo || '').replace(/^models\//, '');
  const pref = Object.keys(tabla).filter(k => !k.startsWith('_') && base.startsWith(k)).sort((x, y) => y.length - x.length)[0];
  const e = tabla[base] || tabla[pref] || tabla._desconocido;
  const dia = fecha.toISOString().slice(0, 10);
  return { ...e.tramos.filter(t => t.desde <= dia).pop() || e.tramos[0], supuesto: Boolean(e.supuesto) || e === tabla._desconocido };
}

// usage: usageMetadata de Gemini. Los tokens de pensamiento se cobran como salida; el audio puede tener precio propio.
function usdGemini(modelo, usage = {}, fecha) {
  const t = tramoGemini(modelo, fecha), det = usage.promptTokensDetails || [];
  const audio = det.filter(d => d.modality === 'AUDIO').reduce((s, d) => s + (d.tokenCount || 0), 0);
  const entrada = usage.promptTokenCount || 0, salida = (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
  return { usd: r6(((entrada - audio) * t.entrada + audio * (t.entradaAudio || t.entrada) + salida * t.salida) / 1e6), entrada, salida, audio, supuesto: t.supuesto };
}
const usdEleven = (modelo, caracteres) => { const p = precios().elevenlabs; return r6((caracteres / 1000) * (p[modelo] != null ? p[modelo] : p._desconocido)); };
const usdRunpod = (segundos, gpu) => { const p = precios().runpod; return r6((segundos / 3600) * (p[gpu || p.equivalenteLocal] || p[p.equivalenteLocal])); };

function anotar(ev) {
  try {
    if (apagado()) return ev;
    const ahora = new Date(), d = dir();
    fs.mkdirSync(d, { recursive: true });
    const linea = { t: ahora.toISOString(), ...ev, trabajo: process.env.COSTO_TRABAJO || undefined, etiqueta: process.env.COSTO_ETIQUETA || undefined, script: process.argv[1] ? path.basename(process.argv[1]) : undefined };
    fs.appendFileSync(path.join(d, ahora.toISOString().slice(0, 7) + '.jsonl'), JSON.stringify(linea) + '\n');
    return linea;
  } catch { return ev; }
}

module.exports = {
  usdGemini, usdEleven, usdRunpod, tramoGemini, anotar, dir,
  // respuesta: JSON de generateContent. busqueda: la llamada usó Google Search (se cuenta aparte; 5000 gratis al mes).
  gemini(respuesta, { modelo, tarea, busqueda = false } = {}) {
    try {
      const u = (respuesta && respuesta.usageMetadata) || {}, m = (respuesta && respuesta.modelVersion) || modelo;
      const c = usdGemini(m, u);
      return anotar({ proveedor: 'gemini', modelo: m, pedido: modelo !== m ? modelo : undefined, tarea, entrada: c.entrada, salida: c.salida, audio: c.audio || undefined, usd: c.usd, supuesto: c.supuesto || undefined, busquedas: busqueda ? 1 : undefined });
    } catch { return null; }
  },
  elevenlabs({ modelo, caracteres, tarea = 'locucion' }) { return anotar({ proveedor: 'elevenlabs', modelo, tarea, caracteres, usd: usdEleven(modelo, caracteres) }); },
  // GPU de la PC (Whisper, Ollama): gratis, con su equivalente en RunPod serverless.
  gpuLocal({ tarea, segundos, modelo, audioSegundos }) { return anotar({ proveedor: 'local', modelo, tarea, segundos: r6(segundos), audioSegundos, usd: 0, usdRunpod: usdRunpod(segundos) }); },
  runpod({ tarea, segundos, gpu, modelo }) { return anotar({ proveedor: 'runpod', modelo, tarea, gpu, segundos: r6(segundos), usd: usdRunpod(segundos, gpu) }); },
  precios,
};
