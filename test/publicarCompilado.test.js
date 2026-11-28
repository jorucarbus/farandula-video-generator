const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const P = require('../scripts/publicar-en-drive');

test('publicarCompilado: va a "para publicar/YouTube <canal>" (la crea si falta), con miniatura y texto, y no se mezcla con el TikTok del mismo nombre', async () => {
  const nombre = 'compilado-prueba-' + process.pid, dir = path.join(__dirname, '..', 'data-motor', 'compilados', nombre);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${nombre}.mp4`), 'v'); fs.writeFileSync(path.join(dir, `${nombre}.miniatura.jpg`), 'j');
  fs.writeFileSync(path.join(dir, 'guion.json'), JSON.stringify({ youtube: 'Supe Lupe', fecha: '2026-11-28', titulo: 'Lo que pasó hoy', descripcion: 'desc' }));
  const carpetas = [{ id: 'tt', name: 'Supe Lupe' }], creadas = [], subidas = [];
  const cliente = { files: { list: async () => ({ data: { files: carpetas } }), create: async ({ requestBody }) => { const c = { id: 'yt', name: requestBody.name }; creadas.push(c); carpetas.push(c); return { data: c }; } } };
  const subir = async (f, n, padre) => { subidas.push({ n, padre }); return { id: 'x' + subidas.length }; };
  try {
    const r = await P.publicarCompilado(nombre, { cliente, subir, log: () => {} });
    assert.deepStrictEqual(creadas.map(c => c.name), ['YouTube Supe Lupe']);
    assert.ok(subidas.every(s => s.padre === 'yt'), 'nada va a la carpeta de TikTok "Supe Lupe"');
    assert.deepStrictEqual(subidas.map(s => path.extname(s.n)), ['.mp4', '.jpg', '.txt']);
    assert.match(r.nombreArchivo, /^2026-11-28 Resumen Supe Lupe - Lo que pasó hoy\.mp4$/);
    const r2 = await P.publicarCompilado(nombre, { cliente, subir, log: () => {} });
    assert.strictEqual(subidas.length, 3, 'la segunda vez no vuelve a subir'); assert.strictEqual(r2.driveId, r.driveId);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
