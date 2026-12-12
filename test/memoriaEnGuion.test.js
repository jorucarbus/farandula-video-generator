const test = require('node:test'), assert = require('node:assert/strict');
const CP = require('../edl/contextoPersona');

test('memoria por persona: suma hasta 2 antecedentes de más atrás, sin biografía ni el mismo hecho, y no rompe sin Ollama', async () => {
  const entradas = [
    { texto: 'Poncho De Nigris afirmó que Yeferson le envió un mensaje privado.', fecha: '2026-11-20', tipo: 'dicen', fuente: { tipo: 'noticia' }, confirmado: true },
    { texto: 'Yeferson nació en Medellín y estudió ingeniería.', fecha: '2026-10-01', tipo: 'dicen', fuente: { tipo: 'noticia' }, confirmado: true },
    { texto: 'Yeferson envió mensaje a Tony Aguirre en la Mansión por su hermana Cintia.', fecha: '2026-11-25', tipo: 'dicen', fuente: { tipo: 'noticia' }, confirmado: true },
    { texto: 'Dicen que Yeferson pelea con todos sus amigos influencers.', fecha: '2026-11-18', tipo: 'dicen', fuente: { tipo: 'noticia' }, confirmado: false },
    { texto: 'Yeferson dijo que defiende a su familia siempre.', fecha: '2026-11-10', tipo: 'dijo', fuente: { tipo: 'envivo' }, confirmado: true },
    { texto: 'Yeferson regaló un carro a su mamá.', fecha: '2026-11-05', tipo: 'dicen', fuente: { tipo: 'noticia' }, confirmado: true },
  ];
  const base = { contexto: async () => entradas.map(e => ({ ...e, sim: 0.7 })) };
  const ctx = { antecedentes: [], lecturas: [] }, hoy = ['Yeferson Cossio envió mensaje a Tony Aguirre en la Mansión VIP por su hermana Cintia'];
  const r = await CP.conMemoria(ctx, 'Yeferson Cossio', hoy, { base, disponible: async () => true, ahora: Date.parse('2026-12-11') });
  assert.equal(r.agregadas, 2);
  assert.match(ctx.antecedentes[0], /Poncho/); assert.match(ctx.antecedentes[1], /lo dijo en un en vivo.*defiende/);
  assert.equal(ctx.antecedentes.some(a => /nació|Tony Aguirre|amigos/.test(a)), false, 'ni biografía, ni el mismo hecho de hoy, ni lo no confirmado');
  const sin = { antecedentes: ['x'], lecturas: [] };
  assert.deepEqual(await CP.conMemoria(sin, 'Yeferson', hoy, { disponible: async () => false }), { agregadas: 0, motivo: 'Ollama apagado' }); assert.deepEqual(sin.antecedentes, ['x']);
});
