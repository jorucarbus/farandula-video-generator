// Foto del círculo de una persona sacada de SU PROPIA CARPETA de clips (en vez de Wikipedia).
//
// Por qué: la gente de los realities (Cookies, Jorge, Edwin…) no está en Wikipedia, y cuando sí aparece un homónimo la foto
// es de otra persona (el "David Ruiz" de Wikipedia era un músico). La carpeta aprobada de la persona es la fuente segura:
// se elige el clip más claro, el momento en que su cara sale sola y grande (medido en local, <carpeta>.rostros.json),
// se saca ese cuadro con ffmpeg y se recorta en círculo con el mismo recorte de siempre (personas.prepararCirculo).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const RL = require('./rostrosLocales');

const RAIZ = path.join(__dirname, '..', 'data-motor', 'biblioteca');
const leer = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// Candidatos ordenados: cara SOLA (una persona en el cuadro), grande en píxeles reales, clip nítido y de buena calidad,
// y clips donde la cara está casi todo el tiempo (así es la dueña de la carpeta y no un invitado de paso).
function candidatos(carpeta, { raiz = RAIZ, existe = fs.existsSync } = {}) {
  const clips = leer(path.join(raiz, `${carpeta}.clips.json`)) || [], rostros = leer(path.join(raiz, `${carpeta}.rostros.json`)) || {};
  const calidad = leer(path.join(raiz, `${carpeta}.calidad.json`)) || {}, etiquetas = leer(path.join(raiz, `${carpeta}.etiquetas.json`)) || {};
  const lista = (Array.isArray(clips) ? clips : Object.values(clips)).filter(c => c && c.id), out = [];
  for (const c of lista) {
    const datos = rostros[c.id], q = calidad[c.id] || {}, et = etiquetas[c.id] || {};
    if (!datos || q.apto === false || !c.ruta || !existe(c.ruta)) continue;
    const m = RL.mejorRostro(datos); if (!m || m.caras !== 1) continue;
    const nPersonas = Array.isArray(et.personas) ? et.personas.length : Number(et.personas) || 1; if (nPersonas > 1) continue;
    const anchoReal = q.ancho || datos.ancho || 720, radioPx = m.r * anchoReal; // cara en píxeles reales: una cara chica en un video malo se ve borrosa en el círculo
    const nitidez = typeof q.nitidez === 'number' ? q.nitidez : 0.3, puntaje = typeof q.puntaje === 'number' ? q.puntaje : 60;
    const presencia = RL.fraccionConRostro(datos);
    // selfie pegada a la cámara (cara > ~22% del ancho): el círculo no puede abrirse y sale solo media cara → vale menos
    const pegada = m.r > 0.22 ? 0.22 / m.r : 1;
    out.push({ id: c.id, ruta: c.ruta, rostro: m, puntaje: Math.min(radioPx, 260) * (0.4 + nitidez) * (puntaje / 100) * (0.5 + presencia) * pegada * pegada, radioPx, nitidez, calidad: puntaje });
  }
  return out.sort((a, b) => b.puntaje - a.puntaje);
}

// → { ruta, fuente, rostro } listo para personas.prepararCirculo, o null si la carpeta no tiene un cuadro utilizable.
function fotoDeCarpeta(carpeta, { salida, raiz = RAIZ, limpio = require('./letrasEnToma').cuadroLimpio, ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static') } = {}) {
  for (const c of candidatos(carpeta, { raiz }).filter((c, i) => i < 12 && limpio(carpeta, c.id, c.ruta, c.rostro.t)).slice(0, 3)) {
    try {
      fs.mkdirSync(path.dirname(salida), { recursive: true });
      execFileSync(ffmpeg, ['-y', '-v', 'error', '-ss', String(c.rostro.t), '-i', c.ruta, '-frames:v', '1', '-q:v', '2', salida]);
      if (fs.existsSync(salida) && fs.statSync(salida).size > 2000) return { ruta: salida, fuente: `carpeta ${carpeta} (clip ${c.id} en ${c.rostro.t}s)`, rostro: { cx: c.rostro.cx, cy: c.rostro.cy, r: c.rostro.r * 1.35 } }; // el radio medido abraza solo la cara: con 1.35 entra la cabeza con aire
    } catch { /* se prueba el siguiente */ }
  }
  return null;
}

module.exports = { candidatos, fotoDeCarpeta, RAIZ };
