const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');

// ---- edl/insertos.js (tus links)
const IN = require('../edl/insertos');
test('insertos: limpia links, calcula «cerca» y descarta lo que no es link', () => {
  const l = IN.limpiar([{ url: 'https://www.tiktok.com/@x/video/1', palabra: 3, desde: 2 }, { url: 'hola' }, { url: 'https://youtu.be/abc', palabra: 999 }], 'Dalia renovó su contrato con el CNB hasta el 2027.');
  assert.equal(l.length, 2); assert.equal(l[0].cerca, 'contrato con el cnb'); assert.equal(l[0].desde, 2); assert.equal(l[1].palabra, 9);
  assert.equal(l[0].dura, 2.5); assert.equal(l[0].pos, 'tarjeta'); assert.match(l[0].id, /^link-[0-9a-f]{10}$/);
  const m = IN.limpiar([{ id: l[0].id, url: 'https://a.com/v', dura: 9, pos: 'completa', desde: -3 }, { url: 'https://a.com/w', dura: 0.1, pos: 'raro' }], 'uno dos');
  assert.equal(m[0].id, l[0].id); assert.equal(m[0].dura, 3); assert.equal(m[0].pos, 'completa'); assert.equal(m[0].desde, 0); assert.equal(m[1].dura, 0.5); assert.equal(m[1].pos, 'tarjeta');
});
test('insertos: el link entra en el segundo exacto de su palabra (la aparición más cercana)', () => {
  const pals = 'el contrato dice que el contrato vence en agosto'.split(' ').map((palabra, i) => ({ palabra, t0: i * 0.5 }));
  assert.equal(IN.tiempoPara(pals, { cerca: 'el contrato', palabra: 4 }), 2);
  assert.equal(IN.tiempoPara(pals, { cerca: 'el contrato', palabra: 0 }), 0);
  assert.equal(IN.tiempoPara(pals, { cerca: 'no esta', palabra: 8 }), 4);
});
test('insertos: el link cae en la frase de sus palabras, aunque el guion se haya editado antes', () => {
  const beats = ['Primera frase de prueba.', 'Dalia renovó su contrato con el CNB.', 'Y se fue a Miami.'].map(frase => ({ frase }));
  assert.equal(IN.frasePara(beats, { cerca: 'contrato con el cnb', palabra: 0 }), 1);
  assert.equal(IN.frasePara(beats, { cerca: 'no existe esto', palabra: 12 }), 2);
});
test('insertos: preparar baja una vez y no frena el video si un link falla', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ins-')), src = path.join(d, 'bajado.mp4'); let bajadas = 0;
  const g = { beats: [{ frase: 'Hola a todos.' }, { frase: 'Dalia renovó su contrato.' }], insertos: IN.limpiar([{ url: 'https://a.com/v', palabra: 4 }, { url: 'https://b.com/roto', palabra: 0 }], 'Hola a todos. Dalia renovó su contrato.') };
  const bajar = async url => { if (url.includes('roto')) throw new Error('404'); bajadas++; fs.writeFileSync(src, 'x'); return src; };
  const convertir = async (a, b) => fs.copyFileSync(a, b);
  const r = await IN.preparar(g, d, { log: () => {}, bajar, duracionDe: async () => 10, convertir });
  assert.equal(r.length, 1); assert.equal(r[0].dura, 2.5); assert.equal(r[0].pos, 'tarjeta'); assert.ok(fs.existsSync(r[0].ruta));
  await IN.preparar(g, d, { log: () => {}, bajar, duracionDe: async () => 10, convertir }); assert.equal(bajadas, 1);
});

