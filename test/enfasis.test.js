const test = require('node:test'), assert = require('node:assert/strict'), E = require('../envivo/enfasis'), ENC = require('../envivo/encuadre');
const pal = (t, s, n = '') => t.split(' ').map((w, i) => ({ w, s: s + i * 0.3, e: s + i * 0.3 + 0.28, v: n, n }));
test('una tarjeta por frase; la larga se parte pareja y con tiempos relativos', () => {
  const w = E.palabrasDeTarjeta(pal('a mí me parece la mejor opción Porque es así', 100), 99.5), t = []; let a = [];
  for (const p of w) { a.push(p.palabra); if (p.corte) { t.push(a.join(' ')); a = []; } }
  assert.deepEqual(t, ['a mí me parece', 'la mejor opción', 'Porque es así']); assert.equal(w[0].t0, 0.5);
});
test('acercamientos: frase del gancho de quien protagoniza, nunca la de otra voz ni dos seguidas', () => {
  const w = E.palabrasDeTarjeta([...pal('Yo ya me operé dos veces', 0, 'Ana'), ...pal('¿Cómo es esa nota de las operaciones?', 2, 'Luis'), ...pal('me parece la mejor opción', 5, 'Ana'), ...pal('Quiero que me achique esto', 7, 'Ana')], 0);
  const z = E.elegir(w, { gancho: 'a mí me parece la mejor opción', persona: 'Ana', volumen: t => (t > 1.9 && t < 4 ? -5 : -20), dura: 9 });
  assert.deepEqual(z.map(x => w[x.palabra].palabra), ['veces', 'opción']); assert.ok(z[1].z > z[0].z);
});
test('zoom: solo si cabe la frase en el plano y sin cortar el rostro', () => {
  const p = { a: 0, b: 60, modo: 'uno', cara: { x: 0.5, y0: 0.2, y1: 0.5 } };
  assert.match(ENC.zoom(p, [{ t0: 0.5, t1: 1.8, z: 1.3 }], 30), /^,perspective=/); assert.equal(ENC.zoom(p, [{ t0: 1.8, t1: 3, z: 1.3 }], 30), ''); assert.equal(ENC.zoom(p, [], 30), '');
  assert.match(ENC.zoom({ ...p, cara: { x: 0.5, y0: 0.1, y1: 0.72 } }, [{ t0: 0.5, t1: 1.8, z: 1.3 }], 30), /0\.000\*/);
});
