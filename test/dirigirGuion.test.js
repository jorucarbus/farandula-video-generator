const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dirigir-'));
process.env.RESPALDO_DRIVE = '0'; process.env.DATA_MOTOR_DIR = path.join(tmp, 'dm'); process.env.SELECTOR_DIR = path.join(tmp, 'sel'); process.env.SIN_SELECTOR = '1';
const DG = require('../edl/dirigirGuion'), TC = require('../envivo/temaCita'), PC = require('../envivo/partesCita'), S = require('../gestor/servidor'), { crearBot } = require('../gestor/telegramBot'), { crearAvisos } = require('../gestor/enVivoTelegram');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const A = 'Guion de prueba con suficientes palabras para pasar el mínimo de ochenta letras que pide el gestor al aprobar.';
const noticia = (n, instruccion) => { const d = path.join(tmp, 'dm', 'noticias', n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ script: A, titulo: n, canal: 'x' })); fs.writeFileSync(path.join(d, 'lectura.json'), JSON.stringify({ instruccion })); return d; };
const guion = d => JSON.parse(fs.readFileSync(path.join(d, 'guion.json'), 'utf8'));
const pal = (t, t0, v) => t.split(' ').map((w, i) => ({ w, s: +(t0 + i * 0.4).toFixed(2), e: +(t0 + i * 0.4 + 0.35).toFixed(2), ...(v ? { v } : {}) }));

test('indicaciones: la inicial es la primera, se acumulan, se quitan y se vuelve atrás; sin corte a 400', () => {
  const d = noticia('a', 'por las cirugías'), largo = 'x'.repeat(900); assert.equal(DG.texto(d), 'por las cirugías');
  DG.pedir(d, largo); assert.ok(DG.pendiente(d)); assert.ok(DG.texto(d).includes(largo)); assert.equal(require('../instruccion').normalizar(largo).length, 900);
  fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ script: 'nuevo' })); DG.listo(d); DG.quitar(d, 2); assert.equal(DG.ver(d).quitadas, 1);
  DG.volver(d); assert.equal(guion(d).script, A); assert.equal(DG.texto(d), 'por las cirugías'); assert.equal(DG.ver(d).versiones, 0); assert.throws(() => DG.volver(d));
});

test('reescribir: manda todas las indicaciones y distingue cambio de texto de cambio de tema', async () => {
  let u; const base = { script: A, direccion: { indicaciones: [{ texto: 'uno' }, { texto: 'dos' }], quitadas: ['vieja'] }, hechos: [{ texto: 'dato' }, { texto: 'idea', comentario: true }] };
  const r = await DG.reescribir({ ...base, llamar: async (p, t) => { u = t; return { alcance: 'texto', script: '[GANCHO] ' + A }; } }); assert.equal(r.script, A); assert.match(u, /1\. uno[\s\S]*2\. dos \(LA NUEVA\)[\s\S]*vieja[\s\S]*DATOS:\n- dato[\s\S]*COMENTARIO:\n- idea/);
  assert.deepEqual(await DG.reescribir({ ...base, llamar: async () => ({ alcance: 'tema', script: '' }) }), { alcance: 'tema' });
  await assert.rejects(DG.reescribir({ ...base, llamar: async () => ({ script: 'corto' }) }));
});

test('gestor: dirige solo el elegido, el otro queda igual y no se pierde lo editado a mano', async () => {
  const a = noticia('g1'), b = noticia('g1-x'), srv = S.app.listen(0), post = async (u, c) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${u}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) }); return { st: r.status, j: await r.json() }; };
  const t = { id: 7001, titulo: 'x', estado: 'por aprobar', pausa: 'guion', fase: 1, fases: [{ titulo: 'Guion', pasos: [], pausa: 'guion' }, { titulo: 'V', pasos: [] }], log: '', nombres: ['g1', 'g1-x'], tg: { vez: 1, mensajes: [{ msg: 1 }] } }; S.trabajos.push(t);
  try {
    assert.equal((await post('/api/dirigir-guion', { id: 7001, texto: '' })).st, 400);
    const r = await post('/api/dirigir-guion', { id: 7001, texto: 'más corto', nombres: ['g1'], guiones: { g1: A, 'g1-x': A + ' Y esto a mano.' } }); assert.equal(r.st, 200, JSON.stringify(r.j));
    assert.ok(DG.pendiente(a)); assert.equal(DG.pendiente(b), null); assert.equal(guion(b).script, A); assert.equal(guion(b).borrador, A + ' Y esto a mano.'); assert.match(t.tg.renovar, /Reescribiendo/);
    for (let i = 0; i < 80 && t.estado !== 'por aprobar'; i++) await new Promise(x => setTimeout(x, 25));
    assert.equal((await post('/api/guion-anterior', { id: 7001, nombre: 'g1' })).st, 200); assert.equal(DG.ver(a).versiones, 0);
  } finally { srv.close(); }
});

