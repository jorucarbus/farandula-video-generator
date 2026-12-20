const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const T = require('../gestor/tiempos');

test('tiempos: pone hora a cada línea, junta líneas partidas y resume los pasos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiempos-')), c = T.crear(dir);
  c.pasoEmpieza(7, 'Guion · noticia-a-video');
  c.salida(7, 'hola\nmedia lí'); c.salida(7, 'nea\n\n');
  c.cierraPaso(7); c.espera(7, 'por tu aprobación (guion)', new Date(Date.now() - 125000).toISOString());
  c.resumen(7);
  const txt = fs.readFileSync(path.join(dir, 'trabajo-7.log'), 'utf8');
  assert.match(txt, /\d\d:\d\d:\d\d hola\n/);
  assert.match(txt, /\d\d:\d\d:\d\d media línea\n/);
  assert.match(txt, /termina \(0 s\): Guion/);
  assert.match(txt, /esperó 2 min 0[45] s por tu aprobación/);
  assert.match(txt, /RESUMEN máquina 0 s: Guion · noticia-a-video 0 s/);
  assert.strictEqual(T.dur(61000), '1 min 01 s');
});
