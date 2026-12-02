// Último paso de «Corregir» en el gestor: el video corregido ya reemplazó al anterior, así que la copia de respaldo
// (data-motor/noticias/<nombre>/corregir-respaldo) ya no hace falta. Uso: node scripts/limpiar-correccion.js <nombre>
const fs = require('fs');
const path = require('path');
const n = path.basename(String(process.argv[2] || ''));
if (!/^[\w-]+$/.test(n)) { console.error('nombre inválido'); process.exit(1); }
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
fs.rmSync(path.join(DM, 'noticias', n, 'corregir-respaldo'), { recursive: true, force: true });
console.log('Respaldo de la corrección borrado:', n);
