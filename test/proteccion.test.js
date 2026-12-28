const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'prot-')); process.env.DATA_MOTOR_DIR = DM;
const P = require('../edl/proteccion'), { ensamblar } = require('../lienzo/ensamblador');
test.after(() => fs.rmSync(DM, { recursive: true, force: true }));
const sesion = (cfg, proteger, x = {}) => P.crearSesion({ activas: Object.keys(cfg), deCarpeta: c => cfg[c] || null, proteger, ...x });

test('protección por carpeta: niveles, modo y cambios por toma; apagarla conserva los cambios', () => {
  assert.equal(P.crearSesion({ activas: ['Ana'] }), null);
  P.guardar('Ana', { nivel: 'siempre' }); assert.equal(P.de('Ana').modo, 'sticker');
  P.cambiarToma('Ana', 'x1', 'descartar'); P.guardar('Ana', { nivel: null }); assert.equal(P.de('Ana'), null); assert.equal(P.config().Ana.tomas.x1, 'descartar');
  assert.throws(() => P.guardar('../x/y', { nivel: 'siempre' })); assert.throws(() => P.guardar('Ana', { nivel: 'otro' })); assert.throws(() => P.cambiarToma('Ana', '../x', 'blur'));
});

test('si el análisis falla, la toma se descarta y no queda guardada', () => {
  const r = P.protegerToma({ carpeta: 'Ana', id: 'a', ruta: 'x.mp4', ss: 0, nivel: 'siempre', modo: 'sticker', cortar: () => true, ejecutar: () => ({ estado: 'descartada', motivo: 'no se pudo analizar', fallo: 'x' }) });
  assert.equal(r.estado, 'descartada'); assert.deepEqual(P.resumen('Ana'), {});
  assert.equal(P.protegerToma({ carpeta: 'Ana', id: 'a', ruta: 'x.mp4', ss: 0, nivel: 'siempre', modo: 'sticker', cortar: () => true, ejecutar: () => ({ estado: 'sticker' }) }).estado, 'descartada'); // dice que cubrió pero no hay archivo
});

test('noticia grave: difuminado aunque la carpeta o la toma pidan sticker; carpeta sin protección no se toca', () => {
  const modos = [], s = sesion({ Ana: { nivel: 'siempre', modo: 'sticker', tomas: { b: 'sticker' } } }, x => { modos.push(x.modo, x.cambio); return { estado: 'blur' }; }, { texto: 'Falleció su hermano' });
  s.toma({ carpeta: 'Ana', id: 'a', ss: 0 }); s.toma({ carpeta: 'Ana', id: 'b', ss: 0 }); assert.deepEqual(modos, ['blur', null, 'blur', 'blur']);
  assert.equal(s.toma({ carpeta: 'Otra', id: 'z', ss: 0 }), undefined); assert.ok(s.protegida('_episodio-x'));
});

test('a lo más 1 de cada 3 tomas cubierta (2026-12-27): si hay otra, se busca una limpia; tras 6 intentos se acepta la cubierta', () => {
  const e = nivel => { const s = sesion({ Ana: { nivel, modo: 'sticker' } }, () => ({ estado: 'sticker' })); return [1, 2, 3, 4, 5, 6, 7, 8].map(i => s.toma({ carpeta: 'Ana', id: 'a' + i, ss: 0 }).estado); };
  const tope = ['sticker', 'otra', 'otra', 'otra', 'otra', 'otra', 'otra', 'sticker'];
  assert.deepEqual(e('escote'), tope); assert.deepEqual(e('siempre'), tope); // «otra» nunca deja una toma sin tapar: cambia la toma
  const mezcla = sesion({ Ana: { nivel: 'escote', modo: 'sticker' } }, x => ({ estado: /[147]$/.test(x.id) ? 'sticker' : 'normal' }));
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(i => mezcla.toma({ carpeta: 'Ana', id: 'a' + i, ss: 0 }).estado), ['sticker', 'normal', 'normal', 'sticker', 'normal', 'normal', 'sticker']);
});

test('con una tarjeta encima, la toma cerrada se cambia por la cubierta si se puede', () => {
  const con = puede => sesion({ Ana: { nivel: 'siempre', modo: 'sticker' } }, x => ({ estado: x.cubrir ? (puede ? 'sticker' : 'descartada') : 'cerca' })).toma({ carpeta: 'Ana', id: 'a', ss: 0, tarjeta: true }).estado;
  assert.equal(con(true), 'sticker'); assert.equal(con(false), 'cerca');
});

