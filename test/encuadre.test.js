const test = require('node:test'), assert = require('node:assert/strict'), E = require('../envivo/encuadre');
const c = (cx, w = 0.1, p = 0.95) => ({ cx, cy: 0.38, w, h: w * 16 / 9, p }), datos = (f, n = 90, cortes = [0]) => ({ ancho: 1280, alto: 720, fps: 30, n, cortes, muestras: Array.from({ length: n / 5 }, (_, i) => ({ f: i * 5, nitidez: 300, luz: 90, caras: f(i * 5) })) });
test('una persona: toma cerrada que la sigue, centrada y sin salirse del cuadro', () => {
  const [p] = E.planear(datos(() => [c(0.54)])); assert.equal(p.modo, 'cerca'); assert.ok(Math.abs(p.cajas[0].x + p.cajas[0].w / 2 - 0.54) < 0.01); assert.ok(p.pista.length >= 10);
  const [q] = E.planear(datos(() => [c(0.95)])); assert.ok(q.cajas[0].x + q.cajas[0].w <= 1.0001);
});
test('una mano que parece cara no cambia el encuadre; quien se pasea por todo el cuadro va a lo ancho', () => {
  assert.equal(E.planear(datos(f => [c(0.54), ...(f % 30 ? [] : [c(0.1, 0.09, 0.66)])]))[0].modo, 'cerca');
  assert.equal(E.planear(datos(f => [c(0.2 + f / 150)]))[0].modo, 'ancho');
});
test('dos juntas en un cuadro, dos separadas en pantalla partida, tres o nadie a lo ancho; cada plano lo suyo', () => {
  const m = a => E.planear(datos(() => a))[0].modo;
  assert.equal(m([c(0.45, 0.07), c(0.58, 0.07)]), 'uno'); assert.equal(m([c(0.25), c(0.75)]), 'dos'); assert.equal(m([c(0.15), c(0.5), c(0.85)]), 'ancho'); assert.equal(m([]), 'ancho');
  const d = datos(f => (f < 45 ? [c(0.3)] : [c(0.7)]), 90, [0, 45]), p = E.planear(d); assert.deepEqual(p.map(x => [x.a, x.b, x.modo]), [[0, 45, 'cerca'], [45, 90, 'cerca']]);
  const f = E.filtros({ planos: p, dim: [1920, 1080] }, 0).join(';'); assert.match(f, /split=2/); assert.match(f, /crop=1080:1920:x='clip\(/); assert.match(f, /concat=n=2:v=1:a=0\[b0\]/);
});
test('capturas clave: nunca más de 3 s ni cruzando un corte; sin rostro no valen', () => {
  const t = E.trozos(datos(f => (f < 120 ? [c(0.4)] : []), 300, [0, 120])); assert.ok(t.length); assert.ok(t.every(x => x.dura <= 2.9 && x.desde + x.dura <= 4));
});

test('toma cerrada: sigue la nariz con movimiento suave, no amplía de más y nunca corta la cara', () => {
  // cabeza que se mueve de 0.45 a 0.55 y vuelve; cara chica (se acerca hasta el tope de calidad)
  const mueve = f => [{ cx: 0.5, cy: 0.4, w: 0.06, h: 0.11, p: 0.95, nx: 0.45 + 0.1 * Math.sin(f / 30), ny: 0.42 }];
  const [p] = E.planear(datos(mueve, 180)); assert.equal(p.modo, 'cerca');
  const v = E.ventanaCerca(p, 1920, 1080);
  assert.ok(1920 / v.ch <= E.AMPLIA_MAX + 0.01, 'no amplía más de lo que aguanta la resolución');
  assert.ok(v.ch < 1080, 'se acerca');
  for (const k of v.pos) { assert.ok(k.x >= 0 && k.x + v.cw <= 1920 && k.y >= 0 && k.y + v.ch <= 1080); }
  // la cara entera dentro de cada ventana
  for (const [i, k] of v.pos.entries()) { const nx = p.pista[i].x * 1920; assert.ok(nx - 0.06 * 1920 / 2 >= k.x && nx + 0.06 * 1920 / 2 <= k.x + v.cw); assert.ok(p.pista[i].top * 1080 >= k.y); }
  // suavizado: con la cabeza quieta, el temblor del detector (±1 %) mueve la ventana menos de 2 % de su ancho
  const [q] = E.planear(datos(f => [{ cx: 0.5, cy: 0.4, w: 0.06, h: 0.11, p: 0.95, nx: 0.5 + ((f * 7919) % 13 - 6) / 600, ny: 0.42 }], 180)), vq = E.ventanaCerca(q, 1920, 1080);
  assert.ok(Math.max(...vq.pos.map(k => k.x)) - Math.min(...vq.pos.map(k => k.x)) <= vq.cw * 0.02);
  const f = E.filtroCerca(p, 1920, 1080); assert.match(f, /scale=\d+:\d+:flags=lanczos,crop=1080:1920:x='clip\(/); assert.match(f, /\*clip\(n-\d+,0,\d+\)/);
  // cara grande (primer plano): no se acerca más, la cara no supera el 45 % del alto
  const [g] = E.planear(datos(() => [{ cx: 0.5, cy: 0.45, w: 0.15, h: 0.36, p: 0.95, nx: 0.5, ny: 0.47 }]));
  const vg = E.ventanaCerca(g, 1920, 1080); assert.ok(0.36 * 1080 / vg.ch <= 0.45 + 1e-9);
});
test('toma cerrada en un video de 720p: no se acerca (solo sigue), para no perder calidad', () => {
  const [p] = E.planear(datos(() => [{ cx: 0.5, cy: 0.4, w: 0.05, h: 0.09, p: 0.95, nx: 0.5, ny: 0.42 }]));
  assert.equal(E.ventanaCerca(p, 1280, 720).ch, 720);
});
test('recorte de una captura clave: la pista se corre a su inicio', () => {
  const t = E.trozos(datos(() => [c(0.5)], 300)); assert.ok(t.length > 1); const x = t[1]; assert.equal(x.plano.modo, 'cerca'); assert.ok(x.plano.pista.some(k => k.f > -5 && k.f <= 0));
});
