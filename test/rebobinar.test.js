const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const R = require('../envivo/rebobinar'), { crearAgenda } = require('../envivo/agenda');
const ahora = Date.parse('2026-12-07T20:00:00Z');

test('instante: hora de México o Ecuador, y solo lo que YouTube guarda', () => {
  assert.equal(R.instante('2026-12-05T03:40', 'mexico', 16, { ahora }).t, Date.parse('2026-12-05T09:40:00Z'));
  assert.equal(R.instante('2026-12-05T03:40', 'ecuador', 16, { ahora }).t, Date.parse('2026-12-05T08:40:00Z'));
  assert.throws(() => R.instante('2026-12-01T03:40', 'mexico', 16, { ahora }), /ya no está/);
  assert.throws(() => R.instante('2026-12-07T13:55', 'mexico', 16, { ahora }), /todavía/);
  assert.throws(() => R.instante('', 'mexico', 16, { ahora }), /elige/);
  assert.throws(() => R.instante('2026-12-05T03:40', 'mexico', 300, { ahora }), /duración/);
});

test('buscarTema: encuentra el minuto y no acepta frases que no se dijeron; sin modelo igual ordena', async () => {
  const palabras = []; for (let m = 0; m < 20; m++) (m === 12 ? 'me robaste la maleta y eso no se hace amiga jamas' : 'hoy cocinamos arroz con pollo y luego vemos la tele').split(' ').forEach((w, i) => palabras.push({ w, s: m * 60 + i, e: m * 60 + i + 0.5 }));
  const llm = async (s, u) => (/TRAMO/.test(u) ? { puntaje: /maleta/.test(u) ? 9 : 1, frase: 'frase inventada' } : { palabras: ['maleta'], frases: [] });
  const r = await R.buscarTema(palabras, 'pelea por una maleta', { llm, embeber: async () => { throw new Error('apagado'); } });
  assert.equal(r.length, 1); assert.ok(r[0].t0 <= 720 && r[0].t1 >= 720); assert.ok(!/inventada/.test(r[0].frase));
});

test('agenda: un momento pasado va aparte, no frena ni repite la grabación del directo', async () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'reb-')), vivos = new Set(), lanz = []; let pid = 1;
  const ag = crearAgenda({ DM, ahora: () => ahora, infoDe: async () => ({ enVivo: true, id: 'vid1', titulo: 'Casa' }), lanzar: a => { lanz.push(a); vivos.add(++pid); return pid; }, vivo: p => vivos.has(p), detener: () => {} });
  const b = { url: 'https://www.youtube.com/@casa', nombre: 'La Casa', pais: 'mexico', hora: '2026-12-05T03:40', minutos: 16 };
  const g = await ag.momento({ ...b, tema: 'pelea', minutos: 500 });
  assert.equal(g.tipo, 'busqueda'); assert.equal(lanz[0][lanz[0].indexOf('--buscar') + 1], 'pelea'); assert.equal(lanz[0][lanz[0].indexOf('--momento') + 1], '2026-12-05T03:40:00-06:00');
  await assert.rejects(ag.momento(b), /otro momento/);
  assert.ok(await ag.grabarAhora(b)); // el mismo directo se puede grabar a la vez
  const d = path.join(DM, 'en-vivos', g.carpeta); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'momentos.json'), JSON.stringify({ momentos: [{ t0: 1 }] }));
  vivos.delete(g.pid); await ag.tick(); assert.equal(g.estado, 'listo'); assert.equal(g.momentos.length, 1);
  const h = await ag.momento(b); vivos.delete(h.pid); await ag.tick(); assert.equal(h.estado, 'falló'); assert.ok(ag.estado().vistos.vid1, 'el fallo no hace regrabar el directo');
});