test('Telegram: «Dirigir» pregunta y su respuesta no reemplaza el guion', async () => {
  const t = { id: 7, estado: 'por aprobar', pausa: 'guion', fase: 1, nombres: ['a', 'b'] }, env = [], ac = []; let n = 100;
  const bot = crearBot({ token: 'T', chat: 5, trabajos: [t], leerGuiones: x => x.nombres.map(y => ({ nombre: y, canal: 'C' + y, script: A })), accion: async (u, c) => { ac.push([u, c]); t.tg.renovar = 'r'; t.estado = 'en cola'; }, llamar: async (m, c) => { if (m === 'sendMessage') { env.push(c); return { message_id: ++n }; } return {}; } });
  const tocar = d => bot.atender({ callback_query: { id: 'q', data: d, message: { chat: { id: 5 } } } }); await bot.revisar(); await tocar('d:7:1');
  assert.deepEqual(env.at(-1).reply_markup.inline_keyboard.map(x => x[0].callback_data), ['d:7:1:t', 'd:7:1:0', 'd:7:1:1']); await tocar('d:7:1:1'); assert.ok(env.at(-1).reply_markup.force_reply);
  await bot.atender({ message: { message_id: 1, chat: { id: 5 }, text: 'habla de las cirugías', reply_to_message: { message_id: n } } });
  assert.deepEqual(ac, [['/api/dirigir-guion', { id: 7, texto: 'habla de las cirugías', nombres: ['b'], guiones: {} }]]);
  t.estado = 'por aprobar'; await bot.revisar(); assert.equal(t.tg.vez, 2); assert.equal(t.tg.mensajes.length, 2);
});

test('Telegram: «Decir por dónde va» guarda la indicación de la cita y ofrece hacer la noticia', async () => {
  const st = { tg: { k1: { carpeta: 'p', hechas: [] } } }, env = [], ac = [], botones = { inline_keyboard: [[{ text: '🎬 Hacer noticia', callback_data: 'n:k1:01' }]] };
  const av = crearAvisos({ DM: tmp, estado: () => st, guardar: () => {}, enviar: async (m, c) => { env.push(c); return { message_id: env.length }; }, accion: async (u, c) => { ac.push([u, c]); return {}; } });
  await av.alBoton('i', ['i', 'k1', '01'], { message: { message_id: 9, reply_markup: botones } }, async () => {}); assert.ok(await av.alMensaje({ message_id: 3, text: 'por la deuda', reply_to_message: { message_id: 1 } }));
  assert.deepEqual(ac, [['/api/envivo-cita-texto', { envivo: 'p', cita: 'cita-01', campo: 'indicacion', texto: 'por la deuda' }]]); assert.deepEqual(env.at(-1).reply_markup, botones); assert.deepEqual(st.tg.k1.hechas, []);
});

test('tema: encuentra lejos la palabra rara, saca negocios y cifras del comentario, y revisa frase por frase', async () => {
  const relleno = Array.from({ length: 12 }, (_, i) => pal('hoy el clima estuvo raro y nadie quiso salir temprano a caminar por el parque central', 300 + i * 40)).flat();
  const P = [...pal('devuélveme la chompa que te regalé malagradecido', 100), ...relleno, ...pal('yo le regalé una chompa del Ecuador al Isma cuando empezaba con las bromas', 900)], cita = { t0: 100, t1: 103.2, texto: 'devuélveme la chompa que te regalé malagradecido' };
  const ms = await TC.momentos(P, cita, { embeber: async () => { throw new Error('sin Ollama'); }, max: 1 }); assert.equal(ms[0].t0, 900);
  let u; const T = await TC.preparar({ palabras: P, fuente: {} }, cita, { conocidos: [{ nombre: 'Ismael Sánchez', dicen: ['Isma'] }], indicacion: 'por la chompa', embeber: async () => { throw new Error('x'); }, llamar: async (p, t) => { u = t; return { tema: 'La chompa', de_que: 'A Ismael', usar: ['M9'], datos: ['Le regaló una chompa', 'Recomienda al doctor Alex Coba'], fuera: ['Alex Coba'], angulos: [{ titulo: 'a', instruccion: 'b' }], comentario: ['Los regalos no se cobran', 'El 80 por ciento pelea'], personas: ['Ismael Sánchez', 'Alex Coba'] }; } });
  assert.match(u, /hablan de Ismael Sánchez[\s\S]*por la chompa/); assert.deepEqual(T.datos, ['Le regaló una chompa']); assert.deepEqual(T.comentario, ['Los regalos no se cobran']); assert.deepEqual(T.personas, ['Ismael Sánchez']); assert.deepEqual(T.momentos, []);
  const C = { ...cita, texto: 'hace 5 años te di la chompa', contextoFijo: { t0: 300, t1: 303 } }, T2 = await TC.preparar({ palabras: [...pal('hace 5 años te di la chompa', 100), ...pal('le regalé la chompa hace como cuatro años', 300)], fuente: {} }, C, { embeber: async () => { throw new Error('x'); }, llamar: async () => ({ tema: 't', datos: ['Le dio la chompa hace cinco años'] }) }); assert.deepEqual(T2.datos, ['Le dio la chompa hace años']);
  const s = 'Uno va. Dos va. Su nombre nació en clase. Tres va. Cuatro va. Y así lo dijo:', r = await TC.revisar(s, T, { llamar: async () => [{ n: 3, nueva: '' }, { n: 6, nueva: 'Ella respondió.' }, { n: 1, nueva: '' }] });
  assert.equal(r.script, 'Uno va. Dos va. Tres va. Cuatro va. Ella respondió:');
});

test('contexto fijo: va el trozo lejano que eligió la dueña', async () => {
  const P = [...pal('De hecho yo le regalé una chompa del Ecuador al Isma.', 20, 'A'), ...pal('Yo te vestí cuando no tenías nada. Ahora eres famoso y ni saludas a la gente.', 900, 'A')];
  const r = await PC.proponer(P, { t0: 900, t1: 906.5, contextoFijo: { t0: 20, t1: 24.5 } }, { tema: 'la chompa', llamar: async () => ({ remate: '', ganchos: ['Yo te vestí cuando no tenías nada.'], contexto: '' }) });
  assert.match(r.contexto.texto, /^De hecho yo le regalé.*Isma\.$/); assert.match(r.remate.texto, /^Yo te vestí/);
});
