const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { despachar } = require('../envivo/despacho');
const CRONO = require('../envivo/cronologia');

function armar() {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'despacho-')), viejo = new Date(Date.now() - 72 * 3600e3);
  const ev = (d, edadVieja, conCitas = true) => {
    const c = path.join(DM, 'en-vivos', d); fs.mkdirSync(c, { recursive: true }); fs.writeFileSync(path.join(c, 'video.mkv'), 'x'.repeat(1000));
    if (conCitas) fs.writeFileSync(path.join(c, 'citas.json'), JSON.stringify({ fuente: { nombre: 'La Mansión VIP', momento: '2026-12-10T10:00:00-06:00' }, citas: [{ id: 'cita-01', t0: 60, tema: 'Pelea ' + d }] }));
    if (edadVieja) for (const f of [conCitas ? path.join(c, 'citas.json') : null, c].filter(Boolean)) fs.utimesSync(f, viejo, viejo);
  };
  ev('viejo', true); ev('nuevo', false); ev('enuso', true); ev('grabando', true, false);
  const tt = path.join(DM, 'tiktok', 'cuenta-1'); fs.mkdirSync(tt, { recursive: true });
  for (const f of ['analisis.json', 'video.info.json', 'video.mp4']) { fs.writeFileSync(path.join(tt, f), '{}'); fs.utimesSync(path.join(tt, f), viejo, viejo); }
  fs.utimesSync(tt, viejo, viejo);
  return DM;
}

test('despachar: borra lo viejo, deja lo nuevo, lo en uso y lo que se graba; citas al historial', () => {
  const DM = armar();
  try {
    const r = despachar({ DM, enUso: new Set(['enuso']), activas: new Set(['grabando']) });
    assert.deepStrictEqual(r.borradas, ['viejo']);
    assert.deepStrictEqual(fs.readdirSync(path.join(DM, 'en-vivos')).sort(), ['enuso', 'grabando', 'nuevo']);
    assert.deepStrictEqual(fs.readdirSync(path.join(DM, 'tiktok', 'cuenta-1')).sort(), ['analisis.json', 'video.info.json']);
    const h = CRONO.deHistorial(DM); assert.strictEqual(h.length, 1); assert.strictEqual(h[0].texto, 'Pelea viejo');
    assert.ok(CRONO.armar(DM).some(e => e.texto === 'Pelea viejo'), 'la cronología sigue mostrando la cita borrada');
  } finally { fs.rmSync(DM, { recursive: true, force: true }); }
});

test('despachar solo: borra ya aunque sea nuevo; se niega si está en uso o grabando', () => {
  const DM = armar();
  try {
    assert.deepStrictEqual(despachar({ DM, solo: 'nuevo' }).borradas, ['nuevo']);
    assert.throws(() => despachar({ DM, solo: 'enuso', enUso: new Set(['enuso']) }), /no termina/);
    assert.throws(() => despachar({ DM, solo: 'grabando', activas: new Set(['grabando']) }), /grabando/);
    assert.ok(fs.existsSync(path.join(DM, 'en-vivos', 'enuso')));
  } finally { fs.rmSync(DM, { recursive: true, force: true }); }
});
