// Graba un video o un en vivo de YouTube (y lo que yt-dlp soporte) en la MEJOR calidad que se emita, y saca el audio
// que oye Whisper. No se puede grabar mejor de lo que transmite el streamer: "bv*+ba/b" toma el mejor video + mejor audio.
// En vivo: yt-dlp graba desde "ahora" (o desde el inicio con desdeInicio, si YouTube guarda el DVR) hasta que termina.
// Para probar se puede cortar a los N minutos (hastaMinutos): en VOD se pide solo ese tramo; en vivo se detiene el proceso.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
const FFMPEG = process.env.FFMPEG_GRABAR || 'ffmpeg'; // el del PATH (8.x): el de ffmpeg-static es viejo para unir VP9/AV1 + Opus
const EXT_VIDEO = ['.mkv', '.mp4', '.webm', '.ts'];

// Argumentos de yt-dlp. destBase: ruta sin extensión (yt-dlp pone la suya).
function argsYtDlp(url, destBase, { enVivo = false, desdeInicio = false, hastaMinutos = null, ffmpeg = FFMPEG, formato = 'bv*+ba/b' } = {}) {
  const a = ['--no-playlist', '--no-progress', '--newline', '-f', formato, '--merge-output-format', 'mkv',
    '-o', `${destBase}.%(ext)s`, '--write-info-json', '--no-write-comments'];
  if (/[\\/]/.test(ffmpeg)) a.push('--ffmpeg-location', ffmpeg); // solo con ruta completa; si no, yt-dlp usa el del PATH
  if (enVivo) {
    a.push('--hls-use-mpegts'); // si se corta a mitad, lo grabado sigue siendo reproducible
    if (desdeInicio) a.push('--live-from-start');
    // Con tope: el ffmpeg que graba se detiene solo y cierra bien el archivo (matarlo deja el final dañado).
    if (hastaMinutos) a.push('--downloader-args', `ffmpeg_o:-t ${Math.round(hastaMinutos * 60)}`);
  } else if (hastaMinutos) {
    a.push('--download-sections', `*0-${Math.round(hastaMinutos * 60)}`, '--force-keyframes-at-cuts');
  }
  a.push(...require('../edl/sesionYoutube').args(url), url);
  return a;
}

// Datos sin descargar: si es en vivo, título, canal, duración.
function infoDe(url, { bin = YTDLP } = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, ['-J', '--no-playlist', '--no-warnings', '--extractor-args', 'youtube:lang=es', url], { maxBuffer: 64 * 1024 * 1024, timeout: 120000 }, (err, out, stderr) => {
      if (err) return reject(new Error('yt-dlp: ' + String(stderr || err.message).slice(-300)));
      try {
        const j = JSON.parse(out);
        const t = j.release_timestamp || j.timestamp, ud = String(j.upload_date || '');
        resolve({ publicado: t ? new Date(t * 1000).toLocaleDateString('sv') : /^\d{8}$/.test(ud) ? ud.replace(/(....)(..)(..)/, '$1-$2-$3') : null, descripcion: String(j.description || '').slice(0, 3000),
          id: j.id, titulo: j.title, canal: j.channel || j.uploader, enVivo: j.is_live === true || j.live_status === 'is_live',
          estado: j.live_status || null, inicio: j.release_timestamp ? j.release_timestamp * 1000 : null, duracion: j.duration || null, altura: j.height || null, fps: j.fps || null });
      } catch (e) { reject(e); }
    });
  });
}

// Busca el archivo que dejó yt-dlp (la extensión depende de los formatos; un en vivo cortado queda como .part).
function archivoGrabado(destBase) {
  const dir = path.dirname(destBase), base = path.basename(destBase);
  const todos = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.startsWith(base + '.')) : [];
  const listo = todos.find(f => EXT_VIDEO.includes(path.extname(f).toLowerCase()) && !/\.f\d+\./.test(f));
  if (listo) return path.join(dir, listo);
  const parte = todos.filter(f => f.endsWith('.part')).map(f => path.join(dir, f))
    .sort((x, y) => fs.statSync(y).size - fs.statSync(x).size)[0];
  if (!parte) return null;
  const nuevo = parte.replace(/\.part$/, '').replace(/\.f\d+(\.\w+)$/, '$1'); // "video.mp4.part" → "video.mp4"
  fs.renameSync(parte, nuevo);
  return nuevo;
}

