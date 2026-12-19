// Empalma la cita del en vivo (video + audio original) en el video narrativo ya renderizado, justo después de la frase que la
// presenta (la que termina en ':'). Lo corre noticia-a-video.js al final cuando el guion trae `cita`.
// Con `cita.partes` entran tres clips: gancho (al abrir), contexto (a la mitad) y remate (el video termina ahí).
// Uso: node scripts/insertar-cita.js --guion noticias/<n>/guion.json --palabras noticias/<n>/palabras.json --video renders/<n>.mp4
// Si el video ya tiene la cita (marca <video>.cita.json con el mismo tamaño) no hace nada.
const fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const NC = require('../envivo/noticiaCita'), { tramo } = require('../envivo/recortar'), PC = require('../envivo/partesCita'), ENC = require('../envivo/encuadre'), ENF = require('../envivo/enfasis'), { palabrasDeGuion } = require('../edl/tiemposPalabras');
const RAIZ = path.join(__dirname, '..'), VG = require('../edl/varianteGemelo'), VEL = VG.activa() ? Math.max(PC.VELOCIDAD, VG.VEL_CITA) : PC.VELOCIDAD;
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
const FFMPEG = process.env.FFMPEG_GRABAR || 'ffmpeg';

const g = JSON.parse(fs.readFileSync(arg('--guion'), 'utf8')), voz = JSON.parse(fs.readFileSync(arg('--palabras'), 'utf8')), video = arg('--video');
if (!g.cita) { console.log('El guion no tiene cita: nada que insertar.'); process.exit(0); }
const marca = video + '.cita.json';
try { const m = JSON.parse(fs.readFileSync(marca, 'utf8')); if (m.tam === fs.statSync(video).size) { console.log('La cita ya está insertada en este video.'); process.exit(0); } } catch { /* primera vez */ }

const dEV = path.join(RAIZ, 'data-motor', 'en-vivos', path.basename(g.cita.envivo));
const { cita, tr, fuente, video: grabacion, base } = NC.datosCita(dEV, g.cita.id), podcast = NC.esPodcast(fuente);
const sinVideo = () => { throw new Error('ya no está la grabación del en vivo (¿se archivó?): ' + dEV); };

// Los clips que entran: las 3 partes (gancho, contexto, remate) o la cita entera tras la frase que la presenta.
const alineado = voz.duracion || Math.max(0, ...(voz.palabras || []).map(p => p.e)), FOTO = 1 / 30;
let piezas, fin = null;
if (g.cita.partes) {
  const ps = PC.puntos(g.script, g.cita.partes), total = palabrasDeGuion(g.script).length;
  piezas = ps.map(p => {
    const pt = (g.cita.partesTramo || {})[p.tipo]; // largo elegido a mano en la línea de tiempo; si su grabación no lo cubre, va el original
    if (pt && pt.t1 > pt.t0) { const q = { ...p, t0: pt.t0, t1: pt.t1, libreAntes: pt.t0, libreDespues: pt.t1 }; if (PC.videoDeParte(dEV, q)) { p = q; console.log(`  ${p.tipo}: tramo elegido a mano ${pt.t0.toFixed(1)}–${pt.t1.toFixed(1)} s`); } else console.log(`  ${p.tipo}: el tramo elegido no está en lo bajado; va el original`); }
    const v = PC.videoDeParte(dEV, p); if (!v) { if (p.tipo === 'contexto') { console.log('  sin video del contexto: el video sale sin él'); return null; } return sinVideo(); }
    const tc = p.palabrasAntes <= 0 ? FOTO : p.palabrasAntes >= total ? Math.min(alineado, NC.tiempoDeCorte(g.script, voz, total) + 0.15) : NC.tiempoDeCorte(g.script, voz, p.palabrasAntes); // el gancho entra tras el primer cuadro (la portada)
    if (p.palabrasAntes >= total) fin = tc; // el video termina con ese clip: sin la cola de la narración
    return { ...p, grabacion: v.ruta, base: v.base, tc };
  }).filter(Boolean);
} else {
  if (!grabacion || !fs.existsSync(grabacion)) sinVideo();
  const p = NC.puntoDeInsercion(g.script, { ...cita, caracter: g.cita.caracter }); // donde dejaste la marca [CITA] (si no la moviste: tras los dos puntos o la frase más parecida)
  const tm = g.cita.tramo && g.cita.tramo.t1 > g.cita.tramo.t0 ? g.cita.tramo : null; // el tramo que elegiste en la línea de tiempo (agrandada o achicada)
  if (tm) { cita.t0 = tm.t0; cita.t1 = tm.t1; cita.libreAntes = tm.t0; cita.libreDespues = tm.t1; console.log(`  tramo elegido a mano: ${tm.t0.toFixed(1)}–${tm.t1.toFixed(1)} s`); }
  piezas = [{ tipo: 'cita', motivo: p.motivo, t0: cita.t0, t1: cita.t1, libreAntes: cita.libreAntes, libreDespues: cita.libreDespues, grabacion, base, tc: NC.tiempoDeCorte(g.script, voz, p.palabrasAntes) }];
  // otras citas pegadas por link ([CITA 2], [CITA 3]): cada una con su grabación, su tramo y su lugar
  for (const ex of g.citasExtra || []) {
    try {
      const d = NC.datosCita(path.join(RAIZ, 'data-motor', 'en-vivos', path.basename(ex.envivo)), ex.id); if (!d.video || !fs.existsSync(d.video)) { console.log('  sin grabación de la otra cita: ' + ex.envivo); continue; }
      const q = NC.puntoDeInsercion(g.script, { ...d.cita, texto: ex.texto || d.cita.texto, caracter: ex.caracter }), tm = ex.tramo && ex.tramo.t1 > ex.tramo.t0 ? ex.tramo : d.cita;
      piezas.push({ tipo: 'cita', motivo: q.motivo, t0: tm.t0, t1: tm.t1, libreAntes: tm.t0, libreDespues: tm.t1, grabacion: d.video, base: d.base || 0, tc: NC.tiempoDeCorte(g.script, voz, q.palabrasAntes), tr: d.tr, fuente: d.fuente, persona: ex.persona, id: ex.envivo, podcast: NC.esPodcast(d.fuente) });
    } catch (e) { console.log('  la otra cita no entra: ' + String(e.message).slice(0, 120)); }
  }
  piezas.sort((x, y) => x.tc - y.tc);
}

