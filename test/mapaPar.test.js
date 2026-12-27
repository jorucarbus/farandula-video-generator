const test = require('node:test');
const assert = require('node:assert');
const MP = require('../edl/mapaPar');

const hechos = [
  { texto: 'Ella anunció su divorcio en Instagram' }, { texto: 'Llevaban diez años casados' }, { texto: 'Él no ha respondido' },
  { texto: 'Ella borró las fotos juntos' }, { texto: 'Una amiga dijo que estaba triste' }, { texto: 'Tienen dos hijos' },
  { texto: 'Se conocieron en un programa', contexto: true }, { texto: 'Muchos opinan que fue por celos', comentario: true },
];

test('el reparto del modelo se respeta y cada dato queda en un solo lado', async () => {
  const m = await MP.armar(hechos, { llamar: async () => ({ central: [1], A: [2, 3, 4, 'C1'], B: [5, 6, 3, 'K1'] }) });
  assert.deepStrictEqual(m.central, [0]);
  assert.deepStrictEqual(m.A, [1, 2, 3, 6]);
  assert.deepStrictEqual(m.B, [4, 5, 7]); // el 3 ya era de A
  assert.ok(m.suficiente && m.modelo);
  const a = MP.paraLado(hechos, m, 'A').map(h => h.texto), b = MP.paraLado(hechos, m, 'B').map(h => h.texto);
  assert.ok(a.includes('Ella anunció su divorcio en Instagram') && b.includes('Ella anunció su divorcio en Instagram'));
  assert.ok(!b.includes('Él no ha respondido') && !a.includes('Tienen dos hijos'));
  assert.match(MP.nota(hechos, m, 'B'), /Él no ha respondido/);
  assert.doesNotMatch(MP.nota(hechos, m, 'B'), /Tienen dos hijos/);
});

test('sin modelo (o si falla) igual se reparte: nada se pierde ni se repite, 2 de cada 3 al principal', async () => {
  const m = await MP.armar(hechos, { llamar: async () => { throw new Error('sin saldo'); } });
  assert.strictEqual(m.modelo, false);
  const todos = [...m.central, ...m.A, ...m.B].sort((x, y) => x - y);
  assert.deepStrictEqual(todos, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(m.A.length > m.B.length);
});

test('con pocos datos los dos cuentan todo; solo se reparten contexto y comentario', () => {
  const pocos = [hechos[0], hechos[1], hechos[2], hechos[6], hechos[7]];
  const m = MP.revisar(pocos, { central: [1], A: [2, 'C1'], B: [3, 'K1'] });
  assert.strictEqual(m.suficiente, false);
  assert.deepStrictEqual(MP.paraLado(pocos, m, 'B').map(h => h.texto), ['Ella anunció su divorcio en Instagram', 'Llevaban diez años casados', 'Él no ha respondido', 'Muchos opinan que fue por celos']);
  assert.ok(MP.paraLado(pocos, m, 'A').some(h => h.contexto));
});

test('si los datos cambiaron desde el mapa, no se filtra nada', () => {
  const m = MP.revisar(hechos, { central: [1], A: [2], B: [3] });
  assert.strictEqual(MP.paraLado(hechos.slice(0, 5), m, 'B').length, 5);
  assert.strictEqual(MP.nota(hechos.slice(0, 5), m, 'B'), '');
});

test('si el modelo reparte desparejo, la PC empareja: cada lado al menos el 40 % del resto', () => {
  const muchos = Array.from({ length: 12 }, (_, i) => ({ texto: 'dato ' + (i + 1) }));
  const m = MP.revisar(muchos, { central: [1], A: [2, 3, 4, 5, 6, 7, 8, 9, 10], B: [11, 12] });
  assert.ok(m.B.length >= Math.ceil(11 * 0.4), 'B: ' + m.B);
  assert.ok(m.B.includes(9) && !m.A.includes(9)); // el último de A pasó a B
  assert.deepStrictEqual([...m.central, ...m.A, ...m.B].sort((x, y) => x - y), muchos.map((_, i) => i));
});

test('piso de palabras: si un lado no tiene datos para el largo, se comparten datos del otro (no se rellena)', () => {
  const largo = n => Array.from({ length: n }, (_, k) => 'palabra' + k).join(' ');
  const h = Array.from({ length: 8 }, (_, i) => ({ texto: largo(30) + ' ' + i }));
  const m = MP.revisar(h, { central: [1], A: [2, 3, 4, 5], B: [6, 7, 8] }, { piso: 150 });
  assert.ok(m.palabras.A >= 150 && m.palabras.B >= 150, JSON.stringify(m.palabras));
  assert.ok(m.compartidos > 0 && m.central.length > 1);
  assert.deepStrictEqual([...new Set([...m.central, ...m.A, ...m.B])].sort((x, y) => x - y), h.map((_, i) => i));
  const sin = MP.revisar(h, { central: [1], A: [2, 3, 4, 5], B: [6, 7, 8] });
  assert.strictEqual(sin.compartidos, 0);
});
