const { test } = require('node:test'), assert = require('node:assert'), EP = require('../envivo/episodio'), PR = require('../edl/propuestaCarpetas');
const W = (t, s0) => t.split(' ').map((w, i) => ({ w, s: s0 + i * 0.4, e: s0 + i * 0.4 + 0.3 }));
const tr = [...W('hola a todos que tal la noche esta muy linda', 0), ...W('tú juraste por tus hijos que no ibas a dormir en la cárcel', 100), ...W('ya duérmete ya duérmete por favor', 300)];

test('ubicar: encuentra el momento claro y no inventa cuando no lo hay', () => {
  const m = EP.ubicar('Le recordó que juró por sus hijos no dormir en la cárcel.', tr); assert.ok(m && m.t0 >= 100 && m.t1 < 106);
  assert.strictEqual(EP.ubicar('La producción no anuncia sanciones.', tr), null);
  assert.strictEqual(EP.ubicar('Le dijeron que se fuera a dormir.', tr), null);
});
test('ubicar: dos momentos iguales no son seguros', () => {
  assert.strictEqual(EP.ubicar('Juró por sus hijos no dormir en la cárcel.', [...tr, ...W('tú juraste por tus hijos que no ibas a dormir en la cárcel', 500)]), null);
});
test('camaras: se juntan los planos parecidos y se mide cuánto habla la persona', () => {
  const a = { firma: [10, 10], voz: 5, suya: 5 }, b = { firma: [12, 9], voz: 5, suya: 4 }, c = { firma: [200, 90], voz: 6, suya: 0 }, g = EP.camaras([a, b, c]);
  assert.strictEqual(g.length, 2); assert.strictEqual(g[0].suyo, 0.9); assert.strictEqual(g[1].suyo, 0);
});
test('carasEnToma: pasa el rostro a la toma recortada', () => {
  const [m] = EP.carasEnToma([{ f: 30, caras: [{ cx: 0.5, cy: 0.4, w: 0.1, h: 0.2, p: 0.9 }, { cx: 0.1, cy: 0.4, w: 0.1, h: 0.2, p: 0.9 }] }], { modo: 'uno', cajas: [{ x: 0.35, y: 0, w: 0.3, h: 1 }] }, 30, 0);
  assert.strictEqual(m.t, 1); assert.strictEqual(m.caras.length, 1); assert.ok(Math.abs(m.caras[0].cx - 0.5) < 1e-6);
});
test('conCita: principal = quien dice la cita si es segura; si no, el episodio; lo dudoso sigue sin marcar', () => {
  const ism = { carpeta: 'Ismael_Diaz', nombres: ['Ismael'], segura: false }, cat = { carpeta: 'Catrina', nombres: ['Catrina Sauvage'], segura: true }, o = { persona: 'Catrina Sauvage', episodio: '_episodio-x', carpetas: [] };
  const sin = PR.conCita({ protagonista: ism, otras: [], sinCarpeta: [] }, o); assert.strictEqual(sin.protagonista.carpeta, '_episodio-x'); assert.deepStrictEqual(sin.otras, [ism]);
  const con = PR.conCita({ protagonista: ism, otras: [cat], sinCarpeta: [] }, o); assert.strictEqual(con.protagonista.carpeta, 'Catrina'); assert.deepStrictEqual(con.otras.map(x => x.carpeta), ['Ismael_Diaz', '_episodio-x']);
  const solo = PR.conCita({ protagonista: null, otras: [], sinCarpeta: [] }, { ...o, principal: false }); assert.strictEqual(solo.protagonista, null); assert.strictEqual(solo.otras.length, 1);
});
test('captura: solo entrega las de una carpeta de episodio', () => { assert.strictEqual(EP.captura('../x', 'a.jpg'), null); assert.strictEqual(EP.captura('_episodio-no-existe', 'a.jpg'), null); });
