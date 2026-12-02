const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Carpeta temporal ANTES de requerir el gestor (no toca trabajos.json ni noticias reales).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gestor-corregir-'));
process.env.RESPALDO_DRIVE = '0'; process.env.DATA_MOTOR_DIR = path.join(tmp, 'dm'); process.env.SELECTOR_DIR = path.join(tmp, 'sel'); process.env.SIN_SELECTOR = '1';
const S = require('../gestor/servidor');
const fichas = require('../canales').cargar(), canal = (Array.isArray(fichas) ? fichas : Object.values(fichas))[0].nombre;
let srv, base;
test.before(() => new Promise(r => { srv = S.app.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${srv.address().port}`; r(); }); }));
test.after(() => { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const post = async (url, cuerpo) => { const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }); return { status: r.status, j: await r.json() }; };
const get = async url => (await fetch(base + url)).json();
const poner = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); };

test('Corregir un gemelo: abre su guion, parte de sus carpetas y reparto, y al descartar queda como estaba', async () => {
  const n = 'gestor-2026-12-01-abc-gemelo', d = path.join(tmp, 'dm', 'noticias', n);
  poner(path.join(tmp, 'dm', 'renders', n + '.mp4'), 'x');
  const guion = { canal, titulo: 'Titulo gemelo', script: 'Texto original del gemelo con suficientes palabras para la prueba de corregir.', beats: [{ frase: 'uno' }, { frase: 'dos' }] };
  poner(path.join(d, 'guion.json'), guion); poner(path.join(d, 'lectura.json'), { hechos: [] }); poner(path.join(d, 'palabras.json'), []);
  poner(path.join(d, 'carpetas.json'), { protagonista: { carpeta: 'Carpeta_A', nombres: ['Ana'] }, otras: [{ carpeta: 'Carpeta_B', nombres: ['Beto'] }] });
  poner(path.join(d, 'distribucion.json'), { frases: { 0: 'Carpeta_A', 1: 'Carpeta_B' } });
  poner(path.join(d, 'render.json'), { carpeta: 'Carpeta_A' });

  const r = await post('/api/corregir', { nombre: n + '.mp4' }); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
  const t = S.trabajos.find(x => x.id === r.j.id);
  assert.deepStrictEqual([t.estado, t.pausa, t.nombres], ['por aprobar', 'guion', [n]]);
  assert.ok(fs.existsSync(path.join(d, 'corregir-respaldo', 'guion.json')));
  const gp = await get('/api/guion-pendiente?id=' + t.id); assert.strictEqual(gp.guiones.length, 1); assert.strictEqual(gp.guiones[0].script, guion.script);
  assert.strictEqual((await post('/api/rehacer-guion', { id: t.id })).status, 400); // al corregir no se reescribe con Gemini
  assert.strictEqual((await post('/api/corregir', { nombre: n })).status, 400); // una corrección abierta a la vez

  // sin tocar el texto: pasa a carpetas, con las que usó el video
  await post('/api/aprobar-guion', { id: t.id, guiones: { [n]: guion.script } }); assert.strictEqual(t.pausa, 'carpetas');
  assert.ok(fs.existsSync(path.join(d, 'palabras.json'))); // la voz se conserva
  // carpetas/distribución (sin Drive): la propuesta usa lo guardado
  t.estado = 'por aprobar'; t.pausa = 'distribucion'; t.fase = 3;
  const dist = await get('/api/distribucion-pendiente?id=' + t.id);
  assert.deepStrictEqual(dist.videos[0].frases.map(f => f.carpeta), ['Carpeta_A', 'Carpeta_B']); assert.strictEqual(dist.videos[0].origen, 'la que usó el video');

  // simular un cambio y descartar: vuelve todo a como estaba
  fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ ...guion, script: 'cambiado' })); fs.unlinkSync(path.join(d, 'palabras.json'));
  assert.strictEqual((await post('/api/descartar-video', { id: t.id })).status, 200);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d, 'guion.json'), 'utf8')).script, guion.script);
  assert.ok(fs.existsSync(path.join(d, 'palabras.json')));
  assert.ok(!fs.existsSync(path.join(d, 'descartado.json')) && !fs.existsSync(path.join(d, 'corregir-respaldo')));
});

test('Pasar a otro canal: cambia el canal del guion, rehace con el nuevo y al descartar vuelve al de antes', async () => {
  const lista = Array.isArray(fichas) ? fichas : Object.values(fichas), [a, b] = [lista[0].nombre, lista[1].nombre];
  const n = 'gestor-2026-12-01-mover', d = path.join(tmp, 'dm', 'noticias', n);
  poner(path.join(tmp, 'dm', 'renders', n + '.mp4'), 'x'); poner(path.join(tmp, 'dm', 'renders', n + '.drive.json'), { driveId: 'viejo', carpetaId: 'c1', carpeta: a });
  poner(path.join(d, 'guion.json'), { canal: a, titulo: 'T', script: 'texto', beats: [] }); poner(path.join(d, 'lectura.json'), {}); poner(path.join(d, 'palabras.json'), []);
  const r = await post('/api/corregir', { nombre: n, canal: b }); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
  const t = S.trabajos.find(x => x.id === r.j.id);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d, 'guion.json'), 'utf8')).canal, b);
  const pasos = t.fases[3].pasos.map(p => p.args.join(' '));
  assert.ok(pasos.some(p => p.includes('noticia-a-video.js') && p.includes(b))); assert.ok(pasos.some(p => p.includes('mover-drive-anterior.js')));
  assert.ok(fs.existsSync(path.join(d, 'corregir-respaldo', 'drive-anterior.json')));
  await post('/api/descartar-video', { id: t.id });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d, 'guion.json'), 'utf8')).canal, a);
  assert.strictEqual((await post('/api/corregir', { nombre: n, canal: 'No Existe' })).status, 400);
});

test('mover-drive-anterior: solo manda a la papelera si la copia nueva quedó en otra carpeta', async () => {
  const M = require('../scripts/mover-drive-anterior'), n = 'gestor-2026-12-01-papelera', d = path.join(tmp, 'dm', 'noticias', n), enviados = [];
  const papelera = async id => { enviados.push(id); };
  poner(path.join(d, 'corregir-respaldo', 'drive-anterior.json'), { driveId: 'v1', portadaId: 'p1', carpetaId: 'c1', carpeta: 'Chismex' });
  poner(path.join(tmp, 'dm', 'renders', n + '.drive.json'), { driveId: 'v1', carpetaId: 'c1' }); // la subida nueva falló: sigue la vieja
  assert.strictEqual((await M.mover(n, { papelera })).movidos, 0);
  poner(path.join(tmp, 'dm', 'renders', n + '.drive.json'), { driveId: 'v2', carpetaId: 'c2' });
  assert.strictEqual((await M.mover(n, { papelera })).movidos, 2); assert.deepStrictEqual(enviados, ['v1', 'p1']);
});
