const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../envivo/cronologia');

test('inicioDe: momento exacto o la hora del título (Ecuador)', () => {
  assert.strictEqual(C.inicioDe({ momento: '2026-12-10T17:28:00-06:00' }), Date.parse('2026-12-10T23:28:00Z'));
  assert.strictEqual(C.inicioDe({ titulo: 'LA MANSIÓN VIP | DÍA 33 2026-12-10 15:24' }), Date.parse('2026-12-10T20:24:00Z'));
  assert.strictEqual(C.inicioDe({ titulo: 'sin hora' }), null);
});

test('horaArchivo: nombre de gallery-dl en UTC', () => {
  assert.strictEqual(C.horaArchivo('C:/x/202612101530_123.jpg'), Date.parse('2026-12-10T15:30:00Z'));
  assert.strictEqual(C.horaArchivo('foto.jpg'), null);
});

test('armar: junta fuentes, ordena y filtra sin tildes', () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'crono-'));
  try {
    const ev = path.join(DM, 'en-vivos', 'a'); fs.mkdirSync(ev, { recursive: true });
    fs.writeFileSync(path.join(ev, 'citas.json'), JSON.stringify({ fuente: { nombre: 'La Mansión VIP', momento: '2026-12-10T10:00:00-06:00' }, citas: [{ id: 'cita-01', t0: 120, tema: 'Cintia pide perdón', texto: 'perdón', personas: ['Cintia'] }] }));
    const pod = path.join(DM, 'en-vivos', 'b'); fs.mkdirSync(pod);
    fs.writeFileSync(path.join(pod, 'citas.json'), JSON.stringify({ fuente: { tipo: 'podcast', nombre: 'El Pabellón', publicado: '2026-12-08' }, citas: [{ id: 'cita-01', tema: 'Anécdota' }] }));
    const tt = path.join(DM, 'tiktok', 'cuenta-1'); fs.mkdirSync(tt, { recursive: true });
    fs.writeFileSync(path.join(tt, 'analisis.json'), JSON.stringify({ cuenta: 'cuenta', chisme: 'Paolita regresa a la mansión', personas: ['Paolita'] }));
    fs.writeFileSync(path.join(tt, 'video.info.json'), JSON.stringify({ timestamp: Date.parse('2026-12-10T22:00:00Z') / 1000 }));
    const l = C.armar(DM);
    assert.deepStrictEqual(l.map(e => e.fuente), ['tiktok', 'en vivo', 'podcast']);
    assert.strictEqual(l[1].t, Date.parse('2026-12-10T16:02:00Z'));
    assert.strictEqual(l[2].soloDia, true);
    assert.deepStrictEqual(C.armar(DM, { buscar: 'MANSION' }).map(e => e.fuente), ['tiktok', 'en vivo']);
    assert.strictEqual(C.armar(DM, { dias: 1, ahora: Date.parse('2026-12-11T00:00:00Z') }).length, 2);
  } finally { fs.rmSync(DM, { recursive: true, force: true }); }
});
