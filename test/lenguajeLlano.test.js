const test = require('node:test'), assert = require('node:assert');
const { llano } = require('../edl/lenguajeLlano');

test('lenguaje llano: cambia lo rebuscado por cómo se dice hablando', () => {
  const r = llano('Trascendió que la cantante se separó. Posteriormente manifestó que todo está bien. Sin embargo, su cónyuge no habló. Cabe destacar que desembolsó 3.000 dólares.');
  assert.strictEqual(r.script, 'Se supo que la cantante se separó. Después dijo que todo está bien. Pero su pareja no habló. Desembolsó'.replace('Desembolsó', 'Pagó') + ' 3.000 dólares.');
  assert.ok(r.cambios.length >= 6);
});

test('lenguaje llano: no toca un guion normal ni palabras que solo se parecen', () => {
  const t = 'La influencer dijo que realizará un viaje y que su realización personal va primero. ¿Le creen?';
  const r = llano(t); assert.strictEqual(r.script, t); assert.deepStrictEqual(r.cambios, []);
});
