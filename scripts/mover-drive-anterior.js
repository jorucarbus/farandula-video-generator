// Paso de «Pasar a otro canal» en el gestor: el video ya se subió a la carpeta del canal nuevo; aquí la copia vieja (mp4 + portada)
// de la carpeta del canal anterior va a la PAPELERA de Drive (recuperable ~30 días). Solo si la subida nueva quedó en OTRA carpeta.
// Uso: node scripts/mover-drive-anterior.js <nombre>
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

async function mover(n, { papelera = null } = {}) {
  if (!/^[\w-]+$/.test(String(n || ''))) throw new Error('nombre inválido');
  const antes = leerJ(path.join(DM, 'noticias', n, 'corregir-respaldo', 'drive-anterior.json')), ahora = leerJ(path.join(DM, 'renders', `${n}.drive.json`));
  if (!antes || !antes.driveId) return { movidos: 0, motivo: 'no había copia anterior en Drive' };
  if (!ahora || ahora.driveId === antes.driveId || ahora.carpetaId === antes.carpetaId) return { movidos: 0, motivo: 'la copia nueva no se subió a otra carpeta: no toco la anterior' };
  papelera = papelera || require('../drive').enviarAPapelera; let movidos = 0;
  for (const id of [antes.driveId, antes.portadaId].filter(Boolean)) { try { await papelera(id); movidos++; } catch (e) { console.log('  no pude mandar a la papelera', id, String(e.message).slice(0, 100)); } }
  return { movidos, carpeta: antes.carpeta };
}
module.exports = { mover };
if (require.main === module) mover(process.argv[2]).then(r => console.log(r.movidos ? `Copia vieja (${r.carpeta}) en la papelera de Drive: ${r.movidos} archivo(s)` : 'Nada que mover: ' + r.motivo)).catch(e => { console.error('FALLO', e.message); process.exit(1); });
