const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { crearVigia } = require('../gestor/vigiaTikTok');
const TT = require('../envivo/tiktok');

function armar({ lista, analisis, historias, ahora = () => 1_800_000_000_000 }) {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-')), env = [], pedidos = [], lanzados = [];
  const v = crearVigia({ DM, cuentas: ['soyeddynieblas'], ahora, listar: async () => lista,
    enviar: async (m, c) => { env.push({ m, c }); return { message_id: env.length }; },
    lanzar: (args) => { lanzados.push(args); const dir = args[args.indexOf('--carpeta') + 1]; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'analisis.json'), JSON.stringify(analisis)); return 123; },
    vivo: () => true, historias: historias || (async () => ({ ok: false, error: 'no tiene historias activas' })), buscarCuenta: async () => 'cuentaweb',
    pedirNoticia: async (url, msg) => pedidos.push({ url, msg }) });
  return { DM, v, env, pedidos, lanzados };
}
const AN = { chisme: 'Fulano llegó a México', resumen: 'Dato.', personas: ['Fulano'], historias: [{ persona: 'Fulano', usuario: '', red: 'instagram', que: 'subió su vuelo' }], puntaje: 7, porque: 'polémica', vistas: 356000, video: 'video.mp4' };

test('primera vuelta: solo el video de las últimas 24 h; luego, solo lo nuevo', async () => {
  const ahora = 1_800_000_000_000, s = ahora / 1000;
  const a = armar({ ahora: () => ahora, analisis: AN, lista: [{ id: '3', url: 'u3', fecha: s - 3600 }, { id: '2', url: 'u2', fecha: s - 7200 }, { id: '1', url: 'u1', fecha: s - 3 * 86400 }] });
  await a.v.tick(); assert.equal(a.lanzados.length, 1); assert.equal(a.lanzados[0][0], 'u3');
  await a.v.tick(); assert.equal(a.env.length, 1, 'tarjeta del análisis');
  await a.v.tick(); assert.equal(a.lanzados.length, 1, 'no repite');
});

test('tarjeta: resumen, historias guardadas al toque, Versionar pide la noticia y el botón manda las historias', async () => {
  const s = 1_800_000_000;
  const a = armar({ analisis: AN, lista: [{ id: '9', url: 'https://www.tiktok.com/@soyeddynieblas/video/9', fecha: s - 60 }],
    historias: async (u, dir) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, 'h.jpg'); fs.writeFileSync(f, 'x'); return { ok: true, archivos: [{ ruta: f, tipo: 'foto' }] }; } });
  await a.v.tick(); await a.v.tick();
  const t = a.env[0]; assert.equal(t.m, 'sendMessage'); // sin video.mp4 real → texto
  assert.match(t.c.text, /356 mil vistas · 7\/10/); assert.match(t.c.text, /Historia de Fulano \(@cuentaweb\).*guardé 1/);
  const filas = t.c.reply_markup.inline_keyboard.flat(); assert.equal(filas[0].text, '🎬 Versionar'); assert.match(filas[1].text, /@cuentaweb/);
  const k = filas[0].callback_data.split(':')[1], q = { message: { message_id: 50 } }, r = [];
  assert.equal(await a.v.alBoton('t', ['t', k, 'v'], q, x => r.push(x)), true); assert.deepEqual(a.pedidos, [{ url: 'https://www.tiktok.com/@soyeddynieblas/video/9', msg: 50 }]);
  await a.v.alBoton('t', ['t', k, 'h0'], q, x => r.push(x)); assert.equal(a.env.at(-2).m, 'sendPhoto'); assert.match(a.env.at(-1).c.text, /Ninguna historia de @cuentaweb tiene chisme/); // sin grupos: lo dice
  assert.equal(await a.v.alBoton('n', ['n', k], q, () => {}), false, 'otros botones no son suyos');
});

test('sin historias guardadas: botón que abre Instagram', async () => {
  const a = armar({ analisis: { ...AN, historias: [{ persona: 'X', usuario: 'equis', red: 'instagram' }] }, lista: [{ id: '5', url: 'u5', fecha: 1_800_000_000 - 60 }] });
  await a.v.tick(); await a.v.tick();
  const b = a.env[0].c.reply_markup.inline_keyboard.flat(); assert.equal(b[1].url, 'https://www.instagram.com/stories/equis/');
});

test('entender: limpia la respuesta del modelo', async () => {
  const r = await TT.entender({ titulo: 't', texto: 'x', cuenta: 'c' }, { llamar: async () => ({ chisme: ' A ', personas: ['B', ''], historias: [{ persona: 'B', usuario: '@b.c!', red: 'Instagram' }, { usuario: 'sin persona' }], puntaje: 14 }) });
  assert.equal(r.chisme, 'A'); assert.deepEqual(r.personas, ['B']); assert.deepEqual(r.historias.map(h => [h.usuario, h.red]), [['b.c', 'instagram']]); assert.equal(r.puntaje, 10);
  assert.equal(TT.limpiarHandle('https://www.tiktok.com/@SoyEddyNieblas?lang=es'), 'soyeddynieblas');
});

test('pistas: tu respuesta a la tarjeta (o a un aviso que cuelga de ella) se guarda; si nombra un reality, busca en su directo', async () => {
  const s = 1_800_000_000, clips = [];
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-')), env = [], pedidos = [];
  const v = crearVigia({ DM, cuentas: ['soyeddynieblas'], ahora: () => s * 1000, listar: async () => [{ id: '9', url: 'u9', fecha: s - 60 }],
    enviar: async (m, c) => { env.push({ m, c }); return { message_id: 100 + env.length }; },
    lanzar: (args) => { const dir = args[args.indexOf('--carpeta') + 1]; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'analisis.json'), JSON.stringify({ ...AN, historias: [] })); return 1; },
    vivo: () => true, historias: async () => ({ ok: false }), pedirNoticia: async (url, msg, ind) => pedidos.push({ url, msg, ind }),
    realityDe: t => (/mansi[oó]n vip/i.test(t) ? { nombre: 'La Mansión VIP' } : null),
    buscarClip: async (t, msg, k) => { clips.push({ pistas: t.pistas.map(p => p.texto), msg, k }); return { reality: 'La Mansión VIP' }; } });
  await v.tick(); await v.tick();
  const tarjeta = 101, aviso = 500, raiz = id => (id === aviso ? tarjeta : id);
  assert.equal(await v.alRespuesta({ message_id: 7, text: 'Hola', reply_to_message: { message_id: 999 } }, raiz), false, 'mensaje ajeno');
  assert.equal(await v.alRespuesta({ message_id: 8, text: 'ese fragmento es del en vivo de la mansión vip', reply_to_message: { message_id: aviso } }, raiz), true);
  assert.deepEqual(clips, [{ pistas: ['ese fragmento es del en vivo de la mansión vip'], msg: tarjeta, k: clips[0].k }]);
  assert.match(env.at(-1).c.text, /Busco ese momento en el directo de La Mansión VIP/);
  // pista sin reality, en otra tarjeta sin pedir: entra como indicación al versionar
  const k = clips[0].k, t = v.estado().tarjetas[k]; t.pedido = false;
  await v.alRespuesta({ message_id: 9, text: 'Fulano lo negó después', reply_to_message: { message_id: tarjeta } }, raiz);
  assert.match(env.at(-1).c.text, /Anotado como pista/);
  const v2 = await v.alBoton('t', ['t', k, 'v'], { message: { message_id: tarjeta } }, () => {});
  assert.equal(v2, true); assert.match(clips.at(-1).pistas.join(' '), /lo negó/);
});
