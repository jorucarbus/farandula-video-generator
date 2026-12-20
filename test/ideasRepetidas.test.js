const test = require('node:test'), assert = require('node:assert');
const IR = require('../edl/ideasRepetidas');

const GUION = 'Los usuarios interpretaron la camisa holgada de Ángela Aguilar como señal de posible embarazo. Bastó esa imagen para armar tremendo lío. Surgieron diversos rumores a raíz de la fotografía de Ángela Aguilar. A partir de esa prenda suelta, surgieron rumores sobre un posible embarazo. Nadie lo ha confirmado, claro. Todo arrancó cuando Ángela Aguilar y Christian Nodal publicaron su primer videoblog juntos. ¿Ustedes qué opinan?';

test('quita las frases que repiten una idea con otras palabras', async () => {
  const r = await IR.quitar(GUION, { llamar: async () => ({ repetidas: [{ n: 3, repite: 1, idea: 'rumores por la foto' }, { n: 4, repite: 1, idea: 'embarazo por la camisa' }] }) });
  assert.deepStrictEqual(r.quitadas.length, 2);
  assert.ok(!r.script.includes('prenda suelta'));
  assert.ok(r.script.includes('camisa holgada') && r.script.includes('¿Ustedes qué opinan?'));
});

test('no quita preguntas, frases con un nombre nuevo ni la primera', async () => {
  const r = await IR.quitar(GUION, { llamar: async () => ({ repetidas: [{ n: 7, repite: 1 }, { n: 6, repite: 1 }, { n: 1, repite: 0 }] }) });
  assert.strictEqual(r.quitadas.length, 0);
  assert.strictEqual(r.script, GUION);
});

test('si marca demasiadas o el modelo falla, el guion queda igual', async () => {
  const muchas = await IR.quitar(GUION, { llamar: async () => ({ repetidas: [2, 3, 4, 5].map(n => ({ n, repite: 1 })) }) });
  assert.strictEqual(muchas.script, GUION);
  const falla = await IR.quitar(GUION, { llamar: async () => { throw new Error('402'); } });
  assert.strictEqual(falla.script, GUION);
});
