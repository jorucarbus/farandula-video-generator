const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { crearControl, leerPedido, buscarCarpetas, motivoDeFallo } = require('../gestor/telegramControl');

const CANALES = [{ clave: 'chismexpicante', nombre: 'Chismex Picante', hermano: 'supelupe', monetiza: true }, { clave: 'supelupe', nombre: 'Supe Lupe', hermano: 'chismexpicante', monetiza: false }];
function armar(trabajos = [], falla = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgc-')), enviados = [], acciones = [], dichos = []; let n = 10, reloj = Date.parse('2026-12-08T12:00:00Z');
  const c = crearControl({ trabajos, renders: dir, estadoArchivo: path.join(dir, 'e.json'), ahora: () => reloj, canales: () => CANALES, ficha: () => ({ canal: 'Chismex Picante', titulo: 'Título', descripcion: 'Desc', hashtags: ['chisme'] }),
    enviar: async (m, x) => { enviados.push([m, x]); return { message_id: ++n }; },
    accion: async (r, b) => { acciones.push([r, b]); if (falla[r]) throw new Error(falla[r]); const t = trabajos.find(x => x.id === b.id); if (r === '/api/aprobar-carpetas') t.pausa = 'distribucion'; if (r === '/api/aprobar-distribucion') { t.estado = 'en cola'; t.pausa = null; } return { id: b.id || 60 }; },
    leer: async r => (/carpetas/.test(r) ? { todas: ['BELLAKATH', 'Alejandra_Gaxiola', 'Alejandra_Jaramillo'].map(nombre => ({ nombre })), videos: [{ nombre: 'n1', canal: 'Chismex Picante', propuesta: { protagonista: { carpeta: 'BELLAKATH', segura: true }, otras: [{ carpeta: 'Alejandra_Gaxiola', segura: true }, { carpeta: 'Alejandra_Jaramillo', segura: false }] } }] } : { videos: [{ nombre: 'n1', canal: 'Chismex Picante', frases: [{ carpeta: 'BELLAKATH' }] }] }) });
  const pulsar = data => { const p = data.split(':'); return c.alBoton(p[0], p, { message: { message_id: 1 } }, async t => { dichos.push(t); }); };
  return { c, dir, enviados, acciones, dichos, pulsar, pasar: ms => { reloj += ms; }, ultimo: () => enviados.at(-1)[1], textos: () => enviados.map(e => e[1].text || e[1].caption || '') };
}
const trabajo = x => ({ id: 7, titulo: 'Video', estado: 'por aprobar', pausa: 'carpetas', nombres: ['n1'], log: '', ...x });

test('link + texto: el texto es la indicación; un saludo no es un pedido', () => {
  assert.deepEqual(leerPedido('céntrate en la pelea https://x.com/a'), { fuentes: 'https://x.com/a', n: 1, indicacion: 'céntrate en la pelea' });
  assert.equal(leerPedido('hola'), null); assert.equal(leerPedido('a'.repeat(90)).n, 0);
});

test('mandar un link, elegir canal con gemelo: un solo video aunque toque dos veces', async () => {
  const x = armar(); assert.equal(await x.c.alMensaje({ message_id: 5, text: 'https://x.com/a' }), true);
  const b = x.ultimo().reply_markup.inline_keyboard[0][0]; assert.equal(b.text, 'Chismex Picante + Supe Lupe');
  await x.pulsar(b.callback_data); await x.pulsar(b.callback_data);
  assert.equal(x.acciones.length, 1); assert.deepEqual([x.acciones[0][0], x.acciones[0][1].canal, x.acciones[0][1].gemelo], ['/api/crear-video', 'Chismex Picante', true]);
});

test('si crear falla, el pedido no se pierde', async () => {
  const x = armar([], { '/api/crear-video': 'sin red' }); await x.c.alMensaje({ message_id: 5, text: 'https://x.com/a' }); const d = x.ultimo().reply_markup.inline_keyboard[0][0].callback_data;
  await assert.rejects(x.pulsar(d), /sin red/); await assert.rejects(x.pulsar(d), /sin red/);
});

