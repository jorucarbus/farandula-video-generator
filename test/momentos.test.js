const test = require('node:test');
const assert = require('node:assert');
const { momentosDeFrases, momentoPorFrase } = require('../envivo/momentos');

const palabras = Array.from({ length: 120 }, (_, i) => ({ w: 'palabra' + i, s: i * 1.5, e: i * 1.5 + 1 })); // 180 s
const frases = ['Se disfrazaron de guardias.', 'Entregaron sus códigos.', 'Reclamaron indignados.'];

test('marca el tramo de cada frase con los bloques que devuelve Gemini', async () => {
  let pedido = '';
  const llamar = async (p, u) => { pedido = u[0].text; return { momentos: [{ frase: 2, bloques: [9, 10], motivo: 'entregan códigos' }, { frase: 3, bloques: [10], motivo: 'reclamos' }, { frase: 9, bloques: [1] }] }; };
  const r = await momentoPorFrase(palabras, frases, { llamar });
  assert.ok(pedido.includes('2. Entregaron sus códigos.'));
  assert.deepStrictEqual(Object.keys(r).sort(), ['1', '2']); // frase 9 no existe: se ignora
  assert.ok(r[1].t0 >= 75 && r[1].t1 <= 110 && r[2].t0 > r[1].t0); // bloques de 10 s, sin juntar frases que se pisan
});

test('sin voz suficiente no llama a nadie', async () => {
  let llamadas = 0;
  assert.deepStrictEqual(await momentosDeFrases(palabras.slice(0, 10), frases, { llamar: async () => { llamadas++; return {}; } }), []);
  assert.equal(llamadas, 0);
});
