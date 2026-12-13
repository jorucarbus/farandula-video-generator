const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// El gestor lee sus rutas del entorno al cargarse: se apunta a una carpeta temporal ANTES de requerirlo.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gestor-test-'));
process.env.RESPALDO_DRIVE = '0'; process.env.DATA_MOTOR_DIR = path.join(tmp, 'dm'); process.env.SELECTOR_DIR = path.join(tmp, 'sel');
const G = require('../gestor/biblioteca');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const poner = (f, txt = 'x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt); return f; };
const desc = path.join(tmp, 'sel', 'Descargas');

test('rutaPermitida: solo dentro de biblioteca, descargas del Selector o papelera', () => {
  assert.strictEqual(G.rutaPermitida(path.join(G.BIB, 'A', 'x.mp4')), true);
  assert.strictEqual(G.rutaPermitida(path.join(desc, '@u', 'x.mp4')), true);
  assert.strictEqual(G.rutaPermitida(path.join(G.BIB, '..', '..', 'fuera.mp4')), false);
  assert.strictEqual(G.rutaPermitida('C:/Windows/notepad.exe'), false);
  assert.strictEqual(G.rutaPermitida(G.BIB), false); // la carpeta misma no cuenta
  assert.strictEqual(G.rutaPermitida(''), false);
});

test('fechaDeArchivo: prefijo AAAAMMDD del Selector', () => {
  assert.strictEqual(G.fechaDeArchivo('20260315_7001_titulo.mp4'), '2026-03-15');
  assert.strictEqual(G.fechaDeArchivo('sin_fecha.mp4'), null);
});

test('importar desde el Selector: copia a la biblioteca, registra el clip y no duplica', () => {
  const a = poner(path.join(desc, '@u', '20260310_1_a.mp4')), b = poner(path.join(desc, 'Instagram', '@v', '20260311_2_b.mp4'));
  assert.deepStrictEqual(G.carpetasSelector().map(c => c.nombre).sort(), ['@u', 'Instagram/@v']);
  const r = G.importarDeSelector([a, b], 'Mara_Prueba');
  assert.strictEqual(r.hechos.length, 2); assert.strictEqual(r.fallos.length, 0);
  assert.ok(fs.existsSync(a), 'el original sigue en el Selector (copia, no mueve)');
  const clips = G.clipsDeBiblioteca('Mara_Prueba'); assert.strictEqual(clips.length, 2); assert.ok(clips.every(c => c.existe && c.fecha));
  assert.strictEqual(G.importarDeSelector([a], 'Mara_Prueba').fallos[0].error, 'ya está importado');
  assert.throws(() => G.importarDeSelector([a], '../x'), /inválido/);
  assert.match(G.importarDeSelector([path.join(tmp, 'otra.mp4')], 'Mara_Prueba').fallos[0].error, /fuera/);
});

test('papelera: mueve (no borra), rechaza rutas ajenas y restaura', () => {
  const clips = G.clipsDeBiblioteca('Mara_Prueba'), ruta = clips[0].ruta;
  const r = G.aPapelera([ruta, path.join(tmp, 'ajeno.mp4')]);
  assert.strictEqual(r.hechos.length, 1); assert.strictEqual(r.fallos.length, 1);
  assert.ok(!fs.existsSync(ruta)); assert.ok(fs.existsSync(r.hechos[0].papelera));
  assert.strictEqual(G.enPapelera().length, 1);
  assert.strictEqual(G.clipsDeBiblioteca('Mara_Prueba').find(c => c.ruta === ruta).existe, false);
  assert.strictEqual(G.limpiarFaltantes('Mara_Prueba').quitados, 1);
  assert.ok(fs.existsSync(path.join(G.BIB, 'Mara_Prueba.clips.json.bak')), 'deja copia del json anterior');
  const rs = G.restaurar([r.hechos[0].papelera]); assert.strictEqual(rs.hechos.length, 1); assert.ok(fs.existsSync(ruta));
  assert.strictEqual(G.enPapelera().length, 0);
});

test('resumen: cuenta clips, medidos y malos por carpeta', () => {
  const clips = JSON.parse(fs.readFileSync(path.join(G.BIB, 'Mara_Prueba.clips.json'), 'utf8'));
  fs.writeFileSync(path.join(G.BIB, 'Mara_Prueba.calidad.json'), JSON.stringify({ [clips[0].id]: { puntaje: 40, apto: false, motivos: ['borroso'], avisos: [] } }));
  const r = G.resumenCarpetas().biblioteca.find(c => c.nombre === 'Mara_Prueba');
  assert.deepStrictEqual([r.clips, r.medidos, r.malos], [1, 1, 1]); // el otro clip se quitó con limpiarFaltantes
  assert.strictEqual(G.clipsDeBiblioteca('Mara_Prueba')[0].calidad.apto, false);
  assert.throws(() => G.clipsDeBiblioteca('../../etc'), /desconocida/);
});

test('limpiarFaltantes: solo quita lo que no se puede recuperar; lo que está en Drive se queda aunque falte el archivo', () => {
  const f = path.join(G.BIB, 'Solo_Drive.clips.json');
  fs.mkdirSync(G.BIB, { recursive: true });
  fs.writeFileSync(f, JSON.stringify([{ id: '1AbCdriveId', name: 'a.mp4', ruta: path.join(G.BIB, 'Solo_Drive', 'src_1AbCdriveId.mp4') }, { id: 'loc_zzz', name: 'b.mp4', ruta: path.join(G.BIB, 'Solo_Drive', 'src_loc_zzz.mp4') }]));
  assert.strictEqual(G.limpiarFaltantes('Solo_Drive').quitados, 1);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).map(c => c.id), ['1AbCdriveId']);
});

