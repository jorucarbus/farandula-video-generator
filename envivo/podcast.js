// Podcasts ya publicados (misma mecánica que los en vivos, pero sin bajar el video entero): audio → Whisper → citas, y después
// solo los TRAMOS de video de cada cita. Un tramo bajado con yt-dlp empieza donde cae el keyframe, no donde se pidió, así que su
// inicio real NO se supone: se mide comparando su audio con el del episodio (correlación). Si no calza, el tramo no se usa.
// Quedan en <carpeta>/tramos/cita-NN.mkv y tramos.json = { 'cita-01': { archivo, desde, dura, parecido } } (desde = segundo del episodio).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { detenerArbol } = require('./grabar');

const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
// Sesión de YouTube del Firefox de la superapp: sin ella YouTube a veces pide «confirma que no eres un bot».
const SESION = url => require('../edl/sesionYoutube').args(url);
const FFMPEG = process.env.FFMPEG_GRABAR || 'ffmpeg';
const IDIOMA = ['--extractor-args', 'youtube:lang=es']; // sin esto YouTube devuelve los títulos traducidos al inglés
const FORMATO = 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b'; // el video final mide 1080 de ancho: 4K solo ocupa disco
// Tramos: HLS primero (10 s por tramo). Pidiendo un tramo de los formatos directos, YouTube frena a ffmpeg y se queda colgado (medido 2026-12-07).
const FORMATO_TRAMO = 'bv*[height<=1080][protocol^=m3u8]+ba[protocol^=m3u8]/b[height<=1080][protocol^=m3u8]/' + FORMATO;
const ANTES = 25, DESPUES = 20, // margen del tramo: deja alargar la cita una o dos frases
   HZ = 2000, PARECIDO_MIN = 0.6;

// Al vencer el plazo corta todo el árbol: matar solo a yt-dlp deja a su ffmpeg huérfano.
const correr = (bin, args, { timeout = 3600000, ...op } = {}) => new Promise((resolve, reject) => {
  let vencido = false;
  const h = execFile(bin, args, { maxBuffer: 256 * 1024 * 1024, windowsHide: true, ...op }, (err, out, stderr) => { clearTimeout(reloj); if (err || vencido) reject(new Error(`${path.basename(bin)}: ${vencido ? 'se colgó' : String(stderr || err.message).slice(-300)}`)); else resolve(out); });
  const reloj = setTimeout(() => { vencido = true; detenerArbol(h.pid); }, timeout);
});

// Id de un video de YouTube (watch, youtu.be, live, shorts, embed) o null.
function idDeVideo(url) {
  const m = String(url || '').trim().match(/^https?:\/\/(?:(?:www|m|music)\.)?(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|live\/|shorts\/|embed\/))([\w-]{11})(?![\w-])/i);
  return m ? m[1] : null;
}
const urlDeVideo = id => `https://www.youtube.com/watch?v=${id}`;

