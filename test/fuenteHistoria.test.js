const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const FH = require('../envivo/fuenteHistoria');

test('buscar: solo videos, la coincidencia más fuerte primero', async () => {
  const comparar = async (_, r) => (r.includes('b') ? { hallado: true, votos: 39, ruido: 1, muestraDesde: 0.3, muestraHasta: 3.9, desde: 1.3, hasta: 4.9 } : r.includes('c') ? { hallado: true, votos: 80, ruido: 2 } : { hallado: false, votos: 2 });
  const r = await FH.buscar('tt.mp4', [{ ruta: 'a.mp4', usuario: 'x' }, { ruta: 'b.mp4', usuario: 'y' }, { ruta: 'c.jpg', usuario: 'z' }, { ruta: 'c.mp4', usuario: 'z' }], { comparar });
  assert.deepEqual(r.map(x => x.ruta), ['c.mp4', 'b.mp4']);
});

test('aEnVivo: arma la cita con todo lo que se dice; sin voz no hay cita', async () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'fuente-')), v = path.join(DM, '202612110244_4049492108889932813.mp4'); fs.writeFileSync(v, 'x');
  try {
    const palabras = [{ w: 'Ya', s: 1.0, e: 1.2 }, { w: 'voy', s: 1.3, e: 1.5 }, { w: 'para', s: 1.6, e: 1.8 }, { w: 'México', s: 1.9, e: 2.4 }];
    const n = await FH.aEnVivo({ ruta: v, usuario: 'yefersoncossio', persona: 'Yeferson Cossio' }, { DM, chisme: 'Yeferson viaja', transcribir: async () => ({ palabras }) });
    const c = JSON.parse(fs.readFileSync(path.join(DM, 'en-vivos', n, 'citas.json'), 'utf8'));
    assert.equal(c.fuente.nombre, 'Yeferson Cossio'); assert.equal(c.fuente.momento, '2026-12-11T02:44:00Z'); assert.equal(c.citas[0].texto, 'Ya voy para México');
    assert.ok(Math.abs(c.citas[0].t0 - 0.8) < 1e-9); assert.ok(fs.existsSync(path.join(DM, 'en-vivos', n, 'video.mp4')));
    assert.equal(await FH.aEnVivo({ ruta: v, usuario: 'x' }, { DM, transcribir: async () => ({ palabras: [] }) }), null);
  } finally { fs.rmSync(DM, { recursive: true, force: true }); }
});
