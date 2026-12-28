const test = require('node:test'), assert = require('node:assert');
const PL = require('../lienzo/plantillas');

test('protocolo de diseño: el texto se recorta por palabras enteras al límite de su tipo', () => {
  assert.strictEqual(PL.recortar('Ella confirmó en sus historias que la relación', 26), 'Ella confirmó en sus');
  assert.strictEqual(PL.recortar('INCREÍBLEMENTE DESPROPORCIONADO', 18), 'INCREÍBLEMENTE'); // nunca corta una palabra a la mitad
  assert.strictEqual(PL.recortar('la reina', 18), 'la reina');
  const d = PL.aLimite('tiempo-linea', { titulo: 'Fechas', items: [{ texto: 'el doce de marzo de dos mil veinte', t: 1 }] });
  assert.ok(d.items[0].texto.length <= PL.LIMITES.tiempo.items); assert.strictEqual(d.items[0].t, 1);
});

test('toda plantilla del catálogo tiene límites para sus textos', () => {
  for (const f of PL.catalogo()) {
    const ej = f.ejemplo || {}, textos = ['texto', 'etiqueta', 'titulo', 'cambio', 'autor', 'nombre', 'nombreA', 'nombreB', 'desde', 'hasta'].filter(k => typeof ej[k] === 'string');
    if (Array.isArray(ej.items)) textos.push('items');
    const L = PL.LIMITES[f.tipo] || {};
    for (const k of textos) if (!(f.tipo === 'cita' && k === 'texto')) assert.ok(L[k], `${f.id}: falta límite para «${k}» en LIMITES.${f.tipo}`);
  }
});
