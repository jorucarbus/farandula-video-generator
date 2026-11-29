const test = require('node:test');
const assert = require('node:assert');
const GC = require('../edl/guionCompilado');

const base = () => {
  const g = { titulo: 'T', descripcion: 'D', intro: 'Hola a todos, esto pasó hoy.', cierre: 'Suscríbete a La Naple ya.',
    noticias: [{ n: 2, titular: 'Uno', dato: '2 años', texto: 'Primera noticia con bastantes palabras para que no quede corta nunca jamás.' },
      { n: 1, titular: 'Dos', dato: '', texto: 'Segunda noticia también con bastantes palabras para pasar el mínimo sin problema.' }] };
  g.script = [g.intro, ...g.noticias.map(x => x.texto), g.cierre].join('\n\n');
  return g;
};

test('editar: sin cambios no pide voz ni gráficos nuevos', () => {
  const g = base(), r = GC.editar(g, { titulo: 'T', intro: g.intro });
  assert.strictEqual(r.cambio.voz, false); assert.strictEqual(r.cambio.graficos, false); assert.strictEqual(r.g.script, g.script);
});

test('editar: cambiar un texto rearma el script por partes y pide voz nueva', () => {
  const g = base(), r = GC.editar(g, { noticias: [{ texto: '  Texto   nuevo de la primera noticia con varias palabras para que pase el mínimo. ' }] });
  assert.strictEqual(r.cambio.voz, true);
  assert.strictEqual(r.g.noticias[0].texto, 'Texto nuevo de la primera noticia con varias palabras para que pase el mínimo.');
  assert.strictEqual(r.g.script.split('\n\n').length, 4);
  assert.ok(r.g.script.startsWith(g.intro + '\n\nTexto nuevo'));
  assert.strictEqual(r.g.noticias[1].n, 1); assert.ok(r.g.palabras > 0 && r.g.estimadaSeg > 0);
  assert.strictEqual(g.noticias[0].texto.startsWith('Primera'), true); // no toca el original
});

test('editar: cambiar solo el rótulo rehace gráficos pero no la voz', () => {
  const r = GC.editar(base(), { noticias: [null, { titular: 'Otro rótulo' }] });
  assert.strictEqual(r.cambio.voz, false); assert.strictEqual(r.cambio.graficos, true); assert.strictEqual(r.g.noticias[1].titular, 'Otro rótulo');
});

test('editar: quitar una noticia la saca del guion y deja las demás con su fuente', () => {
  const r = GC.editar(base(), { noticias: [{ quitar: true }] });
  assert.strictEqual(r.g.noticias.length, 1); assert.strictEqual(r.g.noticias[0].n, 1);
  assert.strictEqual(r.g.script.split('\n\n').length, 3); assert.ok(!r.g.script.includes('Primera noticia'));
  assert.deepStrictEqual(r.g.quitadas, [2]); assert.strictEqual(r.cambio.voz, true);
  assert.throws(() => GC.editar(base(), { noticias: [{ quitar: true }, { quitar: true }] }), /al menos una/);
});

test('validar: avisa si la voz dice una fecha; el prompt prohíbe decirla', () => {
  const nots = [{ titulo: 'x', hechos: [{ texto: 'Ana ganó' }], cronica: '' }], r = t => ({ intro: t, cierre: 'Suscríbete.', noticias: [{ n: 1, texto: 'Ana ganó el premio mayor anoche en la gala con todos sus seguidores presentes y felices por ella misma hoy.' }] });
  assert.ok(GC.validar(r('Este 28 de noviembre llega lo más fuerte.'), nots).avisos.some(a => /fecha/.test(a)));
  assert.ok(GC.validar(r('Este lunes arde la farándula.'), nots).avisos.some(a => /fecha/.test(a)));
  assert.ok(!GC.validar(r('Hoy arde la farándula.'), nots).avisos.some(a => /fecha/.test(a)));
  assert.match(GC.prompt({ canalYoutube: 'La Naple', fecha: '2026-11-28', n: 1 }), /NUNCA digas la fecha/);
  assert.doesNotMatch(GC.prompt({ canalYoutube: 'La Naple', fecha: '2026-11-28', n: 1 }), /2026-11-28/);
});

test('editar: intro vacía o noticia casi vacía se rechazan', () => {
  assert.throws(() => GC.editar(base(), { intro: '  ' }), /intro/);
  assert.throws(() => GC.editar(base(), { noticias: [{ texto: 'muy corta' }] }), /corta/);
});
