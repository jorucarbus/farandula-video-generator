const test = require('node:test'), assert = require('node:assert/strict');
const NC = require('../envivo/noticiaCita');

const pal = (txt, desde = 0, paso = 0.5) => txt.split(' ').map((w, i) => ({ w, s: +(desde + i * paso).toFixed(2), e: +(desde + i * paso + 0.4).toFixed(2) }));

test('textoFuente marca la cita entre « » y avisa que es transcripción', () => {
  const palabras = [...pal('hola a todos hoy les cuento', 0), ...pal('nadie me apoyó nunca', 10), ...pal('gracias por estar', 20)];
  const t = NC.textoFuente({ fuente: { nombre: 'Dalia', titulo: 'En vivo' }, palabras }, { t0: 10, t1: 11.9 });
  assert.match(t, /Transcripción automática/); assert.match(t, /cuento «nadie me apoyó nunca» gracias/);
});

test('textoFuente achica la ventana si el texto es largo', () => {
  const palabras = Array.from({ length: 6000 }, (_, i) => ({ w: 'palabra' + i, s: i, e: i + 0.5 }));
  const t = NC.textoFuente({ fuente: {}, palabras }, { t0: 3000, t1: 3002 }, { maxCaracteres: 5000 });
  assert.ok(t.length < 5400); assert.match(t, /«palabra3000/);
});

test('puntoDeInsercion: tras la frase con dos puntos', () => {
  const s = 'Dalia rompió el silencio. Y en su en vivo lo dijo sin filtro: Después de eso nadie se quedó callado. Fin.';
  const p = NC.puntoDeInsercion(s, { texto: 'nada' });
  assert.equal(p.motivo, 'después de los dos puntos'); assert.ok(s.slice(0, p.caracter).trim().endsWith('sin filtro:')); assert.equal(p.palabrasAntes, 13);
});

test('puntoDeInsercion sin dos puntos: frase más parecida, nunca después de la última', () => {
  const s = 'La reina habló de su corona. Pidió apoyo para los talentos ecuatorianos. Todos reaccionaron.';
  const p = NC.puntoDeInsercion(s, { texto: 'apoyemos a los talentos ecuatorianos', tema: 'apoyo' });
  assert.match(p.motivo, /más parecida/); assert.equal(s.slice(0, p.caracter).trim(), 'La reina habló de su corona. Pidió apoyo para los talentos ecuatorianos.');
  const q = NC.puntoDeInsercion('Uno dos. Tres cuatro sobre talentos.', { texto: 'talentos' });
  assert.equal(q.palabrasAntes, 2);
});

test('tiempoDeCorte cae en el silencio entre palabras', () => {
  const voz = { duracion: 4, palabras: [{ w: 'Lo', s: 0, e: 0.3 }, { w: 'dijo:', s: 0.35, e: 0.8 }, { w: 'Después', s: 1.4, e: 1.9 }, { w: 'nada.', s: 2, e: 2.4 }] };
  assert.equal(NC.tiempoDeCorte('Lo dijo: Después nada.', voz, 2), 0.92);
  assert.equal(NC.tiempoDeCorte('Lo dijo: Después nada.', voz, 0), 0);
});

test('bloquesCita: hasta 3 palabras, corta en pausas, tiempos relativos', () => {
  const b = NC.bloquesCita([...pal('uno dos tres cuatro', 100), ...pal('cinco', 103)], 99.5);
  assert.deepEqual(b.map(x => x.texto), ['uno dos tres', 'cuatro', 'cinco']);
  assert.equal(b[0].t0, 0.5);
});

test('assCita escapa llaves y lleva rótulo y margen', () => {
  const a = NC.assCita([{ t0: 0, t1: 1, texto: 'hola {x}' }], { rotulo: 'En vivo · Dalia', margen: 400 });
  assert.match(a, /HOLA X/); assert.match(a, /EN VIVO · DALIA/); assert.match(a, /,90,90,400,1/);
});

test('margenSubtitulos: debajo de un video horizontal, zona segura si llena la pantalla', () => {
  assert.equal(NC.margenSubtitulos(1920, 1080), 666);
  assert.equal(NC.margenSubtitulos(1028, 1080), 403);
  assert.equal(NC.margenSubtitulos(1080, 1920), 560);
});

