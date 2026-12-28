// PROTOCOLO DE DISEÑO (pedido de ella, 2026-12-27, tras «RESULTADO» sin la S en el letrero neón):
// graba CADA plantilla del catálogo con su ejemplo y con textos difíciles (palabra muy larga, frase larga, cifra enorme)
// y revisa que nada se corte en el borde de su cuadro: si hay letras o formas sólidas pegadas a un borde que en el
// ejemplo normal estaba libre, algo se salió. Sale con código 1 si alguna falla (lo corre `npm run revisar-plantillas`).
// Uso: node scripts/revisar-plantillas.js [--id <plantilla>] [--solo-ejemplo]
const fs = require('fs'), path = require('path');
const PL = require('../lienzo/plantillas');
const { loadImage, createCanvas } = require('@napi-rs/canvas');

const LARGOS = {
  palabra: 'INCREÍBLEMENTE DESPROPORCIONADO',
  frase: 'Ella confirmó en sus historias que la relación terminó definitivamente después de muchísimos rumores',
  corta: 'SÍ',
};
const CAMPOS = ['texto', 'etiqueta', 'titulo', 'cambio', 'autor', 'nombre', 'nombreA', 'nombreB', 'desde', 'hasta'];

// datos del ejemplo con cada texto cambiado por `t` (también los de items y lugar)
function conTexto(ej, t) {
  const d = JSON.parse(JSON.stringify(ej || {}));
  for (const k of CAMPOS) if (typeof d[k] === 'string') d[k] = t;
  if (Array.isArray(d.items)) d.items.forEach(i => { if (typeof i.texto === 'string') i.texto = t; });
  if (d.lugar && typeof d.lugar.nombre === 'string') d.lugar.nombre = t;
  return d;
}
function variantes(f) {
  const ej = f.ejemplo || {}, v = [['ejemplo', ej]];
  const tieneTexto = CAMPOS.some(k => typeof ej[k] === 'string') || (ej.items || []).some(i => typeof i.texto === 'string');
  if (tieneTexto) for (const [n, t] of Object.entries(LARGOS)) v.push([n, conTexto(ej, t)]);
  if (typeof ej.valor === 'number') v.push(['cifra enorme', { ...ej, valor: 987654321 }]);
  return v;
}

// lados con píxeles sólidos (alfa > 200) a menos de 3 px del borde, en los cuadros revisados
async function ladosTocados(dir) {
  const pngs = fs.readdirSync(dir).filter(f => /\.png$/.test(f)).sort(); const lados = new Set();
  const cuales = pngs.filter((_, i) => i % 6 === 0 || i === pngs.length - 1);
  for (const p of cuales) {
    const img = await loadImage(fs.readFileSync(path.join(dir, p))), W = img.width, H = img.height, c = createCanvas(W, H), x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const a = x.getImageData(0, 0, W, H).data, al = (i, j) => a[(j * W + i) * 4 + 3];
    const cuenta = (f) => { let n = 0; for (let k = 0; k < 3; k++) n += f(k); return n; };
    const fila = j => { let n = 0; for (let i = 0; i < W; i += 2) if (al(i, j) > 200) n++; return n; }, col = i => { let n = 0; for (let j = 0; j < H; j += 2) if (al(i, j) > 200) n++; return n; };
    if (cuenta(k => fila(k)) > 3) lados.add('arriba'); if (cuenta(k => fila(H - 1 - k)) > 3) lados.add('abajo');
    if (cuenta(k => col(k)) > 3) lados.add('izquierda'); if (cuenta(k => col(W - 1 - k)) > 3) lados.add('derecha');
  }
  return lados;
}

async function revisar(f, { soloEjemplo = false } = {}) {
  const fallas = []; let base = null;
  for (const [nombre, datos] of variantes(f).slice(0, soloEjemplo ? 1 : 99)) {
    let r; try { r = await PL.grabar(f.id, datos); } catch (e) { fallas.push(`${nombre}: no se pudo grabar (${e.message})`); continue; }
    const lados = await ladosTocados(r.dir);
    if (!base) { base = lados; continue; } // lo que el ejemplo ya toca es a propósito (franjas, marcos)
    const nuevos = [...lados].filter(l => !base.has(l));
    if (nuevos.length) fallas.push(`${nombre}: se sale por ${nuevos.join(', ')} (${r.dir})`);
  }
  return fallas;
}

async function main() {
  const a = process.argv.slice(2), id = a.includes('--id') ? a[a.indexOf('--id') + 1] : null;
  const lista = PL.catalogo().filter(f => (!id || f.id === id) && PL.estadoDe(f.id) !== 'rechazada');
  let malas = 0;
  for (const f of lista) {
    const fallas = await revisar(f, { soloEjemplo: a.includes('--solo-ejemplo') });
    console.log(`${fallas.length ? '✖' : '✔'} ${f.id}${fallas.length ? '\n    ' + fallas.join('\n    ') : ''}`); if (fallas.length) malas++;
  }
  await PL.cerrarNavegador();
  console.log(`${lista.length - malas} de ${lista.length} plantillas bien.`); if (malas) process.exitCode = 1;
}
if (require.main === module) main().catch(async e => { console.error('FALLO', e.message); await PL.cerrarNavegador(); process.exit(1); });
module.exports = { conTexto, variantes, ladosTocados };
