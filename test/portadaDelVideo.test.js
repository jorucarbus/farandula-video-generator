const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const Foto = require('../edl/portadaFoto');
const PF = require('../edl/portadaFlujo');

test('delVideo: solo los clips del video con una sola cara', () => {
  const x = (id, caras) => ({ clip: { id }, et: { carasEnTomaPrincipal: caras }, p: 1 });
  const todos = [x('a', 1), x('b', 2), x('c', 1), x('d', 1)];
  assert.deepStrictEqual(Foto.delVideo(todos, ['b', 'c', 'z']).map(y => y.clip.id), ['c']);
  assert.deepStrictEqual(Foto.delVideo(todos, []).map(y => y.clip.id), []);
});

test('momentos: solo cuadros con una cara de buen tamaño, repartidos', () => {
  const c = (t, caras) => ({ t, caras }), una = { cx: 0.5, cy: 0.35, w: 0.4, h: 0.22, p: 0.9 };
  const datos = { ancho: 1080, alto: 1920, cuadros: [c(0, [una]), c(1, []), c(2, [una, una]), c(3, [una]), c(4, [una]), c(5, [{ ...una, cy: 0.8 }]), c(6, [una])] };
  const m = Foto.momentos(datos, 3);
  assert.deepStrictEqual(m.map(x => x.t), [0, 4, 6]); // válidos 0,3,4,6 → primero, medio, último
  assert.ok(m.every(x => x.r > 0.12));
});

test('portadaFlujo: primero un corte del video; sin cortes usables cae a la carpeta', async () => {
  const { createCanvas } = require('@napi-rs/canvas'), buf = createCanvas(1080, 1920).toBuffer('image/png'), pedidos = [];
  const delVideoFoto = async (carpeta, ids) => { pedidos.push(ids); return ids.includes('ok') ? { buffer: buf, foco: { x: 0.5, y: 0.3 }, clipId: 'ok' } : null; };
  const elegir = async () => ({ buffer: buf, foco: { x: 0.5, y: 0.3 }, clipId: 'carpeta' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')), base = { g: { titulo: 'x' }, carpeta: 'Carpeta_Prueba_Xyz', estilo: require('../estilos/capitol'), llamarTitular: async () => ({ titular: 'HOLA', resalte: 'HOLA' }), elegir, delVideoFoto };
  const a = await PF.crear({ ...base, salida: path.join(dir, 'a.mp4'), delVideo: ['ok'] });
  assert.strictEqual(a.fotoDe, 'ok'); assert.deepStrictEqual(pedidos[0], ['ok']);
  const b = await PF.crear({ ...base, salida: path.join(dir, 'b.mp4'), delVideo: ['otro'] });
  assert.strictEqual(b.fotoDe, 'carpeta');
});
