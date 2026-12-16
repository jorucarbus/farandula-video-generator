const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { crearControl, textoDe, leerPedido, buscarCarpetas, motivoDeFallo } = require('../gestor/telegramControl');

const CANALES = [{ clave: 'chismexpicante', nombre: 'Chismex Picante', hermano: 'supelupe', monetiza: true }, { clave: 'supelupe', nombre: 'Supe Lupe', hermano: 'chismexpicante', monetiza: false }];
function armar(trabajos = [], falla = {}, yt = null, agenda = { cola: [], grabaciones: [] }, archivar = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgc-')), enviados = [], acciones = [], dichos = []; let n = 10, reloj = Date.parse('2026-12-08T12:00:00Z');
  const c = crearControl({ trabajos, archivar, renders: dir, estadoArchivo: path.join(dir, 'e.json'), info: async () => { if (yt instanceof Error) throw yt; return yt; }, ahora: () => reloj, canales: () => CANALES, ficha: () => ({ canal: 'Chismex Picante', titulo: 'Título', descripcion: 'Desc', hashtags: ['chisme'] }),
    enviar: async (m, x) => { if (m === 'sendChatAction') return {}; enviados.push([m, x]); return { message_id: ++n }; },
    accion: async (r, b) => { acciones.push([r, b]); if (falla[r]) throw new Error(falla[r]); const t = trabajos.find(x => x.id === b.id); if (r === '/api/aprobar-carpetas') t.pausa = 'distribucion'; if (r === '/api/aprobar-distribucion') { t.estado = 'en cola'; t.pausa = null; } return { id: b.id || 60, encolados: 1 }; },
    leer: async r => r === '/api/agenda' ? agenda : (/carpetas/.test(r) ? { todas: ['BELLAKATH', 'Alejandra_Gaxiola', 'Alejandra_Jaramillo'].map(nombre => ({ nombre })), videos: [{ nombre: 'n1', canal: 'Chismex Picante', propuesta: { protagonista: { carpeta: 'BELLAKATH', segura: true }, otras: [{ carpeta: 'Alejandra_Gaxiola', segura: true }, { carpeta: 'Alejandra_Jaramillo', segura: false }] } }] } : { videos: [{ nombre: 'n1', canal: 'Chismex Picante', frases: [{ carpeta: 'BELLAKATH' }] }] }) });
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

const POD = { id: 'abcdefghijk', titulo: 'EL HUECO CON X', canal: 'Estrada Producciones ', duracion: 4387, enVivo: false }, LINK = 'https://www.youtube.com/watch?v=abcdefghijk';
test('podcast: lo reconoce, se corrige el nombre respondiendo y saca citas; recuerda el nombre', async () => {
  const x = armar([], {}, POD); await x.c.alMensaje({ message_id: 5, text: LINK }); assert.match(x.ultimo().text, /Dura 73 min: parece un podcast/);
  await x.c.alMensaje({ message_id: 6, text: 'El Hueco | Juan Fernando Velasco', reply_to_message: { message_id: 11, text: '🎙 Dura' } });
  const b = x.enviados[1][1].reply_markup.inline_keyboard[0][0]; await x.pulsar(b.callback_data);
  assert.deepEqual(x.acciones, [['/api/podcast/analizar', { links: LINK, invitado: 'Juan Fernando Velasco', nombre: 'El Hueco', pais: 'ecuador' }]]);
  assert.equal(x.ultimo().reply_markup.inline_keyboard[0][0].callback_data, 'g:abcdefghijk');
  await x.c.alMensaje({ message_id: 7, text: LINK }); assert.match(x.ultimo().text, /Podcast: El Hueco/);
});

test('en vivo: graba; video corto o link ilegible: pregunta el canal y deja elegir citas', async () => {
  const x = armar([], {}, { ...POD, enVivo: true, duracion: null }); await x.c.alMensaje({ message_id: 5, text: LINK }); await x.pulsar(x.ultimo().reply_markup.inline_keyboard[0][1].callback_data);
  assert.deepEqual([x.acciones[0][0], x.acciones[0][1].pais], ['/api/agenda/grabar', 'mexico']);
  for (const yt of [{ ...POD, duracion: 90 }, new Error('x')]) { const z = armar([], {}, yt); await z.c.alMensaje({ message_id: 5, text: LINK }); assert.match(z.ultimo().text, /Para qué canal/); await z.pulsar(z.ultimo().reply_markup.inline_keyboard.flat().find(b => /citas/.test(b.text)).callback_data); assert.ok(z.ultimo().reply_markup.inline_keyboard[0][0].text.includes('Citas · Ecuador')); }
});

test('cancelar un podcast pregunta antes, esté en cola o analizándose', async () => {
  for (const [agenda, ruta] of [[{ cola: [{ id: 'q', videoId: 'abcdefghijk' }], grabaciones: [] }, '/api/podcast/quitar'], [{ cola: [], grabaciones: [{ id: 'q', videoId: 'abcdefghijk', estado: 'grabando' }] }, '/api/agenda/cancelar']]) {
    const x = armar([], {}, null, agenda); await x.pulsar('g:abcdefghijk'); assert.equal(x.acciones.length, 0); await x.pulsar('g:abcdefghijk:si'); assert.deepEqual(x.acciones, [[ruta, { id: 'q' }]]);
  }
});

test('el link se reconoce sin https, tras un comando, o escondido en el mensaje', () => {
  const f = m => leerPedido(textoDe(m)), y = 'https://youtu.be/abcdefghijk?si=x';
  for (const m of [{ text: 'youtu.be/abcdefghijk?si=x' }, { text: '/ayuda ' + y }, { text: '/' + y }, { text: 'mira', entities: [{ type: 'text_link', url: y }] }, { text: '', link_preview_options: { url: y } }, { caption: y }, { text: 'Mira esto ' + y + '.' }]) assert.equal((f(m) || {}).fuentes, y, JSON.stringify(m));
  assert.equal(f({ text: 'm.youtube.com/watch?v=abcdefghijk' }).fuentes, 'https://m.youtube.com/watch?v=abcdefghijk');
  assert.equal(f({ text: '/estado' }), null); assert.equal(f({ text: 'hola. qué tal y/o no' }), null);
});

test('reiniciar el gestor no inutiliza los botones de un pedido', async () => {
  const x = armar(); await x.c.alMensaje({ message_id: 5, text: 'https://x.com/a' }); const d = x.ultimo().reply_markup.inline_keyboard[0][0].callback_data, hechas = [];
  const c2 = crearControl({ trabajos: [], renders: x.dir, estadoArchivo: path.join(x.dir, 'e.json'), canales: () => CANALES, enviar: async () => ({ message_id: 1 }), accion: async r => { hechas.push(r); return { id: 1 }; } });
  await c2.alBoton('c', d.split(':'), { message: { message_id: 1 } }, async () => {}); assert.deepEqual(hechas, ['/api/crear-video']);
});

test('video listo con canal de archivo: aquí solo el aviso con el link; si el canal falla, el video llega aquí', async () => {
  const t = trabajo({ estado: 'listo', pausa: null, fin: '2026-12-08T13:00:00Z' }), x = armar([t], {}, null, undefined, async a => ({ nombre: 'Chismex Picante', link: 'https://t.me/c/1/' + a.length }));
  fs.writeFileSync(path.join(x.dir, 'n1.mp4'), 'x'); await x.c.revisar(); await x.c.esperarArchivo();
  assert.deepEqual(x.enviados.map(e => e[0]), ['sendMessage', 'sendMessage', 'editMessageText']);
  assert.match(x.textos()[0], /Subiendo al canal de archivo/); assert.match(x.ultimo().text, /En el canal Chismex Picante: https:\/\/t\.me\/c\/1\/6/);
  assert.equal(x.ultimo().reply_markup.inline_keyboard[0][0].callback_data, 'v:7:0');
  const t2 = trabajo({ estado: 'listo', pausa: null, fin: '2026-12-08T13:00:00Z' }), y = armar([t2], {}, null, undefined, async () => { throw new Error('disco apagado'); });
  fs.writeFileSync(path.join(y.dir, 'n1.mp4'), 'x'); await y.c.revisar(); await y.c.esperarArchivo();
  assert.deepEqual(y.enviados.map(e => e[0]), ['sendMessage', 'sendMessage', 'editMessageText', 'sendVideo']); assert.match(y.enviados[2][1].text, /disco apagado/);
});