const ffprobe = (f, que, s = 'v:0') => execFileSync('ffprobe', ['-v', 'error', ...(s ? ['-select_streams', s] : []), '-show_entries', que, '-of', 'csv=p=0', f], { encoding: 'utf8', windowsHide: true }).trim();
const lufs = a => { const r = spawnSync(FFMPEG, ['-hide_banner', ...a, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', timeout: 300000, windowsHide: true, maxBuffer: 1 << 28 }); const m = [...String(r.stderr).matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop(); return m && Number(m[1]) > -60 ? Number(m[1]) : null; };
const tmp = path.join(RAIZ, 'data-motor', 'tmp', 'cita-' + process.pid); fs.mkdirSync(tmp, { recursive: true });
(async () => { try {
  const salida = path.join(tmp, 'con-cita.mp4'), bordes = {};
  // los clips suenan al mismo nivel que la narración (voz + música) del video, no más fuerte; los de un mismo video, parejos entre sí
  const nivel = Math.max(-30, Math.min(-12, (lufs(['-i', video]) ?? -17) + 1)); console.log(`  nivel de los clips: ${nivel.toFixed(1)} LUFS (narración ${(nivel - 1).toFixed(1)})`);
  const { acento } = require('../lienzo/portada').paletaDe(g.canal), clips = [];
  for (const [k, p] of piezas.entries()) {
    const t = tramo(p.t0, p.t1, { libreAntes: p.libreAntes, libreDespues: p.libreDespues, duracionTotal: (p.tr || tr).duracion }), desde = +Math.max(0, t.desde - p.base).toFixed(3); // un (p.podcast ?? podcast) solo tiene el tramo: su segundo 0 es `base`
    let dim = null; try { dim = ffprobe(p.grabacion, 'stream=width,height').split(',').map(Number); } catch { /* sin medidas */ }
    if (!(p.grabacion in bordes)) { // un solo recorte por archivo: los clips no cambian de tamaño entre sí
      bordes[p.grabacion] = null;
      try { const r = spawnSync(FFMPEG, NC.argsCropdetect(p.grabacion, desde, t.dura, (p.podcast ?? podcast) ? 17 : 24), { encoding: 'utf8', timeout: 120000, windowsHide: true }); bordes[p.grabacion] = NC.recorteDeBordes(r.stderr, dim[0], dim[1], (p.podcast ?? podcast) ? 0.7 : undefined); if (bordes[p.grabacion]) console.log(`  bordes negros quitados: ${bordes[p.grabacion]}`); } catch { /* sin recorte */ }
    }
    const recorte = bordes[p.grabacion], c = recorte && recorte.match(/crop=(\d+):(\d+)/), ass = `${p.tipo}-${k}.ass`;
    // vertical a pantalla completa, plano por plano; sin detección segura, a lo ancho como siempre
    const dimV = c ? [Number(c[1]), Number(c[2])] : dim, visto = !arg('--sin-encuadre') && dimV ? ENC.mirar(p.grabacion, desde, t.dura, { recorte: recorte || '' }) : null, planos = visto && ENC.planear(visto);
    if (planos && p.foco) planos.forEach(x => { if (x.modo === 'ancho') x.foco = p.foco; }); // parte de un plano muy abierto que se ve de cerca: { x, y, w, h } de 0 a 1
    if (planos) console.log(`  encuadre: ${planos.map(x => `${x.modo} ${((x.b - x.a) / 30).toFixed(1)} s`).join(' · ')}`);
    const pal = ((p.tr || tr).palabras || []).filter(w => w.s >= p.t0 - 0.25 && w.e <= p.t1 + 0.25 && (w.s + w.e) / 2 > p.t0 && (w.s + w.e) / 2 < p.t1);
    fs.writeFileSync(path.join(tmp, ass), NC.assCita({ rotulo: NC.rotuloDe(p.fuente || fuente, p.persona || g.cita.persona), dura: t.dura, rotuloY: planos && planos.some(x => x.modo !== 'ancho') ? 170 : 250, tramos: planos && planos.map((x, i) => (x.modo === 'uno' && x.cara.y0 * 1920 < 260 ? null : [x.a / 30, i === planos.length - 1 ? t.dura : x.b / 30])).filter(Boolean) }));
    const w = ENF.palabrasDeTarjeta(pal, t.desde), acercamientos = ENF.elegir(w, { gancho: ((g.cita.partes || {}).gancho || {}).texto, persona: p.persona || g.cita.persona, volumen: ENF.medirVolumen(FFMPEG, p.grabacion, desde, t.dura), dura: t.dura }); let subs = null;
    if (acercamientos.length) console.log(`  énfasis: ${acercamientos.map(e => `${e.t0.toFixed(1)}-${e.t1.toFixed(1)} s ×${e.z}${e.palabra >= 0 ? ` «${w[e.palabra].palabra}»` : ''}`).join(' · ')}`);
    if (w.length) { // tarjeta centrada; con el video a lo ancho, justo debajo de él
      const m = NC.margenSubtitulos(...(dimV || [])), siAncho = m > 560 ? m - 130 : m, margen = planos ? ENC.margen(planos, siAncho) : siAncho;
      subs = { ruta: await ENF.dibujarTarjetas(FFMPEG, { palabras: w, marcadas: new Set(acercamientos.map(e => e.palabra)), dura: t.dura, acento, sinTarjeta: !arg('--con-tarjeta'), salida: path.join(tmp, `subs-${k}.mov`) }), x: (1080 - ENF.ANCHO) / 2, y: 1920 - margen - ENF.ALTO + ENF.BAJO };
    }
    const suena = lufs(['-ss', String(desde), '-t', String(t.dura), '-i', p.grabacion]);
    console.log(`${p.tipo.toUpperCase()} ${p.id || cita.id}: ${t.dura.toFixed(1)} s (${(t.dura / VEL).toFixed(1)} s a ${VEL}×) del ${(p.podcast ?? podcast) ? '(p.podcast ?? podcast)' : 'en vivo'}, entra a los ${p.tc.toFixed(2)} s de la narración${p.motivo ? ` (${p.motivo})` : ''}`);
    clips.push({ tipo: p.tipo, grabacion: path.resolve(p.grabacion), tc: p.tc, desde, dura: t.dura, vel: VEL, ...(VG.activa() ? { zoom: VG.filtroCita() } : {}), ass, recorte, planos, acercamientos, subs, dim: dimV, ganancia: suena === null ? 0 : Math.max(-20, Math.min(20, nivel - suena)) });
  }
  if (fin === null) fin = Number(ffprobe(video, 'format=duration', null));
  const E = NC.piezasEmpalme({ componer: (x, k) => (x.planos ? ENC.filtros(x, k) : null), narrado: path.resolve(video), clips, fin, fontsdir: path.relative(tmp, path.join(RAIZ, 'assets', 'fuentes')) });
  for (const p of E.piezas) execFileSync(FFMPEG, [...p.args, p.nombre], { cwd: tmp, stdio: ['ignore', 'inherit', 'inherit'], timeout: 300000, windowsHide: true }); // cada pieza tarda segundos
  fs.writeFileSync(path.join(tmp, 'piezas.txt'), E.piezas.map(p => `file '${p.nombre}'`).join('\n') + '\n');
  execFileSync(FFMPEG, E.unir('piezas.txt', salida), { cwd: tmp, stdio: ['ignore', 'inherit', 'inherit'], timeout: 300000, windowsHide: true });
  fs.copyFileSync(salida, video);
  fs.writeFileSync(marca, JSON.stringify({ tam: fs.statSync(video).size, cita: cita.id, clips: clips.map(c => ({ tipo: c.tipo, tc: c.tc, dura: +(c.dura / c.vel).toFixed(3), vel: c.vel })), fecha: new Date().toISOString() }, null, 1));
  // ya se usó: el archivador puede guardar la grabación en Telegram cuando la dueña lo pida
  if (!arg('--prueba')) fs.writeFileSync(path.join(dEV, 'usado.json'), JSON.stringify({ marcado: new Date().toISOString(), por: path.basename(video), cita: cita.id, persona: g.cita.persona || undefined }));
  console.log(`Cita insertada → ${path.relative(RAIZ, video)}`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); } })().catch(e => { console.error(e.stack || e); process.exit(1); });
