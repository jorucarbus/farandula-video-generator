const test = require('node:test'), assert = require('node:assert/strict'), C = require('../envivo/comentarios');

test('elegir: solo primer nivel, con texto, sin el dueño del canal, por likes', () => {
  const r = C.elegir([{ text: 'esto es buenísimo de verdad', like_count: 5, parent: 'root' }, { text: 'respuesta a otro comentario largo', like_count: 99, parent: 'abc' },
    { text: '😂😂😂', like_count: 50 }, { text: 'soy el canal y agradezco a todos', like_count: 80, author_is_uploader: true }, { text: 'qué fuerte lo que dijo de su ex', like_count: 30 }]);
  assert.deepEqual(r.map(c => c.likes), [30, 5]);
});
test('paraGuion: orienta sin volverse hecho; vacío si no hay', () => {
  assert.equal(C.paraGuion([]), '');
  const t = C.paraGuion([{ texto: 'que hable de su ex', likes: 10 }]); assert.match(t, /NO son hechos/); assert.match(t, /1\) «que hable de su ex» \(10 likes\)/);
  assert.ok(C.argsYouTube('u').join(' ').includes('comment_sort=top')); assert.equal(C.esYouTube('https://youtu.be/x'), true); assert.equal(C.esYouTube('https://www.tiktok.com/@a/video/1'), false);
});
