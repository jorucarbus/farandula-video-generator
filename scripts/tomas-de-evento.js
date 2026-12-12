// Tomas de paso sacadas de UN video del evento (YouTube): cuando la noticia viene de un texto pero el evento está grabado.
// Se baja entero en 1080p, se corta en planos y, para CADA carpeta aprobada (protagonista y otras), el juez confirma su cara contra
// su foto; los planos que sirven van a data-motor/tomas/<Carpeta>/, a su carpeta de Drive y al índice, antes del render.
// Uso: node scripts/tomas-de-evento.js --url <link de YouTube> --carpetas "Carpeta_A,Carpeta_B" [--nombres "Nombre A|Nombre B"] [--sin-subir]
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), os = require('os');
const T = require('../edl/tomasDePaso'), FI = require('../edl/fotoInstagram'), P = require('../edl/personas');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..'), DM = path.join(RAIZ, 'data-motor');
const YTDLP = process.env.YTDLP_BIN || 'yt-dlp', FFMPEG = process.env.FFMPEG || 'ffmpeg';
const DURACION_MAX = 3 * 3600, PLANOS = 40, POR_LLAMADA = 20, POR_PERSONA = 8;
const log = (...a) => console.log(...a);
const g = require('../gemini'), llamar = (p, u) => g.llamarJSON(p, u, g.TAREAS.historias);
const b64 = (f, ancho = 360) => { const o = path.join(os.tmpdir(), `cuadro-${process.pid}-${Math.random().toString(36).slice(2)}.jpg`); try { require('child_process').execFileSync(FFMPEG, ['-y', '-v', 'error', ...f, '-vf', `scale=${ancho}:-2`, '-frames:v', '1', o], { windowsHide: true, timeout: 60000 }); return fs.readFileSync(o).toString('base64'); } finally { fs.rmSync(o, { force: true }); } };

const idYT = u => (/(?:v=|youtu\.be\/|\/live\/|\/shorts\/|\/embed\/)([\w-]{11})/.exec(String(u)) || [])[1] || null;