test('rerender: arma la cola (render aparte → reemplazo → subida opcional) y rechaza videos sin guion/voz guardados', async () => {
  const http = require('http'), S = require('../gestor/servidor'), DM = G.DM;
  const n = 'zz-rerender-' + process.pid, poner2 = (f, t = 'x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  poner2(path.join(DM, 'renders', n + '.mp4')); poner2(path.join(DM, 'renders', 'sin-datos.mp4'));
  poner2(path.join(DM, 'noticias', n, 'guion.json'), JSON.stringify({ canal: 'Embajadores del Chisme', titulo: 'T' })); poner2(path.join(DM, 'noticias', n, 'lectura.json'), '{}'); poner2(path.join(DM, 'noticias', n, 'palabras.json'), '{}');
  poner2(path.join(DM, 'noticias', n, 'render.json'), JSON.stringify({ carpeta: 'Mara_Topic' }));
  const srv = http.createServer(S.app).listen(0), puerto = srv.address().port, llamar = async (cuerpo) => { const r = await fetch(`http://127.0.0.1:${puerto}/api/rerender`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }); return { st: r.status, j: await r.json() }; };
  try {
    const a = await llamar({ nombre: n + '.mp4', subir: false }); assert.strictEqual(a.st, 200); assert.strictEqual(a.j.carpeta, 'Mara_Topic');
    const t = S.trabajos.find(x => x.id === a.j.id); assert.deepStrictEqual(t.pasos.map(p => path.basename(p.args[0])), ['noticia-a-video.js', 'reemplazar-render.js']);
    assert.ok(t.pasos[0].args.includes(path.join(DM, 'renders', n + '.rerender.mp4')), 'renderiza a un archivo aparte');
    const b = await llamar({ nombre: n }); /* por defecto SÍ sube a Drive */ const t2 = S.trabajos.find(x => x.id === b.j.id);
    assert.deepStrictEqual(t2.pasos.map(p => path.basename(p.args[0])), ['noticia-a-video.js', 'reemplazar-render.js', 'publicar-en-drive.js']); assert.ok(t2.pasos[2].args.includes('--forzar') && t2.pasos[2].opcional);
    assert.strictEqual((await llamar({ nombre: 'sin-datos.mp4' })).st, 400);
    assert.strictEqual((await llamar({ nombre: '../x' })).st, 400);
    const lista = await (await fetch(`http://127.0.0.1:${puerto}/api/renders`)).json();
    poner2(path.join(DM, 'renders', n + '.anterior.mp4')); poner2(path.join(DM, 'renders', n + '.rerender.mp4'));
    const lista2 = await (await fetch(`http://127.0.0.1:${puerto}/api/renders`)).json();
    assert.strictEqual(lista2.filter(v => v.nombre.startsWith(n)).length, 1, 'los archivos de trabajo (.anterior / .rerender) no salen como videos'); assert.ok(lista.length >= 1);
  } finally { srv.close(); S.trabajos.splice(0, S.trabajos.length); }
});

