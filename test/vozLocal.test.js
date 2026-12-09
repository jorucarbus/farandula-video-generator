const test = require('node:test'), assert = require('node:assert'), V = require('../vozLocal');
const oir = t => t.split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.4 }));

test('voz local: citas en cualquier canal y todo en los canales que no monetizan', () => {
  assert.equal(V.toca({ cita: { id: 'x' } }, 'Chismex Picante', {}), true);
  assert.equal(V.toca({ script: 'noticia' }, 'Chismex Picante', {}), false);
  assert.equal(V.toca({ script: 'noticia' }, 'Supe Lupe', {}), true);
  assert.equal(V.toca({ script: 'noticia', canal: 'La Naple' }, null, {}), true);
  assert.equal(V.toca({ script: 'noticia' }, null, {}), false);
  assert.equal(V.toca({ cita: { id: 'x' } }, 'Supe Lupe', { VOZ_LOCAL: 'no' }), false);
});

test('trozos de frases enteras, sin perder texto', () => {
  const t = 'Primera frase larga. ¿Segunda pregunta? Tercera sin punto final', r = V.enTrozos(t, 40);
  assert.deepEqual(r, ['Primera frase larga. ¿Segunda pregunta?', 'Tercera sin punto final']);
});

test('agrega aire solo al final de las frases y corre lo que sigue', () => {
  const r = V.conPausas([{ w: 'Uno,', s: 0, e: 0.5 }, { w: 'dos.', s: 0.6, e: 1 }, { w: 'Tres', s: 1.2, e: 1.5 }, { w: 'ya.', s: 1.5, e: 2 }, { w: 'Pegada', s: 2, e: 2.4 }], 0.4);
  assert.equal(r.inserciones.length, 1); assert.ok(Math.abs(r.agregado - 0.2) < 1e-9);
  assert.deepEqual(r.palabras.map(p => p.s), [0, 0.6, 1.4, 1.7, 2.2]);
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

test('respaldo: la voz gratis entra solo cuando ElevenLabs se queda sin créditos', async () => {
  const EL = require('../elevenlabs'), sin = EL.errorLegible({ response: { data: { detail: { status: 'quota_exceeded', message: '0 credits' } } } }, 'x'), red = EL.errorLegible(new Error('sin internet'), 'x');
  const o = { env: {}, log: () => {}, leerLocal: async () => 'gratis' };
  assert.deepEqual(await V.conRespaldo(async () => 'pago', '', '', o), { pago: 'pago' });
  assert.deepEqual(await V.conRespaldo(async () => { throw sin; }, '', '', o), { local: 'gratis' });
  await assert.rejects(V.conRespaldo(async () => { throw red; }, '', '', o), /sin internet/);
  await assert.rejects(V.conRespaldo(async () => { throw sin; }, '', '', { ...o, env: { VOZ_LOCAL: 'no' } }), /créditos/);
});
