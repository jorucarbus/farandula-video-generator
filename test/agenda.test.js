const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { crearAgenda, urlEnVivo } = require('../envivo/agenda');
const { crearAvisos, tarjeta } = require('../gestor/enVivoTelegram');

function montar({ info, t0 = Date.parse('2026-12-06T15:00:00Z') } = {}) {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'agenda-')), reloj = { t: t0 }, vivos = new Set(), lanzados = [], avisos = [];
  let pid = 100;
  const ag = crearAgenda({ DM, ahora: () => reloj.t, infoDe: async u => (typeof info === 'function' ? info(u) : info),
    lanzar: (args, log) => { lanzados.push({ args, log }); vivos.add(++pid); return pid; }, vivo: p => vivos.has(p), detener: p => vivos.delete(p),
    alTerminar: async g => avisos.push(g) });
  return { DM, ag, reloj, vivos, lanzados, avisos };
}

test('urlEnVivo: canal → /live, video igual', () => {
  assert.equal(urlEnVivo('https://www.youtube.com/@dalia/'), 'https://www.youtube.com/@dalia/live');
  assert.equal(urlEnVivo('https://www.youtube.com/channel/UCx'), 'https://www.youtube.com/channel/UCx/live');
  assert.equal(urlEnVivo('https://www.youtube.com/watch?v=abc'), 'https://www.youtube.com/watch?v=abc');
});

test('canal vigilado: graba el directo una sola vez y avisa al terminar', async () => {
  const m = montar({ info: { enVivo: true, id: 'vid1', titulo: 'Directo' } });
  m.ag.agregarCanal({ url: 'https://www.youtube.com/@dalia', nombre: 'Dalia', pais: 'México' });
  await m.ag.tick();
  assert.equal(m.lanzados.length, 1); const a = m.lanzados[0].args;
  assert.equal(a[0], 'https://www.youtube.com/watch?v=vid1'); assert.ok(a.includes('--desde-inicio')); assert.equal(a[a.indexOf('--pais') + 1], 'mexico');
  m.reloj.t += 5 * 60000; await m.ag.tick(); assert.equal(m.lanzados.length, 1, 'no se graba dos veces');
  assert.ok(m.ag.necesitaDespierta());
  const g = m.ag.estado().grabaciones[0]; fs.mkdirSync(path.join(m.DM, 'en-vivos', g.carpeta), { recursive: true }); fs.writeFileSync(path.join(m.DM, 'en-vivos', g.carpeta, 'citas.json'), '{}');
  m.vivos.clear(); await m.ag.tick();
  assert.equal(g.estado, 'listo'); assert.equal(m.avisos.length, 1);
});

test('canal sin directo: no graba y anota el estado', async () => {
  const m = montar({ info: () => { throw new Error('ERROR: This channel is not currently live'); } });
  const c = m.ag.agregarCanal({ url: 'https://www.youtube.com/@x', nombre: 'X' });
  await m.ag.tick(); assert.equal(m.lanzados.length, 0); assert.equal(c.ultimoEstado, 'sin directo');
  assert.throws(() => m.ag.agregarCanal({ url: 'https://www.youtube.com/@x' }), /ya está/);
});

test('programado: espera la hora; un video ya subido se graba a la hora, sin --desde-inicio', async () => {
  const m = montar({ info: { enVivo: false, estado: 'not_live', id: 'vod1', titulo: 'Entrevista' } });
  m.ag.programar({ url: 'https://www.youtube.com/watch?v=vod1', nombre: 'Dalia', hora: new Date(m.reloj.t + 60 * 60000).toISOString() });
  await m.ag.tick(); assert.equal(m.lanzados.length, 0);
  m.reloj.t += 61 * 60000; await m.ag.tick();
  assert.equal(m.lanzados.length, 1); assert.ok(!m.lanzados[0].args.includes('--desde-inicio'));
  assert.equal(m.ag.estado().programados[0].estado, 'grabando');
});

test('programado que nunca empieza vence; hora pasada se rechaza', async () => {
  const m = montar({ info: { enVivo: false, estado: 'is_upcoming', id: 'p1' } });
  m.ag.programar({ url: 'https://www.youtube.com/@x', hora: new Date(m.reloj.t + 60000).toISOString(), ventanaMin: 10 });
  m.reloj.t += 3 * 60000; await m.ag.tick(); assert.equal(m.lanzados.length, 0);
  m.reloj.t += 20 * 60000; await m.ag.tick(); assert.match(m.ag.estado().programados[0].estado, /vencido/);
  assert.throws(() => m.ag.programar({ url: 'https://a.b', hora: new Date(m.reloj.t - 2 * 3600e3).toISOString() }), /pasó/);
});