test('reemplazar-render: reemplaza solo si el nuevo existe y no está vacío; guarda el anterior y mueve la portada', () => {
  const R = require('../scripts/reemplazar-render'), d = fs.mkdtempSync(path.join(tmp, 'rr-')), w = (f, t) => fs.writeFileSync(path.join(d, f), t);
  w('v.mp4', 'viejo'); assert.throws(() => R.reemplazar('v', d), /no se generó/); assert.strictEqual(fs.readFileSync(path.join(d, 'v.mp4'), 'utf8'), 'viejo');
  w('v.rerender.mp4', 'corto'); assert.throws(() => R.reemplazar('v', d), /vacío/); assert.strictEqual(fs.readFileSync(path.join(d, 'v.mp4'), 'utf8'), 'viejo', 'un video nuevo roto no pisa al bueno');
  w('v.rerender.mp4', 'n'.repeat(60000)); w('v.rerender.portada.jpg', 'p'); w('v.portada.jpg', 'vieja');
  R.reemplazar('v', d);
  assert.strictEqual(fs.statSync(path.join(d, 'v.mp4')).size, 60000); assert.strictEqual(fs.readFileSync(path.join(d, 'v.anterior.mp4'), 'utf8'), 'viejo');
  assert.strictEqual(fs.readFileSync(path.join(d, 'v.portada.jpg'), 'utf8'), 'p'); assert.ok(!fs.existsSync(path.join(d, 'v.rerender.mp4')));
});

test('aprobar guion y carpetas: el trabajo se pausa por fases, se lee, se aprueba, se rehace o se descarta', async () => {
  const http = require('http'), S = require('../gestor/servidor'), DM = G.DM, n = 'zz-guion-' + process.pid;
  const g = { canal: 'Chismex Picante', titulo: 'T', script: 'Una frase de prueba. Otra frase más para el guion de Mara Topic.', palabras: 9, personas: [{ nombre: 'Mara Topic' }], control: { datosCubiertosPct: 80, faltan: ['dato x'], posiblesInventos: [] }, cambiosRevision: [] };
  const dir = path.join(DM, 'noticias', n), f = path.join(dir, 'guion.json'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(g)); fs.writeFileSync(path.join(dir, 'puntaje.json'), '{}'); fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify({ acta: { personas: ['Mara Topic'], hechos: 'Mara Topic habló.' }, cronica: { titulo: 'T', cronica: 'x' } }));
  const nada = { cmd: process.execPath, args: ['-e', '0'], titulo: 'paso' };
  // un trabajo YA pausado en la fase 'guion' (como queda después de escribir el guion)
  const pausado = (pausa = 'guion', fase = 1) => { const fases = [{ titulo: 'Guion', pasos: [nada], pausa: 'guion' }, { titulo: 'Carpetas', pasos: [], pausa: 'carpetas' }, { titulo: 'Voz y video', pasos: [nada] }]; const t = { id: 9000 + S.trabajos.length, titulo: 'Video: prueba', estado: 'por aprobar', pausa, log: '', pasos: [], fases, fase, nombres: [n], carpetaElegida: 'auto' }; S.trabajos.push(t); return t; };
  const srv = http.createServer(S.app).listen(0), base = `http://127.0.0.1:${srv.address().port}`, post = async (u, c) => { const r = await fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) }); return { st: r.status, j: await r.json() }; };
  try {
    const t = pausado(), lista = await (await fetch(base + '/api/trabajos')).json(), vista = lista.find(x => x.id === t.id);
    assert.strictEqual(vista.pausa, 'guion'); assert.deepStrictEqual(vista.etapas.map(e => e.titulo), ['Guion', 'Carpetas', 'Voz y video']); assert.strictEqual(vista.fases, undefined, 'no se filtra la cola interna al navegador');
    const d = await (await fetch(`${base}/api/guion-pendiente?id=${t.id}`)).json();
    assert.strictEqual(d.guiones[0].script, g.script); assert.deepStrictEqual(d.guiones[0].faltan, ['dato x']);
    assert.strictEqual((await fetch(`${base}/api/carpetas-pendiente?id=${t.id}`)).status, 400, 'todavía no toca aprobar carpetas');
    const a = await post('/api/aprobar-guion', { id: t.id, guiones: { [n]: g.script } });
    assert.strictEqual(a.st, 200); assert.strictEqual(a.j.editados, 0);
    assert.ok(['en cola', 'corriendo', 'por aprobar'].includes(t.estado), 'el mismo trabajo sigue a la fase siguiente');
    assert.strictEqual((await post('/api/aprobar-guion', { id: t.id, guiones: {} })).st, 400, 'no se aprueba dos veces');
    // carpetas: la validación rechaza carpetas inexistentes y falta de principal
    const tc = pausado('carpetas', 2);
    assert.strictEqual((await post('/api/aprobar-carpetas', { id: tc.id, carpetas: {} })).st, 400);
    assert.strictEqual((await post('/api/aprobar-carpetas', { id: tc.id, carpetas: { [n]: { protagonista: 'Carpeta_Que_No_Existe', otras: [] } } })).st, 400);
    const t2 = pausado(); const r = await post('/api/rehacer-guion', { id: t2.id });
    assert.strictEqual(r.st, 200); assert.strictEqual(t2.fase <= 1, true); assert.ok(!fs.existsSync(f), 'el guion viejo se borra para escribir otro');
    const t3 = pausado(); assert.strictEqual((await post('/api/descartar-video', { id: t3.id })).st, 200); assert.strictEqual(t3.estado, 'descartado');
  } finally { srv.close(); }
});

