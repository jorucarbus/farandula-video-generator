const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const A = require('../archivo/archivador');

function armar() {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'archivo-'));
  const R = path.join(DM, 'renders'); fs.mkdirSync(R);
  const w = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof x === 'string' ? x : JSON.stringify(x)); };
  w(path.join(R, 'a.mp4'), 'video-a'); w(path.join(R, 'a.portada.jpg'), 'jpg'); w(path.join(R, 'a.drive.json'), { driveId: 'D1', portadaId: 'P1', carpeta: 'La Naple' });
  w(path.join(DM, 'noticias', 'a', 'guion.json'), { canal: 'La Naple', titulo: 'Mara Topic varada' });
  w(path.join(R, 'b.mp4'), 'video-b'); // publicado pero sin canal: no se toca
  w(path.join(R, 'c.mp4'), 'video-c'); // no publicado
  w(path.join(R, 'estado-publicacion.json'), { 'a.mp4': { publicado: true }, 'b.mp4': { publicado: true }, 'c.mp4': { publicado: false } });
  const V = path.join(DM, 'en-vivos', '2026-12-01-leidy-x');
  w(path.join(V, 'video.mkv'), 'grab'); w(path.join(V, 'audio.wav'), 'wav'); w(path.join(V, 'citas.json'), { citas: [] });
  w(path.join(V, 'transcripcion.json'), { fuente: { pais: 'mexico', nombre: 'Leidy' } });
  w(path.join(DM, 'en-vivos', 'sin-usar', 'video.mkv'), 'x');
  fs.writeFileSync(path.join(V, 'usado.json'), '{}');
  return DM;
}

test('candidatos: solo publicados y en vivos usados; carpeta según ficha y país', () => {
  const DM = armar(), c = A.candidatos(DM);
  assert.deepEqual(c.map(x => x.clave).sort(), ['envivo:2026-12-01-leidy-x', 'render:a.mp4', 'render:b.mp4']);
  const a = c.find(x => x.clave === 'render:a.mp4');
  assert.equal(a.carpeta, 'lanaple'); assert.deepEqual(a.papelera, ['D1', 'P1']);
  assert.equal(a.borrables.length, 3); assert.equal(a.adjuntos.length, 2);
  assert.equal(c.find(x => x.clave === 'render:b.mp4').motivoNo, 'sin canal en su ficha');
  const v = c.find(x => x.tipo === 'envivo');
  assert.equal(v.carpeta, 'chismexpicante'); assert.equal(v.borrables.length, 2); assert.equal(v.adjuntos.length, 2);
});

function discoFalso({ verificaOk = true, falla = false } = {}) {
  const pedidos = [];
  return { pedidos, disco: async (ruta, cuerpo) => {
    pedidos.push(ruta);
    if (ruta === '/api/archivar') return { id: 't1', estado: 'en_cola' };
    if (ruta.startsWith('/api/trabajos/')) return falla ? { id: 't1', estado: 'error', error: 'se cortó' } : { id: 't1', estado: 'listo', resultado: { uid: 'u1' } };
    if (ruta === '/api/verificar') return { ok: verificaOk, problemas: verificaOk ? [] : ['falta la pieza 3'] };
  } };
}

test('archivarUno: sube, verifica y recién ahí borra local y manda Drive a la papelera', async () => {
  const DM = armar(), item = A.candidatos(DM).find(x => x.clave === 'render:a.mp4'), f = discoFalso(), tachados = [];
  const r = await A.archivarUno(item, DM, { disco: f.disco, papelera: async id => tachados.push(id), dormir: async () => {} });
  assert.deepEqual(f.pedidos, ['/api/archivar', '/api/trabajos/t1', '/api/verificar']);
  assert.ok(r.borradoLocal); assert.deepEqual(tachados, ['D1', 'P1']);
  assert.ok(!fs.existsSync(item.ruta) && !fs.existsSync(path.join(DM, 'renders', 'a.portada.jpg')));
  assert.equal(A.registro(DM)['render:a.mp4'].uid, 'u1');
  assert.ok(!A.candidatos(DM).some(x => x.clave === 'render:a.mp4')); // ya no vuelve a aparecer
});

test('archivarUno: si la subida o la verificación falla, NO se borra nada', async () => {
  for (const op of [{ falla: true }, { verificaOk: false }]) {
    const DM = armar(), item = A.candidatos(DM).find(x => x.clave === 'render:a.mp4'), tachados = [];
    await assert.rejects(A.archivarUno(item, DM, { disco: discoFalso(op).disco, papelera: async id => tachados.push(id), dormir: async () => {} }));
    assert.ok(fs.existsSync(item.ruta)); assert.deepEqual(tachados, []); assert.deepEqual(A.registro(DM), {});
  }
});

test('archivarUno: un render sin canal no se manda', async () => {
  const DM = armar(), item = A.candidatos(DM).find(x => x.clave === 'render:b.mp4');
  await assert.rejects(A.archivarUno(item, DM, { disco: discoFalso().disco }), /sin canal/);
  assert.ok(fs.existsSync(item.ruta));
});

test('en vivo: borra video y audio, deja transcripción y citas', async () => {
  const DM = armar(), item = A.candidatos(DM).find(x => x.tipo === 'envivo');
  await A.archivarUno(item, DM, { disco: discoFalso().disco, dormir: async () => {} });
  const d = path.dirname(item.ruta);
  assert.deepEqual(fs.readdirSync(d).sort(), ['citas.json', 'transcripcion.json', 'usado.json']);
});

test('archivarRender: al terminar copia al canal sin borrar nada (aunque no esté publicado) y da el link', async () => {
  const DM = armar(), base = discoFalso(), disco = async (ruta, c) => ruta.startsWith('/api/videos') ? [{ uid: 'u1', piezas: [{ canal: -1001234567, msg: 42 }] }] : base.disco(ruta, c);
  const R = path.join(DM, 'renders'); fs.writeFileSync(path.join(R, 'estado-publicacion.json'), '{}');
  const r = await A.archivarRender(DM, 'a.mp4', { disco, dormir: async () => {} });
  assert.deepEqual(r, { uid: 'u1', carpeta: 'lanaple', nombre: 'La Naple', link: 'https://t.me/c/1234567/42' });
  assert.ok(fs.existsSync(path.join(R, 'a.mp4'))); assert.equal(A.registro(DM)['render:a.mp4'].borradoLocal, false);
  await assert.rejects(A.archivarRender(DM, 'b.mp4', { disco }), /sin canal/);
  fs.writeFileSync(path.join(R, 'estado-publicacion.json'), JSON.stringify({ 'a.mp4': { publicado: true } }));
  assert.ok(A.candidatos(DM).some(x => x.clave === 'render:a.mp4')); // al publicarlo sigue pendiente de borrar
});
