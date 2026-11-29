const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const M = require('../edl/miniaturaCompilado');
const { encuadre } = require('../lienzo/miniatura');

test('encuadre: la cara queda en el tercio de arriba y sin salirse de la foto', () => {
  const e = encuadre({ width: 1080, height: 1920 }, { cx: 0.5, cy: 0.3, r: 0.12 }, 480, 720);
  assert.ok(e.sx >= 0 && e.sy >= 0 && e.sx + e.sw <= 1080 + 1e-6 && e.sy + e.sh <= 1920 + 1e-6);
  const yCara = (0.3 * 1920 - e.sy) / e.sh; assert.ok(yCara > 0.2 && yCara < 0.45, 'cara arriba: ' + yCara);
});

test('texto: respeta los límites del estudio y cae al respaldo si Gemini se pasa', async () => {
  const g = { titulo: 'Acoso a Conny', noticias: [{ titular: 'x' }] };
  const ok = await M.texto(g, ['Conny Garcés'], { llamar: async () => ({ entrada: 'hoy', gancho: '¡acoso!', nombres: 'Conny Garcés', simbolo: 'alerta' }) });
  assert.deepStrictEqual(ok, { entrada: 'HOY', gancho: '¡ACOSO!', nombres: 'CONNY GARCÉS', simbolo: 'alert-triangle' });
  const largo = await M.texto(g, ['Conny Garcés'], { llamar: async () => ({ gancho: 'una frase demasiado larga', simbolo: 'raro' }) });
  assert.strictEqual(largo.gancho, 'ACOSO'); assert.strictEqual(largo.simbolo, null);
});

test('texto: la franja no nombra a quien no sale en la foto', async () => {
  const g = { titulo: 'El drama de Gala Montes', noticias: [] };
  const otra = await M.texto(g, ['Doña Alegría'], { llamar: async () => ({ gancho: 'pleito', nombres: 'Gala Montes' }) });
  assert.strictEqual(otra.nombres, 'DOÑA ALEGRÍA');
  const parte = await M.texto(g, ['Gala Montes', 'Juan De Dios Pantoja'], { llamar: async () => ({ gancho: 'pleito', nombres: 'Gala y Pantoja' }) });
  assert.strictEqual(parte.nombres, 'GALA Y PANTOJA');
});

test('caras: primero la carpeta, si no Instagram; sin ninguna no se inventa', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-'));
  const lista = [{ nombre: 'A', carpeta: 'A_c' }, { nombre: 'B', carpeta: null }, { nombre: 'C', carpeta: 'C_c' }];
  const cs = await M.caras(lista, { dir, deCarpeta: c => (c === 'A_c' ? { ruta: 'a.jpg', rostro: { cx: 0.5, cy: 0.3, r: 0.1 }, fuente: 'carpeta' } : null), deInstagram: async p => (p.nombre === 'B' ? { ruta: 'b.jpg', an: { rostro: { cx: 0.5, cy: 0.3, r: 0.2 } }, fuente: 'ig' } : null) });
  assert.deepStrictEqual(cs.map(c => c.nombre), ['A', 'B']);
});
