// Voz PREVIA: mientras el guion espera tu aprobación, la voz gratis (local) lo lee para que lo escuches antes de gastar en ElevenLabs
// o en el render. Vive en noticias/<video>/voz-previa/ (voz.mp3, palabras.json, meta.json).
// Si al final el video sale con voz gratis y el guion no cambió, esa misma voz se usa en el video (no se genera dos veces).
const fs = require('fs'), path = require('path');

const dirDe = dirNoticia => path.join(dirNoticia, 'voz-previa');
const rutas = dirNoticia => { const d = dirDe(dirNoticia); return { dir: d, audio: path.join(d, 'voz.mp3'), palabras: path.join(d, 'palabras.json'), meta: path.join(d, 'meta.json'), guion: path.join(d, 'guion.json') }; };
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const meta = dirNoticia => leerJ(rutas(dirNoticia).meta);

// Estado para la pantalla: nada | haciendo | lista | error; `actual` dice si se hizo con el guion que está guardado ahora.
function estado(dirNoticia, scriptActual = null) {
  const r = rutas(dirNoticia), m = meta(dirNoticia);
  if (!m) return { estado: 'nada' };
  const lista = m.estado === 'lista' && fs.existsSync(r.audio) && fs.existsSync(r.palabras);
  const pal = lista ? leerJ(r.palabras) : null;
  return { estado: lista ? 'lista' : m.estado === 'lista' ? 'nada' : m.estado, script: m.script, actual: scriptActual == null ? null : m.script === scriptActual, error: m.error || null,
    duracion: pal ? pal.duracion : null, palabras: pal ? (pal.palabras || []).map(p => ({ w: p.w, s: p.s, e: p.e })) : [], inicio: m.inicio, fin: m.fin || null, version: m.fin || m.inicio };
}

// Prepara la lectura: guion temporal con la voz gratis forzada (no toca el guion de verdad). Devuelve los argumentos de scripts/noticia-voz.js.
function preparar(dirNoticia, { script = null } = {}) {
  const g = leerJ(path.join(dirNoticia, 'guion.json')); if (!g) throw new Error('no encuentro el guion');
  const texto = String(script || g.script || '').trim(); if (texto.length < 20) throw new Error('el guion está vacío');
  const r = rutas(dirNoticia); fs.mkdirSync(r.dir, { recursive: true });
  fs.writeFileSync(r.guion, JSON.stringify({ ...g, script: texto, voz: 'gratis' }, null, 1));
  fs.writeFileSync(r.meta, JSON.stringify({ estado: 'haciendo', script: texto, inicio: new Date().toISOString() }, null, 1));
  return { script: texto, args: ['--canal', g.canal || '', '--guion', r.guion, '--audio', r.audio + '.tmp.mp3', '--palabras', r.palabras + '.tmp'] };
}
function terminar(dirNoticia, ok, error = null) {
  const r = rutas(dirNoticia), m = meta(dirNoticia) || {};
  if (ok && fs.existsSync(r.audio + '.tmp.mp3') && fs.existsSync(r.palabras + '.tmp')) {
    fs.renameSync(r.audio + '.tmp.mp3', r.audio); fs.renameSync(r.palabras + '.tmp', r.palabras);
    fs.writeFileSync(r.meta, JSON.stringify({ ...m, estado: 'lista', error: null, fin: new Date().toISOString() }, null, 1)); return true;
  }
  for (const f of [r.audio + '.tmp.mp3', r.palabras + '.tmp']) fs.rmSync(f, { force: true });
  fs.writeFileSync(r.meta, JSON.stringify({ ...m, estado: 'error', error: String(error || 'la voz local falló').slice(0, 300), fin: new Date().toISOString() }, null, 1)); return false;
}

// Al hacer el video: si toca voz gratis y la previa se hizo con ESTE guion, se copia como la voz del video.
// Si todavía se está haciendo, espera (dos lecturas a la vez no caben en la tarjeta gráfica). Devuelve true si la usó.
async function promover(dirNoticia, g, { canal, audio, palabras, toca, esperarMs = 600000, log = () => {} } = {}) {
  if (!toca) return false;
  const r = rutas(dirNoticia), t0 = Date.now();
  let m = meta(dirNoticia);
  while (m && m.estado === 'haciendo' && m.script === g.script && Date.now() - t0 < esperarMs) {
    if (Date.now() - t0 < 2000) log('Voz: la voz previa de este guion se está terminando; espero para no leerlo dos veces…');
    await new Promise(ok => setTimeout(ok, 5000)); m = meta(dirNoticia);
  }
  if (!m || m.estado !== 'lista' || m.script !== g.script || !fs.existsSync(r.audio) || !fs.existsSync(r.palabras)) return false;
  // las horas se dicen como se hablan: el guion de verdad queda igual que el que se leyó (subtítulos = voz)
  const tmp = leerJ(r.guion); if (tmp && tmp.script && tmp.script !== g.script) { const fG = path.join(dirNoticia, 'guion.json'), real = leerJ(fG) || g; real.script = tmp.script; g.script = tmp.script; fs.writeFileSync(fG, JSON.stringify(real, null, 2)); }
  fs.mkdirSync(path.dirname(audio), { recursive: true }); fs.copyFileSync(r.audio, audio); fs.copyFileSync(r.palabras, palabras);
  return true;
}

module.exports = { rutas, meta, estado, preparar, terminar, promover };
