// Siembra el registro de logos con los guiones ya hechos (data-motor/noticias/*/guion.json) y baja los logos de lo que
// se nombra en 2 videos o más dentro de 30 días. Uso: node scripts/logos-semilla.js [--dias 30]
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path');
const LG = require('../edl/logos');
const DM = path.join(__dirname, '..', 'data-motor'), NOT = path.join(DM, 'noticias');
const dias = Number((process.argv.find((a, i) => process.argv[i - 1] === '--dias')) || 30);

(async () => {
  const hoy = Date.now(), vistos = new Set(); let r = LG.leer(), n = 0;
  for (const d of fs.readdirSync(NOT)) {
    const m = d.match(/^gestor-(\d{4}-\d\d-\d\d)-[a-z0-9]+/); if (!m) continue;
    const id = m[0], fecha = m[1]; if (vistos.has(id) || hoy - Date.parse(fecha) > dias * 864e5) continue;
    const f = path.join(NOT, d, 'guion.json'); if (!fs.existsSync(f)) continue; vistos.add(id);
    let g; try { g = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    const texto = g.script || (g.beats || []).map(b => b.frase).join(' '); if (!texto) continue;
    try { const ents = await LG.entidades(texto); r = LG.anotar(ents, id, { fecha, r }); n++; console.log(`${id}: ${ents.map(e => e.nombre).join(', ') || '—'}`); }
    catch (e) { console.log(`${id}: ${String(e.message).slice(0, 80)}`); }
  }
  LG.guardar(r);
  console.log(`\n${n} guiones leídos. Buscando logos de lo que sale en ${LG.MIN_VIDEOS}+ videos…`);
  for (const [k, x] of Object.entries(r)) if (LG.toca(x)) {
    try { const a = await LG.bajarLogo(k, x); console.log(a ? `✔ ${x.nombre} (${LG.recientes(x)} videos): ${x.fuente}` : `✖ ${x.nombre} (${LG.recientes(x)} videos): sin logo oficial`); }
    catch (e) { console.log(`✖ ${x.nombre}: ${String(e.message).slice(0, 80)}`); }
    LG.guardar(r);
  }
  console.log('LISTO');
})();
