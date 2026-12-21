'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const PC = require('../edl/protocoloCarpetas');

const CARPETAS = ['La_Cukiss', 'Hot_Spanish', 'Jay_Lexis', 'TONY_AGUIRRE', 'Josselyn_Jimenez_Sabrosura'];
const ALIAS = { cookies: { carpeta: 'La_Cukiss' }, jlexis: { carpeta: 'Jay_Lexis' }, 'jay alexis': { carpeta: 'Jay_Lexis' }, 'la sabrosura': { carpeta: 'Josselyn_Jimenez_Sabrosura' } };

test('carpetaDeNombre: por palabras, por apodo registrado y escrito junto', () => {
  assert.strictEqual(PC.carpetaDeNombre('Jay Lexis', CARPETAS, ALIAS), 'Jay_Lexis');
  assert.strictEqual(PC.carpetaDeNombre('Cookies', CARPETAS, ALIAS), 'La_Cukiss');
  assert.strictEqual(PC.carpetaDeNombre('La Sabrosura', CARPETAS, ALIAS), 'Josselyn_Jimenez_Sabrosura');
  assert.strictEqual(PC.carpetaDeNombre('HotSpanish', CARPETAS, ALIAS), 'Hot_Spanish');
  assert.strictEqual(PC.carpetaDeNombre('Gaby Freire', CARPETAS, ALIAS), null);
});

test('estado: apodos de la misma persona salen como una sola, con menciones sumadas y espera compartida', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proto-'));
  const guion = (id, personas) => { fs.mkdirSync(path.join(dir, id)); fs.writeFileSync(path.join(dir, id, 'guion.json'), JSON.stringify({ personas })); };
  const hoy = Date.parse('2026-12-21T18:00:00Z');
  guion('gestor-2026-12-20-aaa', ['Jlexis', 'Cookies']); guion('gestor-2026-12-19-bbb', ['Jay Alexis', 'La Cukiss']); guion('gestor-2026-12-18-ccc', ['Jay Lexis', 'Gaby Freire']);
  const reg = { jlexis: { nombre: 'Jlexis', protocolo: { ultima: '2026-12-21T15:00:00Z', vueltas: 3 } } };
  const l = PC.estado({ dirNoticias: dir, reg, hoy, carpetaDe: n => PC.carpetaDeNombre(n, CARPETAS, ALIAS), clipsDe: () => [] });
  const jay = l.filter(p => p.carpeta === 'Jay_Lexis'), cuk = l.filter(p => p.carpeta === 'La_Cukiss');
  assert.strictEqual(jay.length, 1); assert.strictEqual(jay[0].nombre, 'Jay Lexis'); assert.strictEqual(jay[0].menciones, 3); assert.strictEqual(jay[0].espera, true);
  assert.strictEqual(cuk.length, 1); assert.strictEqual(cuk[0].nombre, 'La Cukiss'); assert.strictEqual(cuk[0].menciones, 2); assert.deepStrictEqual(cuk[0].apodos, ['Cookies']);
  assert.ok(l.some(p => p.nombre === 'Gaby Freire' && p.carpeta === null));
  fs.rmSync(dir, { recursive: true, force: true });
});
