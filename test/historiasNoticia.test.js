const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const H = require('../envivo/historiasNoticia');

test('relevantes: una llamada con una hoja por historia; ordena y marca las que sirven', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-')), a = path.join(d, 'a.mp4'), b = path.join(d, 'b.jpg'); fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'x');
  let partes; const r = await H.relevantes([{ ruta: a, usuario: 'u' }, { ruta: b, usuario: 'u' }], { chisme: 'viaje', personas: ['U'] },
    { hoja: async () => Buffer.from('jpg'), llamar: async (p, x) => { partes = x; return { historias: [{ n: 1, sirve: false, puntaje: 1, que: 'publicidad' }, { n: 2, sirve: true, puntaje: 9, que: 'avión', texto: 'voy' }] }; } });
  assert.equal(partes.filter(x => x.inlineData).length, 2); assert.match(partes[0].text, /CHISME: viaje/);
  assert.deepEqual(r.map(x => [path.basename(x.ruta), x.sirve, x.tipo]), [['b.jpg', true, 'foto'], ['a.mp4', false, 'video']]);
});

test('paraNoticia: baja por persona (sin repetir cuenta) y deja solo las que sirven con 6+', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-')), f = path.join(d, 'h.jpg'); fs.writeFileSync(f, 'x'); const bajadas = [];
  const r = await H.paraNoticia({ chisme: 'c', personas: ['Ana', 'Ana B', 'Sin Cuenta'] }, d, { usuarioDe: async p => (p === 'Sin Cuenta' ? '' : 'ana'), bajar: async u => { bajadas.push(u); return { ok: true, archivos: [{ ruta: f, tipo: 'foto' }] }; },
    hoja: async () => Buffer.from('j'), llamar: async () => ({ historias: [{ n: 1, sirve: true, puntaje: 7, que: 'q' }] }) });
  assert.deepEqual(bajadas, ['ana']); assert.equal(r.historias.length, 1); assert.equal(r.historias[0].persona, 'Ana');
});

test('aBiblioteca: entra a la carpeta de la persona como clip local, una sola vez; sin carpeta no entra', () => {
  const BIB = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-')), d = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-')), v = path.join(d, '202612100421_1.mp4'), j = path.join(d, '202612100421_2.jpg');
  fs.writeFileSync(v, 'video'); fs.writeFileSync(j, 'foto'); const ff = []; const hs = [{ ruta: v, tipo: 'video', usuario: 'yef', persona: 'Yeferson Cossio', que: 'avión', fecha: '2026-12-10T04:21:00Z' }, { ruta: j, tipo: 'foto', usuario: 'yef', persona: 'Yeferson Cossio', que: 'chat' }, { ruta: v, tipo: 'video', usuario: 'x', persona: 'Nadie', que: 'q' }];
  const carpetaDe = p => (p === 'Yeferson Cossio' ? 'Yeferson_Cossio' : null);
  const r = H.aBiblioteca(hs, { BIB, carpetaDe, ff: a => { ff.push(a); fs.writeFileSync(a.at(-1), 'mp4'); } });
  assert.equal(r.length, 2); const clips = JSON.parse(fs.readFileSync(path.join(BIB, 'Yeferson_Cossio.clips.json'), 'utf8'));
  assert.equal(clips.length, 2); assert.match(clips[0].id, /^loc_/); assert.match(clips[0].name, /historia IG @yef 2026-12-10 - avión/); assert.ok(fs.existsSync(clips[0].ruta)); assert.equal(ff.length, 1, 'solo la foto se convierte');
  assert.ok(H.argsFoto('a.jpg', 'b.mp4').join(' ').includes('1080:1920'));
  assert.equal(H.aBiblioteca(hs, { BIB, carpetaDe, ff: () => {} }).filter(x => x.ya).length, 2, 'no repite');
});
