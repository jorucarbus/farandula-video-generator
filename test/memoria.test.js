const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { crearBase, juzgar, bloqueContexto } = require('../memoria/base');
const F = require('../memoria/fuentes');

// Vectores falsos: una dimensión por palabra clave, así la similitud es predecible.
const CLAVES = ['tailandia', 'viaje', 'corona', 'criticas', 'novio', 'boda'];
const embeber = async ts => ts.map(t => { const s = t.toLowerCase(); return CLAVES.map(k => (s.includes(k) ? 1 : 0)).concat([0.01]); });
const nueva = () => crearBase({ archivo: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mem-')), 'base.json'), embeber });

test('misma persona a un sonido de distancia; nombres cortos no', () => {
  const b = nueva();
  const a = b.persona('Dalia Bucaram'), c = b.persona('Dalia Bucarán');
  assert.equal(a, c); assert.deepEqual(b.db().personas[a].nombres, ['Dalia Bucaram', 'Dalia Bucarán']);
  assert.notEqual(b.persona('Mara Topic'), a); assert.equal(b.persona('Al'), null);
});

test('agregar es idempotente y contexto filtra por persona, tema y confirmación', async () => {
  const b = nueva();
  const lista = [
    { nombre: 'Mara Topic', tipo: 'dicen', texto: 'Viaje a Tailandia demorado', fecha: '2026-11-25', fuente: { tipo: 'noticia', ref: 'n1' } },
    { nombre: 'Mara Topic', tipo: 'dijo', texto: 'Perderé mis conexiones a Tailandia', fecha: '2026-11-27', fuente: { tipo: 'noticia', ref: 'n2' } },
    { nombre: 'Mara Topic', tipo: 'dijo', texto: 'Me caso, boda en enero', fecha: '2026-11-28', fuente: { tipo: 'envivo', ref: 'e1' }, confirmado: false },
    { nombre: 'Otra Persona', tipo: 'dicen', texto: 'Viaje a Tailandia', fecha: '2026-11-25', fuente: { tipo: 'noticia', ref: 'n3' } },
  ];
  assert.equal((await b.agregar(lista)).length, 4);
  assert.equal((await b.agregar(lista)).length, 0, 'no duplica');
  const r = await b.contexto('Mara Topic', 'tailandia', { minimo: 0.5 });
  assert.deepEqual(r.map(e => e.fuente.ref), ['n2', 'n1'], 'lo más nuevo primero, sin la otra persona');
  assert.equal((await b.contexto('Mara Topic', 'boda', { minimo: 0.5 })).length, 0, 'no confirmado queda fuera');
  assert.equal((await b.contexto('Mara Topic', 'boda', { minimo: 0.5, soloConfirmado: false })).length, 1);
  assert.match(bloqueContexto('Mara Topic', r), /solo contexto: NO son hechos de esta noticia/);
  assert.equal((await b.contexto('Nadie Conocido', 'x')).length, 0);
});

test('parecidas solo mira antes y la misma persona; juzgar normaliza la respuesta', async () => {
  const b = nueva();
  await b.agregar([
    { nombre: 'Gala Montes', tipo: 'dijo', texto: 'No tengo novio', fecha: '2026-11-01', fuente: { ref: 'a' } },
    { nombre: 'Gala Montes', tipo: 'dijo', texto: 'Les presento a mi novio', fecha: '2026-11-20', fuente: { ref: 'b' } },
    { nombre: 'Gala Montes', tipo: 'dicen', texto: 'Ganó la corona', fecha: '2026-11-10', fuente: { ref: 'c' } },
  ]);
  const e = b.db().entradas.find(x => x.fuente.ref === 'b');
  const p = b.parecidas(e); assert.equal(p.length, 1); assert.equal(p[0].e.fuente.ref, 'a');
  assert.equal(b.parecidas(b.db().entradas.find(x => x.fuente.ref === 'a')).length, 0, 'nada antes');
  const j = await juzgar(p[0].e, e, async (s, u) => { assert.match(u, /ANTES \(2026-11-01/); return { contradice: 'si', explicacion: 'x'.repeat(400) }; });
  assert.equal(j.contradice, true); assert.equal(j.explicacion.length, 300);
});

test('fuentes: citas de en vivo (confirmada solo si se usó) y hechos de noticias con comillas → dijo', () => {
  const dm = fs.mkdtempSync(path.join(os.tmpdir(), 'fuentes-')), ev = path.join(dm, 'en-vivos', '2026-11-29-x-abc'), nt = path.join(dm, 'noticias', 'gestor-2026-11-27-zz');
  fs.mkdirSync(ev, { recursive: true }); fs.mkdirSync(nt, { recursive: true });
  fs.writeFileSync(path.join(ev, 'citas.json'), JSON.stringify({ creado: '2026-11-29T10:00:00Z', fuente: { url: 'https://y/1' }, citas: [{ id: 'cita-01', texto: 'hola', personas: ['Dalia Bucaram'] }, { id: 'cita-02', texto: 'chao', personas: ['Dalia Bucaram'] }] }));
  fs.writeFileSync(path.join(ev, 'usado.json'), JSON.stringify({ cita: 'cita-02', persona: 'Dalia Bucaram' }));
  fs.writeFileSync(path.join(nt, 'lectura.json'), JSON.stringify({ fuente: '(texto)', hechos: [{ texto: "Mara Topic declaró: 'Al parecer perderé todas mis conexiones'." }, { texto: 'El avión aterrizó en Terceira.' }, { texto: 'Mara Topic viajó el 25.' }] }));
  fs.writeFileSync(path.join(nt, 'guion.json'), JSON.stringify({ personas: [{ nombre: 'Mara Topic' }] }));
  const a = F.deEnVivos(path.join(dm, 'en-vivos'));
  assert.deepEqual(a.map(x => [x.texto, x.confirmado]), [['hola', false], ['chao', true]]);
  const n = F.deNoticias(path.join(dm, 'noticias'));
  assert.deepEqual(n.map(x => [x.tipo, x.texto]), [['dijo', 'Al parecer perderé todas mis conexiones'], ['dicen', 'Mara Topic viajó el 25.']]);
  assert.equal(n[0].fecha, '2026-11-27'); assert.equal(n[0].fuente.url, undefined);
});