test('recorteDeBordes toma el último crop y descarta casi todo el cuadro', () => {
  assert.equal(NC.recorteDeBordes('x crop=1000:1080:400:0\ny crop=1028:1080:446:0', 1920, 1080), 'crop=1028:1080:446:0');
  assert.equal(NC.recorteDeBordes('crop=1920:1072:0:4', 1920, 1080), null);
  assert.equal(NC.recorteDeBordes('nada', 1920, 1080), null);
  assert.equal(NC.recorteDeBordes('crop=1818:958:102:122', 1920, 1080, 0.7), null, 'estudio oscuro de un podcast');
});

test('argsEmpalmeVarios: un clip en medio, o gancho al abrir y remate al cerrar sin cola', () => {
  const c = { grabacion: 'g.mkv', desde: 100, dura: 7, ass: 'c.ass', ganancia: -3 }, f = a => a[a.indexOf('-filter_complex') + 1], base = { narrado: 'n.mp4', fontsdir: 'x', salida: 's.mp4' };
  const a = NC.argsEmpalmeVarios({ ...base, fin: 60, clips: [{ ...c, tc: 12.5, recorte: 'crop=10:10:0:0' }] });
  assert.match(f(a), /\[nv0\]\[na0\]\[cv0\]\[ca0\]\[nvz\]\[naz\]concat=n=3/); assert.match(f(a), /crop=10:10:0:0,split/); assert.match(f(a), /volume=-3.0dB/);
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 4), ['-ss', '100', '-t', '7']);
  const b = f(NC.argsEmpalmeVarios({ ...base, fin: 40, clips: [{ ...c, tc: 1 / 30 }, { ...c, tc: 20 }, { ...c, tc: 40 }] }));
  assert.match(b, /\[nv0\]\[na0\]\[cv0\]\[ca0\]\[nv1\]\[na1\]\[cv1\]\[ca1\]\[nv2\]\[na2\]\[cv2\]\[ca2\]concat=n=6/);
});

test('instruccionCita pide dos puntos y no repetir la cita', () => {
  const t = NC.instruccionCita({ texto: 'x'.repeat(400) }, 'Dalia');
  assert.match(t, /dos puntos/); assert.match(t, /NO escribas/); assert.ok(t.length < 700);
});

test('asegurarDosPuntos: agrega «así lo contó:» a la frase más parecida si falta', () => {
  const s = 'Ganó la corona. Confesó que lloró en el camerino antes del final. Nadie lo esperaba.';
  const a = NC.asegurarDosPuntos(s, { texto: 'yo estaba llorando en el camerino orando' });
  assert.ok(a.cambiado); assert.equal(a.script, 'Ganó la corona. Confesó que lloró en el camerino antes del final, y así lo contó: Nadie lo esperaba.');
  assert.equal(NC.puntoDeInsercion(a.script, { texto: 'x' }).motivo, 'después de los dos puntos');
  const b = NC.asegurarDosPuntos('Lo dijo así: Y siguió. Fin.', { texto: 'x' }); assert.ok(!b.cambiado);
  const c = NC.asegurarDosPuntos('¿Lloró en el camerino? Sí. Fin.', { texto: 'llorando camerino' }); assert.match(c.script, /camerino\? Así lo contó: Sí/);
});

test('marca [CITA]: se muestra, se quita al aprobar y si se mueve manda', () => {
  const s = 'Ganó la corona. Lo contó así: Nadie lo esperaba. Fin.';
  const m = NC.marcarCita(s, { texto: 'x' });
  assert.equal(m, 'Ganó la corona. Lo contó así: [CITA] Nadie lo esperaba. Fin.');
  assert.equal(NC.quitarMarca(m), s);
  const movido = 'Ganó la corona. [CITA] Lo contó así: Nadie lo esperaba. Fin.', i = movido.indexOf('[CITA]');
  const caracter = NC.quitarMarca(movido.slice(0, i)).length, p = NC.puntoDeInsercion(s, { texto: 'x', caracter });
  assert.equal(p.motivo, 'donde lo marcaste'); assert.equal(s.slice(0, p.caracter), 'Ganó la corona.'); assert.equal(p.palabrasAntes, 3);
});
