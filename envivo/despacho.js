// Despacho: los en vivos y podcasts no se guardan. Pasado un tiempo (48 h por defecto) o cuando la dueña dice
// «ya no lo uso», sus citas pasan en texto al historial (data-motor/historial/eventos.jsonl, base de la cronología
// y del futuro grafo) y la carpeta entera se borra: video, audio, recortes y transcripción.
// Nunca toca lo que se está grabando ni lo que usa un trabajo que todavía no termina.
// De los videos de TikTok vigilados quedan solo analisis.json y video.info.json.
const fs = require('fs');
const path = require('path');
const CRONO = require('./cronologia');

const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch { return []; } };
const edad = (p, ahora) => { try { return ahora - fs.statSync(p).mtimeMs; } catch { return 0; } };
const peso = p => { let n = 0; try { const st = fs.statSync(p); if (!st.isDirectory()) return st.size; for (const x of fs.readdirSync(p)) n += peso(path.join(p, x)); } catch { /* ya no está */ } return n; };

// enUso / activas: nombres de carpeta (Set) que no se pueden tocar. solo: despachar esa carpeta ya, sin mirar la edad.
function despachar({ DM, horas = 48, enUso = new Set(), activas = new Set(), solo = null, ahora = Date.now(), log = () => {} }) {
  const DIR = path.join(DM, 'en-vivos'), limite = horas * 3600e3, borradas = []; let bytes = 0;
  for (const d of solo ? [path.basename(String(solo))] : dirs(DIR)) {
    const c = path.join(DIR, d);
    if (!fs.existsSync(c)) continue;
    if (activas.has(d)) { if (solo) throw new Error('se está grabando todavía'); continue; }
    if (enUso.has(d)) { if (solo) throw new Error('hay un video de esta cita que todavía no termina'); continue; }
    const conCitas = fs.existsSync(path.join(c, 'citas.json'));
    // Sin citas.json es una grabación que falló o quedó a medias: se espera el doble antes de borrarla.
    if (!solo && edad(conCitas ? path.join(c, 'citas.json') : c, ahora) < (conCitas ? limite : 2 * limite)) continue;
    if (conCitas) CRONO.alHistorial(DM, CRONO.eventosDe(DM, d));
    const b = peso(c); fs.rmSync(c, { recursive: true, force: true }); bytes += b; borradas.push(d);
    log(`Despacho: ${d} (${Math.round(b / 1048576)} MB)`);
  }
  if (!solo) {
    const TT = path.join(DM, 'tiktok');
    for (const d of dirs(TT)) {
      const c = path.join(TT, d); if (edad(c, ahora) < limite && edad(path.join(c, 'analisis.json'), ahora) < limite) continue;
      for (const x of fs.readdirSync(c)) if (!['analisis.json', 'video.info.json'].includes(x)) { const p = path.join(c, x); bytes += peso(p); fs.rmSync(p, { recursive: true, force: true }); }
    }
  }
  return { borradas, mb: Math.round(bytes / 1048576) };
}

module.exports = { despachar };
