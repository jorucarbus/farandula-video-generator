const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const FI = require('../edl/fotoInstagram');

test('usuarioEnTexto y coincide: saca el usuario del enlace y rechaza cuentas de otra persona', () => {
  assert.strictEqual(FI.usuarioEnTexto('Su cuenta oficial es https://www.instagram.com/jorge.ruiz.tv/ (Jorge Ruiz)'), 'jorge.ruiz.tv');
  assert.strictEqual(FI.usuarioEnTexto('instagram.com/p/ABC123 y luego @ana_rio'), 'ana_rio');
  assert.ok(FI.coincide('Jorge Ruiz', { usuario: 'jorge.ruiz.tv', nombrePerfil: '' }));
  assert.ok(FI.coincide('Ana Río', { usuario: 'xx', nombrePerfil: 'Ana Rio 🌸' }));
  assert.ok(!FI.coincide('David Ruiz', { usuario: 'lamodaoficial', nombrePerfil: 'La M.O.D.A.' }), 'homónimo/banda: no se usa');
});

test('fotoDeInstagram: busca la cuenta una vez, elige la foto con cara sola más grande y la recuerda', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-')), archivo = path.join(tmp, 'reg.json'), fotos = ['a', 'b', 'c'].map(n => { const f = path.join(tmp, n + '.jpg'); fs.writeFileSync(f, n); return f; });
  let busquedas = 0, bajadas = 0;
  const opts = {
    archivo, buscar: async () => { busquedas++; return 'ana_rio'; }, bajar: () => { bajadas++; return { ok: true, nombre: 'Ana Río', fotos }; },
    analizar: async f => ({ a: { una_persona: false }, b: { una_persona: true, nitida: true, mira: 'frente', rostro: { cx: 0.5, cy: 0.4, r: 0.15 } }, c: { una_persona: true, nitida: true, mira: 'derecha', rostro: { cx: 0.5, cy: 0.4, r: 0.2 } } })[path.basename(f, '.jpg')],
  };
  const r = await FI.fotoDeInstagram({ nombre: 'Ana Río Prueba', rol: 'participante' }, opts);
  try {
    assert.ok(r); assert.match(r.fuente, /@ana_rio/); assert.strictEqual(r.an.mira, 'derecha', 'la de la cara más grande');
    const r2 = await FI.fotoDeInstagram({ nombre: 'Ana Río Prueba' }, opts);
    assert.strictEqual(r2.ruta, r.ruta); assert.strictEqual(busquedas, 1); assert.strictEqual(bajadas, 1, 'la segunda vez sale del registro');
  } finally { try { fs.unlinkSync(r.ruta); } catch { /* */ } }
});

test('fotoDeInstagram: sin cuenta confiable o con cuenta de otra persona no hay foto, y no se vuelve a buscar', async () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ig-')), 'reg.json');
  let busquedas = 0;
  assert.strictEqual(await FI.fotoDeInstagram({ nombre: 'Jorge X' }, { archivo, buscar: async () => { busquedas++; return null; }, bajar: () => ({ ok: false }) }), null);
  assert.strictEqual(await FI.fotoDeInstagram({ nombre: 'Jorge X' }, { archivo, buscar: async () => { busquedas++; return 'otro'; }, bajar: () => ({ ok: false }) }), null);
  assert.strictEqual(busquedas, 1, 'el "no tiene" queda anotado');
  const r = await FI.fotoDeInstagram({ nombre: 'David Ruiz' }, { archivo, buscar: async () => 'lamodaoficial', bajar: () => ({ ok: true, nombre: 'La M.O.D.A.', fotos: ['x'] }), analizar: async () => { throw new Error('no debería analizar'); } });
  assert.strictEqual(r, null);
  assert.strictEqual(JSON.parse(fs.readFileSync(archivo, 'utf8'))['david ruiz'].descartada, 'lamodaoficial');
});
