const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const H = require('../edl/historialVigia');
const FM = require('../edl/fuentesMultiples');

function video(DM, id, { cuenta, ts, chisme, texto, vistas = 1000 }) {
  const d = path.join(DM, 'tiktok', `${cuenta}-${id}`); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'video.info.json'), JSON.stringify({ timestamp: Math.round(ts / 1000) }));
  fs.writeFileSync(path.join(d, 'analisis.json'), JSON.stringify({ url: `https://www.tiktok.com/@${cuenta}/video/${id}`, cuenta, chisme, resumen: chisme, texto, vistas, personas: [] }));
}

test('resumen de tema: busca por personas, sin tildes, en el rango de días y en orden', () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-')), ahora = Date.parse('2026-12-16T12:00:00Z');
  video(DM, 1, { cuenta: 'eddy', ts: ahora - 2 * 864e5, chisme: 'Itatí López y Jlexis se besaron.', texto: 'bla Tati López bla' });
  video(DM, 2, { cuenta: 'dayane', ts: ahora - 1 * 864e5, chisme: 'Itati Lopez borra fotos con Jay Lexis.', texto: 'bla', vistas: 9000 });
  video(DM, 3, { cuenta: 'eddy', ts: ahora - 20 * 864e5, chisme: 'Itatí López entra al reality.', texto: 'viejo' });
  video(DM, 4, { cuenta: 'eddy', ts: ahora - 1 * 864e5, chisme: 'Otro chisme de otra gente.', texto: 'nada' });
  const r = H.buscar(DM, { q: 'Itatí López, Jay Lexis', dias: 7, ahora });
  assert.deepStrictEqual(r.map(x => x.id), ['eddy-1', 'dayane-2']); // "Jlexis" cuenta por la palabra larga "lexis"
  const fuentes = FM.parsearFuentes(H.aFuentes(r));
  assert.strictEqual(fuentes.length, 3); // cronología + 2 transcripciones
  assert.match(fuentes[0].contenido, /^CRONOLOGÍA/);
  assert.ok(fuentes[0].contenido.indexOf('eddy') < fuentes[0].contenido.indexOf('dayane'));
  assert.deepStrictEqual(H.buscar(DM, { q: '', dias: 7, ahora }), []);
});
