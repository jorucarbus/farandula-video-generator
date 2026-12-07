const test = require('node:test'), assert = require('node:assert/strict');
const F = require('../envivo/ficha');
const ahora = Date.parse('2026-12-07T20:00:00Z');
const nueva = () => ({ id: 'x', nombre: 'La Casa', estreno: '2026-11-08', elenco: [{ nombre: 'Ana Ruiz', apodos: ['Anita'], oido: { Anita: ['Hanita'] } }, { nombre: 'Beto Paz' }], hechos: [] });
const t = (titulo, medio, fecha = '2026-12-06') => ({ titulo, medio, fecha, url: 'https://x' });
// clasificador de prueba: por palabras del titular
const llm = async (s, u) => ({ r: u.split('\n').map((l, i) => ({ n: i + 1, tipo: /abandona/i.test(l) ? 'abandono' : /elimina/i.test(l) ? 'eliminado' : /hospital/i.test(l) ? 'salud' : 'otro', quien: [...(/\[personas: (.*)\]/.exec(l)[1].split(', ')), 'Inventada'] })) });

test('RSS: titular limpio, medio y fecha', () => {
  const r = F.leerRss('<item><title>Ana Ruiz &quot;gana&quot; - Milenio</title><link>https://n/1</link><pubDate>Sun, 06 Dec 2026 10:00:00 GMT</pubDate><source url="https://m">Milenio</source></item>');
  assert.deepEqual(r, [{ titulo: 'Ana Ruiz "gana"', medio: 'Milenio', url: 'https://n/1', fecha: '2026-12-06' }]);
});

test('un hecho se confirma con dos medios; preguntas, repetidos y temporadas viejas no cuentan', async () => {
  const f = nueva(), l = [t('Ana Ruiz es eliminada de La Casa', 'Milenio'), t('¿Eliminaron a Ana Ruiz?', 'Debate'), t('Beto Paz eliminado', 'Otro', '2025-12-01')];
  await F.incorporar(f, l, { llm, ahora }); assert.equal(f.hechos.length, 1); assert.equal(f.hechos[0].estado, 'sin confirmar'); assert.deepEqual(f.hechos[0].personas, ['Ana Ruiz']);
  await F.incorporar(f, [...l, t('Eliminan a Anita en vivo', 'Infobae')], { llm, ahora });
  assert.equal(f.hechos.length, 1); assert.equal(f.hechos[0].estado, 'confirmado'); assert.equal(f.hechos[0].texto, 'Ana Ruiz es eliminada de La Casa');
  assert.match(F.contexto(f, 'grita Anita'), /eliminada/); assert.equal(F.contexto(f, 'nadie'), ''); assert.doesNotMatch(F.contexto(f, 'grita Anita', { hasta: '2026-12-01' }), /es eliminada/);
});

test('versiones contrarias y temas de salud quedan sin confirmar; lo que marca la dueña manda', async () => {
  const f = nueva(); await F.incorporar(f, [t('Ana Ruiz es eliminada', 'A'), t('Eliminan a Ana Ruiz', 'B'), t('Ana Ruiz abandona La Casa', 'C'), t('Beto Paz al hospital', 'A'), t('Beto Paz va al hospital', 'B')], { llm, ahora });
  assert.ok(f.hechos.length === 3 && f.hechos.every(h => h.estado === 'sin confirmar'));
  F.marcar(f, f.hechos.find(h => h.tipo === 'eliminado').id, 'confirmado'); F.evaluar(f); assert.equal(f.hechos.filter(h => h.estado === 'confirmado').length, 1);
  assert.throws(() => F.marcar(f, 'nada', 'confirmado'), /desconocido/);
});

test('grafías del elenco más las que escribe la dueña', () => { const f = nueva(); f.oido = { Beto: ['Veto'] }; assert.deepEqual(F.grafias(f), { Anita: ['Hanita'], Beto: ['Veto'] }); assert.deepEqual(F.grafias(null), {}); });
