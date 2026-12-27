// Tomas de paso sacadas de UN video del evento (YouTube): cuando la noticia viene de un texto pero el evento está grabado.
// Se baja entero en 1080p, se corta en planos y, para CADA carpeta aprobada (protagonista y otras), el juez confirma su cara contra
// su foto; los planos que sirven van a data-motor/tomas/<Carpeta>/, a su carpeta de Drive y al índice, antes del render.
// Con --guion, primero escucha el audio y busca los MOMENTOS que cuentan las frases; --momentos-salida guarda qué toma va en qué frase.
// --local <carpeta de data-motor/en-vivos/…>: en vez de YouTube, el EN VIVO ya grabado en la PC (su video y su transcripción): no se baja ni
// se vuelve a transcribir nada; sirve para que lo que se vio en el directo (el robo, la pelea…) entre como tomas de cada frase.
// Uso: node scripts/tomas-de-evento.js --url <link de YouTube> --carpetas "Carpeta_A,Carpeta_B" [--nombres "Nombre A|Nombre B"] [--guion guion.json] [--momentos-salida f.json] [--sin-subir]
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), os = require('os');
const T = require('../edl/tomasDePaso'), FI = require('../edl/fotoInstagram'), P = require('../edl/personas');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..'), DM = path.join(RAIZ, 'data-motor');
const YTDLP = process.env.YTDLP_BIN || 'yt-dlp', FFMPEG = process.env.FFMPEG || 'ffmpeg';
const DURACION_MAX = 8 * 3600, LARGO = 40 * 60, PLANOS = 40, POR_LLAMADA = 20, POR_PERSONA = 8;
const log = (...a) => console.log(...a);
// Las caras las juzga la PC (herramientas/juez_tomas.py, sin Gemini; pedido de ella 2026-12-27). TOMAS_GEMINI=1 vuelve al juez de Gemini.
const conGemini = process.env.TOMAS_GEMINI === '1', g = require('../gemini'), llamar = (p, u) => g.llamarJSON(p, u, g.TAREAS.historias);
const b64 = (f, ancho = 360) => { const o = path.join(os.tmpdir(), `cuadro-${process.pid}-${Math.random().toString(36).slice(2)}.jpg`); try { require('child_process').execFileSync(FFMPEG, ['-y', '-v', 'error', ...f, '-vf', `scale=${ancho}:-2`, '-frames:v', '1', o], { windowsHide: true, timeout: 60000 }); return fs.readFileSync(o).toString('base64'); } finally { fs.rmSync(o, { force: true }); } };

// Audio del evento → texto (Whisper en la PC, gratis) → una llamada barata a Gemini marca en qué bloques de 20 s pasa (o se cuenta)
// lo de cada frase del guion. Devuelve fragmentos [{ a, b, frases: [k], motivo }]; con casi nada de voz (pura música) devuelve [].
// (el prompt y el reparto en bloques viven en envivo/momentos.js: también los usa el en vivo)
async function momentosDelGuion(video, guion, yaTranscrito = null) {
  if (!yaTranscrito) log('Escuchando el audio (Whisper en la PC)…');
  const w = yaTranscrito || await require('../edl/tiemposPalabras').ejecutarWhisper(video, { modelo: 'small', vad: true, timeout: 3 * 3600e3 });
  const pal = (w.palabras || []).filter(p => p.w && Number.isFinite(p.s));
  if (pal.length < 30) { log('  casi no hay voz (música o ruido): planos de todo el video'); return []; }
  return require('../envivo/momentos').momentosDeFrases(pal, guion.beats.map(b => b.frase), { log });
}

// Cortes de cámara solo dentro de los momentos (en un video de horas, analizar todo pasaría de 15 min): ffmpeg con -ss/-t por momento.
async function cortesEnMomentos(video, momentos, dura) {
  const cortes = [];
  for (const m of momentos) {
    const err = await new Promise(ok => require('child_process').execFile(FFMPEG, ['-hide_banner', '-ss', String(m.a), '-t', String(m.b - m.a), '-i', video, '-vf', "scale=320:-2,select='gt(scene,0.32)',showinfo", '-an', '-f', 'null', '-'], { timeout: 600000, maxBuffer: 1 << 26, windowsHide: true }, (e, o, er) => ok(String(er))));
    cortes.push(...[...err.matchAll(/pts_time:([\d.]+)/g)].map(x => m.a + Number(x[1])));
  }
  return { dura, cortes };
}

const idYT = u => (/(?:v=|youtu\.be\/|\/live\/|\/shorts\/|\/embed\/)([\w-]{11})/.exec(String(u)) || [])[1] || null;