async function main() {
  const url = arg('--url'), id = idYT(url); if (!id) throw new Error('el link del evento tiene que ser un video de YouTube');
  const carpetas = String(arg('--carpetas', '')).split(',').map(s => s.trim()).filter(Boolean); if (!carpetas.length) throw new Error('faltan las carpetas (--carpetas)');
  const nombres = String(arg('--nombres', '')).split('|'), nombreDe = (c, i) => (nombres[i] || '').trim() || c.replace(/_/g, ' ');

  // 1) la cara de cada persona: sin cara confirmable no se guarda nada suyo
  const personas = [];
  for (const [i, c] of carpetas.entries()) {
    const n = nombreDe(c, i); let ref = P.fotoAprobada(n, c);
    if (!ref) { const fi = await FI.fotoDeInstagram({ nombre: n }, { log }).catch(() => null); if (fi) ref = { ruta: fi.ruta }; }
    if (!ref) { log(`${n}: sin foto aprobada ni Instagram; no puedo confirmar su cara, se salta`); continue; }
    personas.push({ nombre: n, carpeta: c, refB64: b64(['-i', ref.ruta], 720) });
  }
  if (!personas.length) throw new Error('ninguna de las carpetas tiene cara de referencia');
  log(`Evento ${url} · buscar a: ${personas.map(p => p.nombre).join(', ')}`);

  // 2) bajarlo entero (los tramos sueltos fallan en Windows) en 1080p, sin reducir
  const info = JSON.parse(await T.correr(YTDLP, ['-J', '--no-warnings', '--no-playlist', url], { timeout: 120000 }));
  if (info.is_live) throw new Error('el evento sigue en directo: pega el link cuando termine');
  if ((info.duration || 0) > DURACION_MAX) throw new Error(`el video dura ${Math.round(info.duration / 60)} min; el máximo es ${DURACION_MAX / 60}`);
  log(`«${String(info.title || '').slice(0, 80)}» de ${info.channel || '?'} · ${Math.round((info.duration || 0) / 60)} min`);
  const dirTmp = path.join(DM, 'tmp', 'evento-' + id); fs.mkdirSync(dirTmp, { recursive: true });
  const video = path.join(dirTmp, id + '.mp4');
  if (!fs.existsSync(video)) { log('Bajando el video (1080p)…'); await T.correr(YTDLP, ['-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]/b', '--merge-output-format', 'mp4', '--no-playlist', '--no-warnings', '-o', video, url], { timeout: 3 * 3600e3 }); }
  try {
    const dim = require('../edl/biblioteca').dimensiones(video), amp = T.ampliacion(dim.ancho, dim.alto);
    if (amp > T.AMPLIACION_MAX) throw new Error(`resolución baja (${dim.ancho}x${dim.alto}): en el video vertical se ampliaría ${amp}×`);

    // 3) planos (más que con un video suelto: en un evento sale mucha gente)
    log('Buscando los cortes de cámara…');
    const { dura, cortes } = await T.cortesDe(video), ts = T.tramos(cortes, dura, { hasta: PLANOS });
    if (!ts.length) throw new Error('sin planos de 4 s o más');
    const cuadros = ts.map(t => b64(['-ss', String((t.a + t.b) / 2), '-i', video]));
    log(`${ts.length} planos para revisar`);

    // 4) juez por persona (cada plano se compara con su foto); un plano puede servir a dos personas si salen juntas
    const guardadas = {};
    for (const p of personas) { p.js = []; for (let i = 0; i < cuadros.length; i += POR_LLAMADA) p.js.push(...await T.juzgar(p.nombre, p.refB64, cuadros.slice(i, i + POR_LLAMADA), { llamar })); }
    // Parientes se parecen: el juez dio a Yeferson solo como «Cintia» (2026-12-12). Si un plano pasa para varias personas y en él UNA sale
    // sola, es solo de esa; si nadie sale sola, es un plano de grupo y vale para todas las que pasaron.
    ts.forEach((t, i) => { const pasan = personas.filter(p => T.sirve(p.js[i])); if (pasan.length < 2) return; const solas = pasan.filter(p => p.js[i].sola); if (solas.length === 1) pasan.filter(p => p !== solas[0]).forEach(p => { p.js[i] = { ...p.js[i], es: false, otraPersona: solas[0].nombre }; }); });
    for (const p of personas) {
      const js = p.js;
      const buenos = ts.map((t, i) => ({ t, j: js[i] })).filter(x => T.sirve(x.j)).sort((a, b) => Number(b.j.sola) - Number(a.j.sola)).slice(0, POR_PERSONA);
      log(`  ${p.nombre}: ${js.filter(j => j.es).length} planos con su cara, ${buenos.length} sirven${buenos.some(x => x.j.letras === 'borde') ? ' (algunos con letras en el borde: al editar se recortan)' : ''}${js.some(j => j.otraPersona) ? ` (${js.filter(j => j.otraPersona).length} eran de ${[...new Set(js.filter(j => j.otraPersona).map(j => j.otraPersona))].join(', ')} sola)` : ''}`);
      const dirSal = path.join(DM, 'tomas', p.carpeta); fs.mkdirSync(dirSal, { recursive: true }); guardadas[p.carpeta] = [];
      for (const { t } of buenos) {
        const f = path.join(dirSal, `toma-evento-${id}-${Math.round(t.a)}.mp4`);
        if (!fs.existsSync(f)) await T.correr(FFMPEG, ['-y', '-v', 'error', '-ss', String(t.a), '-t', String(+(t.b - t.a).toFixed(2)), '-i', video, '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', f], { timeout: 300000 });
        guardadas[p.carpeta].push(f);
      }
      // registro: dónde sale cada persona (si su cara se confirmó ahí)
      if (js.some(j => j.es)) T.anotar(p.nombre, x => {
        x.usados = [...new Set([...(x.usados || []), 'evento:' + id])].slice(-300);
        if (info.channel_url) x.dondeSale = [...new Map([...(x.dondeSale || []), { canal: info.channel || '', url: info.channel_url }].map(c => [c.url, c])).values()].slice(-10);
      });
    }

    const total = Object.values(guardadas).reduce((s, l) => s + l.length, 0);
    log(`\nTomas del evento guardadas: ${total} (${Object.entries(guardadas).map(([c, l]) => `${c}: ${l.length}`).join(', ')})`);
    if (!total || process.argv.includes('--sin-subir')) return;

    // 5) Drive + índice, para que el video que se está armando ya las use
    const drive = require('../drive'), SF = require('../edl/subirFamosos');
    for (const [c, rutas] of Object.entries(guardadas)) {
      if (!rutas.length) continue;
      const r = await SF.subirAFamosos({ carpeta: c, rutas, drive, log });
      log(`Drive ${r.carpeta}: ${r.subidos.length} subidas, ${r.saltados.length} ya estaban, ${r.fallos.length} fallaron`);
      await T.correr(process.execPath, ['-r', 'dotenv/config', path.join(RAIZ, 'scripts', 'biblioteca-indexar-nuevos.js'), r.carpeta], { timeout: 3600000 }).then(() => log(`Indexado ${r.carpeta}: listas para este video`)).catch(e => log(`Indexar ${r.carpeta}: ${e.message}`));
    }
  } finally { fs.rmSync(dirTmp, { recursive: true, force: true }); }
}

if (require.main === module) main().catch(e => { console.error('FALLO', e.message); process.exit(1); });
module.exports = { idYT };