// Detiene yt-dlp Y sus hijos: en Windows matar solo yt-dlp deja a su ffmpeg grabando, huérfano, para siempre.
function detenerArbol(pid) {
  if (!pid) return;
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {});
  else try { process.kill(-pid, 'SIGINT'); } catch { try { process.kill(pid); } catch {} }
}

// parar(): se consulta cada 5 s; si devuelve true se corta la grabación y se sigue con lo grabado (botón «Detener» de la agenda).
function grabar(url, destBase, { enVivo = false, desdeInicio = false, hastaMinutos = null, log = () => {}, bin = YTDLP, parar = null, formato } = {}) {
  fs.mkdirSync(path.dirname(destBase), { recursive: true });
  const ya = archivoGrabado(destBase);
  if (ya && !ya.endsWith('.part')) { log(`  ya estaba grabado: ${path.basename(ya)}`); return Promise.resolve(ya); }
  return new Promise((resolve, reject) => {
    const p = spawn(bin, argsYtDlp(url, destBase, { enVivo, desdeInicio, hastaMinutos, formato }), { windowsHide: true });
    let cola = '', cortado = false, ultimo = 0;
    const leer = d => {
      cola = (cola + d).slice(-4000);
      const linea = String(d).trim().split(/\r?\n/).pop();
      if (Date.now() - ultimo > 15000 && linea) { ultimo = Date.now(); log('  ' + linea.slice(0, 140)); }
    };
    p.stdout.on('data', leer); p.stderr.on('data', leer);
    let reloj = null;
    // Respaldo por si ffmpeg no respeta el tope: a los N + 2 min se corta todo el árbol (lo grabado en .part se rescata).
    if (enVivo && hastaMinutos) reloj = setTimeout(() => { cortado = true; log('  el tope no cortó solo: detengo la grabación'); detenerArbol(p.pid); }, (hastaMinutos + 2) * 60000);
    const vigia = parar ? setInterval(() => { if (!cortado && parar()) { cortado = true; log('  detenida a pedido: sigo con lo grabado'); detenerArbol(p.pid); } }, 5000) : null;
    p.on('error', reject);
    p.on('close', code => {
      clearTimeout(reloj); clearInterval(vigia);
      setTimeout(() => { // Windows suelta el archivo un momento después de cerrar el proceso
        const f = archivoGrabado(destBase);
        if (f && (code === 0 || cortado)) return resolve(f);
        reject(new Error(`yt-dlp terminó con código ${code}: ${cola.slice(-400)}`));
      }, cortado ? 1500 : 200);
    });
  });
}

// Audio para Whisper: WAV 16 kHz mono (lo que el modelo usa por dentro; así no se decodifica el video dos veces).
function argsAudio(video, wav) { return ['-y', '-v', 'error', '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav]; }
function extraerAudio(video, wav, { ffmpeg = FFMPEG } = {}) {
  if (fs.existsSync(wav) && fs.statSync(wav).size > 1000) return Promise.resolve(wav);
  return new Promise((resolve, reject) => execFile(ffmpeg, argsAudio(video, wav), { timeout: 3600000 },
    (err, _o, stderr) => err ? reject(new Error('ffmpeg audio: ' + String(stderr || err.message).slice(-300))) : resolve(wav)));
}

// Alto y fps reales de lo grabado (para decir con honestidad qué calidad se consiguió).
function calidadDe(video, { ffprobe = process.env.FFPROBE_BIN || 'ffprobe' } = {}) {
  return new Promise(resolve => execFile(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,codec_name', '-show_entries', 'format=duration', '-of', 'json', video],
    (err, out) => {
      if (err) return resolve(null);
      try {
        const j = JSON.parse(out), s = (j.streams || [])[0] || {}, [n, d] = String(s.r_frame_rate || '0/1').split('/').map(Number);
        resolve({ ancho: s.width, alto: s.height, fps: d ? Math.round(n / d * 100) / 100 : null, codec: s.codec_name, duracion: Number(j.format && j.format.duration) || null });
      } catch { resolve(null); }
    }));
}

module.exports = { detenerArbol, argsYtDlp, argsAudio, infoDe, grabar, extraerAudio, archivoGrabado, calidadDe };