test('falla sin detener: se reintenta hasta 3 veces; detener deja la marca de parar', async () => {
  const m = montar({ info: { enVivo: true, id: 'v9', titulo: 'x' } });
  m.ag.agregarCanal({ url: 'https://www.youtube.com/@x', nombre: 'X' });
  for (let i = 0; i < 4; i++) { await m.ag.tick(); m.vivos.clear(); m.reloj.t += 5 * 60000; await m.ag.tick(); m.reloj.t += 5 * 60000; }
  assert.equal(m.lanzados.length, 3);
  const n = montar({ info: { enVivo: true, id: 'v8' } });
  const g = await n.ag.grabarAhora({ url: 'https://www.youtube.com/watch?v=v8', nombre: 'Y' });
  n.ag.detener(g.id); assert.ok(fs.existsSync(g.parar));
  await assert.rejects(n.ag.grabarAhora({ url: 'https://www.youtube.com/watch?v=v8' }), /ya se está grabando/);
  n.ag.cancelar(g.id); assert.equal(g.estado, 'cancelada'); assert.equal(n.vivos.size, 0);
});

test('avisos de Telegram: tarjetas con botones, «Hacer noticia» una sola vez', async () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'avisos-')), dir = path.join(DM, 'en-vivos', 'ev1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'citas.json'), JSON.stringify({ citas: [{ id: 'cita-01', texto: 'uno', duracion: 8, puntaje: 3 }, { id: 'cita-02', texto: 'dos', duracion: 12, puntaje: 9 }] }));
  const st = {}, enviados = [], llamadas = [];
  const av = crearAvisos({ DM, estado: () => st, guardar: () => {}, enviar: async (m, c) => { enviados.push({ m, c }); return { message_id: enviados.length }; }, accion: async (u, b) => { llamadas.push(b); return { id: 7, canales: ['A', 'B'] }; } });
  await av.avisar({ carpeta: 'ev1', nombre: 'Dalia', pais: 'mexico', estado: 'listo' });
  assert.equal(enviados.length, 3); assert.match(enviados[1].c.text, /cita-02/, 'la mejor primero');
  const datos = enviados[1].c.reply_markup.inline_keyboard[0][0].callback_data, [op, k, n] = datos.split(':');
  const respuestas = [], q = { message: { message_id: 2 } }, resp = t => respuestas.push(t);
  assert.ok(await av.alBoton(op, [op, k, n], q, resp)); assert.deepEqual(llamadas, [{ envivo: 'ev1', cita: 'cita-02', canal: 'Chismex Picante', gemelo: false }]);
  assert.match(enviados[1].c.text, /Va a Chismex Picante \(monetiza\)/); assert.match(enviados[2].c.text, /Va a Supe Lupe/, 'la menos impactante al gemelo');
  const w = enviados[2].c.reply_markup.inline_keyboard.flat().find(b => b.callback_data.startsWith('w:')).callback_data.split(':'); assert.ok(await av.alBoton('w', w, { message: { message_id: 3 } }, resp)); assert.match(enviados.at(-1).c.text, /Va a Chismex Picante/); assert.equal(enviados.at(-1).m, 'editMessageText');
  await av.alBoton(op, [op, k, n], q, resp); assert.equal(llamadas.length, 1); assert.equal(respuestas.at(-1), 'Ya la pediste');
  assert.equal(await av.alBoton('a', ['a', '1', '1'], q, resp), false);
  assert.ok(tarjeta({ id: 'cita-03', texto: 'x'.repeat(2000), duracion: 3 }, 'k').texto.length < 900);
});

test('directo de días (reality 24/7): se graba desde ahora; uno reciente, desde el inicio', async () => {
  const t0 = Date.parse('2026-12-06T15:00:00Z');
  for (const [horas, desdeInicio] of [[700, false], [2, true]]) {
    const m = montar({ info: { enVivo: true, id: 'r' + horas, titulo: 'Reality', inicio: t0 - horas * 3600e3 } });
    m.ag.agregarCanal({ url: 'https://www.youtube.com/@r', nombre: 'R' }); await m.ag.tick();
    assert.equal(m.lanzados[0].args.includes('--desde-inicio'), desdeInicio); assert.ok(m.lanzados[0].args.includes('--hasta-minutos'));
  }
});
