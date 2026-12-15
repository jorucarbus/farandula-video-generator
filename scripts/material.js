// Paso «Material» (pedido de ella 2026-12-12): antes de aprobar carpetas, buscar el material de los involucrados.
// Nivel 1, lo que ya está en la PC y en Drive: su carpeta y cuántos clips tiene. Nivel 4, internet: a quien no tiene carpeta o tiene
// menos de MIN clips se le buscan tomas de paso (scripts/tomas-de-paso.js: YouTube/TikTok/Instagram con su cara confirmada, crea la
// carpeta, sube a Drive e indexa). Así la pantalla de Carpetas ya llega con todo y no hace falta escribir carpetas a mano.
// Deja material.json en la carpeta de la noticia (la pantalla de Carpetas lo muestra). Paso opcional: si falla, el video sigue.
// Pedido de ella (2026-12-15): NO se busca en internet con cuentas adivinadas. A quien tiene pocas tomas y no tiene sus cuentas
// originales dadas por ella (pestaña Artistas o la pantalla de Carpetas), se le marca «faltan cuentas» y se le piden. Caso real:
// la cuenta de Instagram encontrada para «Tony Aguirre» era de otra persona y su video salió con las tomas de un señor de sombrero.
// --buscar-sin-cuentas: el comportamiento de antes.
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

// tomas que de verdad sirven (etiquetadas, de 3 s o más): una carpeta con 11 archivos y 1 solo apto es una carpeta con 1 toma (caso Tony Aguirre)
function aptasDe(carpeta, archivos) {
  const B = path.join(RAIZ, 'data-motor', 'biblioteca'), et = leer(path.join(B, carpeta + '.etiquetas.json'), null); if (!et) return archivos;
  const cl = leer(path.join(B, carpeta + '.clips.json'), []), dur = Object.fromEntries((Array.isArray(cl) ? cl : cl.clips || []).filter(x => x && x.id).map(x => [x.id, x.duracion || 0]));
  return require('../edl/clipsDeOtros').tomasPosibles(et.clips || et, { duraciones: dur }).length;
}

// cuentas que dio ella a mano (Artistas o Carpetas): solo con eso se busca en internet
function cuentasConfirmadas(T, nombre) {
  const reg = T.deReg(nombre) || {};
  let ig = null; try { ig = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data-motor', 'instagram-personas.json'), 'utf8'))[T.norm(nombre)]; } catch { /* sin registro */ }
  return Boolean(reg.aMano || (ig && ig.aMano));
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
  const carpetas = [...new Set([...local, ...drive])], clipsDe = c => (local.includes(c) ? aptasDe(c, G.clipsDeBiblioteca(c).length) : drive.includes(c) ? MIN : 0); // en Drive sin bajar: se da por suficiente
  let cotejar; try { cotejar = require('../famosos').cotejar; } catch { /* opcional */ }
  const { todas, buscar } = plan({ guion, lectura, carpetas, clipsDe, alias: require('../edl/aliasPersonas').cargar().alias, cotejar });
  log(`Material de ${todas.length} persona(s): ${todas.map(x => `${x.nombre} (${x.carpeta ? x.clips + ' clips' : 'sin carpeta'})`).join(', ') || 'ninguna'}`);
  const salida = { fecha: new Date().toISOString(), personas: todas.map(x => ({ ...x, estado: x.clips >= MIN ? 'tenía' : 'pendiente' })) };
  const guardar = () => fs.writeFileSync(path.join(dir, 'material.json'), JSON.stringify(salida, null, 1));
  guardar();
  if (process.argv.includes('--sin-buscar')) return;
  const T = require('../edl/tomasDePaso'), sinCuentas = process.argv.includes('--buscar-sin-cuentas');
  for (const x of buscar) {
    if (!sinCuentas && !cuentasConfirmadas(T, x.nombre)) {
      const o = salida.personas.find(y => y.nombre === x.nombre); o.estado = 'faltan cuentas'; o.nota = 'pásame sus cuentas originales (Instagram, TikTok, YouTube) para sacar tomas de ahí'; guardar();
      log(`\n✋ ${x.nombre}: ${x.clips} clips y sin cuentas confirmadas por ti: no busco en internet a ciegas (se piden en Carpetas)`); continue;
    }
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
module.exports = { plan, MIN, cuentasConfirmadas };
