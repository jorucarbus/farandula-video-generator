// Foto de la protagonista para la portada: el mejor cuadro de rostro de sus clips (índice: rostro local, calidad, resolución).
// Prefiere clips de 1080x1920 (más nítidos), con ella sola y la cara grande, sin barras ni oscuridad; entre los mejores varía según una semilla
// para que dos portadas seguidas de la misma persona no usen la misma foto. Baja de Drive solo el clip elegido (temporal).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BIB = path.join(process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), 'biblioteca');
const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

// Puntaje de un clip como foto de portada (puro y probable sin archivos).
function puntaje(t, q) {
  if (!t || !t.rostro) return -1;
  const sola = (t.carasEnTomaPrincipal || t.personas || 1) <= 1, r = t.rostro.r || 0, ancho = (q && q.ancho) || 0;
  if (q && q.apto === false) return -1;
  if (r < 0.14) return -1; // cara muy chica: la foto saldría vacía
  // La cara ideal es de tamaño medio (r ≈ 0,16-0,28) y está arriba: una cara enorme o baja queda tapada por el titular, que ocupa del 40 % hacia abajo.
  const penaTam = Math.abs(r - 0.2) * 14, penaAlto = Math.max(0, (t.rostro.cy || 0.4) - 0.42) * 6; // tamaño ideal: radio ≈ 0,20 (la cara ocupa ~un tercio del ancho)
  return (ancho >= 1080 ? 2.5 : ancho >= 720 ? 1.2 : 0) + - penaTam - penaAlto + (sola ? 1.5 : 0) + (t.rostroLocal ? 0.8 : 0) + ((q && q.nitidez) || 0.3) * 1.2 + ((t.fraccionRostro || 0) * 0.8)
    + (['selfie_hablando', 'desfile', 'evento'].includes(t.tipo) ? 0.4 : 0);
}

function candidatos(carpeta) {
  const clips = leer(path.join(BIB, `${carpeta}.clips.json`), []), et = leer(path.join(BIB, `${carpeta}.etiquetas.json`), {}), cal = leer(path.join(BIB, `${carpeta}.calidad.json`), {}), ros = leer(path.join(BIB, `${carpeta}.rostros.json`), {});
  const { mejorRostro } = require('./rostrosLocales');
  // el rostro del modelo era aproximado: si hay detección local, se usa esa (posición, tamaño y momento exactos)
  const conLocal = id => { const t = et[id], loc = ros[id] && mejorRostro(ros[id]); return t && loc ? { ...t, rostro: { ...loc }, rostroLocal: true, carasEnTomaPrincipal: loc.caras } : t; };
  return clips.map(c => { const t = conLocal(c.id); return { clip: c, et: t, q: cal[c.id], p: puntaje(t, cal[c.id]) }; }).filter(x => x.p > 0).sort((a, b) => b.p - a.p);
}

// Devuelve { buffer (PNG del cuadro), foco: {x,y}, clipId, ancho, alto, puntaje } o null.
// La mirada nunca debe salir del cuadro: se prefiere un cuadro donde ella mira al frente (a cámara). `mirada` (async buffer → 'frente'|'izquierda'|'derecha'|null) es inyectable; false la omite.
async function miradaGemini(buffer) {
  const os = require('os'), f = path.join(os.tmpdir(), `portada-mirada-${process.pid}-${Date.now()}.png`);
  try { fs.writeFileSync(f, buffer); const an = await require('./personas').analizarFoto(f); return an && an.mira || null; } finally { try { fs.unlinkSync(f); } catch { /* nada */ } }
}

// `preferidos` + `soloPreferidos`: clips que salen EN el video (los cortes de la protagonista). Solo valen los de una sola cara (la carpeta mezcla a otras personas).
const sola = x => (x.et.carasEnTomaPrincipal || x.et.personas || 1) <= 1;
function delVideo(todos, preferidos) { const p = new Set(preferidos || []); return todos.filter(x => p.has(x.clip.id) && sola(x)); }