test('propuestaCarpetas: la protagonista por nombre completo, el alias, y lo dudoso llega sin marcar', () => {
  const P = require('../edl/propuestaCarpetas'), carpetas = ['Bella_Kath', 'Edwin_Mendozza', 'La_Cukiss'];
  const cotejar = nombre => { const n = nombre.toLowerCase(); if (n === 'bella cat') return { carpeta: 'Bella_Kath', confianza: 'alta' }; if (n === 'edwin') return { carpeta: 'Edwin_Mendozza', confianza: 'alta' }; return { carpeta: null, confianza: null }; };
  const lectura = { acta: { personas: ['Bella Cat', 'Cookies', 'Edwin', 'Jorge'], hechos: 'Bella Cat y Cookies ganaron. Edwin perdió puntos.' }, cronica: { titulo: 'Bella Cat gana', cronica: 'Bella Cat y Cookies.' } };
  const r = P.proponer({ guion: { script: 'Bella Cat y Cookies ganaron.', personas: [] }, lectura, carpetas, alias: { cookies: { carpeta: 'La_Cukiss', fuente: 'manual' } }, cotejar });
  assert.strictEqual(r.protagonista.carpeta, 'Bella_Kath');
  const por = c => r.otras.find(o => o.carpeta === c);
  assert.strictEqual(por('La_Cukiss').segura, true); assert.strictEqual(por('Edwin_Mendozza').segura, false, 'nombre suelto: sin marcar');
  assert.deepStrictEqual(r.sinCarpeta, ['Jorge']);
});

