const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const P = require('../envivo/podcast'), NC = require('../envivo/noticiaCita'), C = require('../envivo/citas');
const { crearAgenda } = require('../envivo/agenda'), { crearAvisos } = require('../gestor/enVivoTelegram');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-'));
const ID = n => ('ep' + n).padEnd(11, '0');

function montar({ info = {}, lista = [] } = {}) {
  const DM = tmp(), reloj = { t: Date.parse('2026-12-07T15:00:00Z') }, vivos = new Set(), lanzados = [], avisos = [], m = { lista, info }; let pid = 100;
  const ag = crearAgenda({ DM, ahora: () => reloj.t, listar: async () => m.lista,
    infoDe: async u => { const id = P.idDeVideo(u) || 'directo', x = { id, titulo: 'T ' + id, canal: 'Canal', enVivo: false, estado: 'not_live', duracion: 4000, publicado: '2026-12-07', ...(m.info[id] || {}) }; if (x.error) throw new Error(x.error); return x; },
    lanzar: a => { lanzados.push(a); vivos.add(++pid); return pid; }, vivo: p => vivos.has(p), detener: p => vivos.delete(p), alTerminar: async g => avisos.push(g) });
  const terminar = async (citas = true) => { const g = ag.estado().grabaciones.filter(x => x.estado === 'grabando' && x.tipo === 'podcast')[0]; if (citas) { const d = path.join(DM, 'en-vivos', g.carpeta); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'citas.json'), '{}'); } vivos.delete(g.pid); await ag.tick(); };
  return Object.assign(m, { DM, ag, reloj, vivos, lanzados, avisos, terminar });
}

test('links: video, canal y líneas con invitado', () => {
  for (const u of ['https://www.youtube.com/watch?v=-v5tk2v6ooU', 'https://youtu.be/-v5tk2v6ooU?si=x', 'https://m.youtube.com/watch?list=a&v=-v5tk2v6ooU&t=3', 'https://www.youtube.com/live/-v5tk2v6ooU']) assert.equal(P.idDeVideo(u), '-v5tk2v6ooU');
  assert.equal(P.idDeVideo('https://otro.com/watch?v=-v5tk2v6ooU'), null);
  assert.equal(P.urlCanal('https://youtube.com/@suerte/videos?x=1'), 'https://www.youtube.com/@suerte'); assert.equal(P.urlCanal('https://www.youtube.com/watch?v=-v5tk2v6ooU'), null); assert.equal(P.urlCanal('https://www.youtube.com/playlist?list=x'), null);
  assert.deepEqual(P.leerLineas('https://youtu.be/-v5tk2v6ooU | Gina López\n\n'), [{ id: '-v5tk2v6ooU', invitado: 'Gina López' }]);
  assert.throws(() => P.leerLineas('hola'), /no es un link/);
});

test('cola: de a uno, sin ocupar los cupos de los directos', async () => {
  const m = montar({ info: { directo: { id: 'directo', enVivo: true, estado: 'is_live' } } });
  assert.deepEqual(m.ag.analizarPodcasts({ episodios: [{ id: ID(1), invitado: 'Gina' }, { id: ID(2) }, { id: ID(1) }], nombre: 'QSDT', pais: 'mexico' }), { encolados: 2, omitidos: [`${ID(1)}: ya está en la cola`] });
  await m.ag.tick(); assert.equal(m.lanzados.length, 1); const a = m.lanzados[0];
  assert.ok(a.includes('--podcast')); assert.equal(a[a.indexOf('--invitado') + 1], 'Gina'); assert.ok(!a.includes('--parar-si'));
  await m.ag.grabarAhora({ url: 'https://www.youtube.com/@x' }); assert.equal(m.lanzados.length, 2, 'el directo entra igual');
  await m.terminar(); assert.equal(m.lanzados.length, 3); assert.equal(m.avisos.length, 1);
  assert.match(m.ag.analizarPodcasts({ episodios: [{ id: ID(1) }] }).omitidos[0], /ya está analizado/);
});

