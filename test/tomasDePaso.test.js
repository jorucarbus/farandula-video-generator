const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const T = require('../edl/tomasDePaso');

test('tramos: planos de 4-12 s, máximo 2 por escena, ninguno corto', () => {
  const ts = T.tramos([3, 50, 52], 80);
  assert.ok(ts.every(t => t.b - t.a >= 4 && t.b - t.a <= 12));
  assert.strictEqual(ts.filter(t => t.a >= 3 && t.b <= 50).length, 2); // escena larga de 47 s: solo 2 tomas
  assert.ok(!ts.some(t => t.a >= 50 && t.b <= 52)); // escena de 2 s: nada
});

test('ampliación: 1080p horizontal y 720p vertical sirven; 720p horizontal y 360p no', () => {
  assert.ok(T.ampliacion(1920, 1080) <= T.AMPLIACION_MAX);
  assert.ok(T.ampliacion(720, 1280) <= T.AMPLIACION_MAX);
  assert.ok(T.ampliacion(1280, 720) > T.AMPLIACION_MAX);
  assert.ok(T.ampliacion(480, 854) <= T.AMPLIACION_MAX); // va en la tarjeta de 665 px, no a pantalla completa
  assert.ok(T.ampliacion(360, 640) > T.AMPLIACION_MAX);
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

test('juez: sirve con su cara, limpia y nítida; letras en el borde sí, encima no', async () => {
  const llamar = async () => ({ tomas: [{ n: 1, es: true, letras: 'ninguna', limpia: true, nitida: true }, { n: 2, es: true, letras: 'ninguna', limpia: false }, { n: 3, es: false, letras: 'ninguna', limpia: true },
    { n: 4, es: true, letras: 'borde', limpia: true }, { n: 5, es: true, letras: 'encima', limpia: true }, { n: 6, es: true, limpia: true }] });
  const js = await T.juzgar('X', 'ref', ['a', 'b', 'c', 'd', 'e', 'f'], { llamar });
  assert.deepStrictEqual(js.map(T.sirve), [true, false, false, true, false, false]); // sin respuesta de letras: se bota
});
