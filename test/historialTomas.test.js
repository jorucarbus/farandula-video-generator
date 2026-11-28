const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const HT = require('../edl/historialTomas');

test('rotar: primero las tomas que no se han usado; registrar: al agotar la carpeta empieza otro ciclo', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ht-')), 'h.json'), ids = ['a', 'b', 'c', 'd'];
  assert.deepStrictEqual(HT.rotar('X', ids, { h: {} }), ['a', 'b', 'c', 'd'], 'sin historial: el orden de calidad se respeta');
  HT.registrar([{ carpeta: 'X', id: 'a' }, { carpeta: 'X', id: 'b' }], { archivo: f, totales: { X: 4 } });
  assert.deepStrictEqual(HT.rotar('X', ids, { h: HT.cargar(f) }), ['c', 'd', 'a', 'b'], 'el gemelo (o el próximo video) empieza por lo que no salió');
  HT.registrar([{ carpeta: 'X', id: 'c' }, { carpeta: 'X', id: 'd' }], { archivo: f, totales: { X: 4 } });
  const h = HT.cargar(f); assert.deepStrictEqual(h.X.ciclo, [], 'se agotaron las 4: nuevo ciclo'); assert.strictEqual(h.X.vueltas, 1); assert.strictEqual(h.X.usos.a, 1);
  HT.registrar([{ carpeta: 'X', id: 'd' }], { archivo: f, totales: { X: 4 } });
  assert.deepStrictEqual(HT.rotar('X', ids, { h: HT.cargar(f) }), ['a', 'b', 'c', 'd'].filter(x => x !== 'd').concat('d'), 'en el ciclo nuevo, d ya salió y va al final');
});

test('clipsDeOtros.planificar: el reparto aprobado a mano manda y no llama a Gemini', async () => {
  const CO = require('../edl/clipsDeOtros'), beats = [{ frase: 'Primera frase de Otra Persona.' }, { frase: 'Segunda frase sin nombres.' }, { frase: 'Tercera frase de Otra Persona.' }];
  const et = {}; for (let i = 0; i < 6; i++) et['t' + i] = { id: 't' + i, tipo: 'accion', descripcion: 'otra persona hablando frase', rostro: { r: 0.3, t: 1 }, personas: 1, duracion: 8, fecha: '2026-01-01' };
  let llamo = false;
  const r = await CO.planificar({ asignar: async () => { llamo = true; return new Map(); }, manual: new Map([[0, 'Otra'], [1, 'Principal'], [2, 'Otra']]), beats, personas: [{ nombre: 'Otra Persona', carpeta: 'Otra' }], protagonista: ['Principal'], carpetasLocales: ['Otra', 'Principal'], cargar: () => ({ etiquetas: et, duraciones: {}, calidad: {} }), tiempos: [{ t0: 0, t1: 3 }, { t0: 3, t1: 6 }, { t0: 6, t1: 9 }] });
  assert.strictEqual(llamo, false); assert.deepStrictEqual([...r.carpetaPorFrase.keys()].sort(), [0, 2], 'la frase 2 la dejó el usuario en la principal: no recibe tomas de otra carpeta');
});