test('cola: un estreno espera sin frenar a los demás; una falla se reintenta 3 veces en la misma carpeta y avisa una vez', async () => {
  const m = montar({ info: { [ID(1)]: { estado: 'is_upcoming' } } });
  m.ag.analizarPodcasts({ episodios: [{ id: ID(1) }, { id: ID(2) }], nombre: 'X' });
  await m.ag.tick(); assert.equal(m.lanzados.length, 1); assert.match(m.lanzados[0][0], new RegExp(ID(2))); assert.match(m.ag.estado().cola[0].estado, /esperando/);
  m.ag.quitarDeCola(m.ag.estado().cola[0].id);
  for (let i = 0; i < 3; i++) { await m.terminar(false); m.reloj.t += 11 * 60000; await m.ag.tick(); }
  assert.equal(m.lanzados.length, 3); assert.equal(new Set(m.lanzados.map(a => a[a.indexOf('--carpeta') + 1])).size, 1); assert.equal(m.avisos.length, 1); assert.equal(m.ag.estado().cola.length, 0);
});

test('canal podcast: solo episodios nuevos, largos, ya publicados; no deja la PC despierta', async () => {
  const ep = (n, x = {}) => ({ id: ID(n), titulo: 'E' + n, duracion: 4000, estado: null, ...x });
  const m = montar({ lista: [ep(3, { estado: 'is_upcoming', duracion: null }), ep(2), ep(1)] });
  const c = await m.ag.agregarCanalPodcast({ url: 'https://www.youtube.com/@pod/videos', nombre: 'Pod' });
  assert.equal(c.minDuracion, 20); assert.ok(!m.ag.necesitaDespierta());
  await assert.rejects(m.ag.agregarCanalPodcast({ url: 'https://www.youtube.com/@pod' }), /ya está/);
  m.ag.agregarCanal({ url: 'https://www.youtube.com/@otro' }); m.ag.quitarCanal(m.ag.estado().canales[1].id);
  m.reloj.t += 61 * 60000; await m.ag.tick(); assert.equal(m.lanzados.length, 0); assert.match(c.ultimoEstado, /por terminar/);
  m.lista = [ep(5, { duracion: 600 }), ep(4), ep(3), ep(2), ep(1), ep(9)]; m.info = { [ID(9)]: { publicado: '2024-01-01' } }; // 9: viejo que reaparece en la lista
  m.reloj.t += 61 * 60000; await m.ag.tick();
  assert.equal(m.lanzados.length, 1); assert.match(m.lanzados[0][0], new RegExp(ID(3)), 'el más antiguo primero'); assert.deepEqual(m.ag.estado().cola.map(x => x.videoId), [ID(4)]);
});

test('ubicar y bajarTramos: el inicio se mide; si el audio no calza el tramo no vale', async () => {
  let s = 7; const ruido = Float64Array.from({ length: 4000 }, () => (s = (s * 16807) % 2147483647) / 1e9 - 1);
  const r = P.ubicar(ruido.subarray(1234, 2234), ruido); assert.equal(r.pos, 1234); assert.ok(r.parecido > 0.99);
  const dir = tmp(), citas = [{ id: 'cita-01', t0: 100, t1: 110 }, { id: 'cita-02', t0: 5, t1: 9 }], pedidos = [];
  const malas = await P.bajarTramos('u', dir, citas, 'a.wav', { bajar: async (u, base, a, b) => { pedidos.push([a, b]); fs.writeFileSync(base + '.mkv', 'x'); }, medir: async (f, w, c, a) => (c.id === 'cita-01' ? { desde: a - 2.5, parecido: 0.98 } : { desde: 3, parecido: 0.2 }) });
  assert.deepEqual(pedidos, [[75, 130], [0, 29], [0, 29]]); assert.deepEqual(malas.map(x => x.id), ['cita-02']);
  assert.equal(P.videoDeCita(dir, 'cita-01').base, 72.5); assert.equal(P.videoDeCita(dir, 'cita-02'), null); assert.equal(P.videosDe(dir).length, 1);
  fs.writeFileSync(path.join(dir, 'video.mkv'), 'x'); assert.equal(P.videoDeCita(dir, 'cita-01').base, 0);
});

