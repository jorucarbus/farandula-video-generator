const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const PL = require('../lienzo/plantillas');

test('catálogo: cada plantilla tiene ficha válida y su HTML', () => {
  const cat = PL.catalogo();
  assert.ok(cat.length >= 7);
  for (const f of cat) {
    assert.ok(['insignia', 'sello', 'cifra', 'marco', 'cita', 'lista', 'retrato', 'vs', 'mapa', 'historia', 'urgente', 'tiempo', 'contador', 'lupa', 'polemica', 'antes', 'letras', 'escena', 'recorrido'].includes(f.tipo), f.id + ': tipo');
    assert.ok(f.ancho > 0 && f.alto > 0, f.id + ': tamaño');
    assert.ok(fs.existsSync(path.join(f.dir, 'plantilla.html')), f.id + ': html');
    assert.ok(/window\.armar\s*=/.test(fs.readFileSync(path.join(f.dir, 'plantilla.html'), 'utf8')), f.id + ': armar');
    assert.ok(f.nombre && f.descripcion && f.ejemplo, f.id + ': galería');
  }
});

test('rotación: turna las pieles y empieza distinto según el video', () => {
  const lista = [{ id: 'a' }, { id: 'b' }, { id: 'c' }], u = new Map();
  const ids = [1, 2, 3, 4, 5, 6].map(() => PL.elegir('insignia', u, 'video 1', lista));
  assert.deepStrictEqual(new Set(ids.slice(0, 3)).size, 3); // no repite hasta usar todas
  assert.deepStrictEqual(ids.slice(0, 3), ids.slice(3)); // y luego da la vuelta en el mismo orden
  assert.equal(PL.elegir('insignia', new Map(), 'x', []), null); // sin aprobadas: la pieza de siempre
  const inicios = new Set(['v1', 'v2', 'v3', 'v4', 'v5', 'v6'].map(s => PL.elegir('insignia', new Map(), s, lista)));
  assert.ok(inicios.size > 1);
});

test('solo las aprobadas salen (salvo PLANTILLAS_PRUEBA)', () => {
  const antes = process.env.PLANTILLAS_PRUEBA; delete process.env.PLANTILLAS_PRUEBA;
  try {
    for (const f of PL.aprobadas('insignia')) assert.equal(PL.estadoDe(f.id), 'aprobada');
    process.env.PLANTILLAS_PRUEBA = '1';
    assert.ok(PL.aprobadas('insignia').every(f => PL.estadoDe(f.id) !== 'rechazada'));
  } finally { if (antes === undefined) delete process.env.PLANTILLAS_PRUEBA; else process.env.PLANTILLAS_PRUEBA = antes; }
  assert.throws(() => PL.fijarEstado('no-existe', 'aprobada'));
});
