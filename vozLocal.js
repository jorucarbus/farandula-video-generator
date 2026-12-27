// Narrador local y gratis (Qwen3-TTS 1.7B directo, herramientas/qwen_voz.py) para los videos de CITAS y para TODO lo de los canales que no
// monetizan (regla de la dueña, 2026-12-08: esos canales ya no hacen videos cortos, se narran gratis). Las noticias de los canales que
// monetizan siguen en ElevenLabs. La voz se copia de data-motor/voz-local/muestra.mp3 (+ muestra.txt con lo que dice), elegida en prueba ciega.
// También es el RESPALDO: si ElevenLabs se queda sin créditos, el resto del mes se narra acá (cada video prueba antes ElevenLabs, así vuelve solo al renovarse).
// Si falla, falla: nunca cae a ElevenLabs por su cuenta (eso gastaría créditos sin permiso). VOZ_LOCAL=no en .env vuelve todo a ElevenLabs.
const fs = require('fs'), path = require('path'), os = require('os');
const { execFile, execFileSync, spawnSync } = require('child_process');
const T = require('./edl/tiemposPalabras');

const DIR = path.join(__dirname, 'data-motor', 'voz-local'), LIBRE_MB = 6200; // el modelo ocupa hasta ~6 GB
const PAUSA = 0.4; // aire mínimo entre frases: Qwen deja ~0,15 s y suena atropellado (ElevenLabs deja ~0,4)
const PY = () => process.env.QWEN_PY || path.join(os.homedir(), 'proyectos', 'qwen-venv', 'Scripts', 'python.exe');
const FFMPEG = () => process.env.FFMPEG_BIN || require('ffmpeg-static');
const esperar = ms => new Promise(r => setTimeout(r, ms));

function toca(guion, canal, env = process.env) {
  if (!guion || env.VOZ_LOCAL === 'no') return false;
  if (env.VOZ_FORZADA === 'gratis') return true; // modo creyente (gestor/creyente.js): todo con la voz gratis
  if (guion.voz === 'gratis') return true; if (guion.voz === 'eleven') return false; // la eligió la dueña al aprobar el guion
  const ficha = require('./canales').obtener(canal || guion.canal || '');
  return Boolean(guion.cita) || Boolean(ficha && !ficha.monetiza);
}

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