test('bajarTramos: hasta 3 tramos a la vez; las malas salen en el orden de las citas', async () => {
  const dir = tmp(), citas = [1, 2, 3, 4, 5].map(i => ({ id: 'cita-0' + i, t0: i * 100, t1: i * 100 + 5 }));
  let ahora = 0, max = 0;
  const malas = await P.bajarTramos('u', dir, citas, 'a.wav', { bajar: async (u, base) => { ahora++; max = Math.max(max, ahora); await new Promise(z => setTimeout(z, 15)); ahora--; fs.writeFileSync(base + '.mkv', 'x'); },
    medir: async (f, w, c, a) => (['cita-02', 'cita-05'].includes(c.id) ? { desde: 1, parecido: 0.1 } : { desde: a, parecido: 0.99 }) });
  assert.equal(max, 3); assert.deepEqual(malas.map(x => x.id), ['cita-02', 'cita-05']);
  assert.deepEqual(Object.keys(P.leerTramos(dir)).sort(), ['cita-01', 'cita-03', 'cita-04']);
});

test('quién habla: solo nombres que estén en los datos del episodio; la duda queda por confirmar', () => {
  const d = { titulo: 'La farándula | Gina López', descripcion: 'Con Ana Ruiz' };
  assert.deepEqual(C.confirmarHabla({ rol: 'invitado', quien: 'Gina Lopez' }, d), { rol: 'invitado', nombre: 'Gina Lopez', seguro: true });
  assert.equal(C.confirmarHabla({ rol: 'invitado', quien: 'Pedro' }, d).seguro, false); assert.equal(C.confirmarHabla({ rol: 'no_claro', quien: 'Gina López' }, d).seguro, false);
  assert.equal(C.confirmarHabla({ rol: 'invitado', quien: '' }, { invitado: 'Gina' }).nombre, 'Gina'); assert.equal(C.confirmarHabla({ rol: 'invitado', quien: '' }, { invitado: 'Gina y Ana' }).seguro, false);
  assert.deepEqual(C.confirmarHabla({ rol: 'invitado', quien: 'Gina López' }, d, 'dicen que Gina está con él por interés'), { rol: 'no_claro', nombre: '', seguro: false });
  assert.match(C.PROMPT_PODCAST, /"no_claro"/); assert.match(C.PROMPT_PODCAST, /"quien": "...", "tiempo": "atemporal", "momento"/); assert.match(C.PROMPT_PODCAST, /episodio de podcast/); assert.match(C.PROMPT_PODCAST, /8\. Máximo \{MAX\}/);
});

