const test = require('node:test'), assert = require('node:assert');
const { lottie, lottiesDeVoz } = require('../lienzo/lottie');

test('la voz dispara Lottie por raíz, con separación y tope', () => {
  const pal = [['Mara', 1], ['ganó', 2], ['la', 3], ['corona', 4], ['y', 12], ['su', 13], ['novio', 14]].map(([palabra, t0]) => ({ palabra, t0, t1: t0 + 0.3 }));
  const r = lottiesDeVoz(pal);
  assert.deepStrictEqual(r.map(x => [x.archivo, x.palabra]), [['confeti.json', 'ganó'], ['corazones.json', 'novio']]);
});
test('la pieza Lottie se prepara y dibuja sin navegador', async () => {
  const { createCanvas } = require('@napi-rs/canvas'), el = lottie({ archivo: 'confeti.json', t0: 0, t1: 2 });
  await el.preparar({ w: 270, h: 480 }); const cv = createCanvas(270, 480), ctx = cv.getContext('2d');
  el.dibujar(ctx, { t: 0.8, w: 270, h: 480 }); el.limpiar();
  const d = ctx.getImageData(0, 0, 270, 480).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  assert.ok(n > 500, 'dibujó papelitos: ' + n);
});
