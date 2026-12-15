const test = require('node:test');
const assert = require('node:assert');
const V = require('../edl/variedad');

test('variedad: una toma que ocupa casi todo el video se marca; varias tomas parejas no', () => {
  const corte = (clip, t0, t1) => ({ clip: 'C:/b/' + clip, t0, t1 });
  const mala = V.medir([{ cortes: [...Array.from({ length: 9 }, (_, i) => corte('señor.mp4', i * 3, i * 3 + 2.6)), corte('otra.mp4', 30, 32)] }]);
  assert.equal(mala.repetida, true); assert.equal(mala.masRepetida, 'señor.mp4');
  const buena = V.medir([{ cortes: Array.from({ length: 10 }, (_, i) => corte('t' + (i % 5) + '.mp4', i * 3, i * 3 + 2.6)) }]);
  assert.equal(buena.repetida, false); assert.equal(buena.distintas, 5);
  assert.equal(V.medir([{ cortes: [corte('a.mp4', 0, 3)] }]).repetida, false); // pocos cortes: no se juzga
});

test('material: solo se busca en internet con cuentas confirmadas por ella', () => {
  const { cuentasConfirmadas } = require('../scripts/material');
  const T = { deReg: n => (n === 'Con Cuentas' ? { aMano: true } : {}), norm: n => n.toLowerCase() };
  assert.equal(cuentasConfirmadas(T, 'Con Cuentas'), true);
  assert.equal(cuentasConfirmadas(T, 'Nadie Conocido Xyz'), false);
});
