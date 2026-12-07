const test = require('node:test'), assert = require('node:assert/strict'), E = require('../envivo/encuadre');
const c = (cx, w = 0.1, p = 0.95) => ({ cx, cy: 0.38, w, h: w * 16 / 9, p }), datos = (f, n = 90, cortes = [0]) => ({ ancho: 1280, alto: 720, fps: 30, n, cortes, muestras: Array.from({ length: n / 5 }, (_, i) => ({ f: i * 5, nitidez: 300, luz: 90, caras: f(i * 5) })) });
test('una persona: pantalla completa, centrada y sin salirse del cuadro', () => {
  const [p] = E.planear(datos(() => [c(0.54)])); assert.equal(p.modo, 'uno'); assert.ok(Math.abs(p.cajas[0].x + p.cajas[0].w / 2 - 0.54) < 0.01);
  const [q] = E.planear(datos(() => [c(0.95)])); assert.ok(q.cajas[0].x + q.cajas[0].w <= 1.0001);
});
test('una mano que parece cara no cambia el encuadre; quien se pasea por todo el cuadro va a lo ancho', () => {
  assert.equal(E.planear(datos(f => [c(0.54), ...(f % 30 ? [] : [c(0.1, 0.09, 0.66)])]))[0].modo, 'uno');
  assert.equal(E.planear(datos(f => [c(0.2 + f / 150)]))[0].modo, 'ancho');
});
test('dos juntas en un cuadro, dos separadas en pantalla partida, tres o nadie a lo ancho; cada plano lo suyo', () => {
  const m = a => E.planear(datos(() => a))[0].modo;
  assert.equal(m([c(0.45, 0.07), c(0.58, 0.07)]), 'uno'); assert.equal(m([c(0.25), c(0.75)]), 'dos'); assert.equal(m([c(0.15), c(0.5), c(0.85)]), 'ancho'); assert.equal(m([]), 'ancho');
  const d = datos(f => (f < 45 ? [c(0.3)] : [c(0.7)]), 90, [0, 45]), p = E.planear(d); assert.deepEqual(p.map(x => [x.a, x.b, x.modo]), [[0, 45, 'uno'], [45, 90, 'uno']]);
  const f = E.filtros({ planos: p, dim: [1920, 1080] }, 0).join(';'); assert.match(f, /split=2/); assert.match(f, /crop=608:1080/); assert.match(f, /concat=n=2:v=1:a=0\[b0\]/);
});
test('capturas clave: nunca más de 3 s ni cruzando un corte; sin rostro no valen', () => {
  const t = E.trozos(datos(f => (f < 120 ? [c(0.4)] : []), 300, [0, 120])); assert.ok(t.length); assert.ok(t.every(x => x.dura <= 2.9 && x.desde + x.dura <= 4));
});