// Link de un canal (con o sin pestaña) → link limpio del canal, o null si no es un canal.
function urlCanal(url) {
  const m = String(url || '').trim().match(/^https?:\/\/(?:(?:www|m)\.)?youtube\.com\/(@[^/?#\s]+|channel\/[\w-]+|c\/[^/?#\s]+|user\/[^/?#\s]+)(?:\/(?:videos|live|streams|featured|podcasts|shorts|playlists)?)?\/?(?:[?#]\S*)?$/i);
  return m ? `https://www.youtube.com/${m[1]}` : null;
}

// Una línea por episodio: «link» o «link | invitado».
function leerLineas(texto) {
  return String(texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const [u, ...r] = l.split('|'), id = idDeVideo(u);
    if (!id) throw new Error(`no es un link de un video de YouTube: ${u.trim().slice(0, 80)}`);
    return { id, invitado: r.join('|').trim().slice(0, 60) };
  });
}

// Últimos episodios de la pestaña /videos, sin descargar nada.
async function listarEpisodios(url, { n = 30, bin = YTDLP } = {}) {
  const c = urlCanal(url); if (!c) throw new Error('pon el link del canal de YouTube (https://www.youtube.com/@canal)');
  const j = JSON.parse(await correr(bin, ['-J', '--flat-playlist', '--playlist-end', String(n), '--no-warnings', ...IDIOMA, '--extractor-args', 'youtubetab:approximate_date', ...SESION(c), c + '/videos'], { timeout: 120000 }));
  return (j.entries || []).filter(e => e && e.id).map(e => ({ id: e.id, titulo: e.title || '', duracion: e.duration || null, estado: e.live_status || null,
    fecha: e.timestamp ? new Date(e.timestamp * 1000).toISOString().slice(0, 10) : null })); // fecha aproximada
}

// Publicado de verdad: ni estreno pendiente, ni directo en curso, ni directo recién terminado que YouTube aún procesa.
const publicado = estado => !['is_upcoming', 'is_live', 'post_live'].includes(estado);

async function bajarAudio(url, dir, { bin = YTDLP, ffmpeg = FFMPEG } = {}) {
  const wav = path.join(dir, 'audio.wav'); if (fs.existsSync(wav) && fs.statSync(wav).size > 1000) return wav;
  await correr(bin, ['--no-playlist', '--no-progress', '-N', '4', ...IDIOMA, '-f', 'ba/b', '-o', path.join(dir, 'fuente-audio.%(ext)s'), ...SESION(url), url]);
  const f = fs.readdirSync(dir).find(x => /^fuente-audio\./.test(x) && !/\.(part|ytdl)$/.test(x)); if (!f) throw new Error('yt-dlp no dejó el audio');
  const tmp = path.join(dir, 'audio.tmp.wav'); // se renombra al final: un corte a mitad no deja un audio incompleto que parezca bueno
  await correr(ffmpeg, ['-y', '-v', 'error', '-i', path.join(dir, f), '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', tmp]);
  fs.renameSync(tmp, wav); fs.unlinkSync(path.join(dir, f));
  return wav;
}

const argsTramo = (url, base, a, b) => ['--no-playlist', '--no-progress', '--force-overwrites', ...IDIOMA, '-f', FORMATO_TRAMO, '--merge-output-format', 'mkv',
  '--download-sections', `*${a.toFixed(2)}-${b.toFixed(2)}`, '-o', `${base}.%(ext)s`, ...SESION(url), url];

// Muestras mono a HZ. first_pts=0 conserva el hueco si el audio del tramo empieza después que su video.
async function muestras(archivo, { desde = null, dura = null, ffmpeg = FFMPEG } = {}) {
  const b = await correr(ffmpeg, ['-v', 'error', ...(desde != null ? ['-ss', String(desde)] : []), ...(dura != null ? ['-t', String(dura)] : []), '-i', archivo, '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(HZ), '-f', 's16le', '-'], { encoding: 'buffer' });
  const out = new Float64Array(b.length >> 1); for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(i * 2);
  return out;
}

// Dónde está `trozo` dentro de `largo`: { pos, parecido } con correlación normalizada (1 = idéntico).
function ubicar(trozo, largo) {
  const n = trozo.length; if (!n || largo.length < n) return { pos: 0, parecido: 0 };
  let et = 0, el = 0; for (let i = 0; i < n; i++) { et += trozo[i] * trozo[i]; el += largo[i] * largo[i]; }
  let mejor = -1, pos = 0;
  for (let k = 0; k + n <= largo.length; k++) {
    let s = 0; for (let i = 0; i < n; i++) s += trozo[i] * largo[k + i];
    const c = et && el > 0 ? s / Math.sqrt(et * el) : 0;
    if (c > mejor) { mejor = c; pos = k; }
    if (k + n < largo.length) el += largo[k + n] * largo[k + n] - largo[k] * largo[k];
  }
  return { pos, parecido: +mejor.toFixed(3) };
}

// Segundo del episodio en que empieza el archivo del tramo. Compara 6 s del tramo (desde donde habla la cita) contra el audio del episodio ±25 s.
async function medirInicio(tramo, wav, cita, pedidoDesde) {
  const t = await muestras(tramo), ini = Math.max(0, Math.round((cita.t0 - pedidoDesde) * HZ)), n = Math.min(6 * HZ, t.length - ini);
  if (n < 2 * HZ) return { desde: null, parecido: 0 };
  const centro = pedidoDesde + ini / HZ, a = Math.max(0, centro - 25), largo = await muestras(wav, { desde: a, dura: 56 });
  const r = ubicar(t.subarray(ini, ini + n), largo);
  return { desde: +(a + (r.pos - ini) / HZ).toFixed(3), parecido: r.parecido };
}

// Corre fn sobre cada elemento, con a lo sumo n a la vez.
async function aLaVez(lista, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, lista.length)) }, async () => { while (i < lista.length) await fn(lista[i++]); }));
}

