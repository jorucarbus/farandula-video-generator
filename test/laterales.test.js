const test = require('node:test');
const assert = require('node:assert');
const LAT = require('../lienzo/laterales');

test('íconos con 2/3 fuera de la tarjeta y fotos con 1/3 encima', () => {
  const t = LAT.tarjeta(1080, 1920), R = 75;
  const cxI = LAT.cxLateral('izq', R, 1 / 3) * 1080, cxD = LAT.cxLateral('der', R, 1 / 3) * 1080;
  assert.ok(Math.abs((cxI + R - t.x0) - 2 * R / 3) < 0.01); // lo que entra en la tarjeta = 1/3 del diámetro
  assert.ok(Math.abs((t.x1 - (cxD - R)) - 2 * R / 3) < 0.01);
  assert.ok(LAT.cyLateral(R) * 1920 - R >= t.tercio); // las fotos empiezan en el último tercio
  assert.ok(LAT.cyArriba(R) * 1920 - R >= t.y0 && LAT.cyArriba(R) * 1920 < t.y0 + (t.y1 - t.y0) / 3); // los íconos, arriba
});

test('la pieza nueva empuja a la anterior del mismo lado y zona, no a las de otra zona', () => {
  const llamadas = [];
  const el = (t0, t1, n) => ({ t0, t1, dibujar: (ctx) => llamadas.push([n, ctx.dy]) });
  const ctx = { dy: 0, save() { this.pila = (this.pila || []).concat(this.dy); }, restore() { this.dy = this.pila.pop(); }, translate(_, y) { this.dy += y; } };
  const a = { el: el(0, 3, 'a'), lado: 'izq', zona: 'arriba', alto: 200 }, b = { el: el(1, 4, 'b'), lado: 'izq', zona: 'arriba', alto: 200 }, c = { el: el(1, 4, 'c'), lado: 'izq', zona: 'abajo', alto: 300 };
  LAT.apilar([a, b, c], { u: 1080 });
  a.el.dibujar(ctx, { tAbs: 0.5 }); a.el.dibujar(ctx, { tAbs: 2 });
  assert.deepStrictEqual(llamadas.map(x => x[0]), ['a', 'a']);
  assert.equal(llamadas[0][1], 0);
  assert.ok(Math.abs(llamadas[1][1] - (200 + 1080 * 0.022)) < 0.01); // ya asentada, bajó lo que mide la nueva
});
