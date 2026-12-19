const test = require('node:test'), assert = require('node:assert');
const GV = require('../edl/guionVisual');

const beats = ['Dayanara volvió a Guayaquil.', 'Todos pensaban que eran amigas, pero ahora son rivales.', 'Su ex la bloqueó de todo el lunes.', 'Nadie lo esperaba.', 'En la fiesta del sábado ella apareció con otro.', 'Dice que ya no le importa.', 'Y la otra es su prima.']
  .map(frase => ({ frase }));
const lista = ['letras-golpe', 'letras-tachado', 'letras-revela', 'letras-neon'].map(id => ({ id, descripcion: id }));

test('guion visual: valida literalidad, distancia, estilos y tachado', () => {
  const r = GV.validar({ momentos: [
    { frase: 1, estilo: 'letras-golpe', texto: 'volvió' },                                    // nunca la frase 1
    { frase: 2, estilo: 'letras-tachado', texto: 'AMIGAS', cambio: 'RIVALES', tono: 'golpe' },
    { frase: 3, estilo: 'letras-golpe', texto: 'la bloqueó' },                               // pegada a la 2
    { frase: 4, estilo: 'letras-golpe', texto: 'se lo esperaba' },                           // no es literal
    { frase: 5, estilo: 'letras-neon', texto: 'la fiesta', ambiente: 'fiesta' },
    { frase: 7, estilo: 'letras-revela', texto: 'LA OTRA ES SU PRIMA', etiqueta: 'REVELADO' },
    { frase: 6, estilo: 'letras-inventada', texto: 'importa' },
  ], graficos: [99] }, beats, lista);
  assert.deepEqual(r.momentos.map(m => m.beat), [2, 5, 7]);
  assert.equal(r.momentos[0].cambio, 'RIVALES'); assert.equal(r.momentos[1].color, 'rosa'); assert.equal(r.momentos[2].etiqueta, 'REVELADO');
  assert.equal(r.momentos[2].texto, 'LA OTRA ES SU PRIMA'); assert.deepEqual(r.graficos, []);
  assert.ok(r.errores.some(e => /frase 1/.test(e)) && r.errores.some(e => /literal/.test(e)) && r.errores.some(e => /pegado/.test(e)));
});

test('guion visual: texto con la ortografía de la frase', () => {
  assert.equal(GV.textoDeFrase('¡Se casan! dijo ella.', 'SE CASAN'), '¡SE CASAN!');
  assert.equal(GV.textoDeFrase('Su ex la bloqueó de todo el lunes.', 'la bloqueo de todo'), 'la bloqueó de todo');
  assert.ok(GV.literal('Su ex la bloqueó, de todo.', 'bloqueó de todo')); assert.ok(!GV.literal('Su ex la bloqueó.', 'la desbloqueó'));
});

test('guion visual: aplicar pone las letras, raciona insignias y quita gráficos que no son la noticia', () => {
  const ins = n => ({ tipo: 'insignia', icono: 'heart', etiqueta: 'x', ancla: 'x', n });
  const escenas = beats.map((b, i) => ({ beat: i + 1, principal: i === 3 ? 'grafico' : 'clip', grafico: i === 3 ? { items: [] } : undefined, extras: [ins(i + 1)] }));
  const { escenas: e, cambios } = GV.aplicar(escenas, { momentos: [{ beat: 2, estilo: 'letras-golpe', texto: 'AMIGAS', tono: 'golpe', ambiente: 'neutro' }], graficos: [] }, beats);
  assert.equal(e[1].extras.length, 1); assert.equal(e[1].extras[0].tipo, 'letras'); assert.equal(e[1].extras[0].ancla, 'amigas');
  assert.equal(e[0].extras.length, 0); assert.equal(e[2].extras.length, 0); // pegadas al momento: sin insignia
  assert.equal(e[3].principal, 'video'); assert.ok(!e[3].grafico);
  assert.ok(e.reduce((n, x) => n + x.extras.filter(y => y.tipo === 'insignia').length, 0) <= 2);
  assert.ok(cambios.some(c => /gráfico/.test(c)));
});

test('guion visual: sin estilos aprobados no llama al modelo', async () => {
  let llamado = false; const r = await GV.proponer(beats, { llamar: async () => { llamado = true; return {}; } });
  if (!GV.estilos().length) { assert.equal(llamado, false); assert.equal(r.origen, 'ninguno'); }
});

test('guion visual: escena con elementos del catálogo y recorrido con los dos lugares literales', () => {
  const b = ['Inicio.', 'Se fue de fiesta a la playa con sus amigas.', 'Nada más.', 'Viajó de Guayaquil a Miami sin avisar.'].map(frase => ({ frase }));
  const r = GV.validar({ momentos: [
    { frase: 2, estilo: 'escena', elementos: ['bola-disco', 'ola', 'inventado'], etiqueta: 'de fiesta a la playa', ambiente: 'fiesta' },
    { frase: 4, estilo: 'recorrido', desde: 'Guayaquil', hasta: 'Miami', medio: 'avion' },
  ] }, b, [], { escena: true, recorrido: true });
  assert.deepEqual(r.momentos.map(m => m.estilo), ['escena', 'recorrido']);
  assert.deepEqual(r.momentos[0].elementos, ['bola-disco', 'ola']); assert.equal(r.momentos[1].hasta, 'Miami');
  const mal = GV.validar({ momentos: [{ frase: 4, estilo: 'recorrido', desde: 'Quito', hasta: 'Miami' }] }, b, [], { escena: true, recorrido: true });
  assert.equal(mal.momentos.length, 0);
  const { escenas } = GV.aplicar(b.map((x, i) => ({ beat: i + 1, principal: 'video', extras: [] })), r, b);
  assert.equal(escenas[1].extras[0].tipo, 'escena'); assert.equal(escenas[3].extras[0].tipo, 'recorrido');
  for (const e of escenas) assert.deepEqual(require('../edl/director').validarEscena(e, b, []), []);
});

test('guion visual: no pone CONFIRMADO sobre una frase que niega', () => {
  const b = ['Inicio.', 'Algo pasa.', 'Otra cosa.', 'Su llegada no está confirmada.'].map(frase => ({ frase }));
  const r = GV.validar({ momentos: [{ frase: 4, estilo: 'letras-revela', texto: 'no está confirmada', etiqueta: 'CONFIRMADO' }] }, b, [{ id: 'letras-revela' }]);
  assert.equal(r.momentos[0].etiqueta, 'EXCLUSIVO');
});

test('guion visual: no pone momentos donde el tercio de abajo ya tiene tarjeta (mapa, cifra, cita…)', () => {
  const b = ['Inicio.', 'Algo pasa en Miami.', 'Otra cosa.', 'Su llegada no está confirmada.'].map(frase => ({ frase }));
  const r = GV.validar({ momentos: [{ frase: 2, estilo: 'letras-golpe', texto: 'algo pasa' }, { frase: 4, estilo: 'letras-golpe', texto: 'no está confirmada' }] }, b, [{ id: 'letras-golpe' }], undefined, [2]);
  assert.deepEqual(r.momentos.map(m => m.beat), [4]);
  const { escenas, cambios } = GV.aplicar(b.map((x, i) => ({ beat: i + 1, principal: i === 3 ? 'mapa' : 'video', extras: [] })), r, b);
  assert.equal(escenas[3].extras.length, 0); assert.ok(cambios.some(c => /tercio de abajo/.test(c)));
});
