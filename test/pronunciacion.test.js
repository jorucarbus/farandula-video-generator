const test = require('node:test'), assert = require('node:assert/strict');
const PR = require('../edl/pronunciacion');

const mapa = new Map([['strenge', { escrita: 'Strenge', dicha: 'Stréngue' }], ['jd', { escrita: 'JD', dicha: 'Yei Di' }]]);

test('la voz recibe el nombre como se dice y las palabras vuelven escritas, con sus tiempos', () => {
  const p = PR.preparar('[excited] Úrsula Strenge, otra vez. Y JD también.', mapa);
  assert.equal(p.dicho, '[excited] Úrsula Stréngue, otra vez. Y Yei Di también.'); assert.ok(p.cambio);
  const oidas = [['Úrsula', 0, 0.5], ['Stréngue,', 0.5, 1], ['otra', 1, 1.2], ['vez.', 1.2, 1.5], ['Y', 1.6, 1.7], ['Yei', 1.7, 1.9], ['Di', 1.9, 2.1], ['también.', 2.1, 2.6]].map(([w, s, e]) => ({ w, s, e }));
  assert.deepEqual(p.devolver(oidas).map(x => [x.w, x.s, x.e]), [['Úrsula', 0, 0.5], ['Strenge,', 0.5, 1], ['otra', 1, 1.2], ['vez.', 1.2, 1.5], ['Y', 1.6, 1.7], ['JD', 1.7, 2.1], ['también.', 2.1, 2.6]]);
});

test('sin pronunciaciones el guion no cambia', () => {
  const p = PR.preparar('Hola Úrsula.', new Map());
  assert.equal(p.dicho, 'Hola Úrsula.'); assert.equal(p.cambio, false); assert.deepEqual(p.devolver([{ w: 'x', s: 0, e: 1 }]), [{ w: 'x', s: 0, e: 1 }]);
});