const leerTramos = dir => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'tramos.json'), 'utf8')); } catch { return {}; } };

// Baja el tramo de cada cita. Devuelve las que NO quedaron fiables (para bajar el video completo).
async function bajarTramos(url, dir, citas, wav, { duracion = null, log = () => {}, bajar = (u, base, a, b) => correr(YTDLP, argsTramo(u, base, a, b), { timeout: 180000 }), medir = medirInicio } = {}) {
  const dT = path.join(dir, 'tramos'); fs.mkdirSync(dT, { recursive: true });
  const st = leerTramos(dir), malas = [];
  // Hasta TRAMOS_A_LA_VEZ (3) tramos bajando a la vez: cada uno es un yt-dlp aparte y no dependen entre sí.
  const pendientes = citas.filter(c => !(st[c.id] && fs.existsSync(path.join(dT, st[c.id].archivo))));
  const unTramo = async c => {
    const a = Math.max(0, c.t0 - ANTES), b = Math.min(duracion || Infinity, c.t1 + DESPUES); let motivo = '';
    for (let v = 0; v < 2 && !st[c.id]; v++) {
      try {
        await bajar(url, path.join(dT, c.id), a, b);
        const f = fs.readdirSync(dT).find(x => x.startsWith(c.id + '.') && /\.(mkv|mp4|webm)$/.test(x) && !/\.f[\d-]+\./.test(x)); if (!f) throw new Error('no quedó el archivo');
        const m = await medir(path.join(dT, f), wav, c, a);
        if (m.desde == null || m.parecido < PARECIDO_MIN) throw new Error(`el audio no calza con el episodio (parecido ${m.parecido})`);
        st[c.id] = { archivo: f, desde: m.desde, parecido: m.parecido, pedido: +a.toFixed(3) };
        fs.writeFileSync(path.join(dir, 'tramos.json'), JSON.stringify(st, null, 1));
        log(`  tramo ${c.id}: empieza en ${m.desde} s (pedido ${a.toFixed(2)}, desfase ${(m.desde - a).toFixed(2)} s, parecido ${m.parecido})`);
      } catch (e) { motivo = e.message; }
    }
    if (!st[c.id]) { malas.push({ id: c.id, motivo }); log(`  tramo ${c.id}: NO fiable — ${motivo}`); }
  };
  await aLaVez(pendientes, Number(process.env.TRAMOS_A_LA_VEZ) || 3, unTramo);
  return malas.sort((x, y) => citas.findIndex(c => c.id === x.id) - citas.findIndex(c => c.id === y.id));
}

// Archivo de video donde está la cita y qué segundo del episodio es su segundo 0. Primero la grabación completa; si no, su tramo.
function videoDeCita(dir, idCita) {
  let fsd = []; try { fsd = fs.readdirSync(dir); } catch { return null; }
  const v = fsd.find(x => /^video\.(mkv|mp4|webm|ts)$/i.test(x)); if (v) return { ruta: path.join(dir, v), base: 0 };
  // directo todavía grabándose (citas al paso): el archivo parcial ya se puede leer (mpegts)
  const p = fsd.filter(x => /^video\.(mkv|mp4|webm|ts)\.part$/i.test(x)).sort((a, b) => fs.statSync(path.join(dir, b)).size - fs.statSync(path.join(dir, a)).size)[0]; if (p) return { ruta: path.join(dir, p), base: 0 };
  const t = leerTramos(dir)[idCita], r = t && path.join(dir, 'tramos', t.archivo);
  return r && fs.existsSync(r) ? { ruta: r, base: t.desde } : null;
}
// Todos los archivos de video de la carpeta (grabación completa y tramos).
function videosDe(dir) {
  const out = []; let l = []; try { l = fs.readdirSync(dir); } catch { return out; }
  const v = l.find(x => /^video\.(mkv|mp4|webm|ts)$/i.test(x)); if (v) out.push(path.join(dir, v));
  for (const t of Object.values(leerTramos(dir))) { const r = path.join(dir, 'tramos', t.archivo); if (fs.existsSync(r)) out.push(r); }
  return out;
}

module.exports = { idDeVideo, urlDeVideo, urlCanal, leerLineas, listarEpisodios, publicado, bajarAudio, argsTramo, ubicar, medirInicio, bajarTramos, leerTramos, videoDeCita, videosDe, FORMATO, HZ };
