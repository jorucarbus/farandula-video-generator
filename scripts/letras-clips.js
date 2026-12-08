// Mide dónde hay letras encima en los clips de una carpeta (gratis, local) y lo guarda en <carpeta>.letras.json. Reanuda: no repite lo medido.
// Uso: node scripts/letras-clips.js <carpeta> [--rehacer]
const path = require('path'), fs = require('fs'), L = require('../edl/letrasEnToma');
const carpeta = process.argv[2]; if (!carpeta || carpeta.startsWith('--')) { console.error('Uso: node scripts/letras-clips.js <carpeta> [--rehacer]'); process.exit(1); }
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), clips = JSON.parse(fs.readFileSync(path.join(DM, 'biblioteca', `${carpeta}.clips.json`), 'utf8'));
L.medir(carpeta, clips, { rehacer: process.argv.includes('--rehacer'), log: m => console.log(m) });
const r = L.resumen(carpeta, clips.map(c => c.id)); console.log(`${carpeta}: ${r.limpias} tomas limpias de ${r.medidas} medidas (${r.conLetras} con letras en algún momento; ${r.total - r.medidas} sin medir)`);
