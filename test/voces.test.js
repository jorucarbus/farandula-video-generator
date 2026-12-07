const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const VOC = require('../envivo/voces'), NC = require('../envivo/noticiaCita'), C = require('../envivo/citas');
const pal = (t, paso = 0.4) => t.split(' ').map((w, i) => ({ w, s: i * paso, e: i * paso + 0.3 }));

function episodio(texto, letras, voces = [], nombre = 'Pod', id = 'ep1', raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'voces-'))) {
  const dir = path.join(raiz, 'en-vivos', id), tr = { duracion: 60, fuente: { tipo: 'podcast', nombre, invitado: 'Ana Paz', publicado: '2020-01-01' }, palabras: pal(texto) };
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'transcripcion.json'), JSON.stringify(tr));
  if (letras) fs.writeFileSync(path.join(dir, 'voces.json'), JSON.stringify({ participantes: { invitados: ['Ana Paz'], conductores: ['Leo'] }, voces, porPalabra: letras }));
  return { dir, raiz, tr };
}
const voz = (id, nombre = '', huella = [1, 0, 0]) => ({ id, nombre, origen: '', huella, muestras: [], segundos: 10 });

test('suavizar: el relevo cae donde empieza la frase; una pregunta sin voz clara no se regala', () => {
  const s = (t, l) => VOC.suavizar(pal(t), l);
  assert.equal(s('se me vinieron De hecho tengo el video', 'BBBBAAAA'), 'BBBAAAAA');
  assert.equal(s('vengo poniéndole los cachos con la vecina. No, pues tiene', 'CC--B---AA'), 'CCCCCCCAAA');
  assert.equal(s('ayer fui al cine sola', 'AA-AA'), 'AAAAA');
  assert.equal(s('me operaron ¿El video? Sí, tengo', 'AA--AA'), 'AA--AA');
});

test('reconocer: solo si se parece mucho a una voz nombrada y no a otra', () => {
  const con = [{ nombre: 'Leo', huella: [1, 0, 0] }, { nombre: 'Max', huella: [0, 1, 0] }];
  const r = VOC.reconocer([voz('A', '', [0.95, 0.1, 0.1]), voz('B', '', [0.7, 0.7, 0]), voz('C', '', [0, 0, 1])], con);
  assert.deepEqual(r.map(x => x.nombre), ['Leo', '', '']); assert.equal(r[0].origen, 'recordada');
});

test('nombrar se recuerda por podcast y se puede corregir; participantes proponen conductores', () => {
  const { dir, raiz } = episodio('Hola a todos', 'AAB', [voz('A'), voz('B')]);
  VOC.nombrar(dir, 'A', 'Leo'); VOC.nombrar(dir, 'A', 'Max');
  assert.deepEqual(VOC.memoriaDe(dir, 'POD').voces.map(x => x.nombre), ['Max']);
  VOC.ponerParticipantes(dir, { invitados: 'Ana Paz', conductores: 'Leo, Max' });
  const otro = episodio('Hola', null, [], 'Pod', 'ep2', raiz);
  assert.deepEqual(VOC.participantesDe(otro.dir, otro.tr.fuente), { invitados: ['Ana Paz'], conductores: ['Leo', 'Max'] });
  VOC.nombrar(dir, 'A', ''); assert.equal(VOC.memoriaDe(dir, 'Pod').voces.length, 0);
  VOC.corregirParte(dir, 0, 1, '-'); assert.equal(VOC.leer(dir).porPalabra, '--B');
  assert.throws(() => VOC.corregirParte(dir, 0, 9, 'A')); assert.throws(() => VOC.corregirParte(dir, 0, 1, 'Z'));
});

test('cita en diálogo: texto, guion y subtítulos atribuyen a cada quien lo suyo', () => {
  const { dir, tr } = episodio('yo no perdono eso ¿Y la vecina? No sé bien quizás', 'AAAABBB-AAA', [voz('A', 'Ana Paz'), voz('B')]);
  const cita = { id: 'cita-01', t0: 0, t1: 4.4, texto: 'x' }, [d] = VOC.decorar(dir, [cita]);
  assert.equal(d.esDialogo, true); assert.equal(d.habla.nombre, 'Ana Paz');
  VOC.ponerVoces(tr, VOC.leer(dir)); const ts = VOC.turnos(VOC.deCita(tr.palabras, cita));
  const f = NC.textoFuente(tr, cita, { persona: 'Ana Paz' }); assert.match(f, /\[Ana Paz\] yo no perdono eso \[Voz B\] ¿Y la vecina\? \[¿\?\] No/); assert.doesNotMatch(f, /NO separa/);
  const ins = NC.instruccionCita(cita, 'Ana Paz', tr.fuente, undefined, ts); assert.match(ins, /otra persona: «¿Y la vecina\?»/); assert.match(ins, /alguien: «No»/);
  const bl = NC.pintarVoces(NC.bloquesCita(tr.palabras, 0), 'Ana Paz'); assert.ok(bl.every(b => b.color));
  const b = bl.find(x => x.v === 'B'), ass = NC.assCita(bl); assert.equal(b.nombre, ''); assert.notEqual(b.color, bl[0].color); assert.match(ass, /ANA PAZ\\N/); assert.doesNotMatch(ass, /VOZ B/);
});

