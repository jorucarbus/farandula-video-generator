const test = require('node:test');
const assert = require('node:assert');
const R = require('../revisionGuion');
const { PROMPTS } = require('../gemini');

test('detecta lenguaje de periódico y jerga ajena, con tildes, fuera de citas', () => {
  const voz = g => R.detectar(g).filter(p => p.tipo === 'voz').map(p => p.frase);
  assert.deepStrictEqual(voz('Kerly manifestó su amor.'), ['Kerly manifestó su amor.']);
  assert.deepStrictEqual(voz('Ganó desembolsando treinta mil.'), ['Ganó desembolsando treinta mil.']);
  assert.deepStrictEqual(voz('Qué chido todo.'), ['Qué chido todo.']);
  assert.deepStrictEqual(voz('Ella dijo: «la neta no sé».'), []);           // cita textual se respeta
  assert.deepStrictEqual(voz('Pagó treinta mil. Y ojo, llegó a su casa.'), []);
  assert.deepStrictEqual(voz('Lo dijo en el marco de los premios.').length, 1);
});

test('el prompt maestro pide voz conversada y no tiene voseo', () => {
  const g = PROMPTS ? PROMPTS.guion : require('../gemini').promptGuion({});
  assert.match(g, /VOZ CONVERSADA/);
  assert.doesNotMatch(require('fs').readFileSync(require.resolve('../guionGrafo'), 'utf8'), /\b(tenés|elegí |escribilo)/);
  assert.doesNotMatch(require('fs').readFileSync(require.resolve('../expresiones'), 'utf8'), /preferilo/);
});