test('textos: cita atemporal sin fecha; coyuntural vieja se ubica; coyuntural reciente no', () => {
  const f = { tipo: 'podcast', nombre: 'Quiero saber de ti', titulo: 'Gina', publicado: '2026-11-01' }, t = NC.textoFuente({ fuente: f, palabras: [{ w: 'hola', s: 1, e: 2 }] }, { t0: 1, t1: 2 }, { persona: 'Gina López' });
  const ahora = Date.parse('2027-03-01'), pal = { fuente: f, palabras: [] }, ate = { texto: 'x', t0: 1, t1: 2, tiempo: 'atemporal' }, coy = { ...ate, tiempo: 'coyuntural' };
  for (const x of [NC.textoFuente(pal, ate, { ahora }), NC.instruccionCita(ate, 'Gina', f, ahora), NC.textoFuente(pal, coy, { ahora: Date.parse('2026-11-05') }), t]) { assert.doesNotMatch(x, /noviembre|2026/); assert.match(x, /No menciones cuándo/); assert.match(x, /No inventes actualidad/); }
  for (const x of [NC.textoFuente(pal, coy, { ahora }), NC.instruccionCita(coy, 'Gina', f, ahora)]) { assert.match(x, /noviembre de 2026/); assert.match(x, /OBLIGATORIO ubicarla UNA vez/); assert.match(x, /No inventes actualidad/); assert.doesNotMatch(x, /No menciones cuándo/); }
  assert.match(t, /« » lo dijo Gina López/); assert.match(t, /«hola»/);
  const i = NC.instruccionCita({ texto: 'x' }, 'Gina', f); assert.match(i, /en el podcast Quiero saber de ti/); assert.doesNotMatch(i, /su en vivo/);
  assert.equal(NC.rotuloDe(f, 'Gina'), 'PODCAST · Quiero saber de ti'); assert.equal(NC.rotuloDe({ nombre: 'Dalia' }, ''), 'EN VIVO · Dalia');
});

test('coyuntural vieja: si el guion no la ubica se agrega; si ya lo hace o es atemporal no se toca', () => {
  const f = { tipo: 'podcast', nombre: 'Quiero saber de ti', publicado: '2026-11-01' }, ahora = Date.parse('2027-03-01'), c = { tiempo: 'coyuntural', momento: 'cuando esperaba a su bebé' };
  assert.equal(NC.momentoDe({ tiempo: 'atemporal' }, f, ahora), ''); assert.equal(NC.momentoDe(c, f, Date.parse('2026-11-05')), ''); assert.equal(NC.momentoDe({ tiempo: 'coyuntural' }, f, ahora), 'en noviembre de 2026');
  const x = { momento: NC.momentoDe(c, f, ahora), podcast: f.nombre }, A = s => NC.asegurarMomento(s, x).script;
  assert.equal(A('Gina habló en el podcast Quiero saber de ti para frenar todo. Fin.'), 'Gina habló en el podcast Quiero saber de ti, cuando esperaba a su bebé, para frenar todo. Fin.');
  assert.equal(A('Lo dijo en Quiero Saber de Ti: Y siguió.'), 'Lo dijo en Quiero Saber de Ti, cuando esperaba a su bebé: Y siguió.');
  assert.equal(A('Gina explotó. Lo dijo así: Y siguió.'), 'Gina explotó. Fue cuando esperaba a su bebé. Lo dijo así: Y siguió.');
  for (const s of ['Cuando recién empezaba, Gina habló.', 'En ese entonces Gina habló.', 'Era noviembre de 2026.']) assert.equal(A(s), s);
  assert.equal(NC.asegurarMomento('Hola.', { momento: '', podcast: 'x' }).script, 'Hola.');
  assert.equal(C.limpiarMomento('Cuando recién se separaba de Juan.', ' dejo a juan '), 'cuando recién se separaba de Juan'); assert.equal(C.limpiarMomento('cuando salía con Pedro', ' juan '), ''); assert.equal(C.limpiarMomento('en 2020', ''), '');
});

test('extraerCitas guarda el tipo de cita del podcast; sin dato es atemporal', async () => {
  const palabras = 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte'.split(' ').map((w, i) => ({ w, s: i, e: i + 0.5 }));
  const r = await C.extraerCitas({ palabras }, { podcast: {}, llamar: async () => [{ cita: 'uno dos tres cuatro cinco', aprox: '0:00', tiempo: 'coyuntural', puntaje: 9 }, { cita: 'once doce trece catorce quince', aprox: '0:10', puntaje: 8 }] });
  assert.deepEqual(r.citas.map(c => c.tiempo), ['coyuntural', 'atemporal']);
});

