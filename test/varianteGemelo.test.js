const test = require('node:test'), assert = require('node:assert/strict');
const VG = require('../edl/varianteGemelo'), NC = require('../envivo/noticiaCita');

test('variante del gemelo: solo con GEMELO_VARIANTE=1; tomas en espejo y acercadas; la cita no se voltea', () => {
  assert.equal(VG.activa({}), false); assert.equal(VG.activa({ GEMELO_VARIANTE: '1' }), true); assert.equal(VG.activa({ GEMELO_VARIANTE: '0' }), false);
  const f = VG.filtroToma(666, 1184, 0); assert.match(f, /^hflip,/); assert.match(f, /crop=666:1184:/); assert.notEqual(VG.filtroToma(666, 1184, 1), f);
  assert.doesNotMatch(VG.filtroCita(), /hflip/); assert.ok(VG.VEL_CITA > 1.1);
});

test('empalme: el acercamiento del gemelo va sobre el cuadro compuesto, antes de tarjetas y rótulo', () => {
  const clip = { tc: 1, desde: 0, dura: 2, grabacion: 'g.mkv', ass: 'a.ass', vel: 1.18 };
  const sin = NC.piezasEmpalme({ narrado: 'n.mp4', fin: 3, fontsdir: '.', clips: [clip] }).piezas[1].args.join(' ');
  const con = NC.piezasEmpalme({ narrado: 'n.mp4', fin: 3, fontsdir: '.', clips: [{ ...clip, zoom: VG.filtroCita() }] }).piezas[1].args.join(' ');
  assert.doesNotMatch(sin, /\[z0\]/); assert.match(con, /\[b0\]scale=1188:2112,crop=1080:1920[^;]*\[z0\];\[z0\]ass=/); assert.match(con, /atempo=1.18/);
});
