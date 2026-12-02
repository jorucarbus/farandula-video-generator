const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Carpeta temporal ANTES de requerir el gestor (no toca trabajos.json real).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gestor-parar-'));
process.env.RESPALDO_DRIVE = '0'; process.env.DATA_MOTOR_DIR = path.join(tmp, 'dm'); process.env.SELECTOR_DIR = path.join(tmp, 'sel'); process.env.SIN_SELECTOR = '1';
const S = require('../gestor/servidor');
let srv, base;
test.before(() => new Promise(r => { srv = S.app.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${srv.address().port}`; r(); }); }));
test.after(() => { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const post = async (url, cuerpo) => { const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }); return { status: r.status, j: await r.json() }; };
const esperar = async (cond, ms = 8000) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('tiempo agotado'); await new Promise(r => setTimeout(r, 50)); } };
const lento = { cmd: process.execPath, args: ['-e', 'setTimeout(()=>{}, 60000)'], titulo: 'paso lento' };

test('Parar corta el paso que corre y Reanudar lo repite', async () => {
  const t = S.encolar('prueba parar', [lento]);
  await esperar(() => t.estado === 'corriendo' && t.paso);
  await new Promise(r => setTimeout(r, 300));
  const r = await post('/api/parar', { id: t.id }); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
  await esperar(() => t.estado === 'pausado');
  assert.match(t.log, /Parado por ti/);
  const r2 = await post('/api/reanudar', { id: t.id }); assert.strictEqual(r2.status, 200);
  await esperar(() => t.estado === 'corriendo');
  await post('/api/parar', { id: t.id }); await esperar(() => t.estado === 'pausado');
});

test('Paso anterior: de distribución a carpetas, de carpetas a guion; del video parado a la última aprobación', async () => {
  const fases = [{ titulo: 'Guion', pasos: [], pausa: 'guion' }, { titulo: 'Carpetas', pasos: [], pausa: 'carpetas' }, { titulo: 'Distribución', pasos: [], pausa: 'distribucion' }, { titulo: 'Voz y video', pasos: [] }];
  const t = { id: 900, titulo: 'x', estado: 'por aprobar', pausa: 'distribucion', fase: 3, fases, log: '', nombres: [] };
  S.trabajos.push(t);
  let r = await post('/api/atras', { id: 900 }); assert.strictEqual(r.j.pausa, 'carpetas'); assert.strictEqual(t.fase, 2);
  r = await post('/api/atras', { id: 900 }); assert.strictEqual(r.j.pausa, 'guion'); assert.strictEqual(t.fase, 1);
  r = await post('/api/atras', { id: 900 }); assert.strictEqual(r.status, 400); // ya no hay nada antes del guion
  Object.assign(t, { estado: 'pausado', fase: 3, pausa: null });
  r = await post('/api/atras', { id: 900 }); assert.strictEqual(r.j.pausa, 'distribucion'); assert.strictEqual(t.estado, 'por aprobar');
  Object.assign(t, { estado: 'corriendo' });
  r = await post('/api/atras', { id: 900 }); assert.strictEqual(r.status, 400); assert.match(r.j.error || '', /páralo/);
  t.estado = 'descartado';
});