test('una sola voz: subtítulos de siempre', () => {
  const { dir, tr } = episodio('yo no perdono eso', 'AAAA', [voz('A', 'Ana Paz')]); VOC.ponerVoces(tr, VOC.leer(dir));
  assert.ok(NC.pintarVoces(NC.bloquesCita(tr.palabras, 0), 'Ana Paz').every(b => !b.color));
});

test('Gemini recibe las voces marcadas y una cita con etiquetas copiadas igual se ubica', async () => {
  const t = 'yo nunca le voy a perdonar lo que me hizo ese señor ¿Y qué te hizo? Me dejó plantada el día de mi boda con todos', n = t.split(' ').length, i = t.split(' ').indexOf('¿Y');
  const { dir, tr } = episodio(t, 'A'.repeat(i) + 'BBBB' + 'A'.repeat(n - i - 4), [voz('A', 'Ana Paz'), voz('B')]); VOC.ponerVoces(tr, VOC.leer(dir));
  let visto; const r = await C.extraerCitas(tr, { podcast: { invitado: 'Ana Paz' }, llamar: async (p, x) => { visto = p + x; return [{ cita: 'lo que me hizo ese señor [Voz B] ¿Y qué te hizo? [Ana Paz] Me dejó plantada', aprox: '0:00', puntaje: 9 }]; } });
  assert.match(visto, /\[Voz B\] ¿Y qué te hizo\? \[Ana Paz\]/); assert.match(visto, /DIÁLOGO corto/); assert.doesNotMatch(visto, /UNA sola persona:/);
  assert.equal(r.citas.length, 1); assert.equal(r.citas[0].literal, 1);
});

test('separar: sin audio usa los tramos, deja fuera lo no analizado y no rompe si falla', async () => {
  const { dir, tr } = episodio('uno dos tres cuatro cinco seis', null); fs.mkdirSync(path.join(dir, 'tramos')); fs.writeFileSync(path.join(dir, 'tramos', 'cita-01.mkv'), '');
  fs.writeFileSync(path.join(dir, 'tramos.json'), JSON.stringify({ 'cita-01': { archivo: 'cita-01.mkv', desde: 0.7 } })); fs.writeFileSync(path.join(dir, 'citas.json'), JSON.stringify({ citas: [{ id: 'cita-01', t0: 1, t1: 2 }] }));
  const ejecutar = async (cmd, a) => { if (!/voces\.py$/.test(a[0])) return ''; const p = JSON.parse(fs.readFileSync(a[1])); assert.equal(p.audios[0].desde, 0.7); fs.writeFileSync(a[2], JSON.stringify({ voces: [{ id: 'A', huella: [1], muestras: [{ audio: 0, a: 0, b: 2 }] }], palabras: p.palabras.map(() => ({ v: 'A' })) })); return ''; };
  const v = await VOC.separar(dir, { ejecutar }); assert.equal(v.porPalabra, '..AAAA'); assert.deepEqual(v.voces[0].muestras, ['A-1.mp3']);
  await assert.rejects(VOC.separar(dir, { ejecutar: async () => { throw new Error('x'); } })); assert.equal(VOC.leer(dir).porPalabra, '..AAAA'); assert.equal(tr.palabras.length, 6);
});

test('nombres mal oídos: salen como los escribe la dueña en palabras, diálogo y guion', () => {
  const G = VOC.leerGrafias('Kreizivoy = Crazy Boy, Creasy Boy, Craizyboy; Luisao = Luis Sao, Luisado');
  assert.equal(VOC.corregirGrafias('Y CRAZY BOY, con luisado y #Crazyboy. Los luisados no', G), 'Y Kreizivoy, con Luisao y #Kreizivoy. Los luisados no');
  const { dir, tr } = episodio('Yo soy Crazy Boy, dijo Luis Sao ayer', 'AAAABBBB', [voz('A'), voz('B')]); VOC.cambiarMemoria(dir, 'Pod', p => { p.grafias = G; });
  VOC.preparar(tr, dir); assert.equal(tr.palabras.map(p => p.w).join(' '), 'Yo soy Kreizivoy, dijo Luisao ayer'); assert.ok(Math.abs(tr.palabras[2].e - 1.5) < 1e-6);
  assert.deepEqual(VOC.turnos(tr.palabras).map(t => [t.desde, t.hasta]), [[0, 3], [4, 7]]);
});
