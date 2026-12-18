const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const AD = require('../edl/archivoDrive');

test('archivo: publicado mueve video y portada a «archivo»; desmarcado los devuelve', async () => {
  const dm = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-')); fs.mkdirSync(path.join(dm, 'renders'));
  const f = path.join(dm, 'renders', 'v1.drive.json'); fs.writeFileSync(f, JSON.stringify({ driveId: 'V', portadaId: 'J', carpeta: 'La Naple', carpetaId: 'C' }));
  const movs = [], cliente = {
    files: {
      list: async () => ({ data: { files: [] } }),
      create: async ({ requestBody }) => { assert.equal(requestBody.name, 'archivo'); assert.deepEqual(requestBody.parents, ['C']); return { data: { id: 'A', name: 'archivo' } }; },
      update: async x => { movs.push(`${x.fileId}:${x.removeParents}>${x.addParents}`); return { data: {} }; },
    },
  };
  const r = await AD.archivar('v1.mp4', { cliente, dm });
  assert.equal(r.movidos, 2); assert.deepEqual(movs, ['V:C>A', 'J:C>A']); assert.equal(JSON.parse(fs.readFileSync(f)).archivado.carpetaId, 'A');
  assert.match((await AD.archivar('v1', { cliente, dm })).motivo, /ya estaba/);
  const d = await AD.desarchivar('v1', { cliente, dm }); assert.equal(d.movidos, 2); assert.deepEqual(movs.slice(2), ['V:A>C', 'J:A>C']); assert.ok(!JSON.parse(fs.readFileSync(f)).archivado);
  assert.match((await AD.archivar('otro', { cliente, dm })).motivo, /no está en Drive/);
});