// ---- edl/vozPrevia.js
const VP = require('../edl/vozPrevia');
test('voz previa: preparar fuerza la voz gratis y terminar la deja lista', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-')); fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ canal: 'Chismex', script: 'Un guion de prueba bastante largo para leer.', voz: 'eleven' }));
  const p = VP.preparar(d); assert.equal(JSON.parse(fs.readFileSync(VP.rutas(d).guion, 'utf8')).voz, 'gratis'); assert.equal(VP.estado(d).estado, 'haciendo');
  fs.writeFileSync(p.args[p.args.indexOf('--audio') + 1], 'mp3'); fs.writeFileSync(p.args[p.args.indexOf('--palabras') + 1], JSON.stringify({ duracion: 3, palabras: [{ w: 'Un', s: 0, e: 0.2 }] }));
  assert.ok(VP.terminar(d, true)); const e = VP.estado(d, 'Un guion de prueba bastante largo para leer.'); assert.equal(e.estado, 'lista'); assert.equal(e.actual, true); assert.equal(e.duracion, 3);
});
test('voz previa: se usa en el video solo si toca voz gratis y el guion es el mismo', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-')), script = 'Un guion de prueba bastante largo para leer.'; fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ canal: 'Chismex', script }));
  const p = VP.preparar(d); fs.writeFileSync(p.args[p.args.indexOf('--audio') + 1], 'mp3'); fs.writeFileSync(p.args[p.args.indexOf('--palabras') + 1], '{"duracion":1,"palabras":[]}'); VP.terminar(d, true);
  const audio = path.join(d, 'final.mp3'), palabras = path.join(d, 'palabras.json');
  assert.equal(await VP.promover(d, { script }, { toca: false, audio, palabras }), false);
  assert.equal(await VP.promover(d, { script: 'otro texto distinto' }, { toca: true, audio, palabras }), false);
  assert.equal(await VP.promover(d, { script }, { toca: true, audio, palabras }), true); assert.ok(fs.existsSync(audio) && fs.existsSync(palabras));
});
test('voz previa: la de un intento fallido no se usa', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-')), script = 'Un guion de prueba bastante largo para leer.'; fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ script }));
  VP.preparar(d); VP.terminar(d, false, 'la voz local leyó mal'); assert.equal(VP.estado(d).estado, 'error');
  assert.equal(await VP.promover(d, { script }, { toca: true, audio: path.join(d, 'a.mp3'), palabras: path.join(d, 'p.json') }), false);
});

// ---- gestor/public/lineaTiempo.js (la parte sin pantalla)
const ctx = { window: {}, document: {}, console }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'gestor', 'public', 'lineaTiempo.js'), 'utf8'), ctx);
const LT = ctx.window.lineaDeTiempo.interno;
test('línea de tiempo: lee marcas y palabras de la narración', () => {
  const L = LT.leer('Dalia habló claro.\n\n[GANCHO: «no voy a renunciar»]\n\nY luego se fue.');
  assert.equal(L.marcas.length, 1); assert.equal(L.marcas[0].tipo, 'GANCHO'); assert.equal(L.marcas[0].k, 3); assert.deepEqual(L.pals.map(p => p.w), ['Dalia', 'habló', 'claro.', 'Y', 'luego', 'se', 'fue.']);
});
test('línea de tiempo: mover una marca la deja antes de la palabra elegida sin tocar la narración', () => {
  const t = 'Dalia habló claro.\n\n[GANCHO: «no voy a renunciar»]\n\nY luego se fue.', n = LT.moverMarca(t, 0, 5);
  assert.equal(LT.leer(n).marcas[0].k, 5); assert.equal(LT.narracion(n), LT.narracion(t));
  const c = LT.moverMarca('Uno dos tres [CITA] cuatro.', 0, 1); assert.equal(c, 'Uno [CITA] dos tres cuatro.');
  assert.equal(LT.leer(LT.moverMarca(t, 0, 99)).marcas[0].k, 7);
});
test('línea de tiempo: alinea palabras con la voz aunque la voz diga los números distinto', () => {
  const pals = LT.leer('Hasta el 2027 sigue firme.').pals, voz = [['Hasta', 0, .3], ['el', .3, .4], ['dos', .4, .6], ['mil', .6, .8], ['veintisiete', .8, 1.2], ['sigue', 1.3, 1.6], ['firme.', 1.6, 2]].map(([w, s, e]) => ({ w, s, e }));
  const t = LT.alinear(pals, voz); assert.equal(t.length, 5); assert.equal(t[0].s, 0); assert.equal(t[3].s, 1.3); assert.equal(t[4].s, 1.6); assert.ok(t.every(x => x && x.e >= x.s));
});

