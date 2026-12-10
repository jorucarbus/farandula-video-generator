const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const A = require('../envivo/ajusteCita'), { crearAvisos } = require('../gestor/enVivoTelegram');

// «Hola a todos. Hoy les cuento algo, que nadie sabe. Me separé de Juan, y estoy feliz. Gracias por venir.» una palabra cada 0,4 s
const frase = 'Hola a todos. Hoy les cuento algo, que nadie sabe. Me separé de Juan, y estoy feliz. Gracias por venir.'.split(' ');
const P = frase.map((w, i) => ({ w, s: 10 + i * 0.4 + (i >= 4 ? 0.5 : 0), e: 10 + i * 0.4 + 0.3 + (i >= 4 ? 0.5 : 0) }));
const cita = { t0: P[10].s, t1: P[16].e }; // «Me separé de Juan, y estoy feliz.»

test('ajustar: agrega y quita de frase en frase, y nunca deja menos de 4 palabras', () => {
  assert.equal(A.ajustar(P, cita, 'ini', -1).texto, 'que nadie sabe. Me separé de Juan, y estoy feliz.');
  assert.equal(A.ajustar(P, cita, 'fin', 1).texto, 'Me separé de Juan, y estoy feliz. Gracias por venir.');
  assert.match(A.ajustar(P, cita, 'ini', 1).texto, /^Juan, y estoy feliz\.$/);
  assert.equal(A.ajustar(P, cita, 'fin', -1).texto, 'Me separé de Juan,');
  assert.throws(() => A.ajustar(P, { t0: P[13].s, t1: P[16].e }, 'ini', 1), /mínimo/);
  const n = A.ajustar(P, cita, 'fin', 1); assert.ok(Math.abs(n.t1 - P[19].e) < 0.002); assert.equal(n.libreDespues, null); assert.equal(n.libreAntes, P[9].e);
});
test('ajustar: no pasa de lo grabado (un podcast solo tiene el tramo bajado)', () => {
  assert.throws(() => A.ajustar(P, cita, 'ini', -1, { desde: P[10].s - 0.2 }), /no hay más grabado antes/);
  assert.throws(() => A.ajustar(P, cita, 'fin', 1, { hasta: P[16].e + 0.2 }), /no hay más grabado después/);
});
test('aplicar guarda el original una sola vez', () => {
  const c = { t0: 1, t1: 2, texto: 'a', duracion: 1 }; A.aplicar(c, { t0: 0.5, t1: 2, texto: 'b', duracion: 1.5 }); A.aplicar(c, { t0: 0.2, t1: 2, texto: 'c', duracion: 1.8 });
  assert.deepEqual(c.original, { t0: 1, t1: 2, texto: 'a', duracion: 1 }); assert.equal(c.texto, 'c'); assert.ok(c.ajustada);
});
test('audio de la tarjeta: mismo tramo y márgenes que el corte', () => {
  const a = A.argsAudio('v.mkv', 'o.ogg', { desde: 3.2, dura: 5 }); assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 2), ['-ss', '3.2']); assert.ok(a.includes('libopus'));
});

test('Telegram: la tarjeta va con audio y «➕ Agregar después» la manda de nuevo más larga', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, async () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'ajuste-')), dir = path.join(DM, 'en-vivos', 'ev'); fs.mkdirSync(dir, { recursive: true });
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=64x64:d=22', '-f', 'lavfi', '-i', 'sine=d=22', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', path.join(dir, 'video.mkv')]);
  fs.writeFileSync(path.join(dir, 'transcripcion.json'), JSON.stringify({ palabras: P }));
  fs.writeFileSync(path.join(dir, 'citas.json'), JSON.stringify({ citas: [{ id: 'cita-01', ...cita, texto: 'Me separé de Juan, y estoy feliz.', duracion: 3, puntaje: 5 }] }));
  const st = {}, env = [], resp = [];
  const av = crearAvisos({ DM, estado: () => st, guardar: () => {}, enviar: async (m, c) => { env.push({ m, c }); return { message_id: env.length }; }, accion: async () => ({}) });
  await av.avisar({ carpeta: 'ev', nombre: 'X', pais: 'ecuador', estado: 'listo' });
  assert.equal(env[1].m, 'sendVoice'); assert.ok(fs.statSync(path.join(dir, 'recortes', 'cita-01.ogg')).size > 500);
  const b = env[1].c.reply_markup.inline_keyboard.flat().find(x => x.text === '➕ Agregar después'), p = b.callback_data.split(':');
  assert.ok(await av.alBoton(p[0], p, { message: { message_id: 2 } }, t => resp.push(t)));
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')).citas[0];
  assert.equal(c.texto, 'Me separé de Juan, y estoy feliz. Gracias por venir.'); assert.equal(c.original.texto, 'Me separé de Juan, y estoy feliz.');
  assert.equal(env[2].m, 'sendVoice'); assert.match(env[2].c.caption, /\(ajustada\).*Gracias por venir/s); assert.deepEqual(env[3], { m: 'deleteMessage', c: { message_id: 2 } }); assert.match(resp[0], /Ahora dura \d+ s/);
});