test('distribución por guion: se propone frase por frase, se valida contra las carpetas aprobadas y se guarda', async () => {
  const http = require('http'), S = require('../gestor/servidor'), DM = G.DM, n = 'zz-dist-' + process.pid, CO = require('../edl/clipsDeOtros');
  const dir = path.join(DM, 'noticias', n); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'guion.json'), JSON.stringify({ canal: 'Chismex Picante', titulo: 'T', beats: [{ frase: 'Bella Cat ganó.' }, { frase: 'Cookies lloró.' }, { frase: 'Todos miraron.' }] }));
  fs.writeFileSync(path.join(dir, 'carpetas.json'), JSON.stringify({ protagonista: { carpeta: 'Bella_Kath', nombres: ['Bella Cat'] }, otras: [{ carpeta: 'La_Cukiss', nombres: ['Cookies'] }] }));
  const original = CO.elegirCarpetas; CO.elegirCarpetas = async () => new Map([[1, 'La_Cukiss']]);
  const fases = [{ titulo: 'Distribución', pasos: [], pausa: 'distribucion' }, { titulo: 'Voz y video', pasos: [{ cmd: process.execPath, args: ['-e', '0'], titulo: 'paso' }] }];
  const t = { id: 9500 + S.trabajos.length, titulo: 'Video: prueba', estado: 'por aprobar', pausa: 'distribucion', log: '', pasos: [], fases, fase: 1, nombres: [n], carpetaElegida: 'auto' }; S.trabajos.push(t);
  const srv = http.createServer(S.app).listen(0), base = `http://127.0.0.1:${srv.address().port}`, post = async (u, c) => { const r = await fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) }); return { st: r.status, j: await r.json() }; };
  try {
    const d = await (await fetch(`${base}/api/distribucion-pendiente?id=${t.id}`)).json(), v = d.videos[0];
    assert.deepStrictEqual(v.frases.map(f => f.carpeta), ['Bella_Kath', 'La_Cukiss', 'Bella_Kath'], 'lo que Gemini no reparte va a la principal'); assert.strictEqual(v.origen, 'Gemini');
    assert.strictEqual((await post('/api/aprobar-distribucion', { id: t.id, distribucion: { [n]: { 0: 'Carpeta_Inventada' } } })).st, 400, 'solo carpetas aprobadas');
    const a = await post('/api/aprobar-distribucion', { id: t.id, distribucion: { [n]: { 0: 'La_Cukiss' } } });
    assert.strictEqual(a.st, 200); const g = JSON.parse(fs.readFileSync(path.join(dir, 'distribucion.json'), 'utf8'));
    assert.deepStrictEqual(g.frases, { 0: 'La_Cukiss', 1: 'La_Cukiss', 2: 'Bella_Kath' }, 'lo editado manda; lo demás queda como se propuso');
  } finally { srv.close(); CO.elegirCarpetas = original; }
});

test('propuestaCarpetas: la principal es de quien trata el guion, no la que la lectura nombra de paso', () => {
  const P = require('../edl/propuestaCarpetas'), carpetas = ['Cintia_Cossio', 'Carlos_Alberto_Fuentes', 'La_Cukiss'];
  const cotejar = nombre => ({ 'cintia cossio': { carpeta: 'Cintia_Cossio', confianza: 'alta' } })[nombre.toLowerCase()] || { carpeta: null };
  const lectura = { acta: { personas: ['Cintia Cossio'], hechos: 'Les quitaron sus códigos. A Cintia Cossio también.' } };
  const guion = { titulo: 'El audaz asalto de códigos', beats: [{ frase: 'Se armó el golpe.' }, { frase: 'Cukis y Carlos Alberto se disfrazaron de guardias.' }, { frase: 'Varios cayeron.' }, { frase: 'Hubo molestia.' }, { frase: 'Se sumó la pérdida de los códigos de Cintia Cossio.' }] };
  guion.script = guion.beats.map(b => b.frase).join(' ');
  const r = P.proponer({ guion, lectura, carpetas, alias: { cukis: { carpeta: 'La_Cukiss' } }, cotejar });
  assert.strictEqual(r.protagonista.carpeta, 'La_Cukiss');
  assert.ok(r.otras.some(o => o.carpeta === 'Cintia_Cossio'), 'la de paso queda como otra');
  // con el nombre en el título, la de la lectura se queda
  const r2 = P.proponer({ guion: { ...guion, titulo: 'Cintia Cossio pierde sus códigos' }, lectura, carpetas, alias: { cukis: { carpeta: 'La_Cukiss' } }, cotejar });
  assert.strictEqual(r2.protagonista.carpeta, 'Cintia_Cossio');
});
