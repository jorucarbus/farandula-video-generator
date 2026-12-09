const test = require('node:test'), assert = require('node:assert/strict');
const { crearBot } = require('../gestor/telegramBot');

const SCRIPT = 'Mara Topic quedó varada en medio del Atlántico tras una emergencia aérea inesperada, y sus seguidores no lo podían creer.';
function armar() {
  const trabajos = [{ id: 7, estado: 'por aprobar', pausa: 'guion', fase: 1, nombres: ['n1', 'n1-gemelo'], log: '' }];
  const enviados = [], editados = [], respuestas = [], acciones = [];
  let n = 100;
  const llamar = async (m, c) => {
    if (m === 'sendMessage') { enviados.push(c); return { message_id: ++n }; }
    if (m === 'editMessageText') { editados.push(c); return {}; }
    if (m === 'answerCallbackQuery') { respuestas.push(c.text); return true; }
    return {};
  };
  const accion = async (ruta, cuerpo) => {
    acciones.push([ruta, cuerpo]); const t = trabajos[0];
    if (t.estado !== 'por aprobar') throw new Error('ese trabajo no está esperando la aprobación de su guion');
    if (ruta === '/api/aprobar-guion') { t.estado = 'en cola'; t.pausa = null; } else { t.estado = 'en cola'; t.pausa = null; t.fase = 0; }
    return { id: t.id };
  };
  const leerGuiones = t => t.nombres.map((x, i) => ({ nombre: x, canal: i ? 'Supe Lupe' : 'Chismex Picante', titulo: 'Mara', script: SCRIPT, palabras: 20 }));
  const bot = crearBot({ token: 'TOKEN', chat: 55, trabajos, leerGuiones, accion, llamar });
  const pulsar = (op, vez = 1) => bot.atender({ callback_query: { id: 'q', data: `${op}:7:${vez}`, message: { chat: { id: 55 } } } });
  return { trabajos, enviados, editados, respuestas, acciones, bot, pulsar };
}

test('manda cada guion una sola vez, con botones solo en el último', async () => {
  const x = armar(); await x.bot.revisar(); await x.bot.revisar();
  assert.equal(x.enviados.length, 2);
  assert.ok(!x.enviados[0].reply_markup && x.enviados[1].reply_markup);
  assert.match(x.enviados[0].text, /#7 \(1\/2\)\nChismex Picante/);
  assert.ok(!JSON.stringify(x.enviados).includes('TOKEN'));
});

test('aprobar desde Telegram: llama al gestor, cierra el mensaje y no aprueba dos veces', async () => {
  const x = armar(); await x.bot.revisar(); await x.pulsar('a');
  assert.deepEqual(x.acciones.map(a => a[0]), ['/api/aprobar-guion']);
  assert.match(x.editados[0].text, /Aprobado desde Telegram$/);
  await x.pulsar('a'); // botón viejo
  assert.equal(x.acciones.length, 1); assert.match(x.respuestas.at(-1), /Ya no está pendiente/);
  await x.bot.revisar(); assert.equal(x.editados.length, 1);
});

test('aprobado en el PC: el mensaje de Telegram se actualiza solo y su botón ya no sirve', async () => {
  const x = armar(); await x.bot.revisar();
  Object.assign(x.trabajos[0], { estado: 'en cola', pausa: null }); // lo aprobó en el PC
  await x.bot.revisar();
  assert.match(x.editados[0].text, /Aprobado en el PC$/);
  await x.pulsar('a'); assert.equal(x.acciones.length, 0);
});

test('otra versión: se rehace y el guion nuevo vuelve a llegar con botones nuevos', async () => {
  const x = armar(); await x.bot.revisar(); await x.pulsar('r');
  assert.match(x.editados[0].text, /Otra versión pedida desde Telegram/);
  Object.assign(x.trabajos[0], { estado: 'por aprobar', pausa: 'guion', fase: 1 }); // terminó de escribirlo
  await x.bot.revisar();
  assert.equal(x.enviados.length, 4); assert.equal(x.enviados[3].reply_markup.inline_keyboard[0][0].callback_data, 'a:7:2');
  await x.pulsar('a', 1); assert.equal(x.acciones.length, 1); // el botón de la versión anterior no aprueba la nueva
});

test('corregir respondiendo: guarda la corrección del guion respondido y la manda al aprobar', async () => {
  const x = armar(); await x.bot.revisar();
  const corregido = SCRIPT.replace('inesperada', 'muy inesperada');
  await x.bot.atender({ message: { message_id: 900, chat: { id: 55 }, text: corregido, reply_to_message: { message_id: 102 } } });
  assert.match(x.enviados.at(-1).text, /Corrección guardada para Supe Lupe/);
  await x.bot.atender({ message: { message_id: 901, chat: { id: 55 }, text: 'muy corto', reply_to_message: { message_id: 101 } } });
  assert.match(x.enviados.at(-1).text, /No se guardó/);
  await x.pulsar('a');
  assert.deepEqual(x.acciones[0][1], { id: 7, guiones: { 'n1-gemelo': corregido }, vistos: { n1: SCRIPT, 'n1-gemelo': SCRIPT } });
  assert.match(x.editados[0].text, /con 1 corrección/);
});

test('ignora otros chats', async () => {
  const x = armar(); await x.bot.revisar();
  await x.bot.atender({ callback_query: { id: 'q', data: 'a:7:1', message: { chat: { id: 999 } } } });
  await x.bot.atender({ message: { message_id: 5, chat: { id: 999 }, text: SCRIPT, reply_to_message: { message_id: 101 } } });
  assert.equal(x.acciones.length, 0); assert.equal(x.enviados.length, 2);
});

test('si el guion cambió en el PC, Aprobar no manda el viejo: llega la versión nueva', async () => {
  const x = armar(); const t = x.trabajos[0]; await x.bot.revisar();
  t.tg.mensajes[0].visto = SCRIPT; const bot2 = crearBot({ token: 'T', chat: 55, trabajos: x.trabajos, leerGuiones: () => [], llamar: async (m, c) => { if (m === 'answerCallbackQuery') x.respuestas.push(c.text); return {}; }, accion: async () => { throw new Error('el guion cambió mientras tenías esta pantalla abierta'); } });
  await bot2.atender({ callback_query: { id: 'q', data: 'a:7:1', message: { chat: { id: 55 } } } });
  assert.match(x.respuestas.at(-1), /versión nueva/); assert.ok(t.tg.renovar);
});
