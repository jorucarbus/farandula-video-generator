const test = require('node:test'), assert = require('node:assert/strict'), E = require('../encuadres');
const e = m => ({ marco: m, titulo: m, instruccion: 'narra ' + m });
test('versus con las dos versiones: protagonista primero (canal principal) y antagonista al gemelo', () => {
  const r = E.ordenarBandos([e('version_antagonista'), e('version_protagonista')], { suficiente: true, versus: { hay: true, dosVersiones: true, protagonista: 'Ana', antagonista: 'Luis' } });
  assert.deepEqual(r.encuadres.map(x => x.marco), ['version_protagonista', 'version_antagonista']); assert.deepEqual(r.versus, { protagonista: 'Ana', antagonista: 'Luis' }); assert.ok(r.suficiente);
});
test('sin la versión de las dos partes no hay bandos: se usan los marcos normales', () => {
  const r = E.ordenarBandos([e('version_protagonista'), e('humano'), e('conflicto')], { suficiente: true, versus: { hay: true, dosVersiones: false } });
  assert.deepEqual(r.encuadres.map(x => x.marco), ['humano', 'conflicto']); assert.equal(r.versus, undefined);
  assert.throws(() => E.ordenarBandos([e('version_protagonista')], { versus: { hay: false } }), /utilizables/);
});
test('un bando toma partido pero atribuye; el prompt pide los dos bandos solo en un versus y en español neutro', () => {
  assert.match(E.instruccionPara(e('version_antagonista')), /TOMA PARTIDO.*ATRIBUYE/s); assert.doesNotMatch(E.instruccionPara(e('humano')), /TOMA PARTIDO/);
  assert.match(E.PROMPT_ENCUADRES, /VERSUS/); assert.match(E.PROMPT_ENCUADRES, /"versus"/);
  assert.doesNotMatch(E.PROMPT_ENCUADRES, /\b(elegí|decilo|poné|proponé)\b/i);
});
