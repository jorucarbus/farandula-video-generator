const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../gestor/clipDeChisme');

const FICHA = { nombre: 'La Mansión VIP', alias: ['Mansion VIP'], pais: 'mexico', activo: true, elenco: [{ nombre: 'Karely Ruiz', apodos: ['Karely'] }, { nombre: 'Bellakath', apodos: [] }, { nombre: 'Cintia Cossio', apodos: ['Cintia'] }] };
function DMcon() { const DM = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-')); fs.mkdirSync(path.join(DM, 'realitys')); fs.writeFileSync(path.join(DM, 'realitys', 'la-mansion-vip.json'), JSON.stringify(FICHA)); return DM; }

test('realityDe: por nombre o por dos participantes; directoDe por la agenda', () => {
  assert.equal(C.realityDe('Cintia podría volver a la mansión vip', [FICHA]).nombre, 'La Mansión VIP');
  assert.equal(C.realityDe('Karely Ruiz y Bellakath pelean', [FICHA]).nombre, 'La Mansión VIP');
  assert.equal(C.realityDe('Karely Ruiz estrena canción', [FICHA]), null, 'una sola persona no basta');
  assert.equal(C.directoDe(FICHA, [{ url: 'https://youtu.be/x', nombre: 'watch?v=x', ultimoEstado: 'en vivo: LA MANSIÓN VIP TEMPORADA 2', activo: true }]), 'https://youtu.be/x');
  assert.equal(C.directoDe(FICHA, [{ url: 'u', nombre: 'otro', ultimoEstado: 'en vivo: otra cosa' }]), null);
  assert.equal(C.horaLocal(Date.parse('2026-12-10T10:30:00Z'), 'mexico'), '2026-12-10T04:30');
});

function armar({ momentosPorHora, ahora = Date.parse('2026-12-10T12:00:00Z') }) {
  const DM = DMcon(), llamadas = [], env = [], normal = [];
  const agenda = { estado: () => ({ canales: [{ url: 'https://www.youtube.com/watch?v=DxgDeW-gIcU', nombre: 'x', ultimoEstado: 'en vivo: LA MANSIÓN VIP', activo: true }] }),
    momento: async o => { llamadas.push(o); return { id: 'g' + llamadas.length }; } };
  const b = C.crearBuscadorClip({ DM, agenda, ahora: () => ahora, enviar: async (m, c) => env.push({ m, c }), versionarNormal: async (u, m) => normal.push(u) });
  const terminarHora = i => b.alTerminar({ tipo: 'busqueda', estado: 'listo', cadena: 'k1', hora: llamadas[i].hora, zona: llamadas[i].zona, momentos: momentosPorHora[i] || [] });
  return { b, llamadas, env, normal, terminarHora, DM, agenda };
}
const A = { chisme: 'Tony pide que Cintia Cossio regrese a La Mansión VIP', resumen: '...', personas: ['Cintia Cossio'] };

test('busca de hora en hora hacia atrás y para al encontrarlo; trae el video con aire', async () => {
  const x = armar({ momentosPorHora: [[{ t0: 100, t1: 200, puntaje: 4, orden: 4, frase: 'nada' }], [], [{ t0: 1200, t1: 1290, puntaje: 8, orden: 9, frase: 'que regrese Cintia' }]] });
  const publicado = Date.parse('2026-12-10T11:00:00Z') / 1000;
  assert.ok(x.b.iniciar({ a: A, publicado, url: 'tt', msg: 5, clave: 'k1' })); await x.b.tick();
  assert.equal(x.llamadas[0].hora, '2026-12-10T03:55'); assert.equal(x.llamadas[0].minutos, 60); assert.equal(x.llamadas[0].cadena, 'k1'); assert.match(x.llamadas[0].tema, /Cintia/);
  assert.match(x.env[0].c.text, /Hora 1 de 12: revisando 03:55–04:55/);
  assert.equal(await x.terminarHora(0), true); assert.equal(x.llamadas[1].hora, '2026-12-10T02:55');
  assert.equal(await x.terminarHora(1), true); assert.equal(x.llamadas[2].hora, '2026-12-10T01:55');
  assert.equal(await x.terminarHora(2), true);
  const v = x.llamadas[3]; assert.equal(v.tema, undefined); assert.equal(v.hora, '2026-12-10T02:14'); assert.equal(v.minutos, 4); assert.match(v.instruccion, /Versión de este chisme/);
  assert.equal(x.llamadas.length, 4, 'no siguió buscando');
  // el video del momento: aviso propio y luego las tarjetas de siempre
  assert.equal(await x.b.alTerminar({ tipo: 'momento', estado: 'listo', cadena: 'k1' }), false); assert.match(x.env.at(-1).c.text, /Momento de La Mansión VIP encontrado/);
  assert.deepEqual(x.normal, []);
});

test('sin momento en las horas permitidas: versiona normal', async () => {
  const x = armar({ momentosPorHora: [] });
  x.b.iniciar({ a: A, publicado: Date.parse('2026-12-10T11:00:00Z') / 1000, url: 'tt', msg: 5, clave: 'k1' }); await x.b.tick();
  for (let i = 0; i < 12; i++) await x.terminarHora(i);
  assert.equal(x.llamadas.length, 12); assert.deepEqual(x.normal, ['tt']); assert.match(x.env.at(-1).c.text, /No encontré el momento en 12 hora/);
});

test('no aplica a chismes sin reality conocido; cancelar corta la cadena', async () => {
  const x = armar({ momentosPorHora: [] });
  assert.equal(x.b.iniciar({ a: { chisme: 'Shakira sale de gira', personas: ['Shakira'] }, publicado: 0, url: 'tt', msg: 1 }), null);
  x.b.iniciar({ a: A, publicado: Date.parse('2026-12-10T11:00:00Z') / 1000, url: 'tt', msg: 5, clave: 'k1' }); await x.b.tick();
  assert.equal(x.b.cancelar('k1'), true); assert.equal(await x.terminarHora(0), true); assert.equal(x.llamadas.length, 1);
});

test('agenda ocupada con otro momento: espera al siguiente tick', async () => {
  const x = armar({ momentosPorHora: [] }); let ocupada = true; const real = x.llamadas;
  const b = C.crearBuscadorClip({ DM: DMcon(), ahora: () => Date.parse('2026-12-10T12:00:00Z'), enviar: async () => {}, versionarNormal: async () => {},
    agenda: { estado: () => ({ canales: [{ url: 'u', nombre: 'x', ultimoEstado: 'LA MANSIÓN VIP', activo: true }] }), momento: async o => { if (ocupada) throw new Error('ya se está trayendo otro momento: espera a que termine'); real.push(o); return { id: 'g' }; } } });
  b.iniciar({ a: A, publicado: Date.parse('2026-12-10T11:00:00Z') / 1000, url: 'tt', msg: 5, clave: 'k1' });
  await b.tick(); assert.equal(b.estado().busquedas.k1.estado, 'esperando');
  ocupada = false; await b.tick(); assert.equal(b.estado().busquedas.k1.estado, 'buscando'); assert.equal(real.length, 1);
});

test('aviso que se actualiza, puntaje flojo no sirve y noticia automática con el clip', async () => {
  const x = armar({ momentosPorHora: [[{ t0: 100, t1: 200, puntaje: 6, orden: 6, frase: 'flojo' }]] });
  const env = [], normal = [], noticias = [];
  const b = C.crearBuscadorClip({ DM: x.DM, agenda: x.agenda, ahora: () => Date.parse('2026-12-10T12:00:00Z'), maxHoras: 2,
    enviar: async (m, c) => { env.push({ m, c }); return { message_id: 99 }; }, versionarNormal: async u => normal.push(u),
    hacerNoticia: async (g, bb) => { noticias.push([g.carpeta, bb.instruccion]); return { id: 70, cita: { id: 'cita-02', texto: 'que regrese' } }; } });
  b.iniciar({ a: A, publicado: Date.parse('2026-12-10T11:00:00Z') / 1000, url: 'tt', msg: 5, clave: 'k2' }); await b.tick();
  assert.equal(await b.alTerminar({ tipo: 'busqueda', estado: 'listo', cadena: 'k2', momentos: [{ t0: 100, t1: 200, puntaje: 6, orden: 6, frase: 'flojo', inicio: '2026-12-10T04:00:00Z' }], hora: '2026-12-10T03:55', zona: 'mexico' }), true);
  assert.equal(env[1].m, 'editMessageText'); assert.equal(env[1].c.message_id, 99); assert.match(env[1].c.text, /Hora 2 de 2/);
  assert.equal(await b.alTerminar({ tipo: 'busqueda', estado: 'listo', cadena: 'k2', momentos: [], hora: '2026-12-10T02:55', zona: 'mexico' }), true);
  assert.deepEqual(normal, ['tt'], 'un 6/10 no se usa: versiona normal'); assert.match(env.at(-1).c.text, /6\/10, muy flojo/);
  // momento ya bajado: la noticia sale sola
  b.estado().busquedas.k2.estado = 'bajando';
  assert.equal(await b.alTerminar({ tipo: 'momento', estado: 'listo', cadena: 'k2', carpeta: 'dir-momento' }), true);
  assert.deepEqual(noticias[0][0], 'dir-momento'); assert.match(noticias[0][1], /Versión de este chisme/); assert.match(env.at(-1).c.text, /Trabajo #70/);
});

test('con el video del TikTok, cada hora busca también por huella de audio', async () => {
  const x = armar({ momentosPorHora: [] }), v = require('path').join(x.DM, 'video.mp4'); fs.writeFileSync(v, 'x');
  x.b.iniciar({ a: A, publicado: Date.parse('2026-12-10T11:00:00Z') / 1000, url: 'tt', msg: 5, clave: 'k3', video: v }); await x.b.tick();
  assert.equal(x.llamadas[0].huella, v);
  x.b.iniciar({ a: A, publicado: Date.parse('2026-12-10T11:00:00Z') / 1000, url: 'tt', msg: 5, clave: 'k4', video: v + '.no' }); await x.b.tick();
  assert.equal(x.llamadas.at(-1).huella, undefined, 'si el video ya no está, busca solo por palabras');
});
