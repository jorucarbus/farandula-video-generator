const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const { crearFotosPersona } = require('../gestor/fotosPersona');

function armar() {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'fotosp-')), dichos = [];
  const f = crearFotosPersona({ DM, enviar: async (m, c) => { dichos.push({ m, c }); return { message_id: 900 + dichos.length }; }, bajar: async () => Buffer.from('jpg'), espera: 1e9 });
  return { f, DM, dichos };
}

test('foto sin nombre: pregunta de quién es y no guarda nada', async () => {
  const { f, dichos } = armar();
  assert.strictEqual(await f.alMensaje({ message_id: 1, photo: [{ file_id: 'a' }] }), true);
  assert.match(dichos[0].c.text, /De quién es/);
  assert.strictEqual(f.lotes.size, 0);
});

test('foto con el nombre en el pie: se baja y queda en el lote; el álbum comparte el nombre', async () => {
  const { f, DM } = armar();
  assert.strictEqual(await f.alMensaje({ message_id: 2, media_group_id: 'g', caption: 'Gaby Freire', photo: [{ file_id: 'a' }, { file_id: 'b' }] }), true);
  assert.strictEqual(await f.alMensaje({ message_id: 3, media_group_id: 'g', photo: [{ file_id: 'c' }] }), true);
  const l = [...f.lotes.values()][0];
  assert.strictEqual(l.nombre, 'Gaby Freire');
  assert.strictEqual(l.fotos.length, 2);
  assert.ok(l.fotos.every(x => fs.existsSync(x) && x.startsWith(path.join(DM, 'personas', 'fotos-de-ella'))));
  clearTimeout(l.timer);
});

test('foto con un link en el pie: no es un nombre, la atiende otro', async () => {
  const { f } = armar();
  assert.strictEqual(await f.alMensaje({ message_id: 4, caption: 'mira https://youtu.be/x', photo: [{ file_id: 'a' }] }), false);
  assert.strictEqual(await f.alMensaje({ message_id: 5, text: 'hola' }), false);
});
