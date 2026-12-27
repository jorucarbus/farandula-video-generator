// Con poco material una toma puede volver, pero siempre OTRO pedazo suyo y nunca pegada a su salida anterior (pedido de ella, 2026-12-27).
const test = require('node:test'), assert = require('node:assert');
const { ensamblar } = require('../lienzo/ensamblador');

const armar = (ids, dur, previos) => {
  const n = 40, beats = [{ frase: Array.from({ length: n }, (_, i) => 'p' + i).join(' ') }], V = [{ t0: 0, t1: n * 0.8 }];
  const palabras = Array.from({ length: n }, (_, i) => ({ palabra: 'p' + i, t0: i * 0.8, t1: i * 0.8 + 0.6 }));
  const info = id => ({ ruta: id + '.mp4', ancho: 1080, alto: 1920, duracion: dur, rostro: { t: 1, cx: 0.5, cy: 0.3, r: 0.1 } });
  const r = ensamblar([{ beat: 1, principal: 'video', extras: [] }], beats, V, palabras, { clips: {}, montaje: { ids, info, previos } });
  return r.elementos.find(e => e.cortes).cortes;
};
const solapan = cortes => { const por = {}; for (const c of cortes) (por[c.clip] = por[c.clip] || []).push([c.ss, c.ss + (c.t1 - c.t0)]);
  return Object.values(por).some(t => t.sort((a, b) => a[0] - b[0]).some((x, i) => i && x[0] < t[i - 1][1])); };

test('al repetir una toma sale otro pedazo, sin solaparse, y no a menos de 4 cortes de su última salida', () => {
  const c = armar(['a', 'b', 'c', 'd', 'e'], 20);
  assert.ok(c.length > 5, 'hay más cortes que tomas');
  assert.ok(!solapan(c), JSON.stringify(c.map(x => [x.clip, +x.ss.toFixed(2)])));
  for (let i = 1; i < c.length; i++) assert.ok(!c.slice(Math.max(0, i - 4), i).some(x => x.clip === c[i].clip), 'toma pegada en el corte ' + i);
});

test('el gemelo no usa los segundos que ya salieron en el principal', () => {
  const previos = { a: [[0, 8]], b: [[0, 8]] }, c = armar(['a', 'b', 'c', 'd', 'e'], 20, previos);
  for (const x of c.filter(x => /^[ab]\.mp4$/.test(x.clip))) assert.ok(x.ss >= 8.2, x.clip + ' en ' + x.ss);
});