async function elegirFoto(carpeta, { semilla = '', top = 4, excluir = [], preferidos = null, soloPreferidos = false, asegurar = null, limpio = require('./letrasEnToma').cuadroLimpio, mirada = miradaGemini, ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static') } = {}) {
  // `excluir`: ids de clips cuyas fotos YA se usaron en la portada del video hermano (el gemelo del otro canal): se evitan para que las dos portadas no sean la misma foto.
  // Si no queda otra (la carpeta tiene pocos cuadros buenos), se repite en vez de quedarse sin portada.
  let todos = candidatos(carpeta); if (preferidos) todos = soloPreferidos ? delVideo(todos, preferidos) : [...delVideo(todos, preferidos), ...todos.filter(x => !delVideo(todos, preferidos).includes(x))];
  const libres = todos.filter(x => !excluir.includes(x.clip.id)), lista = libres.length ? libres : todos, c = lista.slice(0, top); if (!c.length) return null;
  const orden = [...c.slice(hash(semilla) % c.length), ...c.slice(0, hash(semilla) % c.length)]; // empieza por uno distinto según la semilla
  let respaldo = null; // el mejor cuadro aunque no mire al frente, por si ninguno lo hace
  const ros = leer(path.join(BIB, `${carpeta}.rostros.json`), {}); let conLetras = 0;
  for (const x of [...orden, ...lista.slice(top, top + 10)]) {
    if (orden.indexOf(x) < 0 && (respaldo || !conLetras)) break; // más allá de los primeros solo si los primeros tenían letras encima
    try {
      let ruta = x.clip.ruta;
      if (!ruta || !fs.existsSync(ruta)) { const a = asegurar || require('./clipsDrive').asegurar; const r = await a(carpeta, [x.clip.id]); ruta = r.rutas && r.rutas[x.clip.id]; }
      if (!ruta || !fs.existsSync(ruta)) continue;
      let m0 = x.et.rostro || { t: 0 }; if (!limpio(carpeta, x.clip.id, ruta, m0.t || 0)) { conLetras++; m0 = momentos(ros[x.clip.id], 12).find(q => limpio(carpeta, x.clip.id, ruta, q.t)); if (!m0) continue; } // la portada nunca lleva letras de otro video
      const t = m0.t || 0;
      const buffer = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(t), '-i', ruta, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 64 << 20 });
      if (!buffer.length) continue;
      let m = 'frente'; if (mirada) { try { m = await mirada(buffer); } catch { m = null; } }
      const r = { buffer, foco: { x: m0.cx, y: m0.cy }, radio: m0.r, clipId: x.clip.id, ancho: x.q && x.q.ancho, alto: x.q && x.q.alto, puntaje: +x.p.toFixed(2), mira: m };
      if (m === 'frente' || m === null) return r; // null = no se pudo medir: se acepta
      if (!respaldo) respaldo = r;
    } catch { /* se prueba el siguiente */ }
  }
  return respaldo;
}

// Momentos de un clip con UNA sola cara de buen tamaño (de rostros.json), repartidos a lo largo del clip: [{ t, cx, cy, r }].
function momentos(datos, n = 3) {
  const { radioDe } = require('./rostrosLocales'), q = ((datos && datos.cuadros) || []).map(c => ({ t: c.t, caras: (c.caras || []).filter(x => x.p >= 0.6) }))
    .filter(c => c.caras.length === 1).map(c => ({ t: c.t, cx: c.caras[0].cx, cy: c.caras[0].cy, r: radioDe(c.caras[0], datos.ancho, datos.alto) })).filter(m => m.r >= 0.12 && m.r <= 0.42 && m.cy <= 0.55);
  if (q.length <= n) return q; return Array.from({ length: n }, (_, i) => q[Math.round(i * (q.length - 1) / (n - 1))]);
}

