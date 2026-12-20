const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.LOGOS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'logos-'));
const LG = require('../edl/logos');

test('logos: entidades solo con alias que están en el texto; cuentan por video', async () => {
  const texto = 'Tahiz Panus habló de Miss Grand Ecuador y de lo que pasó en Ecuavisa.';
  const ents = await LG.entidades(texto, { llamar: async () => ({ entidades: [
    { nombre: 'Miss Grand Ecuador', busqueda: 'Miss Grand International', alias: ['Miss Grand Ecuador', 'Miss Grand'] },
    { nombre: 'Teleamazonas', busqueda: 'Teleamazonas', alias: ['Teleamazonas'] }, // no está en el texto: fuera
  ] }) });
  assert.deepStrictEqual(ents.map(e => e.nombre), ['Miss Grand Ecuador']);
  let r = LG.anotar(ents, 'gestor-a', { fecha: new Date().toISOString().slice(0, 10), r: {} });
  r = LG.anotar(ents, 'gestor-a', { r }); // el gemelo no suma
  assert.strictEqual(LG.recientes(r['miss grand ecuador']), 1); assert.strictEqual(LG.toca(r['miss grand ecuador']), false);
  r = LG.anotar(ents, 'gestor-b', { r });
  assert.strictEqual(LG.toca(r['miss grand ecuador']), true, 'en 2 videos ya busca su logo');
});

test('logos: primera mención con logo, máximo 2, separados, y no en frases con tarjeta abajo', () => {
  fs.writeFileSync(path.join(LG.DIR, 'mg.png'), 'x'); fs.writeFileSync(path.join(LG.DIR, 'ev.png'), 'x');
  const r = { mg: { nombre: 'Miss Grand', alias: ['Miss Grand'], archivo: 'mg.png', videos: {} }, ev: { nombre: 'Ecuavisa', alias: ['Ecuavisa'], archivo: 'ev.png', videos: {} }, tc: { nombre: 'TC', alias: ['TC Televisión'], videos: {} } };
  const beats = ['Ella fue a Miss Grand.', 'Otra vez Miss Grand.', 'Lo dijo en TC Televisión.', 'Ecuavisa lo confirmó.', 'Nada.', 'Ecuavisa otra vez.'].map(frase => ({ frase }));
  assert.deepStrictEqual(LG.logosDelGuion(beats, { r }).map(l => [l.beat, l.nombre, l.ancla]), [[0, 'Miss Grand', 'miss'], [3, 'Ecuavisa', 'ecuavisa']]);
  assert.deepStrictEqual(LG.logosDelGuion(beats, { r, saltar: new Set([0, 3]) }).map(l => l.beat), [1, 5]);
});

test('logo animado: entra, brilla y sale sin errores', async () => {
  const { createCanvas } = require('@napi-rs/canvas'), c = createCanvas(300, 120), x = c.getContext('2d'); x.fillStyle = '#c00'; x.fillRect(0, 0, 300, 120);
  const f = path.join(LG.DIR, 'rojo.png'); fs.writeFileSync(f, c.toBuffer('image/png'));
  const el = require('../lienzo/logoAnimado').logoAnimado({ archivo: f, t0: 1, t1: 4 }); await el.preparar();
  const lienzo = createCanvas(540, 960), ctx = lienzo.getContext('2d');
  for (const t of [0, 0.3, 0.8, 2, 2.9]) el.dibujar(ctx, { t, w: 540, h: 960, u: 540 });
  const p = ctx.getImageData(270, 864, 1, 1).data; assert.ok(p[0] > 150 && p[3] > 0, 'el logo quedó dibujado en el tercio inferior');
});
