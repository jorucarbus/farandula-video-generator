const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { extraerCitas, ubicarCita, bloquesDeTexto, ventanas, mmss, aSegundos } = require('../envivo/citas');
const { argsYtDlp, archivoGrabado } = require('../envivo/grabar');
const { tramo, argsRecorte } = require('../envivo/recortar');

// Transcripción falsa: una palabra cada 0,5 s.
const trans = texto => { const w = texto.split(' '); return { duracion: w.length / 2, palabras: w.map((x, i) => ({ w: x, s: i / 2, e: i / 2 + 0.4 })) }; };
const RELLENO = Array.from({ length: 60 }, (_, i) => 'bla' + i).join(' ');
const FRASE = 'yo nunca le pedí plata a Ronald y él lo sabe muy bien';
const T = trans(`${RELLENO} ${FRASE} ${RELLENO}`);

test('ubicarCita: encuentra la frase literal y toma t0/t1 de Whisper', () => {
  const u = ubicarCita(FRASE, T.palabras);
  assert.equal(u.literal, 1); assert.equal(u.t0, 30); assert.equal(u.t1, 36.4);
  assert.equal(u.texto, FRASE);
});
test('ubicarCita: tolera tildes, mayúsculas y un error de oído; con "cerca" busca en la ventana', () => {
  const u = ubicarCita('Yo NUNCA le pedí plata a Ronal y él lo sabe muy bien', T.palabras, { cerca: 31 });
  assert.ok(u.literal >= 0.9); assert.equal(u.t0, 30);
});
test('ubicarCita: una paráfrasis queda poco literal', () => {
  const u = ubicarCita('jamás le solicité dinero a ese señor porque es tacaño', T.palabras);
  assert.ok(!u || u.literal < 0.5);
});

test('extraerCitas: descarta inventadas, cortas y solapadas; ordena por puntaje; no usa red', async () => {
  const llamar = async (prompt, texto) => {
    assert.match(texto, /^En vivo de: Leidy\. País: ecuador/); assert.match(texto, /\[0:20] /);
    return [
      { cita: FRASE, aprox: '0:30', tema: 'plata', motivo: 'acusa', personas: ['Ronald'], puntaje: 7 },
      { cita: 'esto nunca lo dijo nadie en este en vivo de hoy', aprox: '0:10', tema: 'x', puntaje: 9 },
      { cita: 'plata a Ronald y él lo sabe', aprox: '0:33', tema: 'repetida', puntaje: 6 },
      { cita: 'bla1 bla2', aprox: '0:00', tema: 'corta', puntaje: 5 },
    ];
  };
  const r = await extraerCitas(T, { llamar, nombre: 'Leidy', pais: 'ecuador' });
  assert.equal(r.citas.length, 1);
  assert.deepEqual({ id: r.citas[0].id, t0: r.citas[0].t0, personas: r.citas[0].personas }, { id: 'cita-01', t0: 30, personas: ['Ronald'] });
  const motivos = r.descartadas.map(d => d.motivo);
  assert.equal(motivos.length, 3);
  assert.ok(motivos.includes('demasiado corta') && motivos.includes('se solapa con otra'));
  assert.ok(motivos.some(m => /literal|no aparece/.test(m)));
});
test('extraerCitas: casi sin voz no llama al modelo', async () => {
  let llamado = false;
  const r = await extraerCitas(trans('hola hola'), { llamar: async () => { llamado = true; return []; } });
  assert.equal(llamado, false); assert.equal(r.citas.length, 0);
});

test('bloques y ventanas: marcas cada ~20 s y llamadas de ~40 min', () => {
  const b = bloquesDeTexto(T.palabras);
  assert.equal(b[0].t0, 0); assert.ok(b[1].t0 >= 20);
  const largo = { palabras: Array.from({ length: 6000 }, (_, i) => ({ w: 'p', s: i, e: i + 0.5 })) };
  assert.equal(ventanas(largo.palabras).length, 3);
  assert.equal(mmss(3725), '1:02:05'); assert.equal(aSegundos('1:02:05'), 3725); assert.equal(aSegundos('12:34'), 754); assert.equal(aSegundos('x'), null);
});

