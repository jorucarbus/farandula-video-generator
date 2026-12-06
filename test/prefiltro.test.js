const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../envivo/prefiltro');

const pal = n => Array.from({ length: n }, (_, i) => ({ w: 'palabra' + i, s: i * 0.5, e: i * 0.5 + 0.4 }));

test('bloques de ~60 s, puntaje acotado y fallo = null', async () => {
  const bs = P.bloques(pal(600), { seg: 60 });
  assert.equal(bs.length, 5);
  let n = 0; const r = await P.puntuar(bs, { llm: async () => { n++; if (n === 2) throw new Error('caído'); return { puntaje: n === 3 ? 42 : '3', motivo: 'x', personas: ['A'] }; } });
  assert.deepEqual(r.map(b => b.puntaje), [3, null, 10, 3, 3]);
});

test('elegir: umbral + margen, tramos fusionados, sin puntaje se conserva', () => {
  const b = (p, i) => ({ t0: i * 60, t1: i * 60 + 59, puntaje: p });
  const r = P.elegir([0, 1, 7, 0, 0, 0, null, 0, 0].map(b), { umbral: 5, margen: 1 });
  assert.deepEqual(r.indices, [1, 2, 3, 5, 6, 7]);
  assert.deepEqual(r.tramos.map(t => [t.desde, t.hasta]), [[1, 3], [5, 7]]);
  assert.ok(r.fraccionQueda > 0.6 && r.fraccionQueda < 0.7);
  const todo = P.elegir([0, 0].map(b)); assert.equal(todo.tramos.length, 0); assert.equal(todo.fraccionQueda, 0);
});

test('palabrasEn filtra por tramo', () => {
  assert.equal(P.palabrasEn(pal(20), [{ t0: 1, t1: 3 }]).length, 4);
});
