const test = require('node:test');
const assert = require('node:assert');
const { plan, MIN } = require('../scripts/material');

test('busca a quien no tiene carpeta y a quien tiene pocos clips; no a quien ya tiene', () => {
  const guion = { script: 'Carlos Rivera y Cynthia Rodríguez ya son papás. Lo celebró Karla Bustillos.', personas: [{ nombre: 'Carlos Rivera' }, { nombre: 'Cynthia Rodríguez' }, { nombre: 'Karla Bustillos' }] };
  const lectura = { acta: { personas: ['Carlos Rivera', 'Cynthia Rodríguez', 'Karla Bustillos'] } };
  const carpetas = ['Cynthia_Rodriguez', 'Karla_Bustillos'], clips = { Cynthia_Rodriguez: 2, Karla_Bustillos: 40 };
  const r = plan({ guion, lectura, carpetas, clipsDe: c => clips[c] || 0 });
  const busca = r.buscar.map(x => x.nombre).sort();
  assert.ok(busca.includes('Carlos Rivera'));
  assert.ok(!busca.some(n => /Karla/.test(n)));
  assert.ok(r.buscar.every(x => x.clips < MIN));
});
