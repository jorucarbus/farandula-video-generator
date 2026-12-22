'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../gestor/creyente');
const V = require('../vozLocal');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crey-')), 'creyente.json');

test('apagado: no aprueba nada', async () => {
  const archivo = tmp(), llamadas = [];
  const r = await C.revisar([{ id: 1, estado: 'por aprobar', pausa: 'guion', fase: 1 }], { archivo, pedir: async (u) => llamadas.push(u), leerApi: async () => ({}) });
  assert.deepStrictEqual(r, []); assert.strictEqual(llamadas.length, 0);
});

test('prendido: guion con voz gratis, carpetas propuestas, reparto; una sola vez por pausa', async () => {
  const archivo = tmp(); C.fijar(true, { archivo });
  const llamadas = [], avisos = [];
  const pedir = async (u, b) => { llamadas.push([u, b]); return {}; };
  const leerApi = async () => ({ videos: [{ nombre: 'n1', propuesta: { protagonista: { carpeta: 'Mara_Topic' }, otras: [{ carpeta: 'La_Cukiss', segura: true }, { carpeta: 'Dudosa', segura: false }] } }] });
  const ts = [{ id: 1, estado: 'por aprobar', pausa: 'guion', fase: 1 }, { id: 2, estado: 'por aprobar', pausa: 'carpetas', fase: 2 }, { id: 3, estado: 'por aprobar', pausa: 'distribucion', fase: 3 }, { id: 4, estado: 'corriendo', fase: 1 }];
  await C.revisar(ts, { archivo, pedir, leerApi, avisar: t => avisos.push(t) });
  assert.deepStrictEqual(llamadas.map(x => x[0]), ['/api/voz', '/api/aprobar-guion', '/api/aprobar-carpetas', '/api/aprobar-distribucion']);
  assert.strictEqual(llamadas[0][1].voz, 'gratis');
  assert.deepStrictEqual(llamadas[2][1].carpetas, { n1: { protagonista: 'Mara_Topic', otras: ['La_Cukiss'] } });
  await C.revisar(ts, { archivo, pedir, leerApi }); assert.strictEqual(llamadas.length, 4, 'no se aprueba dos veces');
  assert.strictEqual(avisos.length, 0);
});

test('prendido: sin carpeta principal avisa y no aprueba', async () => {
  const archivo = tmp(); C.fijar(true, { archivo });
  const llamadas = [], avisos = [];
  await C.revisar([{ id: 9, estado: 'por aprobar', pausa: 'carpetas', fase: 2 }], { archivo, pedir: async u => llamadas.push(u), leerApi: async () => ({ videos: [{ nombre: 'n9', propuesta: {} }] }), avisar: t => avisos.push(t) });
  assert.strictEqual(llamadas.length, 0); assert.strictEqual(avisos.length, 1); assert.match(avisos[0], /#9/);
  C.fijar(false, { archivo });
});

test('voz forzada gratis gana a ElevenLabs elegido', () => {
  assert.strictEqual(V.toca({ script: 'x', voz: 'eleven' }, 'Chismex Picante', { VOZ_FORZADA: 'gratis' }), true);
  assert.strictEqual(V.toca({ script: 'x', voz: 'eleven' }, 'Chismex Picante', {}), false);
});
