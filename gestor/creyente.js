// MODO CREYENTE (pedido de ella): se aprueba todo sin ver ni oír. Guion, carpetas, reparto por frase y guion del compilado
// pasan solos con lo propuesto, y la voz es SIEMPRE la gratis (nada de ElevenLabs). Se prende y apaga desde la superapp
// (botón arriba de todo) o desde Telegram (/creyente). El estado queda guardado: un reinicio no lo apaga.
// Lo que no se puede aprobar solo (un video sin carpeta principal) se avisa una vez y queda esperando a que ella lo vea.
'use strict';
const fs = require('fs'), path = require('path');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), ARCHIVO = path.join(DM, 'gestor', 'creyente.json');
const PAUSAS = ['guion', 'carpetas', 'distribucion', 'compilado'];

let cache = null;
function leer(archivo = ARCHIVO) { if (cache && cache.archivo === archivo) return cache.v; let v = { activo: false }; try { v = { activo: false, ...JSON.parse(fs.readFileSync(archivo, 'utf8')) }; } catch { /* apagado */ } cache = { archivo, v }; return v; }
const activo = (archivo = ARCHIVO) => Boolean(leer(archivo).activo);
function fijar(on, { archivo = ARCHIVO, por = '' } = {}) {
  const v = { activo: Boolean(on), desde: new Date().toISOString(), ...(por ? { por } : {}) };
  fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo, JSON.stringify(v, null, 1)); cache = { archivo, v }; return v;
}

// Aprueba lo que espera. `pedir(ruta, cuerpo)` = POST al propio gestor, `leerApi(ruta)` = GET. `avisar(texto)` (opcional) para lo que no pudo.
// Cada trabajo se intenta una vez por pausa (t.creyente = 'pausa'); si falla, se avisa y ella lo aprueba a mano.
async function revisar(trabajos, { pedir, leerApi, avisar = () => {}, log = () => {}, archivo = ARCHIVO } = {}) {
  if (!activo(archivo)) return [];
  const hechos = [];
  for (const t of trabajos) {
    if (t.estado !== 'por aprobar' || !PAUSAS.includes(t.pausa) || t.creyente === `${t.pausa}:${t.fase}`) continue;
    t.creyente = `${t.pausa}:${t.fase}`; // marcado antes de llamar: no se aprueba dos veces
    try {
      if (t.pausa === 'guion') {
        try { await pedir('/api/voz', { id: t.id, voz: 'gratis' }); } catch (e) { log(`Creyente #${t.id}: voz gratis (${e.message})`); } // si ya estaba hecha, sigue igual
        await pedir('/api/aprobar-guion', { id: t.id });
      } else if (t.pausa === 'carpetas') {
        const r = await leerApi(`/api/carpetas-pendiente?id=${t.id}`);
        const vs = (r.videos || []).map(v => ({ nombre: v.nombre, protagonista: v.propuesta && v.propuesta.protagonista ? v.propuesta.protagonista.carpeta : null, otras: ((v.propuesta && v.propuesta.otras) || []).filter(o => o.segura).map(o => o.carpeta) }));
        const sin = vs.filter(v => !v.protagonista);
        if (!vs.length || sin.length) { await avisar(`🙏 Creyente: #${t.id} no tiene carpeta principal${sin.length ? ' (' + sin.map(v => v.nombre).join(', ') + ')' : ''}. Elígela tú y sigue solo.`); continue; }
        await pedir('/api/aprobar-carpetas', { id: t.id, carpetas: Object.fromEntries(vs.map(v => [v.nombre, { protagonista: v.protagonista, otras: v.otras }])) });
      } else if (t.pausa === 'distribucion') await pedir('/api/aprobar-distribucion', { id: t.id });
      else if (t.pausa === 'compilado') await pedir('/api/aprobar-compilado', { id: t.id });
      hechos.push({ id: t.id, pausa: t.pausa }); log(`Creyente: #${t.id} aprobado solo (${t.pausa})`);
    } catch (e) { log(`Creyente #${t.id}: ${e.message}`); await avisar(`🙏 Creyente: no pude aprobar solo #${t.id} (${t.pausa}): ${String(e.message).slice(0, 200)}. Apruébalo tú.`); }
  }
  return hechos;
}

module.exports = { activo, fijar, leer, revisar, ARCHIVO, PAUSAS };
