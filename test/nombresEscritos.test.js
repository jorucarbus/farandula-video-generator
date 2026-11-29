const test = require('node:test');
const assert = require('node:assert');
const NE = require('../edl/nombresEscritos');

test('sonido: lo que se oye y lo escrito caen en la misma clave', () => {
  assert.strictEqual(NE.sonido('Bella Cat'), NE.sonido('BELLAKATH'));
  assert.strictEqual(NE.sonido('Edwin Mendoza'), NE.sonido('Edwin Mendozza'));
  assert.notStrictEqual(NE.sonido('Jorge'), NE.sonido('Edwin'));
  assert.strictEqual(NE.deUsuario('@la.cukiss'), 'La Cukiss');
});

test('corregirActa: reemplaza en personas y en los hechos solo lo que suena igual', () => {
  const acta = { personas: ['Bella Cat', 'Jorge', 'Edwin Mendoza'], hechos: 'Bella Cat ganó. Edwin Mendoza perdió puntos. Jorge quedó en riesgo.' };
  const { acta: a, cambios } = NE.corregirActa(acta, ['BELLAKATH', 'Edwin Mendozza', 'La Cukiss']);
  assert.deepStrictEqual(a.personas, ['BELLAKATH', 'Jorge', 'Edwin Mendozza']);
  assert.strictEqual(a.hechos, 'BELLAKATH ganó. Edwin Mendozza perdió puntos. Jorge quedó en riesgo.');
  assert.strictEqual(cambios.length, 2);
});

test('glosario: el texto del post va primero y lleva la regla; sin datos, vacío', () => {
  const g = NE.glosario({ texto: 'Bellakath y @la.cukiss finalistas #LaMansion', menciones: ['@la.cukiss'] }, ['BELLAKATH']);
  assert.match(g, /TEXTO ESCRITO DEL POST/); assert.match(g, /REGLA DE NOMBRES/); assert.match(g, /@la\.cukiss/);
  assert.strictEqual(NE.glosario(null, []), '');
});

test('textoDelPost: saca título, descripción y menciones del JSON de yt-dlp', async () => {
  const ytdlp = async () => ({ stdout: JSON.stringify({ title: 'Bellakath gana', description: 'con @la.cukiss #LaMansionBNP', uploader_id: 'dayanechrissel', uploader: 'Dayane' }) });
  const p = await NE.textoDelPost('https://www.tiktok.com/x', { ytdlp });
  assert.deepStrictEqual(p.menciones, ['@la.cukiss', '@dayanechrissel']); assert.deepStrictEqual(p.hashtags, ['#LaMansionBNP']);
  assert.strictEqual(await NE.textoDelPost('u', { ytdlp: async () => { throw new Error('x'); } }), null);
});