// El texto en trozos de frases enteras: de una sola vez, un guion de un minuto largo se le va de tono al modelo.
function enTrozos(texto, max = 400) {
  const out = [];
  for (const f of texto.match(/[^.?!…]+(?:[.?!…]+["»”)]*|$)/g) || [texto]) { const x = f.trim(); if (!x) continue; if (out.length && (out[out.length - 1] + ' ' + x).length <= max) out[out.length - 1] += ' ' + x; else out.push(x); }
  return out;
}

// Dónde agregar aire para que cada fin de frase respire al menos `pausa` s → { palabras ya corridas, inserciones: [{ t, dura }] }.
function conPausas(palabras, pausa = PAUSA) {
  let corrido = 0; const inserciones = [], out = [];
  palabras.forEach((p, i) => {
    out.push({ w: p.w, s: +(p.s + corrido).toFixed(3), e: +(p.e + corrido).toFixed(3) });
    const sig = palabras[i + 1], hueco = sig ? sig.s - p.e : 0;
    if (sig && hueco > 0.06 && hueco < pausa && /[.:;?!…]["»”)]*$/.test(p.w)) { inserciones.push({ t: (p.e + sig.s) / 2, dura: pausa - hueco }); corrido += pausa - hueco; } // solo donde hay silencio medido: nunca dentro de una palabra
  });
  return { palabras: out, inserciones, agregado: corrido };
}

const libreMB = () => { try { return +execFileSync('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).trim().split('\n')[0]; } catch { return Infinity; } };

// La tarjeta gráfica se comparte con Ollama y Whisper: se le pide a Ollama que suelte la memoria y se espera a que haya lugar.
async function hacerLugar(log, maxMs = 900000) {
  const O = (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/+$/, ''), t0 = Date.now();
  for (let aviso = false; ; aviso = true) {
    if (libreMB() >= LIBRE_MB) return;
    try { for (const m of (await (await fetch(O + '/api/ps', { signal: AbortSignal.timeout(3000) })).json()).models || []) await fetch(O + '/api/generate', { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }), signal: AbortSignal.timeout(10000) }); } catch { /* Ollama cerrado: nada que soltar */ }
    await esperar(3000);
    if (libreMB() >= LIBRE_MB) return;
    if (Date.now() - t0 > maxMs) throw new Error(`la tarjeta gráfica está ocupada (${libreMB()} MB libres, hacen falta ${LIBRE_MB}). Cierra juegos u otros programas pesados y reintenta.`);
    if (!aviso) log('  la tarjeta gráfica está ocupada; espero a que se libere…');
    await esperar(12000);
  }
}

// Con mapa de emociones (data-motor/voz-local/mapa, su voz de ElevenLabs) cada tramo copia la muestra de su emoción;
// sin mapa, o con VOZ_MAPA=no, todo sale de la muestra única de siempre.
function pedidoDe(texto, script, tmp, env = process.env) {
  const mapa = env.VOZ_MAPA === 'no' ? null : require('./edl/vozMapa').cargar();
  if (mapa) return { trozos: require('./edl/vozMapa').trozos(script || texto, mapa, { paraDecir }), ...mapa.narra, suavizar: true };
  const muestra = path.join(tmp, 'muestra.wav');
  if (!fs.existsSync(muestra)) execFileSync(FFMPEG(), ['-v', 'error', '-y', '-i', path.join(DIR, 'muestra.mp3'), '-af', 'volume=5dB', '-ac', '1', '-ar', '24000', muestra]);
  return { trozos: enTrozos(texto), muestra, muestraTexto: fs.readFileSync(path.join(DIR, 'muestra.txt'), 'utf8').trim() };
}

function leer(texto, semilla, salida, tmp, script) {
  if (!fs.existsSync(PY())) return Promise.reject(new Error('falta el entorno de la voz local (' + PY() + '); define QWEN_PY'));
  const pedido = path.join(tmp, 'pedido.json');
  fs.writeFileSync(pedido, JSON.stringify({ ...pedidoDe(texto, script, tmp), semilla, salida }));
  return new Promise((si, no) => execFile(PY(), [path.join(__dirname, 'herramientas', 'qwen_voz.py'), pedido], { timeout: 900000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf8' } },
    (err, out, stderr) => (err ? no(new Error('voz local: ' + String(stderr || err.message).trim().slice(-400))) : si(JSON.parse(out.trim().split('\n').pop())))));
}

// Narra `script` y deja el mp3 en `audio`. → { modelo, duracion, palabras:[{w,s,e}] } (mismas palabras que el guion, en orden).
async function narrar(script, audio, { log = console.log, intentos = 3, tope = 0.12 } = {}) {
  const texto = paraDecir(script), t0 = Date.now(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-local-')); let mejor = null;
  try {
    for (let k = 0; k < intentos; k++) {
      await hacerLugar(log);
      const wav = path.join(tmp, `${k}.wav`), t = await leer(texto, 7 + k * 14, wav, tmp, script), t1 = Date.now();
      const w = await T.ejecutarWhisper(wav, { dispositivo: 'cpu' }), e = errorDeLectura(texto, w.palabras);
      log(`  lectura ${k + 1}: ${w.duracion.toFixed(1)} s de audio, ${(e.total * 100).toFixed(0)} % distinta al guion (cargar ${t.carga.toFixed(0)} s, voz ${t.voz.toFixed(0)} s, revisar ${((Date.now() - t1) / 1000).toFixed(0)} s)`);
      if (!mejor || e.total < mejor.e.total) mejor = { wav, w, e };
      if (e.total <= tope) break;
    }
    if (mejor.e.total > tope * 2) throw new Error(`la voz local leyó mal el guion ${intentos} veces (${(mejor.e.total * 100).toFixed(0)} % distinto). Reintenta o cambia alguna palabra rara.`);
    // mismo nivel que la voz de ElevenLabs ya corregida; en PCM para poder agregar el aire entre frases
    const SR = 44100, pcm = execFileSync(FFMPEG(), ['-v', 'error', '-i', mejor.wav, '-af', `loudnorm=I=-24.8:TP=-3,aresample=${SR}`, '-ac', '1', '-f', 's16le', '-'], { maxBuffer: 256 * 1024 * 1024 }), nivelado = path.join(tmp, 'nivelado.wav');
    const aWav = (pcmDatos, f) => execFileSync(FFMPEG(), ['-v', 'error', '-y', '-f', 's16le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', ...(f.endsWith('.mp3') ? ['-c:a', 'libmp3lame', '-q:a', '2'] : []), f], { input: pcmDatos });
    aWav(pcm, nivelado);
    const dura = pcm.length / 2 / SR, al = T.alinearPalabras(script, mejor.w.palabras, { duracion: dura }).map(x => ({ w: x.palabra, s: x.t0, e: x.t1 }));
    const r = conPausas(ajustarASilencios(al, medirSilencios(nivelado, dura), dura)), trozos = []; let desde = 0;
    for (const x of r.inserciones) { const b = Math.round(x.t * SR) * 2; trozos.push(pcm.subarray(desde, b), Buffer.alloc(Math.round(x.dura * SR) * 2)); desde = b; }
    trozos.push(pcm.subarray(desde));
    fs.mkdirSync(path.dirname(audio), { recursive: true }); aWav(Buffer.concat(trozos), audio);
    const duracion = +(dura + r.agregado).toFixed(3), segundos = (Date.now() - t0) / 1000;
    log(`  voz lista en ${segundos.toFixed(0)} s: ${duracion.toFixed(1)} s de audio`);
    require('./costos/registro').gpuLocal({ tarea: 'voz:local', modelo: 'qwen3-tts-1.7b', segundos, audioSegundos: duracion });
    return { modelo: 'qwen3-tts-1.7b (local)', duracion, palabras: r.palabras };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Corre `pedir` (ElevenLabs); SOLO si se acabaron los créditos narra con la voz local → { pago } o { local }. Cualquier otro error (clave, red) se muestra tal cual.
async function conRespaldo(pedir, script, audio, { env = process.env, log = console.log, leerLocal = narrar } = {}) {
  try { return { pago: await pedir() }; } catch (e) {
    if (!e.cuotaAgotada || env.VOZ_LOCAL === 'no') throw e;
    log('AVISO: se acabaron los créditos de ElevenLabs; este video se narra con la voz gratis (Qwen)');
    return { local: await leerLocal(script, audio, { log }) };
  }
}

module.exports = { conRespaldo, toca, paraDecir, enTrozos, errorDeLectura, ajustarASilencios, conPausas, narrar, pedidoDe };
