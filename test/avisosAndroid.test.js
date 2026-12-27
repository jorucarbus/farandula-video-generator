const test = require('node:test'), assert = require('node:assert');
const A = require('../gestor/avisosAndroid');

const rec = (pkg, t, x) => `    NotificationRecord(0x0abc: pkg=${pkg} user=UserHandle{0} id=1 tag=null importance=3 key=0|${pkg}|1|null|10123: Notification(channel=x)
      extras={
                android.title=String (${t})
                android.text=SpannableString (${x})
      }
`;
const dump = (...r) => 'NOTIFICATION MANAGER (dumpsys notification)\n  Notification List:\n' + r.join('');

test('lee solo los avisos de TikTok y reconoce a la cuenta vigilada por el @ o por su nombre', () => {
  const l = A.leerAvisos(dump(rec('com.google.android.gms', 'Finish setup', 'almost'), rec('com.zhiliaoapp.musically', 'Eddy Nieblas', 'publicó un video nuevo'), rec('com.zhiliaoapp.musically', 'TikTok', 'A @dayanechrissel le gustó tu video')));
  assert.strictEqual(l.length, 2);
  const c = ['soyeddynieblas', 'dayanechrissel'];
  assert.strictEqual(A.cuentaDe(l[0], c), 'soyeddynieblas'); assert.strictEqual(A.cuentaDe(l[1], c), 'dayanechrissel');
  assert.strictEqual(A.cuentaDe({ titulo: 'TikTok', texto: 'Tienes 3 nuevos seguidores' }, c), null);
  assert.strictEqual(A.cuentaDe({ titulo: 'Freddy', texto: 'subió un video' }, c), null); // «eddy» dentro de otra palabra no cuenta
});

test('al arrancar no repite lo que ya estaba; después avisa una sola vez por notificación', async () => {
  let s = dump(rec('com.zhiliaoapp.musically', 'Dayane Chrissel', 'subió un video'));
  const pedidos = [], av = A.crearAvisos({ cuentas: ['soyeddynieblas', 'dayanechrissel'], alAviso: async c => pedidos.push(c), leer: async () => s });
  assert.deepStrictEqual(await av.tick(), []);
  s += rec('com.zhiliaoapp.musically', 'Eddy Nieblas', 'publicó un video');
  assert.deepStrictEqual(await av.tick(), ['soyeddynieblas']); assert.deepStrictEqual(await av.tick(), []);
  assert.deepStrictEqual(pedidos, ['soyeddynieblas']);
});

test('si el celular virtual no responde no se cae', async () => {
  const logs = [], av = A.crearAvisos({ cuentas: ['x'], alAviso: async () => {}, leer: async () => null, log: m => logs.push(m) });
  assert.deepStrictEqual(await av.tick(), []); await av.tick(); assert.strictEqual(logs.length, 1);
});
