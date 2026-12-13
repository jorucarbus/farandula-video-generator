const test = require('node:test');
const assert = require('node:assert');
const { horasHabladas: H, horasEnGuion } = require('../edl/horas');

test('horas del guion como se dicen', () => {
  assert.equal(H('El límite vence a las 07:00 hora de Ecuador.'), 'El límite vence a las siete de la mañana hora de Ecuador.');
  assert.equal(H('a las 17:00 horas'), 'a las cinco de la tarde');
  assert.equal(H('a las 13:30'), 'a la una y media de la tarde');
  assert.equal(H('Las 21h45 marcaron'), 'Las nueve y cuarenta y cinco de la noche marcaron');
  assert.equal(H('a las 12:00'), 'al mediodía');
  assert.equal(H('a las 7 pm'), 'a las siete de la noche');
  assert.equal(H('a las 5:45 de la tarde'), 'a las cinco y cuarenta y cinco de la tarde');
});

test('no toca cifras que no son horas', () => {
  for (const s of ['ganó 7.30 millones', 'el 2026 fue', 'top 10', '12 de diciembre']) assert.equal(H(s), s);
});

test('guion: script y frases', () => {
  const g = { script: 'cierra a las 06:00.', beats: [{ frase: 'cierra a las 06:00.' }] };
  assert.equal(horasEnGuion(g), true);
  assert.equal(g.beats[0].frase, 'cierra a las seis de la mañana.');
});
