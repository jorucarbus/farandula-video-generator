const test = require('node:test'), assert = require('node:assert');
const { ajustarCifra } = require('../edl/director');

test('la palabra antes del número va como prefijo ("top 10", no "10 top")', () => {
  assert.deepStrictEqual(ajustarCifra({ valor: 10, sufijo: 'top' }, 'Luego arrasó en traje de baño clasificando al top 10.'), { valor: 10, prefijo: 'top ' });
});
test('una fecha no cuenta y dice "de <mes>"', () => {
  const c = ajustarCifra({ valor: 12, sufijo: 'diciembre' }, 'El sábado 12 de diciembre de 2026, Mara quedó como primera finalista.');
  assert.strictEqual(c.conteo, false); assert.strictEqual(c.sufijo, 'de diciembre');
});
test('cifra normal queda igual', () => {
  assert.deepStrictEqual(ajustarCifra({ valor: 12, sufijo: 'aspirantes' }, 'Compitieron 12 aspirantes.'), { valor: 12, sufijo: 'aspirantes' });
  assert.deepStrictEqual(ajustarCifra({ valor: 500, sufijo: '$' }, 'Pagó 500 dólares.'), { valor: 500, sufijo: '$' });
});
test('si el modelo da una palabra que no va pegada al número, se usa la pegada', () => {
  assert.deepStrictEqual(ajustarCifra({ valor: 10, sufijo: 'clasificando' }, 'Luego arrasó en traje de baño clasificando al top 10.'), { valor: 10, prefijo: 'top ' });
});
