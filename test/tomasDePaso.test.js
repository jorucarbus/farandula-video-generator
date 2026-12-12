const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const T = require('../edl/tomasDePaso');

test('tramos: planos de 4-12 s, máximo 2 por escena, ninguno corto', () => {
  const ts = T.tramos([3, 50, 52], 80);
  assert.ok(ts.every(t => t.b - t.a >= 4 && t.b - t.a <= 12));
  assert.strictEqual(ts.filter(t => t.a >= 3 && t.b <= 50).length, 2); // escena larga de 47 s: solo 2 tomas
  assert.ok(!ts.some(t => t.a >= 50 && t.b <= 52)); // escena de 2 s: nada
  assert.strictEqual(T.tramoDescarga(600), null);
  assert.strictEqual(T.tramoDescarga(3600), '*1080-1260');
});

test('registro: anota fuentes y videos usados; canal propio solo si el nombre coincide', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tomas-')), 'fuentes.json');
  T.anotar('Paolita Suárez', x => { x.usados.push('youtube:abc'); x.youtube = { canal: 'Paolita Suarez Oficial', url: 'u' }; }, f);
  T.anotar('paolita suarez', x => { x.usados.push('tiktok:1'); }, f);
  const r = T.deReg('PAOLITA SUÁREZ', f);
  assert.deepStrictEqual(r.usados, ['youtube:abc', 'tiktok:1']);
  assert.strictEqual(r.youtube.canal, 'Paolita Suarez Oficial');
  assert.ok(T.esSuyo('PaolitaSuarezTV', 'Paolita Suárez'));
  assert.ok(!T.esSuyo('GIL VELASCO', 'Paolita Suárez'));
});

test('juez: solo sirve la toma con su cara, limpia y nítida', async () => {
  const llamar = async () => ({ tomas: [{ n: 1, es: true, limpia: true, nitida: true }, { n: 2, es: true, limpia: false }, { n: 3, es: false, limpia: true }] });
  const js = await T.juzgar('X', 'ref', ['a', 'b', 'c'], { llamar });
  assert.deepStrictEqual(js.map(T.sirve), [true, false, false]);
});
