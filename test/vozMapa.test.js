const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const M = require('../edl/vozMapa');

const mapa = Object.fromEntries(['narra', 'escandalo', 'ironia', 'sorpresa', 'compasion', 'pregunta', 'susurro'].map(e => [e, { muestra: e + '.wav', muestraTexto: e }]));

test('la marca de ElevenLabs manda; sin marca, reglas de palabras; la pregunta final va a "pregunta"', () => {
  const t = M.trozos('[excited] ¡Se filtraron los audios! Él no dijo nada. Él tampoco salió. Dicen que ya tiene novia. Su mamá murió el lunes. [sarcastic] Qué casualidad. Con video y todo. Y luego volvió a la casa de su madre como si nada hubiera pasado esa noche. ¿Ustedes qué opinan?', mapa);
  assert.deepStrictEqual(t.map(x => x.emocion), ['escandalo', 'narra', 'compasion', 'ironia', 'narra', 'pregunta']);
  assert.strictEqual(t[0].texto, '¡Se filtraron los audios! Él no dijo nada.'); // la frase corta hereda la marca
  assert.strictEqual(t[1].texto, 'Él tampoco salió. Dicen que ya tiene novia.'); // sin susurro: va con la narración
  assert.strictEqual(t[0].muestra, 'escandalo.wav');
  assert.ok(!t.some(x => /\[/.test(x.texto)));
});

test('emoción sin muestra en el mapa cae a narrar', () => {
  assert.strictEqual(M.trozos('Se casaron en la playa.', mapa)[0].emocion, 'narra');
});

test('cargar elige la toma que Whisper oyó completa, preferida la de estabilidad 0,3, y sin "narra" no hay mapa', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mapa-'));
  for (const f of ['narra-1-s3.wav', 'narra-1-s5.wav', 'ironia-1-s3.wav']) fs.writeFileSync(path.join(dir, f), '');
  const w = (a, b) => ({ exactas: a, de: b });
  fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({
    narra: [{ archivo: 'narra-1-s3.wav', texto: 'mal', estabilidad: 0.3, whisper: w(9, 10) }, { archivo: 'narra-1-s5.wav', texto: 'bien', estabilidad: 0.5, whisper: w(10, 10) }],
    ironia: [{ archivo: 'ironia-1-s3.wav', texto: 'ja', estabilidad: 0.3, whisper: w(5, 5) }],
  }));
  const m = M.cargar(dir);
  assert.strictEqual(m.narra.muestraTexto, 'bien');
  assert.strictEqual(path.basename(m.ironia.muestra), 'ironia-1-s3.wav');
  fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ ironia: [] }));
  assert.strictEqual(M.cargar(dir), null);
});

test('VOZ_MAPA=no vuelve a la muestra única', () => {
  const V = require('../vozLocal'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-'));
  fs.writeFileSync(path.join(tmp, 'muestra.wav'), '');
  try { const p = V.pedidoDe('Hola. Chao.', '[excited] Hola. Chao.', tmp, { VOZ_MAPA: 'no' }); assert.ok(!p.suavizar); assert.ok(p.trozos.every(t => typeof t === 'string')); }
  catch (e) { if (!/muestra\.txt/.test(e.message)) throw e; } // en una PC sin la muestra vieja
});
