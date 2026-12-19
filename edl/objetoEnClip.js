// Resaltar un OBJETO dentro del clip (el anillo, el carro, las flores…), como ya se resalta la cara.
// 1) La frase nombra un objeto concreto de la lista (sin modelo).
// 2) Gemini mira DOS cuadros de la toma (al empezar y 1,4 s después) y da la caja del objeto en cada uno.
// 3) Solo se marca si el objeto se ve claro en los dos y casi no se movió: el trazo va en coordenadas fijas, si el
//    objeto se mueve el círculo quedaría al lado. Ante la duda, sin marca.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');

// Objetos que suelen ser la noticia en farándula. Singular y plural; la palabra que se devuelve es la de la frase (para el ancla).
const OBJETOS = ['anillo', 'anillos', 'sortija', 'collar', 'aretes', 'reloj', 'cartera', 'bolso', 'vestido', 'corona', 'banda', 'trofeo', 'premio',
  'carro', 'carros', 'auto', 'autos', 'camioneta', 'moto', 'yate', 'flores', 'ramo', 'regalo', 'regalos', 'pastel', 'torta', 'carta', 'cartel',
  'celular', 'perro', 'perrita', 'perrito', 'gato', 'maleta', 'maletas', 'tatuaje', 'botella', 'copa', 'micrófono', 'peluca', 'zapatos', 'cheque', 'llaves'];
const norm = t => String(t || '').toLowerCase(); // con tildes: «regaló» (verbo) no es «regalo»
const SET = new Set(OBJETOS.map(norm));

// → la palabra del objeto tal como está en la frase, o null
function objetoDeFrase(frase) {
  for (const w of String(frase || '').split(/\s+/)) { const k = norm(w).replace(/[^\p{L}]/gu, ''); if (SET.has(k)) return w.replace(/[^\p{L}]/gu, ''); }
  return null;
}

const PROMPT = o => `Te doy dos cuadros seguidos de un mismo video vertical. ¿Se ve CLARAMENTE "${o}" en los dos (no tapado, no diminuto, no dudoso)?
Si sí, da su caja en cada cuadro en escala 0 a 1000 del cuadro: x e y = esquina superior izquierda, w y h = ancho y alto.
Si no se ve, o hay dudas, o hay varios y no sabes cuál, responde {"hay":false}. No adivines. No identifiques personas.
Responde SOLO JSON: {"hay":true,"cajas":[{"x":0,"y":0,"w":0,"h":0},{"x":0,"y":0,"w":0,"h":0}]} o {"hay":false}`;

// Revisa la respuesta: dos cajas razonables y casi en el mismo lugar → { cx, cy, w, h } (promedio), si no null.
function cajaFirme(r) {
  if (!r || r.hay !== true || !Array.isArray(r.cajas) || r.cajas.length < 2) return null;
  let c = r.cajas.slice(0, 2).map(b => ({ x: Number(b.x), y: Number(b.y), w: Number(b.w), h: Number(b.h) }));
  if (c.some(b => [b.x, b.y, b.w, b.h].some(v => v > 1.5))) c = c.map(b => ({ x: b.x / 1000, y: b.y / 1000, w: b.w / 1000, h: b.h / 1000 })); // Gemini suele contestar en su escala 0–1000
  if (c.some(b => ![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w < 0.04 || b.h < 0.03 || b.w > 0.7 || b.h > 0.6 || b.x < 0 || b.y < 0 || b.x + b.w > 1.02 || b.y + b.h > 1.02)) return null;
  const m = c.map(b => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2 }));
  if (Math.hypot(m[0].cx - m[1].cx, m[0].cy - m[1].cy) > 0.07) return null; // se movió: el círculo fijo quedaría al lado
  return { cx: (m[0].cx + m[1].cx) / 2, cy: (m[0].cy + m[1].cy) / 2, w: (c[0].w + c[1].w) / 2, h: (c[0].h + c[1].h) / 2 };
}

async function ubicar(ruta, ss, objeto, { ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static'), llamar = null } = {}) {
  if (!ruta || !fs.existsSync(ruta) || !objeto) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obj-')), partes = [];
  try {
    for (const [i, t] of [ss + 0.4, ss + 1.8].entries()) {
      const f = path.join(tmp, i + '.jpg');
      execFileSync(ffmpeg, ['-y', '-v', 'error', '-ss', String(t), '-i', ruta, '-frames:v', '1', '-vf', 'scale=512:-2', '-q:v', '4', f], { timeout: 30000, windowsHide: true });
      if (!fs.existsSync(f)) return null;
      partes.push({ text: `Cuadro ${i + 1}:` }, { inlineData: { mimeType: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } });
    }
    const gemini = require('../gemini'), r = await (llamar || ((p, u) => gemini.llamarJSON(p, u, gemini.TAREAS.etiquetaClip)))(PROMPT(objeto), [...partes, { text: `¿Dónde está "${objeto}"?` }]);
    return cajaFirme(r);
  } catch { return null; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { OBJETOS, objetoDeFrase, cajaFirme, ubicar, PROMPT };