test('letras: un link que ella eligió no se descarta por letras encima', () => {
  const LET = require('../edl/letrasEnToma');
  assert.equal(LET.exenta('insertos'), true);
  assert.equal(LET.exenta('Dalia_Bucaram'), false);
});

// ---- edl/citaLink.js (la cita que pegas por link)
const CL = require('../edl/citaLink');
const habla = (txt, t = 0, paso = 0.4) => txt.split(' ').map((w, i) => ({ w, s: t + i * paso, e: t + i * paso + 0.3 }));
test('cita por link: si todo lo hablado cabe se toma entero; si no, el tramo que más se parece al guion', () => {
  const corto = habla('yo no renuncio a mi corona');
  assert.deepEqual(CL.elegirTramo(corto, 'x'), { t0: 0, t1: corto[corto.length - 1].e });
  const largo = [...habla('hoy desayuné con mi familia y luego fui al gimnasio con mis amigas.', 0), ...habla('mi contrato con el concurso sigue vigente hasta agosto.', 30)];
  const t = CL.elegirTramo(largo, 'Dalia dijo que su contrato con el concurso sigue vigente', 10);
  assert.equal(t.t0, 30); assert.ok(t.t1 <= 40);
});
test('cita por link: la marca va tras la oración que más se parece', () => {
  const g = 'Dalia habló en TikTok. Dijo que su contrato sigue vigente. Nadie lo esperaba.';
  const c = CL.lugarEnTexto(g, 'mi contrato sigue vigente hasta agosto');
  assert.equal(CL.ponerMarca(g, c), 'Dalia habló en TikTok. Dijo que su contrato sigue vigente. [CITA] Nadie lo esperaba.');
  assert.equal(CL.lugarEnTexto(g, 'nada que ver'), 'Dalia habló en TikTok.'.length);
});
test('cita por link: tramo a mano dentro del video, mínimo 1 s', () => {
  assert.deepEqual(CL.limpiarTramo(-2, 8.456, 7), { t0: 0, t1: 7 });
  assert.throws(() => CL.limpiarTramo(3, 3.5, 10));
  assert.equal(CL.rotulo('https://www.tiktok.com/@dalia/video/1'), 'TIKTOK · @dalia');
});
test('cita por link: con voces deja la carpeta como la de un en vivo; sin voces no hay cita', async () => {
  const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-')), src = path.join(DM, 'b.mp4');
  const bajar = async () => { fs.writeFileSync(src, 'x'); return src; }, convertir = async (a, b) => fs.copyFileSync(a, b);
  const r = await CL.preparar(DM, 'https://www.tiktok.com/@dalia/video/1', { bajar, convertir, escuchar: async () => ({ duracion: 5, palabras: habla('mi contrato sigue vigente hasta agosto') }) });
  assert.equal(r.habla, true); const c = JSON.parse(fs.readFileSync(path.join(DM, 'en-vivos', r.dir, 'citas.json'), 'utf8')).citas[0];
  assert.equal(c.id, 'cita-link'); assert.match(c.texto, /contrato/); assert.ok(fs.existsSync(path.join(DM, 'en-vivos', r.dir, 'video.mp4')));
  const r2 = await CL.preparar(DM, 'https://www.tiktok.com/@dalia/video/2', { bajar, convertir, escuchar: async () => ({ duracion: 5, palabras: habla('uy') }) });
  assert.equal(r2.habla, false); assert.ok(!fs.existsSync(path.join(DM, 'en-vivos', r2.dir, 'citas.json')));
});

