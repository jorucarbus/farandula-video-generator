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

test('elegirLocal: sin Gemini, prefiere su TikTok y títulos con su nombre; bota recopilaciones y lo ya usado', () => {
  const cands = [
    { fuente: 'youtube', id: 'a', titulo: 'Recopilación de chismes con Cintia Cossio', canal: 'Chismes TV' },
    { fuente: 'youtube', id: 'b', titulo: 'Cintia Cossio en entrevista', canal: 'Podcast X' },
    { fuente: 'youtube', id: 'c', titulo: 'Otra persona baila', canal: 'Random' },
    { fuente: 'tiktok', id: 'd', titulo: '', canal: '@cintiacossio' },
    { fuente: 'tiktok', id: 'e', titulo: '', canal: '@cintiacossio' },
  ];
  const r = T.elegirLocal('Cintia Cossio', cands, { max: 3, usados: ['tiktok:e'] }).map(c => c.id);
  assert.deepStrictEqual(r, ['d', 'b']);
});

test('juzgarLocal: lee la salida del juez de la PC y la deja en el formato de juzgar()', async () => {
  const salida = JSON.stringify({ tomas: [{ es: true, sim: 0.6, letras: 'borde', limpia: true, nitida: true, sola: true }, { es: false, sim: 0.1 }] });
  const js = await T.juzgarLocal('ref.jpg', ['a.jpg', 'b.jpg'], { correrPy: async () => 'aviso de opencv\n' + salida });
  assert.strictEqual(js.length, 2);
  assert.ok(T.sirve(js[0]));
  assert.ok(!T.sirve(js[1]));
  assert.strictEqual(js[0].letras, 'borde');
});
