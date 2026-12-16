const test = require('node:test');
const assert = require('node:assert');
const SY = require('../edl/sesionYoutube');

test('sesión de YouTube: solo URLs de YouTube, y nunca en tests', () => {
  assert.ok(SY.esYouTube('https://www.youtube.com/watch?v=abc'));
  assert.ok(SY.esYouTube('https://youtu.be/abc'));
  assert.ok(SY.esYouTube('https://m.youtube.com/results?search_query=x'));
  assert.ok(!SY.esYouTube('https://www.tiktok.com/@a/video/1'));
  assert.ok(!SY.esYouTube('https://notyoutube.com.evil.net/'));
  assert.deepStrictEqual(SY.args('https://www.youtube.com/watch?v=abc'), []); // NODE_TEST_CONTEXT
});

test('sesión de YouTube: perfil inexistente avisa sin romper', () => {
  const r = SY.estado({ perfil: 'C:/no/existe' });
  assert.strictEqual(r.ok, false);
  assert.match(r.mensaje, /Firefox de la superapp/);
});
