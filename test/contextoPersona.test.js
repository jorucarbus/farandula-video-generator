const test = require('node:test'), assert = require('node:assert');
const CP = require('../edl/contextoPersona');
test('separa lo de hoy (lecturas de creadores) de los antecedentes, y el gemelo entra por los antecedentes', () => {
  const t = Date.parse('2026-12-11T20:00:00Z');
  const armar = () => [
    { t: t - 3600e3, fuente: 'tiktok', quien: '@eddy', texto: 'Carlos Alberto fue mojado en el jacuzzi y usado para trapear por no limpiar', detalle: 'Le dieron la bienvenida mojándolo; todos se reían.' },
    { t: t - 86400e3, fuente: 'tiktok', quien: '@dayane', texto: 'Carlos Alberto se negó a limpiar y ya lo habían mojaron otra vez por el aseo' },
    { t: t - 90000e3, fuente: 'tiktok', quien: '@dayane', texto: 'Carlos Alberto retó a Deiby Ruiz a hincarse por Katy Cardona' },
    { t: t - 99000e3, fuente: 'tiktok', quien: '@eddy', texto: 'Carlos Alberto nació en Puebla y estudió para limpiar autos' },
    { t: t - 99000e3, fuente: 'ficha', quien: 'Mansión', texto: 'Carlos Alberto entró a limpiar el día uno' },
    { t: t + 7200e3, fuente: 'tiktok', quien: '@x', texto: 'Algo que pasó después' },
  ];
  const c = CP.contexto('DM', ['Carlos Alberto'], ['A Carlos Alberto lo mojaron en el jacuzzi y lo usaron para trapear por no limpiar'], { ahora: t, armar });
  assert.strictEqual(c.lecturas.length, 1); assert.match(c.lecturas[0], /bienvenida/);
  assert.strictEqual(c.antecedentes.length, 1); assert.match(c.antecedentes[0], /aseo/); // sin el reto a Deiby (otro tema), sin biografía, sin fichas
  assert.match(CP.bloque(c, { gemelo: true, persona: 'Carlos Alberto' }), /ESTE ES TU MATIZ/);
  assert.match(CP.bloque(c, { persona: 'Carlos Alberto' }), /como mucho UNO/);
  assert.match(CP.bloque(c), /NO lo conviertas en humillación/);
});