// Gemini mira varios cuadros chicos (una sola llamada barata) y elige el mejor para portada: ojos abiertos, nítido, mira a cámara. → índice o null.
async function elegirConGemini(jpgs) {
  const gemini = require('../gemini'), partes = [];
  jpgs.forEach((b, i) => { partes.push({ text: `Foto ${i}:` }, { inlineData: { mimeType: 'image/jpeg', data: b.toString('base64') } }); });
  const r = await gemini.llamarJSON(`Eres editor de miniaturas de TikTok de farándula. De estas ${jpgs.length} fotos (cuadros de un mismo video) elige la MEJOR para portada: una sola persona, cara completa y NÍTIDA (sin movimiento ni desenfoque), ojos ABIERTOS, mirando a cámara o casi, expresión llamativa (no a media palabra con la boca torcida). Descarta las borrosas, oscuras o con los ojos cerrados. No identifiques a nadie. Responde SOLO JSON: {"mejor": número de la foto, o -1 si todas son malas}`, [...partes, { text: 'Elige la mejor.' }], gemini.TAREAS.etiquetaClip);
  const k = Number(r && r.mejor); return Number.isInteger(k) && k >= 0 && k < jpgs.length ? k : null;
}

// Portada desde los cortes del video: de cada clip de la protagonista que sale en el video (máx. 4) se sacan hasta 3 momentos con su cara,
// y Gemini elige el mejor. Devuelve { buffer, foco, radio, clipId } o null (sin cuadros usables o todos malos → la portada usa otra foto).
async function mejorCuadroDelVideo(carpeta, ids, { semilla = '', excluir = [], asegurar = null, limpio = require('./letrasEnToma').cuadroLimpio, elegir = elegirConGemini, ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static'), porClip = 3, maxClips = 4 } = {}) {
  const ros = leer(path.join(BIB, `${carpeta}.rostros.json`), {}), todos = delVideo(candidatos(carpeta), ids), libres = todos.filter(x => !excluir.includes(x.clip.id));
  let clips = (libres.length ? libres : todos); if (!clips.length) return null;
  const k = hash(semilla) % clips.length; clips = [...clips.slice(k), ...clips.slice(0, k)].slice(0, maxClips);
  const cuadros = [];
  for (const x of clips) {
    let ruta = x.clip.ruta;
    try { if (!ruta || !fs.existsSync(ruta)) { const a = asegurar || require('./clipsDrive').asegurar; const r = await a(carpeta, [x.clip.id]); ruta = r.rutas && r.rutas[x.clip.id]; } } catch { ruta = null; }
    if (!ruta || !fs.existsSync(ruta)) continue;
    let ms = momentos(ros[x.clip.id], porClip); if (!ms.length && x.et.rostro) ms.push({ t: x.et.rostro.t || 0, cx: x.et.rostro.cx, cy: x.et.rostro.cy, r: x.et.rostro.r });
    if (ms.some(m => !limpio(carpeta, x.clip.id, ruta, m.t))) ms = momentos(ros[x.clip.id], 12).filter(m => limpio(carpeta, x.clip.id, ruta, m.t)).slice(0, porClip);
    for (const m of ms) {
      try {
        const png = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(m.t), '-i', ruta, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 64 << 20 });
        const jpg = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(m.t), '-i', ruta, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-'], { maxBuffer: 8 << 20 });
        if (png.length && jpg.length) cuadros.push({ png, jpg, m, clipId: x.clip.id });
      } catch { /* siguiente */ }
    }
  }
  if (!cuadros.length) return null;
  let i = null; try { i = await elegir(cuadros.map(c => c.jpg)); } catch { i = null; }
  if (i === null) return null;
  const c = cuadros[i]; return { buffer: c.png, foco: { x: c.m.cx, y: c.m.cy }, radio: c.m.r, clipId: c.clipId, t: c.m.t, deCuadros: cuadros.length };
}

// Memoria de las fotos de portada usadas por carpeta (artista): evita repetir la misma foto en videos seguidos de la misma persona.
// ledger: { "<carpeta>": [{ video, clipId }] } (el más viejo primero). Un video NO se excluye a sí mismo: al re-renderizar conserva su foto.
const recientes = (ledger, carpeta, video, n = 4) => ((ledger && ledger[carpeta]) || []).filter(x => x.video !== video).slice(-n).map(x => x.clipId);
function anotarUso(ledger, carpeta, video, clipId, max = 8) {
  const l = { ...(ledger || {}) }; l[carpeta] = [...(l[carpeta] || []).filter(x => x.video !== video), { video, clipId }].slice(-max); return l;
}

module.exports = { elegirFoto, mejorCuadroDelVideo, momentos, candidatos, delVideo, puntaje, recientes, anotarUso };
