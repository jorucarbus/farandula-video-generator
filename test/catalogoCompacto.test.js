const test = require('node:test');
const assert = require('node:assert');
const { catalogoFormateado, cargarCatalogo } = require('../guionGrafo');

test('catálogo compacto: menos de la mitad del completo, sin teoría ni archivo de origen, nombres exactos', () => {
  const c = catalogoFormateado(), k = catalogoFormateado({ completo: true });
  assert.ok(c.length < k.length * 0.5, `compacto ${c.length} vs completo ${k.length}`);
  assert.ok(!/## Teoría clásica|## Fuentes de ideas/.test(c));
  assert.ok(!/\.txt\]/.test(c));
  const nombres = new Set(cargarCatalogo().tecnicas.map(t => t.tecnica));
  for (const l of c.split('\n').filter(x => x.startsWith('- '))) assert.ok([...nombres].some(n => l.startsWith('- ' + n + ':')), l);
  assert.ok(c.split('\n').every(l => l.length < 400));
});
