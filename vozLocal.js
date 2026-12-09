// Narrador local y gratis (Qwen3-TTS 1.7B dentro de Voicebox) para los videos de CITAS; las noticias siguen en ElevenLabs.
// Levanta su propio servidor de Voicebox, sin ventana, con carpeta y puerto del motor: no toca la app del escritorio.
// La voz se copia de data-motor/voz-local/muestra.mp3 (+ muestra.txt con lo que dice). Elegida por la dueña en prueba ciega, 2026-12-08.
// Si falla, falla: nunca cae a ElevenLabs por su cuenta (eso gastaría créditos sin permiso). VOZ_CITAS=elevenlabs vuelve al modo anterior.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn, execFileSync, spawnSync } = require('child_process');
const T = require('./edl/tiemposPalabras');

const DIR = path.join(__dirname, 'data-motor', 'voz-local'), PERFIL = 'Narradora de citas';
const PUERTO = 17494, URL_BASE = `http://127.0.0.1:${PUERTO}`, LIBRE_MB = 5900; // el modelo ocupa hasta ~5,8 GB
const FFMPEG = () => process.env.FFMPEG_BIN || require('ffmpeg-static');
const esperar = ms => new Promise(r => setTimeout(r, ms));

const toca = (guion, env = process.env) => !!(guion && guion.cita) && env.VOZ_CITAS !== 'elevenlabs';

// Lo que se le manda a decir: sin marcas de emoción y con las siglas que leía mal escritas como suenan.
const paraDecir = t => String(t).replace(/\[[^\]\n]{1,40}\]/g, ' ').replace(/\bVIP\b/g, 'vip').replace(/\s+([,.;:?!])/g, '$1').replace(/\s+/g, ' ').replace(/:\s*$/, '.').trim();

// Cuánto se apartó la lectura del guion (0 = idéntica): palabras que faltan + palabras inventadas. Los nombres raros que Whisper
// escribe distinto suman un poco; por eso se compara contra un tope y no contra cero.
function errorDeLectura(texto, oidas) {
  const al = T.alinearPalabras(texto, oidas), n = al.length || 1, exactas = al.filter(p => p.exacta).length;
  return { faltan: (n - exactas) / n, sobran: Math.max(0, oidas.length - exactas) / n, total: ((n - exactas) + Math.max(0, oidas.length - exactas)) / n };
}

