// Archiva en el disco de Telegram (farándula) los renders publicados y los en vivos usados, y libera el disco local y Drive.
// Uso: node -r dotenv/config scripts/archivar.js --listar | --todos | --clave <clave> [--clave …] [--sin-borrar]
// Necesita el disco encendido (lo enciende el gestor; o: disco-farandula\servidor.bat).
const path = require('path');
const A = require('../archivo/archivador');
const DM = path.join(__dirname, '..', 'data-motor');
const args = process.argv.slice(2), claves = args.flatMap((a, i) => a === '--clave' ? [args[i + 1]] : []);

(async () => {
  const lista = A.candidatos(DM);
  if (args.includes('--listar') || (!args.includes('--todos') && !claves.length)) {
    for (const c of lista) console.log(`${c.motivoNo ? '·' : '✓'} ${c.clave}  [${c.carpeta ? A.CARPETAS[c.carpeta] : c.motivoNo}]  ${(c.tam / 1048576).toFixed(0)} MB  ${c.titulo.slice(0, 70)}`);
    return console.log(`${lista.length} candidato(s). Usa --todos o --clave <clave>.`);
  }
  const s = await A.salud();
  if (!s) throw new Error(`el disco no responde en ${A.DISCO_URL} (¿encendido?)`);
  if (!s.sesion) throw new Error('disco sin sesión: ' + s.mensaje);
  const elegidos = lista.filter(c => !c.motivoNo && (args.includes('--todos') || claves.includes(c.clave)));
  console.log(`Archivando ${elegidos.length} de ${lista.length}…`);
  let bien = 0, mal = 0;
  for (const c of elegidos) {
    try { await A.archivarUno(c, DM, { borrar: !args.includes('--sin-borrar'), log: console.log }); bien++; }
    catch (e) { mal++; console.log(`  ✖ ${c.titulo.slice(0, 60)}: ${e.message}`); }
  }
  console.log(`Listo: ${bien} archivado(s), ${mal} con error. Nada se borró de lo que falló.`);
  if (mal) process.exitCode = 1;
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
