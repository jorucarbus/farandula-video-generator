const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const R = require('../edl/rostroDeCarpeta');
const P = require('../edl/personas');

test('candidatos: cara sola, grande y nítida gana; selfie pegada, varias caras o clip no apto quedan atrás o fuera', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-')), cara = (w, n = 1) => ({ ancho: 720, alto: 1280, cuadros: [{ t: 1, caras: Array.from({ length: n }, (_, i) => ({ cx: 0.3 + i * 0.4, cy: 0.35, w, h: w * 0.56, p: 0.9 })) }] });
  const ids = ['buena', 'pegada', 'grupo', 'mala', 'chica'], ruta = id => path.join(raiz, id + '.mp4');
  for (const id of ids) fs.writeFileSync(ruta(id), 'x');
  fs.writeFileSync(path.join(raiz, 'X.clips.json'), JSON.stringify(ids.map(id => ({ id, ruta: ruta(id) }))));
  fs.writeFileSync(path.join(raiz, 'X.rostros.json'), JSON.stringify({ buena: cara(0.3), pegada: cara(0.8), grupo: cara(0.3, 2), mala: cara(0.3), chica: cara(0.08) }));
  fs.writeFileSync(path.join(raiz, 'X.calidad.json'), JSON.stringify({ buena: { puntaje: 90, nitidez: 0.5, ancho: 1080 }, pegada: { puntaje: 90, nitidez: 0.5, ancho: 1080 }, grupo: { puntaje: 90, nitidez: 0.5 }, mala: { apto: false }, chica: { puntaje: 90, nitidez: 0.5, ancho: 1080 } }));
  const k = R.candidatos('X', { raiz });
  assert.strictEqual(k[0].id, 'buena');
  assert.ok(!k.some(c => c.id === 'grupo'), 'dos caras en el cuadro: puede ser otra persona');
  assert.ok(!k.some(c => c.id === 'mala'), 'clip marcado no apto');
  assert.ok(k.findIndex(c => c.id === 'pegada') > 0, 'la selfie pegada no gana: el círculo saldría con media cara');
});

test('carpetaDePersona: por alias o nombre; un nombre que no está en ninguna carpeta no se asigna', () => {
  const cs = [{ carpeta: 'La_Cukiss', alias: ['Cookies', 'La Cukiss'] }, { carpeta: 'Edwin_Mendozza', alias: [] }];
  assert.strictEqual(P.carpetaDePersona('Cookies', cs), 'La_Cukiss');
  assert.strictEqual(P.carpetaDePersona('Edwin', cs), 'Edwin_Mendozza');
  assert.strictEqual(P.carpetaDePersona('Edwin Mendozza', cs), 'Edwin_Mendozza');
  assert.strictEqual(P.carpetaDePersona('Jorge', cs), null);
});

test('prepararPersonas: la persona con carpeta usa el cuadro de su carpeta y no busca en internet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-')), { createCanvas } = require('@napi-rs/canvas'), img = path.join(dir, 'cuadro.jpg');
  fs.writeFileSync(img, createCanvas(720, 1280).toBuffer('image/jpeg'));
  let pedido = null;
  const out = await P.prepararPersonas([{ frase: 'Cookies ganó' }], { conocidas: [{ nombre: 'Cookies Prueba Unica', rol: 'x' }], carpetas: [{ carpeta: 'Carpeta_Prueba_Xyz', alias: ['Cookies Prueba Unica'] }], deCarpeta: c => { pedido = c; return { ruta: img, fuente: 'carpeta ' + c, rostro: { cx: 0.5, cy: 0.4, r: 0.2 } }; } });
  // carpeta inventada: una carpeta real puede tener ya su cara aprobada y entonces no se pide el cuadro
  assert.strictEqual(pedido, 'Carpeta_Prueba_Xyz');
  assert.strictEqual(out.length, 1); assert.match(out[0].fuente, /carpeta Carpeta_Prueba_Xyz/);
  for (const f of fs.readdirSync(P.DIR || path.join(__dirname, '..', 'data-motor', 'personas')).filter(f => f.startsWith('cookies-prueba-unica'))) fs.unlinkSync(path.join(path.join(__dirname, '..', 'data-motor', 'personas'), f));
});
