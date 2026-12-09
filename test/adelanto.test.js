const test = require('node:test'), assert = require('node:assert/strict');
const { finAdelanto } = require('../envivo/adelanto');
const frase = (txt, s) => txt.split(' ').map((w, i) => ({ w, s: s + i * 0.4 }));
const relleno = (s, hasta, k) => { const r = []; for (let i = 0; s + i * 0.4 < hasta; i++) r.push({ w: 'palabra' + k + '_' + i, s: s + i * 0.4 }); return r; };
const A = 'ella lloró y me dijo no saques esta canción por favor nunca', B = 'perdí plata como loco tuve que vender mi casa y mis ahorros';

test('adelanto: frases del inicio repetidas después se saltan; sin repetición no hay adelanto', () => {
  const ep = [...frase(A, 0), ...frase(B, 6), ...frase(A + ' ' + B, 12), ...relleno(30, 900, 'x'), ...frase(A, 900), ...relleno(905, 1500, 'y'), ...frase(B, 1500), ...relleno(1506, 2000, 'z')];
  const f = finAdelanto(ep); assert.ok(f > 20 && f < 35, String(f));
  assert.equal(finAdelanto([...relleno(0, 900, 'x'), ...frase(A, 900), ...frase(A, 1500), ...relleno(1506, 2000, 'z')]), 0);
});
