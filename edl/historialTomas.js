// ROTACIÓN DE TOMAS ENTRE VIDEOS (como la app vieja): una toma ya usada en un video no vuelve a salir hasta que se agoten todas las de su carpeta.
// Sin esto, cada video elegía "las mejores" y dos videos de la misma protagonista (y los dos gemelos) salían con las mismas tomas.
//   { "<carpeta>": { ciclo: [idsUsadosEnElCicloActual], usos: { id: vecesEnTotal }, vueltas: N } }
// rotar() reordena una lista de ids: primero los que NO se han usado en el ciclo, después los usados (menos usados primero). registrar() anota lo que
// de verdad salió en pantalla; cuando el ciclo ya cubre todas las tomas que se ofrecieron, el ciclo vuelve a empezar (ahí sí se repite: ya no queda nada nuevo).
const fs = require('fs'), path = require('path');
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), ARCHIVO = path.join(DM, 'historial-tomas.json');
const ofrecidas = new Map(); // carpeta → cuántas tomas se ofrecieron en esta corrida (para saber cuándo se agotó el ciclo)

const cargar = (archivo = ARCHIVO) => { try { const j = JSON.parse(fs.readFileSync(archivo, 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
function guardar(h, archivo = ARCHIVO) { try { require('./respaldoIndice').escribirSeguro(archivo, h); } catch { fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo, JSON.stringify(h, null, 1)); } }

function rotar(carpeta, ids, { h = null } = {}) {
  h = h || cargar(); const reg = h[carpeta] || { ciclo: [], usos: {} }, usado = new Set(reg.ciclo);
  ofrecidas.set(carpeta, Math.max(ofrecidas.get(carpeta) || 0, ids.length));
  const nuevas = ids.filter(id => !usado.has(id)), viejas = ids.filter(id => usado.has(id)).map((id, i) => ({ id, i })).sort((a, b) => ((reg.usos || {})[a.id] || 0) - ((reg.usos || {})[b.id] || 0) || a.i - b.i).map(x => x.id);
  return [...nuevas, ...viejas];
}

// items: [{ carpeta, id }] lo que salió en pantalla. Devuelve el historial guardado.
function registrar(items, { archivo = ARCHIVO, totales = null } = {}) {
  const h = cargar(archivo), tot = totales || Object.fromEntries(ofrecidas);
  for (const { carpeta, id } of items) {
    if (!carpeta || !id) continue; const reg = h[carpeta] || (h[carpeta] = { ciclo: [], usos: {}, vueltas: 0 });
    reg.usos = reg.usos || {}; reg.usos[id] = (reg.usos[id] || 0) + 1; if (!reg.ciclo.includes(id)) reg.ciclo.push(id);
    if (tot[carpeta] && reg.ciclo.length >= tot[carpeta]) { reg.ciclo = []; reg.vueltas = (reg.vueltas || 0) + 1; } // se agotó la carpeta: empieza otro ciclo
  }
  guardar(h, archivo); return h;
}

module.exports = { rotar, registrar, cargar, ARCHIVO };
