const test = require('node:test'), assert = require('node:assert/strict'), N = require('../edl/nombresRepetidos');
const MAL = 'Bellakath confrontó a Alejandra Gaxiola en La Mansión. Bellakath cuestionó a Alejandra por llorar. Alejandra dijo que viene de la pobreza. Bellakath le pidió no victimizarse. Bellakath le lanzó una crítica:', P = ['Bellakath', 'Alejandra Gaxiola'];
const BIEN = 'Bellakath confrontó a Alejandra Gaxiola en La Mansión y le reclamó por llorar. La otra respondió que viene de la pobreza, pero no la conmovió. Le pidió no victimizarse más y cerró con esta crítica:';
test('detecta el nombre machacado y deja en paz un guion normal', () => { assert.equal(N.detectar(MAL, P)[0].nombre, 'Bellakath'); assert.deepEqual(N.detectar(BIEN, P), []); });
test('sin repetición no gasta; acepta la mejora y rechaza si agrega nombres, pierde el cierre o falla el largo', async () => {
  await N.variar(BIEN, P, { llamar: () => assert.fail('no debe llamar') });
  const con = g => N.variar(MAL, P, { llamar: async () => ({ guion: g }) });
  assert.equal((await con(BIEN)).script, BIEN); assert.equal((await con(BIEN.replace(/:$/, '.'))).cambiado, false); assert.equal((await con(BIEN.replace('La otra', 'Entonces Karely'))).cambiado, false); assert.equal((await con('Bellakath peleó:')).script, MAL);
});