test('varias citas por link: [CITA] y [CITA 2] se marcan y se leen en su lugar', () => {
  const NC = require('../envivo/noticiaCita');
  const g = { script: 'Uno dos tres. Cuatro cinco seis. Siete ocho nueve.', cita: { caracter: 14, texto: '' }, citasExtra: [{ caracter: 32, texto: '' }] };
  const m = NC.guionMarcado(g); assert.equal(m, 'Uno dos tres. [CITA] Cuatro cinco seis. [CITA 2] Siete ocho nueve.');
  const r = NC.leerGuionMarcado(m.replace(' [CITA 2]', '') + ' [CITA 2]', g.cita, g.citasExtra);
  assert.equal(r.script, g.script); assert.equal(r.extras[0].caracter, g.script.length); assert.equal(NC.quitarMarca(m), g.script);
});

test('guion: una frase repetida que sobrevive a los reintentos se quita (las preguntas no)', () => {
  const P = require('../edl/pautaGuion');
  const r = P.quitarDuplicadas('La partida marca el cierre de esta etapa juntos. Ella lloró al despedirse. La partida marca el cierre de esta etapa juntos. ¿Qué pasará? ¿Qué pasará?');
  assert.equal(r.quitadas.length, 1); assert.match(r.script, /¿Qué pasará\? ¿Qué pasará\?$/);
  assert.equal(P.quitarDuplicadas('Uno dos tres cuatro. Cinco seis siete ocho.').quitadas.length, 0);
});

test('modo trama: pide las conexiones y deja entrar hasta 10 hechos, incluida la familia que habló del asunto', async () => {
  const I = require('../edl/investigarHechos'); let pedido = null;
  const buscar = async (m, o) => { pedido = o; return { citas: [{ titulo: 'Extra' }], hechos: ['La esposa de Gerardo Morán negó todo en Teleamazonas', 'El hermano de Eli Segovia publicó una foto del concierto', 'Una amiga de la cantante respondió en Instagram', 'El manager confirmó la gira en Guayaquil', 'La madre del artista habló en radio Canela', 'El exnovio escribió un mensaje en TikTok', 'Un productor aseguró que grabaron un dueto', 'La prima comentó en Facebook sobre la pelea', 'El abogado declaró ante la prensa en Quito', 'Una vecina contó lo del hotel en Cuenca', 'El hijo mayor reaccionó con un video corto', 'Su representante dijo que habrá comunicado'].map(texto => ({ texto, fuente: 'Extra', corroborado: true })) }; };
  const r = await I.investigarHechos([{ texto: 'Eli Segovia y Gerardo Morán aparecieron juntos.' }], { trama: true, buscar });
  assert.equal(pedido.trama, true); assert.ok(r.nuevos.length > I.MAX_NUEVOS && r.nuevos.length <= I.MAX_TRAMA);
});

test('resaltar objeto: la frase nombra el objeto y solo se marca si se ve quieto en los dos cuadros', () => {
  const O = require('../edl/objetoEnClip');
  assert.equal(O.objetoDeFrase('Le regaló un anillo de diamantes.'), 'anillo'); assert.equal(O.objetoDeFrase('Nadie lo esperaba.'), null);
  assert.ok(O.cajaFirme({ hay: true, cajas: [{ x: 0.4, y: 0.5, w: 0.1, h: 0.08 }, { x: 0.41, y: 0.51, w: 0.1, h: 0.08 }] }));
  assert.equal(O.cajaFirme({ hay: true, cajas: [{ x: 0.1, y: 0.5, w: 0.1, h: 0.08 }, { x: 0.5, y: 0.5, w: 0.1, h: 0.08 }] }), null); // se movió
  assert.equal(O.cajaFirme({ hay: false }), null);
});
