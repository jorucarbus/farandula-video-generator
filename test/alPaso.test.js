const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const AP = require('../envivo/alPaso'), { crearAvisos } = require('../gestor/enVivoTelegram');

test('sumarTrozo: corre los tiempos, no repite palabras y no toma la última si puede estar cortada', () => {
  const a = AP.sumarTrozo([], [{ w: 'hola', s: 0.5, e: 0.9 }, { w: 'que', s: 1, e: 1.3 }, { w: 'tal', s: 179.5, e: 179.9 }], 100, 180);
  assert.deepEqual(a.palabras.map(p => [p.w, p.s]), [['hola', 100.5], ['que', 101]]); assert.equal(a.hasta, 101.3);
  const b = AP.sumarTrozo(a.palabras, [{ w: 'tal', s: 0.1, e: 0.4 }], a.hasta, 60); assert.deepEqual(b.palabras.map(p => p.w), ['hola', 'que', 'tal']);
});
test('elegir: solo fuertes, ya terminadas y sin pisar las avisadas', () => {
  const c = [{ t0: 10, t1: 20, puntaje: 9 }, { t0: 30, t1: 40, puntaje: 6 }, { t0: 15, t1: 25, puntaje: 9 }, { t0: 290, t1: 295, puntaje: 10 }];
  assert.deepEqual(AP.elegir(c, [], 300).map(x => x.t0), [10]);
  assert.deepEqual(AP.elegir(c, [{ t0: 12, t1: 18 }], 300).map(x => x.t0), []);
});
test('unirFinal: las avisadas conservan id; las nuevas no se pisan y siguen la numeración', () => {
  const u = AP.unirFinal([{ id: 'cita-01', t0: 10, t1: 20 }, { id: 'cita-02', t0: 50, t1: 60 }], [{ id: 'cita-01', t0: 12, t1: 18 }, { id: 'cita-02', t0: 100, t1: 110 }]);
  assert.deepEqual(u.map(c => [c.id, c.t0, Boolean(c.avisada)]), [['cita-01', 10, true], ['cita-02', 50, true], ['cita-03', 100, false]]);
});

test('directo: avisa al paso una cita fuerte, no la repite, y al final no vuelve a mandar su tarjeta', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, async () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'alpaso-')), dir = path.join(DM, 'en-vivos', 'vivo'); fs.mkdirSync(dir, { recursive: true });
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=120', '-f', 'lavfi', '-i', 'color=s=32x32:d=120', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', '-f', 'mpegts', path.join(dir, 'video.mp4.part')]);
  const palabras = Array.from({ length: 200 }, (_, i) => ({ w: i === 50 ? 'escándalo.' : 'palabra', s: i * 0.5, e: i * 0.5 + 0.4 }));
  const avisos = [];
  const v = AP.crearAlPaso({ carpeta: dir, fuente: { nombre: 'Canal', pais: 'ecuador' }, archivo: () => path.join(dir, 'video.mp4.part'), cada: 999,
    transcribir: async () => ({ palabras }), buscar: async t => ({ citas: [{ texto: 'escándalo total', t0: 20, t1: 26, puntaje: 9 }, { texto: 'flojo', t0: 40, t1: 44, puntaje: 5 }] }), avisar: async ids => avisos.push(ids) });
  await v.paso(); await v.paso();
  assert.deepEqual(avisos, [['cita-01']], 'una sola vez');
  const tr = JSON.parse(fs.readFileSync(path.join(dir, 'transcripcion.json'), 'utf8')), cs = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8'));
  assert.ok(tr.parcial && tr.hasta > 90); assert.ok(cs.alPaso); assert.equal(cs.citas[0].id, 'cita-01');
  // tarjeta al paso por el gestor (con audio cortado del archivo que se está grabando)
  const st = {}, env = [];
  const av = crearAvisos({ DM, estado: () => st, guardar: () => {}, enviar: async (m, c) => { env.push({ m, c }); return { message_id: env.length }; }, accion: async () => ({}) });
  await av.avisarAlPaso('vivo', ['cita-01']);
  assert.match(env[0].c.text, /En vivo de Canal/); assert.equal(env[1].m, 'sendVoice'); assert.match(env[1].c.caption, /Va a Embajadores del Chisme/);
  // final: la avisada no se vuelve a mandar
  fs.writeFileSync(path.join(dir, 'citas.json'), JSON.stringify({ fuente: { nombre: 'Canal' }, citas: AP.unirFinal(cs.citas, [{ texto: 'otra', t0: 60, t1: 66, puntaje: 7, id: 'cita-01' }]) }));
  env.length = 0; await av.avisar({ carpeta: 'vivo', nombre: 'Canal', pais: 'ecuador', estado: 'listo' });
  assert.match(env[0].c.text, /1 ya te las mandé durante el directo/); assert.equal(env.length, 2); assert.match(env[1].c.caption || env[1].c.text, /cita-02/);
});
