// Lote 3 de plantillas: el director pide las piezas nuevas solo con plantilla aprobada, y el validador no deja inventar texto.
const test = require('node:test');
const assert = require('node:assert');
const D = require('../edl/director');

const conTodas = fn => { const antes = D.PIEZAS_NUEVAS.conPlantilla; D.PIEZAS_NUEVAS.conPlantilla = () => true; try { return fn(); } finally { D.PIEZAS_NUEVAS.conPlantilla = antes; } };
const dirigir = frases => { const beats = frases.map(frase => ({ frase })), es = D.directorPorReglas(beats, [], null, { sinMuneco: true }); return { es, errores: D.validarDireccion(es, beats, []) }; };

test('sin plantillas aprobadas no aparece ninguna pieza nueva', () => {
  const antes = D.PIEZAS_NUEVAS.conPlantilla; D.PIEZAS_NUEVAS.conPlantilla = () => false;
  try { const { es } = dirigir(['Última hora: publicó en sus historias de Instagram un mensaje.', 'Antes vendía empanadas, y ahora tiene su propia marca.']);
    assert.ok(es.every(e => e.extras.every(x => ['insignia', 'sello'].includes(x.tipo)))); assert.notStrictEqual(es[1].lista && es[1].lista.estilo, 'antes'); }
  finally { D.PIEZAS_NUEVAS.conPlantilla = antes; }
});

test('última hora, historia con su red, polémica, lupa, línea de tiempo y antes/ahora', () => conTodas(() => {
  const { es, errores } = dirigir(['Última hora: la cantante publicó en sus historias de Instagram un mensaje.', 'Su video desató la polémica.', 'Los fans notaron el detalle del anillo.', 'Se casaron el 12 de marzo y se separaron el 3 de junio.', 'Antes vendía empanadas, y ahora tiene su propia marca.']);
  assert.deepStrictEqual(errores, []);
  assert.deepStrictEqual(es[0].extras.map(x => x.tipo), ['urgente', 'historia']);
  assert.strictEqual(es[0].extras[1].red, 'instagram'); assert.strictEqual(es[0].extras[1].etiqueta, 'publicó en sus historias de Instagram');
  assert.ok(es[1].extras.some(x => x.tipo === 'polemica'));
  assert.ok(es[2].extras.some(x => x.tipo === 'lupa' && x.etiqueta === 'el detalle'));
  assert.strictEqual(es[3].lista.estilo, 'tiempo');
  assert.strictEqual(es[4].lista.estilo, 'antes'); assert.deepStrictEqual(es[4].lista.items.map(i => i.texto), ['vendía empanadas', 'tiene su propia marca']);
}));

test('sin red nombrada no se inventa Instagram', () => conTodas(() => {
  const { es } = dirigir(['La actriz compartió en sus historias una foto.']);
  const h = es[0].extras.find(x => x.tipo === 'historia'); assert.ok(h); assert.strictEqual(h.red, null);
}));

test('el validador rechaza piezas nuevas sin motivo en la frase', () => {
  const beats = [{ frase: 'La cantante llegó a la fiesta con su novio.' }];
  const errores = D.validarDireccion([{ beat: 1, principal: 'video', extras: [{ tipo: 'urgente', texto: 'Última hora', ancla: 'cantante' }, { tipo: 'polemica', ancla: 'fiesta' }] }], beats, []);
  assert.strictEqual(errores.length, 2);
  const e2 = D.validarDireccion([{ beat: 1, principal: 'video', extras: [{ tipo: 'historia', red: 'tiktok', etiqueta: 'subió un video', ancla: 'cantante' }] }], beats, []);
  assert.ok(e2.length >= 2);
});
