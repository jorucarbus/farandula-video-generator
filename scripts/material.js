// Paso «Material» (pedido de ella 2026-12-12): antes de aprobar carpetas, buscar el material de los involucrados.
// Nivel 1, lo que ya está en la PC y en Drive: su carpeta y cuántos clips tiene. Nivel 4, internet: a quien no tiene carpeta o tiene
// menos de MIN clips se le buscan tomas de paso (scripts/tomas-de-paso.js: YouTube/TikTok/Instagram con su cara confirmada, crea la
// carpeta, sube a Drive e indexa). Así la pantalla de Carpetas ya llega con todo y no hace falta escribir carpetas a mano.
// Deja material.json en la carpeta de la noticia (la pantalla de Carpetas lo muestra). Paso opcional: si falla, el video sigue.
// Uso: node scripts/material.js --noticia data-motor/noticias/<nombre> [--max 3] [--sin-buscar]
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..');
const MIN = 5, MAX = Number(arg('--max', 3)), ESPERA = 25 * 60e3;
const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const log = (...a) => console.log(...a);

// quién necesita búsqueda: personas sin carpeta y carpetas seguras con pocos clips (la protagonista primero)
function plan({ guion, lectura, carpetas, clipsDe, alias = {}, cotejar }) {
  const PR = require('../edl/propuestaCarpetas'), p = PR.proponer({ guion, lectura, carpetas, alias, cotejar });
  const con = [p.protagonista, ...p.otras].filter(x => x && x.segura).map(x => ({ nombre: x.nombres[0] || x.carpeta.replace(/_/g, ' '), carpeta: x.carpeta, clips: clipsDe(x.carpeta) }));
  const sin = p.sinCarpeta.map(nombre => ({ nombre, carpeta: null, clips: 0 }));
  const todas = [...con, ...sin], buscar = todas.filter(x => x.clips < MIN).slice(0, MAX);
  return { todas, buscar };
}

function correr(args, prefijo) {
  return new Promise(ok => {
    const h = spawn(process.execPath, args, { cwd: RAIZ, windowsHide: true }), lineas = [];
    const leerLinea = b => String(b).split(/\r?\n/).filter(Boolean).forEach(l => { lineas.push(l); log(prefijo + l); });
    h.stdout.on('data', leerLinea); h.stderr.on('data', leerLinea);
    const reloj = setTimeout(() => { lineas.push('FALLO tardó más de 25 min'); h.kill(); }, ESPERA);
    h.on('close', code => { clearTimeout(reloj); ok({ code, lineas }); });
  });
}

async function main() {
  const dir = arg('--noticia'); if (!dir || !fs.existsSync(path.join(dir, 'guion.json'))) throw new Error('falta --noticia con guion.json');
  const guion = leer(path.join(dir, 'guion.json'), {}), lectura = leer(path.join(dir, 'lectura.json'), {});
  const G = require('../gestor/biblioteca'), local = G.carpetasBiblioteca();
  const drive = await require('../drive').obtenerCarpetasFamosos().then(m => Object.keys(m)).catch(e => { log('Drive no respondió (' + String(e.message).slice(0, 80) + '): solo carpetas de la PC'); return []; });
  const carpetas = [...new Set([...local, ...drive])], clipsDe = c => (local.includes(c) ? G.clipsDeBiblioteca(c).length : drive.includes(c) ? MIN : 0); // en Drive sin bajar: se da por suficiente
  let cotejar; try { cotejar = require('../famosos').cotejar; } catch { /* opcional */ }
  const { todas, buscar } = plan({ guion, lectura, carpetas, clipsDe, alias: require('../edl/aliasPersonas').cargar().alias, cotejar });
  log(`Material de ${todas.length} persona(s): ${todas.map(x => `${x.nombre} (${x.carpeta ? x.clips + ' clips' : 'sin carpeta'})`).join(', ') || 'ninguna'}`);
  const salida = { fecha: new Date().toISOString(), personas: todas.map(x => ({ ...x, estado: x.clips >= MIN ? 'tenía' : 'pendiente' })) };
  const guardar = () => fs.writeFileSync(path.join(dir, 'material.json'), JSON.stringify(salida, null, 1));
  guardar();
  if (process.argv.includes('--sin-buscar')) return;
  for (const x of buscar) {
    log(`\n▶ Tomas de paso en internet: ${x.nombre}${x.carpeta ? ` (${x.carpeta}: ${x.clips} clips)` : ' (sin carpeta)'}`);
    const r = await correr([path.join(RAIZ, 'scripts', 'tomas-de-paso.js'), '--persona', x.nombre, ...(x.carpeta ? ['--carpeta', x.carpeta] : [])], '  ');
    const o = salida.personas.find(y => y.nombre === x.nombre), n = Number((r.lineas.map(l => /Tomas guardadas: (\d+)/.exec(l)).find(Boolean) || [])[1] || 0);
    const drv = r.lineas.map(l => /^Drive: (?:carpeta NUEVA )?(\S+)/.exec(l)).find(Boolean), fallo = r.lineas.find(l => /FALLO|no tengo la cara/.test(l));
    o.tomasNuevas = n; o.carpeta = o.carpeta || (drv && drv[1]) || null;
    o.estado = n > 0 ? 'buscadas' : /no tengo la cara/.test(fallo || '') ? 'sin cara' : 'sin tomas';
    o.nota = n > 0 ? `${n} toma(s) nuevas de internet` : fallo ? fallo.replace(/^.*?(FALLO|Error:?)\s*/, '').slice(0, 160) : 'no encontré planos limpios con su cara';
    guardar();
  }
  log(`\nMaterial: ${salida.personas.map(x => `${x.nombre}: ${x.estado}${x.tomasNuevas ? ' (+' + x.tomasNuevas + ')' : ''}`).join(' · ')}`);
}

if (require.main === module) main().catch(e => { console.error('FALLO', e.message); process.exit(1); });
module.exports = { plan, MIN };
