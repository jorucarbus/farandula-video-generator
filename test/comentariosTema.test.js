const test = require('node:test'), assert = require('node:assert');
const C = require('../envivo/comentarios');
test('busca persona + programa, lee solo los videos que Gemini marca como el mismo hecho', async () => {
  let q = '', leidos = [];
  const r = await C.deTema('Paolita volvió a La Mansión VIP', ['Paolita Suárez'], { donde: 'La Mansión VIP',
    buscar: async x => { q = x; return [{ id: 'a'.repeat(11), titulo: 'Paolita regresa' }, { id: 'b'.repeat(11), titulo: 'Recopilación' }]; },
    llamar: async () => ({ mismos: [1, 1, 7] }), leer: async u => { leidos.push(u); return [{ texto: 'Gracias Tony por tu deseo', likes: 97 }]; } });
  assert.strictEqual(q, 'Paolita Suárez La Mansión VIP'); assert.deepStrictEqual(leidos, ['https://www.youtube.com/watch?v=' + 'a'.repeat(11)]);
  assert.deepStrictEqual(r, [{ texto: 'Gracias Tony por tu deseo', likes: 97, video: 'Paolita regresa' }]);
  assert.deepStrictEqual(await C.deTema('x', []), []);
});