test('yt-dlp: mejor video+audio; en vivo con mpegts; VOD cortado por tramo', () => {
  const vod = argsYtDlp('https://y/v', 'C:/x/video', { hastaMinutos: 2 });
  assert.deepEqual(vod.slice(vod.indexOf('-f'), vod.indexOf('-f') + 2), ['-f', 'bv*+ba/b']);
  assert.ok(vod.includes('*0-120')); assert.ok(!vod.includes('--hls-use-mpegts'));
  const vivo = argsYtDlp('https://y/v', 'C:/x/video', { enVivo: true, desdeInicio: true, hastaMinutos: 2 });
  assert.ok(vivo.includes('--hls-use-mpegts') && vivo.includes('--live-from-start') && !vivo.includes('--download-sections'));
  assert.equal(vivo[vivo.indexOf('--downloader-args') + 1], 'ffmpeg_o:-t 120');
  assert.ok(!argsYtDlp('u', 'd', { enVivo: true }).includes('--downloader-args'));
  assert.equal(vivo[vivo.length - 1], 'https://y/v');
});
test('archivoGrabado: reconoce el video final, ignora las partes .fNNN y rescata un .part de un en vivo cortado', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'envivo-'));
  fs.writeFileSync(path.join(d, 'video.f137.mp4'), 'x'); fs.writeFileSync(path.join(d, 'video.info.json'), '{}');
  assert.equal(archivoGrabado(path.join(d, 'video')), null);
  fs.writeFileSync(path.join(d, 'video.mp4.part'), 'xxxx');
  assert.equal(path.basename(archivoGrabado(path.join(d, 'video'))), 'video.mp4');
  fs.rmSync(d, { recursive: true, force: true });
});

test('recorte: margen antes/después sin pasarse del inicio ni del final; re-codifica', () => {
  assert.deepEqual(tramo(10, 14), { desde: 9.65, dura: 4.85 });
  assert.deepEqual(tramo(0.1, 3, { duracionTotal: 3.2 }), { desde: 0, dura: 3.2 });
  const a = argsRecorte('v.mkv', 'c.mp4', { desde: 9.65, dura: 4.85 });
  assert.ok(a.indexOf('-ss') < a.indexOf('-i')); assert.ok(a.includes('libx264') && !a.includes('copy'));
});
test('yt-dlp: --ffmpeg-location solo con ruta completa (con "ffmpeg" a secas yt-dlp no une video y audio)', () => {
  assert.ok(!argsYtDlp('u', 'd', { ffmpeg: 'ffmpeg' }).includes('--ffmpeg-location'));
  const a = argsYtDlp('u', 'd', { ffmpeg: 'C:/ff/ffmpeg.exe' });
  assert.equal(a[a.indexOf('--ffmpeg-location') + 1], 'C:/ff/ffmpeg.exe');
});
test('tiempos: se recorta el silencio que Whisper le pega a la primera/última palabra', () => {
  const { inicioReal, finReal } = require('../envivo/citas');
  assert.equal(inicioReal({ w: '¿En', s: 69.06, e: 70.3 }), 69.87);
  assert.equal(inicioReal({ w: 'internacional', s: 60.1, e: 61.2 }), 60.1);
  assert.equal(finReal({ w: 'no', s: 10, e: 11.26 }), 10.43);
  const p = [...T.palabras]; p[60] = { w: 'yo', s: 28.0, e: 30.4 };
  assert.equal(ubicarCita(FRASE, p).t0, 29.97);
});
test('recorte: el margen no mete la palabra vecina, pero deja un mínimo', () => {
  assert.deepEqual(tramo(10, 14, { libreAntes: 9.9, libreDespues: 14.2 }), { desde: 9.88, dura: 4.32 });
  assert.deepEqual(tramo(10, 14, { libreAntes: 5, libreDespues: 20 }), { desde: 9.65, dura: 4.85 });
  const u = ubicarCita(FRASE, T.palabras);
  assert.equal(u.libreAntes, 29.9); assert.equal(u.libreDespues, 36.5);
});
