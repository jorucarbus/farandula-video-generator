// Arma la portada de un video dentro del flujo automático: foto del artista (índice) + titular (Gemini barato) + logo/paleta del canal + círculos de las otras personas.
// Devuelve { png, jpg, titular, resalte, etiqueta, fotoDe } y deja <salida>.portada.png / .portada.jpg junto al video. Nunca lanza por falta de foto: devuelve null.
const fs = require('fs');
const path = require('path');
const { dibujarPortada } = require('../lienzo/portada');
const Foto = require('./portadaFoto');
const Tit = require('./portadaTitular');

// g: guion.json ({ titulo, descripcion, ...}); personas: [{ nombre, foto, alias }] de edl/personas.prepararPersonas (ya con foto de círculo).
// Foto: 1) la que se pase a mano  2) un cuadro de los cortes de la protagonista QUE SALEN EN ESTE VIDEO (`delVideo`: ids de clips), así la portada
// cambia en cada video  3) su cara aprobada (siempre la misma: solo si no hubo cuadro del video)  4) el mejor cuadro de su carpeta.
async function crear({ g, carpeta, canal = '', personas = [], estilo, salida, proteger = null, foto = null, llamarTitular = null, excluir = [], delVideo = [], elegir = Foto.elegirFoto, delVideoFoto = Foto.mejorCuadroDelVideo }) {
  let f = null;
  const semilla = (g && g.titulo) || carpeta;
  if (foto && fs.existsSync(foto)) f = { buffer: fs.readFileSync(foto), foco: { x: 0.5, y: 0.35 }, clipId: 'manual' };
  const cuidar = x => (x && proteger ? proteger(x) : x); // carpeta con protección: más cerca, cubierta, u otra foto
  if (!f && carpeta && delVideo.length) { let quedan = delVideo; for (let k = 0; !f && k < (proteger ? 4 : 1) && quedan.length; k++) { const x = await delVideoFoto(carpeta, quedan, { semilla, excluir }).catch(() => null); f = cuidar(x); if (!x) break; quedan = quedan.filter(id => id !== x.clipId); } }
  const ap = !f && carpeta ? require('./personas').fotoAprobada(String(carpeta).replace(/_/g, ' ')) : null; // su cara aprobada (la carpeta puede tener a otras personas)
  if (!f && ap && ap.an) f = { buffer: fs.readFileSync(ap.ruta), foco: { x: ap.an.rostro.cx, y: ap.an.rostro.cy }, radio: ap.an.rostro.r, clipId: 'aprobada' }; if (f && f.clipId === 'aprobada') f = cuidar(f);
  for (let k = 0, fuera = [...excluir]; !f && carpeta && k < (proteger ? 5 : 1); k++) { const x = await elegir(carpeta, { semilla, excluir: fuera }); if (!x) break; f = cuidar(x); fuera = [...fuera, x.clipId]; }
  if (!f) return null;
  const t = await Tit.generar({ titulo: (g && g.titulo) || '', descripcion: (g && g.descripcion) || '', llamar: llamarTitular });
  const protag = String(carpeta || '').toLowerCase().replace(/_/g, ' ');
  const otros = (personas || []).filter(p => p && p.foto && !String(p.nombre || '').toLowerCase().split(' ').some(w => w.length >= 4 && protag.includes(w))).slice(0, 3).map(p => ({ foto: p.foto, nombre: p.nombre, lado: p.lado }));
  const buf = await dibujarPortada({ foto: f.buffer, foco: f.foco, radio: f.radio, titular: t.titular, resalte: t.resalte, etiqueta: '', canal, circulos: otros, estilo });
  const base = salida.replace(/\.mp4$/i, '') + '.portada', png = base + '.png', jpg = base + '.jpg';
  fs.mkdirSync(path.dirname(png), { recursive: true }); fs.writeFileSync(png, buf);
  try { // JPG para subirlo a mano si hace falta (TikTok no deja fijar la portada por API)
    const { createCanvas, loadImage } = require('@napi-rs/canvas'), im = await loadImage(buf), c = createCanvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); fs.writeFileSync(jpg, c.toBuffer('image/jpeg', 92));
  } catch { /* el PNG basta */ }
  return { png, jpg: fs.existsSync(jpg) ? jpg : png, titular: t.titular, resalte: t.resalte, etiqueta: t.etiqueta, fotoDe: f.clipId, circulos: otros.length };
}

module.exports = { crear };