test('carpetas: un toque aprueba carpetas seguras y reparto', async () => {
  const t = trabajo({ tg: { cerrado: '✔ Aprobado desde Telegram' } }), x = armar([t]); await x.c.revisar(); await x.c.revisar();
  assert.equal(x.enviados.length, 1); await x.pulsar(x.ultimo().reply_markup.inline_keyboard[0][0].callback_data); await x.c.revisar();
  assert.deepEqual(x.acciones.map(a => a[0]), ['/api/aprobar-carpetas', '/api/aprobar-distribucion']);
  assert.deepEqual(x.acciones[0][1].carpetas.n1, { protagonista: 'BELLAKATH', otras: ['Alejandra_Gaxiola'] }); assert.equal(t.estado, 'en cola');
});

test('guion aprobado en la PC: el teléfono espera 3 minutos; resuelto en la PC apaga el botón', async () => {
  const t = trabajo({ tg: { cerrado: '✔ Aprobado en el PC' } }), x = armar([t]); await x.c.revisar(); assert.equal(x.enviados.length, 0);
  x.pasar(181e3); await x.c.revisar(); assert.equal(x.enviados.length, 1); const d = x.ultimo().reply_markup.inline_keyboard[0][0].callback_data;
  Object.assign(t, { estado: 'en cola', pausa: null }); await x.c.revisar(); assert.match(x.ultimo().text, /Resuelto en la PC/);
  await x.pulsar(d); assert.equal(x.acciones.length, 0);
});

test('responder con otra carpeta la cambia; si es ambigua no toca nada', async () => {
  const t = trabajo({ tg: { cerrado: 'desde Telegram' } }), x = armar([t]); await x.c.revisar(); const msg = t.tgc.msg;
  await x.c.alMensaje({ message_id: 6, text: 'alejandra', reply_to_message: { message_id: msg } }); assert.match(x.ultimo().text, /hay varias/); assert.equal(t.tgc.videos[0].protagonista, 'BELLAKATH');
  await x.c.alMensaje({ message_id: 6, text: 'Alejandra Gaxiola, bellakath', reply_to_message: { message_id: msg } }); assert.deepEqual([t.tgc.videos[0].protagonista, t.tgc.videos[0].otras], ['Alejandra_Gaxiola', ['BELLAKATH']]);
  assert.throws(() => buscarCarpetas('Nadie', ['A']), /no encuentro/);
});

test('video listo: llega una vez con su ficha; lo terminado antes de activar el control no se manda', async () => {
  const t = trabajo({ estado: 'listo', pausa: null, fin: '2026-12-08T13:00:00Z' }), viejo = trabajo({ id: 6, estado: 'listo', pausa: null, fin: '2026-12-01T00:00:00Z' }), x = armar([viejo, t]);
  fs.writeFileSync(path.join(x.dir, 'n1.mp4'), 'x'); await x.c.revisar(); await x.c.revisar();
  assert.deepEqual(x.enviados.map(e => e[0]), ['sendVideo', 'sendMessage']); assert.equal(x.textos()[1], 'Título\n\nDesc\n\n#chisme');
  await x.pulsar('v:7:0'); assert.deepEqual(x.acciones[0], ['/api/render-publicado', { nombre: 'n1.mp4', publicado: true }]);
});

test('fallo: dice el motivo; cancelar pide confirmación', async () => {
  const x = armar([trabajo({ estado: 'falló', pausa: null, fin: '2026-12-08T13:00:00Z', log: 'FALLO la tarjeta gráfica está ocupada\n✖ terminó con código 1' })]); await x.c.revisar();
  assert.match(x.ultimo().text, /tarjeta gráfica está ocupada/); await x.pulsar('z:7'); assert.equal(x.acciones.length, 0); await x.pulsar('z:7:si'); assert.equal(x.acciones[0][0], '/api/cancelar');
  assert.equal(motivoDeFallo(''), 'sin detalle');
});

test('/estado dice qué corre y deja pararlo', async () => {
  const x = armar([trabajo({ estado: 'corriendo', pausa: null })]); await x.c.alMensaje({ message_id: 1, text: '/estado' });
  assert.match(x.ultimo().text, /Haciendo: #7/); assert.equal(x.ultimo().reply_markup.inline_keyboard[0][0].callback_data, 'k:7');
});

test('cancelar: el «No» no toca nada y lo ya terminado no se cancela', async () => {
  const t = trabajo({ estado: 'corriendo', pausa: null }), x = armar([t]); await x.pulsar('z:7'); assert.match(x.ultimo().text, /¿Cancelar #7\?/); await x.pulsar('z:7:no'); assert.equal(x.acciones.length, 0);
  t.estado = 'listo'; await x.pulsar('z:7'); assert.equal(x.dichos.at(-1), 'Ese ya terminó');
});
