const test = require('node:test');
const assert = require('node:assert');
const B = require('../edl/biblioteca');

const pc = () => ({ personas: 2, rostro: { t: 1.2, cx: 0.4, cy: 0.3, r: 0.1 }, texto: '@cuenta' });
const clip = { id: 'x', name: 'x.mp4', duracion: 4 };

test('mixto: la PC pone personas, rostro y texto; Gemini solo lo que hay que entender (y una ficha por cuadro se junta en una)', async () => {
  const r = B.limpiarEtiqueta(await B.llamarMixto('no-existe.mp4', clip, { pc, imagen: () => 'jpg', llamar: async () => [{ descripcion: 'Baila en la calle', tipo: 'baile', vestuario: ['gorra'], lugar: '' }, { descripcion: 'Sigue bailando', tipo: 'baile', vestuario: ['tenis'], lugar: 'calle' }] }), clip);
  assert.strictEqual(r.pendiente, undefined);
  assert.strictEqual(r.descripcion, 'Baila en la calle');
  assert.deepStrictEqual(r.vestuario, ['gorra', 'tenis']);
  assert.strictEqual(r.lugar, 'calle');
  assert.strictEqual(r.personas, 2);
  assert.strictEqual(r.texto_en_pantalla, '@cuenta');
  assert.ok(r.rostro && r.rostro.cx === 0.4);
});

test('mixto: si Gemini falla (sin saldo), la etiqueta queda con lo de la PC y pendiente para otra vuelta', async () => {
  const r = B.limpiarEtiqueta(await B.llamarMixto('no-existe.mp4', clip, { pc, llamar: async () => { throw new Error('402 sin créditos'); } }), clip);
  assert.ok(r.pendiente);
  assert.strictEqual(r.descripcion, '');
  assert.strictEqual(r.personas, 2);
});

test('etiquetarClips vuelve a intentar las etiquetas pendientes', async () => {
  const fs = require('fs'), path = require('path'), os = require('os'), cache = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'etq-')), 'e.json');
  fs.writeFileSync(cache, JSON.stringify({ a: { id: 'a', descripcion: '', pendiente: 'sin saldo' }, b: { id: 'b', descripcion: 'ya está' } }));
  const vistos = []; await B.etiquetarClips([{ id: 'a', ruta: 'a' }, { id: 'b', ruta: 'b' }], { cache, etiquetador: async (r, c) => { vistos.push(c.id); return { descripcion: 'nueva', tipo: 'otro' }; } });
  assert.deepStrictEqual(vistos, ['a']);
  assert.strictEqual(JSON.parse(fs.readFileSync(cache, 'utf8')).a.pendiente, undefined);
});
