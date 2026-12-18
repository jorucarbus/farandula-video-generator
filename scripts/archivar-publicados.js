// Una vez (y cuando haga falta): crea «archivo» dentro de cada carpeta de canal de «para publicar» y mueve ahí
// los videos que la superapp tiene marcados como publicados. Lo no publicado no se toca.
// Uso: node scripts/archivar-publicados.js [--probar]
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), AD = require('../edl/archivoDrive'), PD = require('./publicar-en-drive');
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
(async () => {
  const probar = process.argv.includes('--probar'), d = require('../drive'), cliente = d.getDriveOAuth() || d.getDrive();
  const PUBLICAR = process.env.GOOGLE_DRIVE_PUBLICAR_FOLDER_ID || '1Zni4Algee1RJTO7qt7BvGV7TwJfTZt1t';
  const r = await cliente.files.list({ q: `'${PUBLICAR}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`, fields: 'files(id,name)', pageSize: 200, supportsAllDrives: true, includeItemsFromAllDrives: true });
  for (const c of r.data.files || []) { if (!probar) await AD.carpetaArchivo(cliente, c.id); console.log(`${probar ? '(probar) ' : ''}${c.name}/${AD.NOMBRE}`); }
  const est = JSON.parse(fs.readFileSync(path.join(DM, 'renders', 'estado-publicacion.json'), 'utf8'));
  let total = 0, sin = 0;
  for (const [n, e] of Object.entries(est)) {
    if (!e.publicado) continue;
    const m = (() => { try { return JSON.parse(fs.readFileSync(AD.registro(n, DM), 'utf8')); } catch { return null; } })();
    if (!m || !m.driveId) { sin++; continue; } if (m.archivado) continue;
    if (probar) { console.log('  movería', m.carpeta, '·', m.nombreArchivo); total++; continue; }
    const x = await AD.archivar(n, { cliente, dm: DM }); total += x.movidos ? 1 : 0;
    console.log(`  ${x.movidos ? '✔' : '✖'} ${m.carpeta} · ${m.nombreArchivo}${x.fallos && x.fallos.length ? ' · ' + x.fallos.join('; ') : ''}`);
  }
  console.log(`${probar ? 'Movería' : 'Archivados'}: ${total} videos · publicados sin copia en Drive: ${sin}`);
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
