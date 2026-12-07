const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { lanzarOculto } = require('../herramientas/lanzar-oculto');

test('lanzarOculto: corre el programa, guarda su salida y pasa su código de salida', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oculto-')), 'a b.log'), fd = fs.openSync(f, 'a');
  const h = lanzarOculto(process.execPath, ['-e', 'console.log("hola " + process.argv[1]); console.error("ay"); process.exitCode = 3', 'dos palabras'], { salida: fd });
  fs.closeSync(fd); assert.ok(h.pid);
  h.ref(); const codigo = await new Promise(r => h.on('close', r));
  assert.strictEqual(codigo, 3); const t = fs.readFileSync(f, 'utf8'); assert.match(t, /hola dos palabras/); assert.match(t, /ay/);
});