// Whisper marca pegados el fin de una frase y el inicio de la otra. Ahí se insertan los clips de la cita, así que el corte debe caer
// en el silencio REAL: en cada fin de frase se toma el silencio más largo y cercano.
function ajustarASilencios(palabras, silencios, duracion) {
  const out = palabras.map(p => ({ ...p }));
  for (let i = 0; i < out.length; i++) {
    if (!/[.:;?!…]["»”)]*$/.test(out[i].w)) continue;
    const sig = out[i + 1];
    if (!sig) { const cola = silencios.find(x => x.t1 >= duracion - 0.05); out[i].e = +(cola && cola.t0 > out[i].s ? cola.t0 : duracion).toFixed(3); continue; } // la última palabra llega hasta el silencio final: dentro de ella también hay micropausas (la "t", la "c")
    const c = (out[i].e + sig.s) / 2, nota = x => (x.t1 - x.t0) - 0.5 * Math.max(0, x.t0 - c, c - x.t1), s = silencios.filter(x => x.t1 > c - 0.35 && x.t0 < c + 0.35 && x.t0 > out[i].s && x.t1 < sig.e).sort((x, y) => nota(y) - nota(x))[0];
    if (!s) continue;
    out[i].e = +s.t0.toFixed(3); sig.s = +s.t1.toFixed(3);
  }
  return out;
}

function medirSilencios(audio, duracion) {
  const r = spawnSync(FFMPEG(), ['-hide_banner', '-i', audio, '-af', 'silencedetect=noise=-38dB:d=0.1', '-f', 'null', '-'], { encoding: 'utf8' }), out = [];
  for (const m of String(r.stderr).matchAll(/silence_(start|end): (-?[\d.]+)/g)) m[1] === 'start' ? out.push({ t0: Math.max(0, +m[2]), t1: duracion }) : out.length && (out[out.length - 1].t1 = +m[2]);
  return out;
}

const api = async (ruta, o = {}) => { const r = await fetch(URL_BASE + ruta, { signal: AbortSignal.timeout(60000), ...o }), t = await r.text(); if (!r.ok) throw new Error(`Voicebox ${ruta}: ${r.status} ${t.slice(0, 200)}`); return t ? JSON.parse(t) : null; };
const post = (ruta, cuerpo) => api(ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });

const libreMB = () => { try { return +execFileSync('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).trim().split('\n')[0]; } catch { return Infinity; } };

// La tarjeta gráfica se comparte con Ollama y Whisper: se le pide a Ollama que suelte la memoria y se espera a que haya lugar.
async function hacerLugar(log, maxMs = 900000) {
  const O = (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/+$/, ''), t0 = Date.now();
  for (let aviso = false; ; aviso = true) {
    if (libreMB() >= LIBRE_MB) return;
    try { for (const m of (await (await fetch(O + '/api/ps', { signal: AbortSignal.timeout(3000) })).json()).models || []) await fetch(O + '/api/generate', { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }), signal: AbortSignal.timeout(10000) }); } catch { /* Ollama cerrado: nada que soltar */ }
    await esperar(3000);
    if (libreMB() >= LIBRE_MB) return;
    if (Date.now() - t0 > maxMs) throw new Error(`la tarjeta gráfica está ocupada (${libreMB()} MB libres, hacen falta ${LIBRE_MB}). Cierra juegos o la app Voicebox y reintenta.`);
    if (!aviso) log('  la tarjeta gráfica está ocupada; espero a que se libere…');
    await esperar(12000);
  }
}

async function abrirServidor() {
  const exe = path.join(process.env.APPDATA || '', 'sh.voicebox.app', 'backends', 'cuda', 'voicebox-server-cuda.exe');
  if (!fs.existsSync(exe)) throw new Error('no encuentro Voicebox con su motor de tarjeta gráfica en esta PC');
  if (await api('/health', { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) throw new Error('ya hay otra narración local en marcha; reintenta cuando termine');
  const reg = fs.openSync(path.join(DIR, 'servidor.log'), 'w');
  const p = spawn(exe, ['--data-dir', path.join(DIR, 'voicebox'), '--port', String(PUERTO), '--parent-pid', String(process.pid)], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', reg, reg] });
  let murio = false; p.on('exit', () => { murio = true; }); p.on('error', () => { murio = true; });
  for (let i = 0; i < 90; i++) { if (murio) break; if (await api('/health', { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) return p; await esperar(1000); }
  cerrarServidor(p); throw new Error('Voicebox no arrancó (detalle en data-motor/voz-local/servidor.log)');
}
function cerrarServidor(p) { try { spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }); } catch { /* ya cerrado */ } }

async function perfil() {
  const ya = (await api('/profiles')).find(p => p.name === PERFIL);
  if (ya && (await api(`/profiles/${ya.id}/samples`)).length) return ya.id;
  const p = ya || await post('/profiles', { name: PERFIL, language: 'es' }), f = new FormData();
  f.append('file', new Blob([fs.readFileSync(path.join(DIR, 'muestra.mp3'))]), 'muestra.mp3'); f.append('reference_text', fs.readFileSync(path.join(DIR, 'muestra.txt'), 'utf8').trim());
  await api(`/profiles/${p.id}/samples`, { method: 'POST', body: f }); return p.id;
}

async function leer(profile_id, texto, seed, salida) {
  const g = await post('/generate', { profile_id, text: texto, language: 'es', engine: 'qwen', model_size: '1.7B', seed, require_downloaded: true }), t0 = Date.now();
  for (;;) {
    await esperar(2000); const h = await api('/history/' + g.id);
    if (h.status === 'failed') throw new Error('Voicebox no pudo narrar: ' + String(h.error || 'sin detalle').slice(0, 200));
    if (h.status === 'completed') break;
    if (Date.now() - t0 > 900000) throw new Error('Voicebox tardó más de 15 minutos');
  }
  fs.writeFileSync(salida, Buffer.from(await (await fetch(`${URL_BASE}/audio/${g.id}`)).arrayBuffer()));
  await api('/history/' + g.id, { method: 'DELETE' }).catch(() => {});
}

// Narra `script` y deja el mp3 en `audio`. → { modelo, duracion, palabras:[{w,s,e}] } (mismas palabras que el guion, en orden).
async function narrar(script, audio, { log = console.log, intentos = 3, tope = 0.12 } = {}) {
  const texto = paraDecir(script), t0 = Date.now(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-local-')); let mejor = null, p = null;
  try {
    await hacerLugar(log); p = await abrirServidor(); const id = await perfil();
    for (let k = 0; k < intentos; k++) {
      const wav = path.join(tmp, `${k}.wav`); await leer(id, texto, 7 + k * 14, wav);
      const w = await T.ejecutarWhisper(wav, { dispositivo: 'cpu' }), e = errorDeLectura(texto, w.palabras);
      log(`  lectura ${k + 1}: ${w.duracion.toFixed(1)} s, ${(e.total * 100).toFixed(0)} % distinta al guion`);
      if (!mejor || e.total < mejor.e.total) mejor = { wav, w, e };
      if (e.total <= tope) break;
    }
  } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; } finally { if (p) cerrarServidor(p); }
  try {
    if (mejor.e.total > tope * 2) throw new Error(`la voz local leyó mal el guion ${intentos} veces (${(mejor.e.total * 100).toFixed(0)} % distinto). Reintenta o cambia alguna palabra rara.`);
    fs.mkdirSync(path.dirname(audio), { recursive: true });
    execFileSync(FFMPEG(), ['-v', 'error', '-y', '-i', mejor.wav, '-af', 'loudnorm=I=-24.8:TP=-3,aresample=44100', '-ac', '1', '-c:a', 'libmp3lame', '-q:a', '2', audio]); // mismo nivel que la voz de ElevenLabs ya corregida
    const duracion = mejor.w.duracion, al = T.alinearPalabras(script, mejor.w.palabras, { duracion }).map(x => ({ w: x.palabra, s: x.t0, e: x.t1 }));
    require('./costos/registro').gpuLocal({ tarea: 'voz:cita', modelo: 'qwen3-tts-1.7b', segundos: (Date.now() - t0) / 1000, audioSegundos: duracion });
    return { modelo: 'qwen3-tts-1.7b (local)', duracion, palabras: ajustarASilencios(al, medirSilencios(audio, duracion), duracion) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { toca, paraDecir, errorDeLectura, ajustarASilencios, narrar };
