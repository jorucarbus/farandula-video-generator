// Resumen del gasto registrado (costos/registro.js). Uso: node scripts/costos.js [--dias 7]
const { resumen } = require('../costos/resumen');
const i = process.argv.indexOf('--dias'), dias = i > 0 ? Number(process.argv[i + 1]) || 7 : 7;
const r = resumen({ desde: new Date(Date.now() - dias * 864e5) });
const usd = n => '$' + n.toFixed(4);
const tabla = (titulo, filas, n = 12) => {
  console.log(`\n${titulo}`);
  for (const f of filas.slice(0, n)) console.log(`  ${usd(f.usd).padStart(9)}  ${String(f.llamadas).padStart(5)} llam.  ${f.clave}${f.caracteres ? `  ${f.caracteres} car.` : ''}${f.segundos ? `  ${f.segundos} s GPU (RunPod ≈ ${usd(f.usdRunpod)})` : ''}`);
};
console.log(`Gasto de los últimos ${dias} días: ${usd(r.total)} en ${r.eventos} eventos${r.supuestos ? ` (${r.supuestos} con precio supuesto)` : ''}`);
console.log(`Búsquedas de Google este mes: ${r.busquedasMes} de ${r.busquedasGratis} gratis`);
tabla('Por proveedor', r.porProveedor); tabla('Por tarea', r.porTarea, 20); tabla('Por modelo', r.porModelo); tabla('Por día', r.porDia, 14); tabla('Por trabajo / en vivo', r.porTrabajo, 15);