test('Telegram: el botón confirma quién habla; «otra persona» se responde con el nombre', async () => {
  const DM = tmp(), dir = path.join(DM, 'en-vivos', 'p1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'citas.json'), JSON.stringify({ fuente: { tipo: 'podcast', publicado: '2026-11-01' }, citas: [{ id: 'cita-01', texto: 'uno', tiempo: 'coyuntural', duracion: 8, puntaje: 9, habla: { rol: 'invitado', nombre: 'Gina', seguro: true } }, { id: 'cita-02', texto: 'dos', duracion: 8, puntaje: 5, habla: { rol: 'no_claro', nombre: '', seguro: false } }] }));
  const st = {}, env = [], pedidos = [], resp = async () => {};
  const av = crearAvisos({ DM, estado: () => st, guardar: () => {}, enviar: async (m, c) => { env.push({ m, c }); return { message_id: env.length }; }, accion: async (u, b) => { pedidos.push(b); return { id: 1, canales: ['A'] }; } });
  await av.avisar({ tipo: 'podcast', carpeta: 'p1', nombre: 'Pod', pais: 'ecuador', estado: 'listo' });
  assert.match(env[0].c.text, /podcast Pod.*publicado el 1 de noviembre/); const b1 = env[1].c.reply_markup.inline_keyboard, b2 = env[2].c.reply_markup.inline_keyboard;
  assert.equal(b1[0][0].text, '🎬 Lo dijo Gina'); assert.match(env[2].c.text, /No está claro quién habla/); assert.equal(b2.length, 5); assert.match(b2[1][0].text, /Mejor a Embajadores/); assert.equal(b2[2][0].callback_data.split(":")[3], "i-"); assert.match(env[1].c.text, /Coyuntural/); assert.match(env[2].c.text, /Atemporal.*Episodio del 1 de noviembre de 2026/);
  const tocar = (b, id) => { const p = b.callback_data.split(':'); return av.alBoton(p[0], p, { message: { message_id: id } }, resp); };
  await tocar(b1[0][0], 2); assert.deepEqual(pedidos[0], { envivo: 'p1', cita: 'cita-01', persona: 'Gina', canal: 'Embajadores del Chisme', gemelo: false });
  await tocar(b2[0][0], 3); assert.equal(pedidos.length, 1); const preg = env.length; assert.ok(env[preg - 1].c.reply_markup.force_reply);
  assert.equal(await av.alMensaje({ message_id: 50, text: 'x' }), false);
  assert.ok(await av.alMensaje({ message_id: 51, text: ' Ana  Ruiz ', reply_to_message: { message_id: preg } })); assert.deepEqual(pedidos[1], { envivo: 'p1', cita: 'cita-02', persona: 'Ana Ruiz', canal: 'La Naple', gemelo: false });
  await av.alMensaje({ message_id: 52, text: 'Otra', reply_to_message: { message_id: preg } }); assert.equal(pedidos.length, 2);
});

test('archivador: podcast sin grabación completa manda el tramo usado y los demás como adjuntos', () => {
  const DM = tmp(), d = path.join(DM, 'en-vivos', 'p1'), w = (f, x) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), x); };
  w('tramos/cita-01.mkv', 'a'); w('tramos/cita-02.mkv', 'bb'); w('tramos.json', JSON.stringify({ 'cita-01': { archivo: 'cita-01.mkv', desde: 1 }, 'cita-02': { archivo: 'cita-02.mkv', desde: 2 } })); w('usado.json', '{"cita":"cita-02"}'); w('transcripcion.json', JSON.stringify({ fuente: { tipo: 'podcast', nombre: 'Pod', pais: 'mexico' } }));
  const [x] = require('../archivo/archivador').candidatosEnVivos(DM);
  assert.equal(path.basename(x.ruta), 'cita-02.mkv'); assert.equal(x.carpeta, 'chismexpicante'); assert.match(x.titulo, /^Podcast Pod/); assert.ok(x.adjuntos.some(a => a.endsWith('cita-01.mkv'))); assert.equal(x.borrables.length, 2); assert.equal(x.tam, 3);
});
