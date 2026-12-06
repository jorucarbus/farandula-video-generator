const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.COSTOS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'costos-'));
const R = require('../costos/registro'), { resumen } = require('../costos/resumen');

test('Gemini: entrada, salida + pensamiento, audio con su precio, modelVersion manda', () => {
  const u = { promptTokenCount: 1e6, candidatesTokenCount: 5e5, thoughtsTokenCount: 5e5 };
  assert.equal(R.usdGemini('gemini-3.6-flash', u, new Date('2026-12-06')).usd, 0.75 + 3.75);
  assert.equal(R.usdGemini('gemini-3.6-flash', u, new Date('2027-02-01')).usd, 1.5 + 7.5, 'sube en enero');
  const a = R.usdGemini('gemini-3.1-flash-lite-preview', { promptTokenCount: 1e6, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 4e5 }] });
  assert.equal(a.usd, 0.6 * 0.25 + 0.4 * 0.5); assert.ok(a.supuesto);
  assert.ok(R.usdGemini('modelo-raro', u).supuesto);
  const e = R.gemini({ usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 }, modelVersion: 'gemini-3.6-flash' }, { modelo: 'gemini-flash-latest', tarea: 'guion', busqueda: true });
  assert.equal(e.modelo, 'gemini-3.6-flash'); assert.equal(e.pedido, 'gemini-flash-latest'); assert.equal(e.busquedas, 1);
});

test('imagen: 1290 tokens de salida = 0,039', () => {
  assert.equal(R.usdGemini('gemini-2.5-flash-image', { candidatesTokenCount: 1290 }).usd, 0.0387);
});

test('ElevenLabs por caracteres y GPU local con su equivalente en RunPod', () => {
  assert.equal(R.usdEleven('eleven_v4_turbo', 1000), 0.04);
  assert.equal(R.usdEleven('eleven_v4', 2500), 0.2);
  const g = R.gpuLocal({ tarea: 'whisper', segundos: 3600 });
  assert.equal(g.usd, 0); assert.equal(g.usdRunpod, 0.58);
  assert.equal(R.runpod({ tarea: 'x', segundos: 3600, gpu: '24gb' }).usd, 0.75);
});

test('resumen: suma por proveedor, tarea y trabajo', () => {
  process.env.COSTO_TRABAJO = '42';
  R.elevenlabs({ modelo: 'eleven_v4_turbo', caracteres: 1000 });
  delete process.env.COSTO_TRABAJO;
  const r = resumen({ desde: new Date(Date.now() - 864e5) });
  const p = Object.fromEntries(r.porProveedor.map(x => [x.clave, x]));
  assert.equal(p.elevenlabs.usd, 0.04); assert.equal(p.local.segundos, 3600); assert.equal(p.runpod.usd, 0.75);
  assert.ok(r.porTrabajo.some(x => x.clave === '#42' && x.usd === 0.04));
  assert.equal(r.busquedasMes, 1); assert.ok(r.total > 0.79);
});

test('nunca lanza y sin COSTOS_DIR no escribe en pruebas', () => {
  assert.equal(R.gemini(null, {}).usd, 0);
  const antes = process.env.COSTOS_DIR; delete process.env.COSTOS_DIR;
  const e = R.anotar({ proveedor: 'x' }); assert.equal(e.t, undefined, 'apagado durante node --test');
  process.env.COSTOS_DIR = antes;
});
