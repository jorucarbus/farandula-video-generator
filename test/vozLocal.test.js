const test = require('node:test'), assert = require('node:assert'), V = require('../vozLocal');
const oir = t => t.split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.4 }));

test('voz local solo en videos de citas, y se puede apagar', () => {
  assert.equal(V.toca({ cita: { id: 'x' } }, {}), true);
  assert.equal(V.toca({ script: 'noticia' }, {}), false);
  assert.equal(V.toca({ cita: { id: 'x' } }, { VOZ_CITAS: 'elevenlabs' }), false);
});

test('texto a decir: sin marcas, VIP legible y sin dos puntos colgando', () => {
  assert.equal(V.paraDecir('[excited] En La Mansión VIP dos[fast] pasó. Escucha:'), 'En La Mansión vip dos pasó. Escucha.');
});

test('detecta frases inventadas al final', () => {
  const g = 'una cosa es contar de dónde vienes y otra muy distinta callarlo';
  assert.equal(V.errorDeLectura(g, oir(g)).total, 0);
  assert.ok(V.errorDeLectura(g, oir(g + ' sin anestesia o ver a cada niña')).total > 0.4);
});

test('el corte de frase cae en el silencio real', () => {
  const p = [{ w: 'Hola', s: 0, e: 0.5 }, { w: 'todos.', s: 0.5, e: 1.2 }, { w: 'Escucha', s: 1.2, e: 1.8 }, { w: 'esto:', s: 1.8, e: 2.5 }];
  const r = V.ajustarASilencios(p, [{ t0: 1.0, t1: 1.3 }, { t0: 2.0, t1: 2.15 }, { t0: 2.4, t1: 2.5 }], 2.5);
  assert.deepEqual([r[1].e, r[2].s, r[3].e], [1.0, 1.3, 2.4]);
  assert.equal(r[0].e, 0.5);
});
