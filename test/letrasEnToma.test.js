const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.DATA_MOTOR_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'letras-test-'));
const L = require('../edl/letrasEnToma');
const cara = [0.35, 0.3, 0.65, 0.47], med = (lineas, o = {}) => ({ v: L.VERSION, dur: 12, ancho: 1080, alto: 1920, lineas, cuadros: Array.from({ length: 24 }, (_, i) => [i / 2, [cara]]), ...o });
const linea = (t0, t1, y0, y1, o = {}) => ({ t0, t1, x0: 0.2, x1: 0.8, y0, y1, texto: 'otra historia', clase: 'puesta', ...o });

test('sin letras, o con letrero de la escena: la toma queda igual', () => {
  assert.equal(L.resolver(med([]), 2).estado, 'normal'); assert.equal(L.resolver(med([linea(0, 12, 0.4, 0.5, { clase: 'escena' })]), 2).estado, 'normal');
});
test('primero otro momento limpio del mismo video', () => { const r = L.resolver(med([linea(0, 5, 0.1, 0.15)]), 1); assert.equal(r.estado, 'tramo'); assert.ok(r.ss >= 5); });
test('si todo el video tiene letras, se encuadra sin ellas y con la cabeza completa', () => {
  const r = L.resolver(med([linea(0, 12, 0.8, 0.85)]), 1); assert.equal(r.estado, 'recorte'); assert.ok(r.crop.y + r.crop.h <= 0.8); assert.ok(r.crop.x <= 0.275 + 1e-6 && r.crop.x + r.crop.w >= 0.725 - 1e-6 && r.crop.y <= 0.2235 + 1e-6); assert.ok(r.crop.w * 1080 >= 416);
});
test('letras sobre la cara o video muy chico: se descarta', () => {
  assert.equal(L.resolver(med([linea(0, 12, 0.35, 0.42)]), 1).estado, 'descartada'); assert.equal(L.resolver(med([linea(0, 12, 0.8, 0.85)], { ancho: 480, alto: 854 }), 1).estado, 'descartada');
  assert.equal(L.resolver({ ...med([linea(0, 12, 0.35, 0.42)]), cambio: 'usar' }, 1).estado, 'normal');
});
test('horizontal: lo que no entra en la tarjeta vertical no cuenta', () => assert.equal(L.resolver(med([linea(0, 12, 0.1, 0.2, { x0: 0.02, x1: 0.2 })], { ancho: 1920, alto: 1080 }), 1).estado, 'normal'));
test('sesión: mide una vez, recorta antes de proteger y el episodio no se revisa', () => {
  const v = path.join(process.env.DATA_MOTOR_DIR, 'v.mp4'); fs.writeFileSync(v, 'x'); let n = 0, visto = null;
  const s = L.crearSesion({ ejecutar: p => { n++; return Object.fromEntries(p.map(x => [x.id, med(x.id === 'mala' ? [linea(0, 12, 0.35, 0.42)] : [linea(0, 5, 0.1, 0.15)])])); }, cortarCon: a => { fs.writeFileSync(a[a.length - 1], 'y'); return true; }, proteccion: { toma: x => { visto = x; return { estado: 'normal' }; } } });
  const r = s.toma({ carpeta: 'Ana', id: 'a', ruta: v, ss: 1 }); assert.equal(r.estado, 'cerca'); assert.ok(fs.existsSync(r.ruta)); assert.equal(visto.ruta, r.ruta); assert.equal(visto.ss, 0);
  s.toma({ carpeta: 'Ana', id: 'a', ruta: v, ss: 1 }); assert.equal(n, 1); assert.equal(s.toma({ carpeta: 'Ana', id: 'mala', ruta: v, ss: 1 }), null);
  assert.equal(s.toma({ carpeta: '_episodio-x', id: 'e', ruta: v, ss: 1 }).estado, 'normal'); assert.equal(n, 2);
  assert.deepEqual(L.ordenar('Ana', ['mala', 'a', 'nueva']), ['nueva', 'a']); assert.deepEqual(L.resumen('Ana'), { medidas: 2, limpias: 1, conLetras: 2, total: 2 });
  assert.equal(L.cuadroLimpio('Ana', 'a', v, 1), false); assert.equal(L.cuadroLimpio('Ana', 'a', v, 9), true);
  L.cambiar('Ana', 'mala', 'usar'); assert.equal(s.toma({ carpeta: 'Ana', id: 'mala', ruta: v, ss: 1 }).estado, 'normal');
});