// el en vivo grabado en la PC: { video, transcripcion|null, nombre }
function enVivoLocal(dir) {
  const d = fs.existsSync(dir) ? dir : path.join(DM, 'en-vivos', dir); if (!fs.existsSync(d)) throw new Error('no encuentro el en vivo ' + dir);
  const v = fs.readdirSync(d).find(x => /^video\.(mp4|mkv|webm|mov|ts|flv)$/i.test(x)); if (!v) throw new Error('el en vivo ' + path.basename(d) + ' no tiene video guardado');
  const ft = path.join(d, 'transcripcion.json'), tr = fs.existsSync(ft) ? JSON.parse(fs.readFileSync(ft, 'utf8')) : null;
  return { video: path.join(d, v), transcripcion: tr && Array.isArray(tr.palabras) ? tr : null, nombre: path.basename(d) };
}

async function main() {
  const local = arg('--local'), vivo = local ? enVivoLocal(local) : null, url = vivo ? null : arg('--url');
  const id = vivo ? 'vivo-' + vivo.nombre.replace(/[^\w-]+/g, '-').slice(0, 48) : idYT(url); if (!id) throw new Error('el link del evento tiene que ser un video de YouTube');
  const carpetas = String(arg('--carpetas', '')).split(',').map(s => s.trim()).filter(Boolean); if (!carpetas.length) throw new Error('faltan las carpetas (--carpetas)');
  const nombres = String(arg('--nombres', '')).split('|'), nombreDe = (c, i) => (nombres[i] || '').trim() || c.replace(/_/g, ' ');

  // 1) la cara de cada persona: sin cara confirmable no se guarda nada suyo
  const personas = [];
  for (const [i, c] of carpetas.entries()) {
    const n = nombreDe(c, i); let ref = P.fotoAprobada(n, c);
    if (!ref) require('../edl/caraLocal').faltaCara(n, { motivo: 'tomas de evento' }); // ya no se adivina en Instagram: se le piden fotos
    if (!ref) { log(`${n}: sin foto aprobada; no puedo confirmar su cara, se salta (te pido fotos suyas por Telegram)`); continue; }
    personas.push({ nombre: n, carpeta: c, ref: ref.ruta, refB64: conGemini ? b64(['-i', ref.ruta], 720) : null });
  }
  if (!personas.length) throw new Error('ninguna de las carpetas tiene cara de referencia');
  log(`${vivo ? 'En vivo ' + vivo.nombre : 'Evento ' + url} · buscar a: ${personas.map(p => p.nombre).join(', ')}`);

  // 2) bajarlo entero (los tramos sueltos fallan en Windows) en 1080p, sin reducir
  const info = vivo ? { duration: (vivo.transcripcion && vivo.transcripcion.duracion) || Number(require('child_process').execFileSync(require('ffprobe-static').path, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', vivo.video], { encoding: 'utf8' })) || 0, title: vivo.nombre, channel: 'en vivo grabado' }
    : JSON.parse(await T.correr(YTDLP, ['-J', '--no-warnings', '--no-playlist', ...require('../edl/sesionYoutube').args(url), url], { timeout: 120000 }));
  if (info.is_live) throw new Error('el evento sigue en directo: pega el link cuando termine');
  if ((info.duration || 0) > DURACION_MAX) throw new Error(`el video dura ${Math.round(info.duration / 60)} min; el máximo es ${DURACION_MAX / 60}`);
  const fGuion = arg('--guion'), guion = fGuion && fs.existsSync(fGuion) ? JSON.parse(fs.readFileSync(fGuion, 'utf8')) : null, conGuion = Boolean(guion && (guion.beats || []).length);
  const largo = (info.duration || 0) > LARGO; // un evento de horas (galas, finales): primero el AUDIO, luego solo los trozos que hacen falta
  log(`«${String(info.title || '').slice(0, 80)}» de ${info.channel || '?'} · ${Math.round((info.duration || 0) / 60)} min`);
  const dirTmp = path.join(DM, 'tmp', 'evento-' + id); fs.mkdirSync(dirTmp, { recursive: true });
  const FMT = ['-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]/b', '--merge-output-format', 'mp4', '--no-playlist', '--no-warnings', ...require('../edl/sesionYoutube').args(url)];
  const video = vivo ? vivo.video : path.join(dirTmp, id + '.mp4');
  try {
    // fuentes: archivos de video con su segundo de inicio en el evento. Corto: el video entero. Largo: audio primero y, si hay momentos, el video entero.
    let fuentes = [], momentos = [];
    if (vivo) { // ya está en la PC y ya se transcribió: solo falta marcar dónde pasa cada frase
      if (largo && !conGuion) throw new Error('para un en vivo tan largo hace falta el guion');
      momentos = conGuion ? await momentosDelGuion(video, guion, vivo.transcripcion).catch(e => { log('  momentos: ' + e.message); return []; }) : [];
      if (largo && !momentos.length) throw new Error('el en vivo no tiene ningún momento de las frases del guion');
      fuentes = [{ ruta: video, desde: 0, entero: true }];
    } else if (!largo) {
      if (!fs.existsSync(video)) { log('Bajando el video (1080p)…'); await T.correr(YTDLP, [...FMT, '-o', video, url], { timeout: 3 * 3600e3 }); }
      momentos = conGuion ? await momentosDelGuion(video, guion).catch(e => { log('  momentos: ' + e.message + ' (sigo con planos de todo el video)'); return []; }) : [];
      fuentes = [{ ruta: video, desde: 0, entero: true }];
    } else {
      if (!conGuion) throw new Error(`el video dura ${Math.round(info.duration / 60)} min: para uno tan largo hace falta el guion (se buscan solo sus momentos)`);
      const audio = path.join(dirTmp, id + '.m4a');
      if (!fs.existsSync(audio)) { log(`Video de ${Math.round(info.duration / 60)} min: bajo primero solo el AUDIO…`); await T.correr(YTDLP, ['-f', 'ba[ext=m4a]/ba', '--no-playlist', '--no-warnings', '-o', audio, url], { timeout: 3600e3 }); }
      momentos = await momentosDelGuion(audio, guion);
      if (!momentos.length) throw new Error('el audio no tiene ningún momento de las frases del guion');
      // trozos sueltos (--download-sections) fallan en esta PC: ffmpeg muere con código 143 (probado 2026-12-12). Con momentos
      // confirmados por el audio vale la pena bajar el video entero (unos 7 GB en 1080p para 5 h) y se borra al terminar.
      log(`${momentos.length} momento(s) en el audio: bajo el video entero en 1080p (puede tardar)…`);
      if (!fs.existsSync(video)) await T.correr(YTDLP, [...FMT, '-o', video, url], { timeout: 6 * 3600e3 });
      fuentes = [{ ruta: video, desde: 0, entero: true }];
    }
    const dim = require('../edl/biblioteca').dimensiones(fuentes[0].ruta), amp = T.ampliacion(dim.ancho, dim.alto);
    if (amp > T.AMPLIACION_MAX) throw new Error(`resolución baja (${dim.ancho}x${dim.alto}): en el video vertical se ampliaría ${amp}×`);

    // 3) planos. Con guion: PRIMERO los momentos del evento que cuentan sus frases (el audio dice dónde pasa cada cosa), y con lo que
    //    falte, planos del resto del video (relleno). Sin guion o sin palabras: planos repartidos por todo el video, como antes.
    // planos: a, b relativos a su archivo (src); abs = segundo en el evento (para el nombre de la toma)
    log('Buscando los cortes de cámara…');
    const deMomentos = [], relleno = [];
    for (const fu of fuentes) {
      const { dura, cortes } = largo ? await cortesEnMomentos(fu.ruta, momentos, info.duration) : await T.cortesDe(fu.ruta), plano = (t, extra) => ({ src: fu.ruta, a: t.a, b: t.b, abs: fu.desde + t.a, ...extra });
      const ms = fu.entero ? momentos : [{ ...fu.momento, a: fu.desde, b: fu.desde + dura }];
      for (const m of ms) for (const t of T.tramos(cortes.filter(c => c > m.a - fu.desde && c < m.b - fu.desde).map(c => c - (m.a - fu.desde)), Math.min(dura, m.b - fu.desde) - (m.a - fu.desde), { hasta: 4, min: 3 })) {
        const x = plano({ a: +(t.a + m.a - fu.desde).toFixed(2), b: +(t.b + m.a - fu.desde).toFixed(2) }, { frases: m.frases, motivo: m.motivo });
        if (!deMomentos.some(y => y.src === x.src && x.a < y.b && y.a < x.b)) deMomentos.push(x);
      }
      if (fu.entero && !largo) relleno.push(...T.tramos(cortes, dura, { hasta: deMomentos.length ? 16 : PLANOS }).map(t => plano(t)).filter(x => !deMomentos.some(y => x.a < y.b && y.a < x.b)));
    }
    const ts = [...deMomentos, ...relleno];
    if (!ts.length) throw new Error('sin planos de 4 s o más');
    const aJpg = (t, i) => { const o = path.join(dirTmp, `cuadro-${i}.jpg`); require('child_process').execFileSync(FFMPEG, ['-y', '-v', 'error', '-ss', String((t.a + t.b) / 2), '-i', t.src, '-vf', 'scale=720:-2', '-frames:v', '1', o], { windowsHide: true, timeout: 60000 }); return o; };
    const cuadros = conGemini ? ts.map(t => b64(['-ss', String((t.a + t.b) / 2), '-i', t.src])) : ts.map(aJpg);
    log(`${ts.length} planos para revisar (${deMomentos.length} de los momentos que cuenta el guion, ${relleno.length} del resto)`);

    // 4) juez por persona (cada plano se compara con su foto); un plano puede servir a dos personas si salen juntas
    const guardadas = {}, porFrase = {};
    for (const p of personas) { p.js = []; if (!conGemini) { p.js = await T.juzgarLocal(p.ref, cuadros); continue; } for (let i = 0; i < cuadros.length; i += POR_LLAMADA) p.js.push(...await T.juzgar(p.nombre, p.refB64, cuadros.slice(i, i + POR_LLAMADA), { llamar })); }
    // Parientes se parecen: el juez dio a Yeferson solo como «Cintia» (2026-12-12). Si un plano pasa para varias personas y en él UNA sale
    // sola, es solo de esa; si nadie sale sola, es un plano de grupo y vale para todas las que pasaron.
    ts.forEach((t, i) => { const pasan = personas.filter(p => T.sirve(p.js[i])); if (pasan.length < 2) return; const solas = pasan.filter(p => p.js[i].sola); if (solas.length === 1) pasan.filter(p => p !== solas[0]).forEach(p => { p.js[i] = { ...p.js[i], es: false, otraPersona: solas[0].nombre }; }); });
    for (const p of personas) {
      const js = p.js;
      const buenos = ts.map((t, i) => ({ t, j: js[i] })).filter(x => T.sirve(x.j)).sort((a, b) => Number(Boolean(b.t.frases)) - Number(Boolean(a.t.frases)) || Number(b.j.sola) - Number(a.j.sola)).slice(0, POR_PERSONA); // primero las del momento que se cuenta
      log(`  ${p.nombre}: ${js.filter(j => j.es).length} planos con su cara, ${buenos.length} sirven (${buenos.filter(x => x.t.frases).length} del momento que se cuenta)${buenos.some(x => x.j.letras === 'borde') ? ' (algunos con letras en el borde: al editar se recortan)' : ''}${js.some(j => j.otraPersona) ? ` (${js.filter(j => j.otraPersona).length} eran de ${[...new Set(js.filter(j => j.otraPersona).map(j => j.otraPersona))].join(', ')} sola)` : ''}`);
      const dirSal = path.join(DM, 'tomas', p.carpeta); fs.mkdirSync(dirSal, { recursive: true }); guardadas[p.carpeta] = [];
      for (const { t } of buenos) {
        const f = path.join(dirSal, `toma-evento-${id}-${Math.round(t.abs)}.mp4`);
        if (!fs.existsSync(f)) await T.correr(FFMPEG, ['-y', '-v', 'error', '-ss', String(t.a), '-t', String(+(t.b - t.a).toFixed(2)), '-i', t.src, '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', f], { timeout: 300000 });
        guardadas[p.carpeta].push(f); if (t.frases) for (const k of t.frases) (porFrase[k] = porFrase[k] || []).push({ carpeta: p.carpeta, archivo: path.basename(f), motivo: t.motivo });
      }
      // registro: dónde sale cada persona (si su cara se confirmó ahí)
      if (js.some(j => j.es)) T.anotar(p.nombre, x => {
        x.usados = [...new Set([...(x.usados || []), (vivo ? 'envivo:' : 'evento:') + id])].slice(-300);
        if (info.channel_url) x.dondeSale = [...new Map([...(x.dondeSale || []), { canal: info.channel || '', url: info.channel_url }].map(c => [c.url, c])).values()].slice(-10);
      });
    }

    // qué toma muestra el momento de cada frase: el montaje la pone en ESA frase (scripts/video-narrativo.js)
    if (arg('--momentos-salida') && Object.keys(porFrase).length) fs.writeFileSync(arg('--momentos-salida'), JSON.stringify({ video: url || video, frases: guion.beats.map(b => b.frase), porFrase }, null, 1));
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
  } finally { fs.rmSync(dirTmp, { recursive: true, force: true }); } // en vivo local: su video vive fuera de dirTmp y no se toca
}

if (require.main === module) main().catch(e => { console.error('FALLO', e.message); process.exit(1); });
module.exports = { idYT };
