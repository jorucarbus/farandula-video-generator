const test = require('node:test');
const assert = require('node:assert');
const { bloquesGolpe, crearSubtitulosGolpe } = require('../lienzo/subtitulosGolpe');
const estilo = require('../estilos/capitol');

const P = (txt) => txt.split(' ').map((palabra, i) => ({ palabra, t0: i * 0.4, t1: i * 0.4 + 0.3 }));

test('bloques de 1 a 3 palabras; un conector corto no cierra el bloque', () => {
  const ps = P('Mara Topic destacó en Bangkok al hablar abiertamente.');
  const b = bloquesGolpe(ps).map(g => g.map(i => ps[i].palabra).join(' '));
  assert.deepStrictEqual(b, ['Mara Topic destacó', 'en Bangkok', 'al hablar abiertamente.']);
});

test('dibuja sin errores y todo bloque cabe en la zona de arriba', () => {
  const ps = P('Vanessa Pulgarín ganó la corona y Mara quedó primera finalista.');
  const s = crearSubtitulosGolpe({ palabras: ps, claves: new Set([2]), w: 1080, h: 1920, estilo });
  for (const g of s.grupos) for (const p of g.pos) { assert.ok(p.cx - p.ancho / 2 >= 80 && p.cx + p.ancho / 2 <= 1000); assert.ok(p.cy > 110 && p.cy < 420); }
  const c = require('@napi-rs/canvas').createCanvas(1080, 1920).getContext('2d');
  for (let t = 0; t < 5; t += 0.1) s.dibujar(c, t);
});
