const test = require('node:test'), assert = require('node:assert');
const G = require('../edl/gemelos');
const hechos = [
  { texto: 'Paolita Suárez confesó que sentía mucha vergüenza por lo que hizo tras ver el video' },
  { texto: 'Paolita Suárez reconoció haber levantado a su compañera bruscamente' },
  { texto: 'Casi 4 millones de personas votaron a favor de su regreso en WhatsApp' },
  { texto: 'La producción advirtió que no permitirá actos de violencia' },
  { texto: 'Reconocer una equivocación frente a los demás exige valentía', comentario: true },
  { texto: 'Las segundas oportunidades deben aprovecharse para demostrar cambio', comentario: true },
];
const a = 'Paolita Suárez levantó bruscamente a su compañera y lo reconoció. Casi 4 millones votaron por WhatsApp por su regreso. ¿Tú qué harías? Reconocer una equivocación exige valentía. La producción advirtió que no permitirá violencia, y ella confesó:';
test('detecta el mismo esqueleto y da indicaciones concretas', () => {
  const b = 'Paolita Suárez reconoció que levantó bruscamente a su compañera. Fueron 4 millones de votos en WhatsApp para su regreso. ¿Quién se atreve? Reconocer la equivocación exige valentía. La producción advirtió que no habrá violencia y ella dijo:';
  const r = G.parecido(b, a, hechos);
  assert.ok(r.some(x => /mismo dato/.test(x)) && r.some(x => /pregunta/.test(x)) && r.some(x => /comentario/.test(x)), r.join(' | '));
  const n = G.nota(a, hechos);
  assert.match(n, /abre con el dato 2/); assert.match(n, /NO hagas pregunta/); assert.match(n, /comentario 5/); assert.match(n, /ella confesó/);
});
test('un guion distinto no se marca', () => {
  const b = 'Ver su propio video la llenó de vergüenza: Paolita Suárez lo confesó sin rodeos. La producción fue clara, no permitirá violencia otra vez. Las segundas oportunidades deben aprovecharse. Millones de personas votaron por WhatsApp para que vuelva, y esto fue lo que soltó:';
  assert.deepStrictEqual(G.parecido(b, a, hechos), []);
});
