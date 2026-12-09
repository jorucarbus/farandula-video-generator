const test = require('node:test'), assert = require('node:assert/strict'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { crearPuente } = require('../remoto/servidor');
const { conectar } = require('../gestor/remoto');
const { crearCompartir, nombreDe } = require('../gestor/compartirVideo');

const escuchar = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const esperar = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('tiempo'); await new Promise(r => setTimeout(r, 20)); } };
function superapp() { // la Superapp falsa de la PC
  const pedidos = [];
  return { pedidos, srv: http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
      pedidos.push({ ruta: req.url, metodo: req.method, cuerpo: b, remoto: req.headers['x-remoto'] });
      if (req.url.startsWith('/video')) { res.writeHead(200, { 'content-type': 'video/mp4' }); return res.end(Buffer.alloc(5000, 1)); }
      if (req.url === '/api/eco') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ recibido: JSON.parse(b) })); }
      res.writeHead(200, { 'content-type': 'text/html' }); res.end('<h1>Superapp</h1>');
    });
  }) };
}
async function armar() {
  const s = superapp(), puertoApp = await escuchar(s.srv), token = 'T'.repeat(40), p = crearPuente({ clave: 'clave-larga-123', token, log: () => {} }), puerto = await escuchar(p.servidor);
  const base = `http://127.0.0.1:${puerto}`, pc = conectar({ url: `ws://127.0.0.1:${puerto}/_pc`, token, puerto: puertoApp });
  await esperar(() => p.conectada());
  const entrar = clave => fetch(base + '/_entrar', { method: 'POST', body: new URLSearchParams({ clave }), redirect: 'manual', headers: { 'x-forwarded-for': '9.9.9.9' } });
  const galleta = (await entrar('clave-larga-123')).headers.get('set-cookie').split(';')[0];
  return { s, p, pc, base, entrar, galleta, token, puerto, cerrar: () => { pc.parar(); p.servidor.close(); s.srv.close(); } };
}

test('sin contraseña no se ve nada; con ella se ve la Superapp y los POST llegan', async () => {
  const x = await armar();
  try {
    const sin = await fetch(x.base + '/'); assert.match(await sin.text(), /Contraseña/); assert.equal(x.s.pedidos.length, 0);
    assert.equal((await fetch(x.base + '/api/trabajos')).status, 401);
    assert.equal((await fetch(x.base + '/', { headers: { cookie: 's=99999999999999.falsa' } })).status, 200); assert.equal(x.s.pedidos.length, 0);
    assert.match(await (await fetch(x.base + '/', { headers: { cookie: x.galleta } })).text(), /<h1>Superapp/);
    const r = await fetch(x.base + '/api/eco', { method: 'POST', headers: { cookie: x.galleta, 'content-type': 'application/json' }, body: JSON.stringify({ id: 7 }) });
    assert.deepEqual(await r.json(), { recibido: { id: 7 } }); assert.equal(x.s.pedidos.at(-1).remoto, '1');
  } finally { x.cerrar(); }
});

test('los videos no pasan por Railway', async () => {
  const x = await armar();
  try { const r = await fetch(x.base + '/video?ruta=a.mp4', { headers: { cookie: x.galleta } }); assert.equal(r.status, 403); assert.match(await r.text(), /Telegram/); } finally { x.cerrar(); }
});

test('5 contraseñas malas bloquean esa IP aunque luego acierte', async () => {
  const x = await armar();
  try {
    const mala = () => fetch(x.base + '/_entrar', { method: 'POST', body: new URLSearchParams({ clave: 'nop' }), headers: { 'x-forwarded-for': '1.2.3.4' }, redirect: 'manual' });
    for (let i = 0; i < 5; i++) assert.equal((await mala()).status, 401);
    const buena = await fetch(x.base + '/_entrar', { method: 'POST', body: new URLSearchParams({ clave: 'clave-larga-123' }), headers: { 'x-forwarded-for': '1.2.3.4' }, redirect: 'manual' }); assert.equal(buena.status, 429);
  } finally { x.cerrar(); }
});

test('una PC con token falso no se conecta; si la PC se va, avisa', async () => {
  const x = await armar();
  try {
    const intruso = conectar({ url: `ws://127.0.0.1:${x.puerto}/_pc`, token: 'X'.repeat(40), puerto: 1 }); await new Promise(r => setTimeout(r, 300)); intruso.parar();
    assert.match(await (await fetch(x.base + '/', { headers: { cookie: x.galleta } })).text(), /<h1>Superapp/); // la PC buena sigue
    x.pc.parar(); await esperar(() => !x.p.conectada());
    assert.equal((await fetch(x.base + '/', { headers: { cookie: x.galleta } })).status, 503);
  } finally { x.cerrar(); }
});

test('compartir: pasa el video a la carpeta temporal de Drive y borra lo de más de 3 días', async () => {
  const s = superapp(), puerto = await escuchar(s.srv), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drv-')), carpeta = path.join(dir, 'Remoto (temporal)');
  try {
    const c = crearCompartir({ puerto, carpetaDrive: carpeta });
    assert.deepEqual(await c.aDrive('/video?ruta=C%3A%5Cx%5Cnoticia-1.mp4'), { ok: true, nombre: 'noticia-1.mp4', carpeta: 'Remoto (temporal)' });
    assert.equal(fs.statSync(path.join(carpeta, 'noticia-1.mp4')).size, 5000);
    await assert.rejects(c.aDrive('/pagina'), /no encontré/); await assert.rejects(c.aDrive('//otro.com/x'), /inválida/);
    fs.utimesSync(path.join(carpeta, 'noticia-1.mp4'), new Date(Date.now() - 4 * 864e5), new Date(Date.now() - 4 * 864e5)); assert.equal(c.limpiar(), 1);
    const enviados = []; const t = crearCompartir({ puerto, carpetaDrive: carpeta, enviarTelegram: async (m, x) => { enviados.push([m, fs.statSync(x._archivo.ruta).size]); } });
    await t.aTelegram('/video?ruta=a.mp4', 'Mi video'); assert.deepEqual(enviados, [['sendVideo', 5000]]);
    assert.equal(nombreDe('/api/envivo-recorte?d=2026-podcast&id=cita-01'), '2026-podcast-cita-01.mp4');
  } finally { s.srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
