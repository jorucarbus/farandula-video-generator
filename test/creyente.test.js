'use strict';
const test = require('node:test'), assert = require('node:assert');
const C = require('../gestor/creyente');
const V = require('../vozLocal');

test('solo los videos creyente se aprueban solos', async () => {
  const llamadas = [];
  const r = await C.revisar([{ id: 1, estado: 'por aprobar', pausa: 'guion', fase: 1 }], { pedir: async u => llamadas.push(u), leerApi: async () => ({}) });
  assert.deepStrictEqual(r, []); assert.strictEqual(llamadas.length, 0);
});

test('creyente: guion con voz gratis, carpetas propuestas, reparto; una sola vez por pausa', async () => {
  const llamadas = [], avisos = [];
  const pedir = async (u, b) => { llamadas.push([u, b]); return {}; };
  const leerApi = async () => ({ videos: [{ nombre: 'n1', propuesta: { protagonista: { carpeta: 'Mara_Topic' }, otras: [{ carpeta: 'La_Cukiss', segura: true }, { carpeta: 'Dudosa', segura: false }] } }] });
  const ts = [{ id: 1, creyente: true, estado: 'por aprobar', pausa: 'guion', fase: 1 }, { id: 2, creyente: true, estado: 'por aprobar', pausa: 'carpetas', fase: 2 }, { id: 3, creyente: true, estado: 'por aprobar', pausa: 'distribucion', fase: 3 }, { id: 4, creyente: true, estado: 'corriendo', fase: 1 }];
  assert.ok(C.pendiente(ts[0])); assert.ok(!C.pendiente(ts[3]));
  await C.revisar(ts, { pedir, leerApi, avisar: t => avisos.push(t) });
  assert.deepStrictEqual(llamadas.map(x => x[0]), ['/api/voz', '/api/aprobar-guion', '/api/aprobar-carpetas', '/api/aprobar-distribucion']);
  assert.strictEqual(llamadas[0][1].voz, 'gratis');
  assert.deepStrictEqual(llamadas[2][1].carpetas, { n1: { protagonista: 'Mara_Topic', otras: ['La_Cukiss'] } });
  assert.ok(!C.pendiente(ts[0]), 'ya intentado: el teléfono puede pedirlo si falló');
  await C.revisar(ts, { pedir, leerApi }); assert.strictEqual(llamadas.length, 4, 'no se aprueba dos veces');
  assert.strictEqual(avisos.length, 0);
});

test('creyente sin carpeta principal: avisa y no aprueba', async () => {
  const llamadas = [], avisos = [];
  await C.revisar([{ id: 9, creyente: true, estado: 'por aprobar', pausa: 'carpetas', fase: 2 }], { pedir: async u => llamadas.push(u), leerApi: async () => ({ videos: [{ nombre: 'n9', propuesta: {} }] }), avisar: t => avisos.push(t) });
  assert.strictEqual(llamadas.length, 0); assert.strictEqual(avisos.length, 1); assert.match(avisos[0], /#9/);
});

test('voz forzada gratis gana a ElevenLabs elegido', () => {
  assert.strictEqual(V.toca({ script: 'x', voz: 'eleven' }, 'Chismex Picante', { VOZ_FORZADA: 'gratis' }), true);
  assert.strictEqual(V.toca({ script: 'x', voz: 'eleven' }, 'Chismex Picante', {}), false);
});