test('primero las tomas cuya ropa no muestra; las marcadas «no usar» quedan fuera', () => {
  const s = sesion({ Ana: { nivel: 'escote', modo: 'sticker', tomas: { d: 'descartar' } } }, () => ({}));
  assert.deepEqual(s.ordenar('Ana', ['a', 'b', 'c', 'd'], { a: { vestuario: ['vestido con escote'], personas: 1 }, b: { vestuario: ['sudadera'], personas: 1 }, c: { vestuario: ['camisa'], personas: 2 } }), ['b', 'a', 'c']);
});

test('el montaje usa la versión protegida y cambia la toma descartada por otra', () => {
  const beats = [{ frase: 'uno dos tres cuatro' }], V = [{ t0: 0, t1: 6 }], palabras = ['uno', 'dos', 'tres', 'cuatro'].map((palabra, i) => ({ palabra, t0: i * 1.5, t1: i * 1.5 + 1 })), info = id => ({ ruta: id + '.mp4', ancho: 1080, alto: 1920, duracion: 10, rostro: { t: 1, cx: 0.5, cy: 0.3, r: 0.1 } });
  const ver = proteger => { const r = ensamblar([{ beat: 1, principal: 'video', extras: [] }], beats, V, palabras, { clips: {}, montaje: { ids: ['a', 'b', 'c', 'd'], info }, proteger }); return { cortes: r.elementos.find(e => e.cortes).cortes.map(c => c.clip), ...r }; };
  const x = ver(i => (i.ruta === 'a.mp4' ? null : { estado: 'sticker', ruta: 'p-' + i.ruta })); assert.ok(x.cortes.length >= 2 && x.cortes.every(c => /^p-[bcd]/.test(c))); assert.ok(!x.rutasUsadas.has('a.mp4') && x.rutasUsadas.has('b.mp4'));
  const y = ver(i => (i.ruta === 'c.mp4' ? { estado: 'cerca', ruta: 'p-c.mp4', donde: [0.5, 0.6, 0.3] } : null)); assert.ok(y.cortes.every(c => c === 'p-c.mp4')); // nunca se cuela una sin proteger
});

test('solo adultos: sin confirmar la mayoría de edad no se usa ninguna toma ni foto, aunque se marque «mostrar tal cual»', () => {
  P.guardar('Eva', { nivel: 'siempre' }); P.cambiarToma('Eva', 'a', 'normal'); let usos = 0; const s = () => P.crearSesion({ activas: ['Eva'], proteger: () => { usos++; return { estado: 'normal' }; } });
  assert.equal(s().toma({ carpeta: 'Eva', id: 'a', ss: 0 }), null); assert.equal(s().toma({ carpeta: '_episodio-x', id: 'b', ss: 0 }), null); assert.equal(s().foto('Eva', {}, () => 1), null); assert.equal(usos, 0);
  P.guardar('Eva', { nivel: 'siempre', adulta: true }); assert.equal(s().toma({ carpeta: 'Eva', id: 'a', ss: 0 }).estado, 'normal'); P.guardar('Eva', { nivel: 'escote' }); assert.equal(P.de('Eva').adulta, true);
});

test('tope: una toma que ya salió cubierta no se vuelve a analizar y hay un límite total de rechazos', () => {
  const P = require('../edl/proteccion'); let analisis = 0;
  const s = P.crearSesion({ activas: ['X'], deCarpeta: () => ({ nivel: 'escote', modo: 'sticker', adulta: true }), proteger: () => { analisis++; return { estado: 'sticker', motivo: 'm' }; } });
  const est = [];
  for (let i = 0; i < 40; i++) { const r = s.toma({ carpeta: 'X', id: 't' + (i % 3), ruta: 'r', ss: i, centro: 0.5 }); est.push(r ? r.estado : null); }
  assert.ok(est.filter(e => e === 'otra').length <= 10, 'rechazos: ' + est.filter(e => e === 'otra').length);
  assert.ok(analisis <= est.filter(e => e === 'sticker').length + 10, 'analizó ' + analisis);
  assert.ok(est.slice(-10).every(e => e === 'sticker'), 'después del límite se acepta: ' + est.slice(-10));
});
