const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const CA = require('../edl/carasAprobadas');
const P = require('../edl/personas');

test('aprobar / ninguna: la cara aprobada de la carpeta sirve para la persona (por su carpeta) y "ninguna es" la deja sin foto', () => {
  const carpeta = 'Prueba_Caras_' + process.pid, s = CA.slugCarpeta(carpeta), dir = path.join(CA.DIR, 'candidatas', s);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'c0.jpg'), 'x'); fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify([{ i: 0, rostro: { cx: 0.5, cy: 0.3, r: 0.2 }, origen: 'clip a' }]));
  try {
    assert.strictEqual(CA.estado(carpeta).estado, 'pendiente');
    assert.strictEqual(CA.aprobar(carpeta, 0).estado, 'aprobada');
    const ap = P.fotoAprobada('Apodo Cualquiera', carpeta); // la persona se nombra distinto que su carpeta (Cookies → La_Cukiss)
    assert.ok(ap && ap.an && ap.an.rostro.r === 0.2);
    assert.strictEqual(P.sinFoto('Apodo Cualquiera', carpeta), false);
    assert.strictEqual(CA.marcarNinguna(carpeta).estado, 'ninguna');
    assert.strictEqual(P.fotoAprobada('Apodo Cualquiera', carpeta), null);
    assert.strictEqual(P.sinFoto('Apodo Cualquiera', carpeta), true);
    assert.throws(() => CA.aprobar('../malo', 0));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    for (const f of [`${s}.jpg`, `${s}.rostro.json`, `${s}.ninguna.json`]) fs.rmSync(path.join(CA.DIR, f), { force: true });
  }
});

test('prepararPersonas: sin cara aprobada no usa la carpeta ni adivina en Instagram: anota que falta para pedírsela', async () => {
  let pedidoIG = null; const viejo = process.env.DATA_MOTOR_DIR; process.env.DATA_MOTOR_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'faltan-'));
  try {
    const out = await P.prepararPersonas([{ frase: 'x' }], { conocidas: [{ nombre: 'Persona Sin Aprobar Zz', rol: 'x' }], carpetas: [{ carpeta: 'Carpeta_Zz', alias: ['Persona Sin Aprobar Zz'] }], deInstagram: async p => { pedidoIG = p.nombre; return null; } });
    assert.strictEqual(pedidoIG, null, 'ya no se busca en Instagram');
    assert.strictEqual(out.length, 0, 'tampoco Wikipedia con un nombre inventado');
    assert.ok(require('../edl/caraLocal').faltan()['persona sin aprobar zz'], 'queda anotada para pedirle fotos');
  } finally { if (viejo === undefined) delete process.env.DATA_MOTOR_DIR; else process.env.DATA_MOTOR_DIR = viejo; }
});
