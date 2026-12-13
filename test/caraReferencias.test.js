const test = require('node:test');
const assert = require('node:assert');
const { limpiarLinks, perfilIG, esImagen, triangular } = require('../scripts/cara-referencias');

test('links: limpia, sin repetidos, reconoce perfiles de Instagram y fotos', () => {
  assert.deepStrictEqual(limpiarLinks('https://a.com/x\nhttps://a.com/x  texto https://b.com/y.jpg'), ['https://a.com/x', 'https://b.com/y.jpg']);
  assert.equal(perfilIG('https://www.instagram.com/cynthiarodriguez/'), 'cynthiarodriguez');
  assert.equal(perfilIG('https://www.instagram.com/reel/abc123/'), null);
  assert.ok(esImagen('https://x.com/f.webp?w=2'));
});

test('triangular: exige que la cara se repita en 2 fuentes distintas', async () => {
  const fotos = [{ ruta: 'a', fuente: 0 }, { ruta: 'b', fuente: 0 }, { ruta: 'c', fuente: 1 }];
  const g = require('../gemini'), orig = g.parteMultimodal; g.parteMultimodal = async () => [];
  try {
    const soloUna = await triangular(fotos, 2, { llamar: async () => ({ seguro: true, fotos: [{ foto: 1, sale: true }, { foto: 2, sale: true }, { foto: 3, sale: false }] }) });
    assert.equal(soloUna, null);
  } finally { g.parteMultimodal = orig; }
});
