const test = require('node:test'), assert = require('node:assert');
const GH = require('../envivo/grupoHistorias');
const ls = [
  { ruta: 'x/202612102238_1.mp4', habla: true, dice: '¿Nos vamos para Colombia o te quieres quedar?', escrito: '', resumen: 'habla con Cintia' },
  { ruta: 'x/202612110244_2.mp4', habla: false, dice: '', escrito: 'Cintia decidió quedarse', resumen: 'texto' },
  { ruta: 'x/202612101735_3.mp4', habla: true, dice: 'Soy fan de Marvel', escrito: '', resumen: 'Avengers' },
];
test('agrupa por tema sin repetir historias y descarta índices raros', async () => {
  const gs = await GH.agrupar(ls, { llamar: async () => ({ grupos: [{ tema: 'Avengers', historias: [3] }, { tema: 'Cintia se queda', historias: [1, 2, 2, 9] }, { tema: 'repetida', historias: [1] }] }) });
  assert.deepStrictEqual(gs.map(g => [g.tema, g.historias]), [['Cintia se queda', [0, 1]], ['Avengers', [2]]]);
});
test('si alguien habla sale como cita (con lo escrito en la indicación); si no, desde el texto literal', () => {
  const p = GH.plan([ls[0], ls[1]], 'Yeferson Cossio');
  assert.strictEqual(p.tipo, 'cita'); assert.strictEqual(p.hablan.length, 1); assert.match(p.indicacion, /escribió en pantalla «Cintia decidió quedarse»/); assert.match(p.indicacion, /17:38/);
  const q = GH.plan([ls[1]], 'Yeferson Cossio'); assert.strictEqual(q.tipo, 'texto'); assert.match(q.texto, /Historias de Instagram de Yeferson Cossio/);
});
