// VIDEO CREYENTE (pedido de ella): botón «Creyente» junto a «Crear video» (y en Telegram al elegir el canal). Ella solo elige el canal
// y si va con gemelo; el resto pasa sin aprobación: guion, carpetas (las propuestas) y reparto por frase se aprueban solos,
// y la voz es SIEMPRE la gratis (nada de ElevenLabs). Se marca por trabajo (t.creyente); los demás videos siguen pidiendo aprobación.
// Lo que no se puede aprobar solo (un video sin carpeta principal) se avisa una vez y queda esperando a que ella lo vea.
'use strict';

const PAUSAS = ['guion', 'carpetas', 'distribucion', 'compilado'];
const marca = t => `${t.pausa}:${t.fase}`;
// ¿Este trabajo espera que creyente lo apruebe? (el bot de Telegram no lo manda al teléfono mientras tanto)
const pendiente = t => Boolean(t && t.creyente && t.estado === 'por aprobar' && PAUSAS.includes(t.pausa) && t.creyenteHecho !== marca(t));

// Aprueba lo que espera. `pedir(ruta, cuerpo)` = POST al propio gestor, `leerApi(ruta)` = GET. `avisar(texto)` (opcional) para lo que no pudo.
// Cada trabajo se intenta una vez por pausa; si falla, se avisa y ella lo aprueba a mano.
async function revisar(trabajos, { pedir, leerApi, avisar = () => {}, log = () => {} } = {}) {
  const hechos = [];
  for (const t of trabajos) {
    if (!pendiente(t)) continue;
    t.creyenteHecho = marca(t); // marcado antes de llamar: no se aprueba dos veces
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

module.exports = { revisar, pendiente, PAUSAS };
