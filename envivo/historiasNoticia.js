// Historias de Instagram de los involucrados para GRAFICAR una noticia (pedido de la dueña, 2026-12-10): al versionar se bajan
// las historias activas de cada persona (scripts/ig-historias.py) y Gemini mira una hoja de cuadros por historia (una sola llamada,
// barata) para decir cuáles tienen que ver con el chisme. Solo esas se usan.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const FFMPEG = process.env.FFMPEG_BIN || 'ffmpeg';
const esVideo = f => /\.(mp4|mov|webm)$/i.test(f);
const correr = (bin, args, timeout = 120000) => new Promise((ok, mal) => execFile(bin, args, { timeout, windowsHide: true, maxBuffer: 1 << 26, encoding: 'buffer' }, (e, out) => (e ? mal(e) : ok(out))));

// Hoja de 3 cuadros (inicio, medio, final) de una historia en video, o la foto achicada: JPG en memoria, ~512 px de alto.
function argsHoja(ruta) {
  return esVideo(ruta)
    ? ['-v', 'error', '-i', ruta, '-vf', "fps=1/2,scale=-2:512,tile=3x1", '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '5', '-']
    : ['-v', 'error', '-i', ruta, '-vf', 'scale=-2:512', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '5', '-'];
}

const PROMPT = `Eres editor de un canal de farándula. Te paso un CHISME y las historias de Instagram que hoy tienen activas las personas involucradas
(de cada historia ves una hoja de cuadros: si es video, 3 momentos de izquierda a derecha).
Para cada historia di si SIRVE para graficar ese chisme: que muestre o se relacione con lo que pasó (el lugar, el viaje, la persona con quien
pelea o sale, una reacción, un texto o indirecta sobre el tema). Una selfie o publicidad sin relación NO sirve.
Responde SOLO JSON: {"historias": [{"n": número, "sirve": true|false, "que": "qué se ve, en una frase", "texto": "texto escrito en la historia si lo hay", "puntaje": 0-10}]}`;

async function relevantes(archivos, { chisme, personas = [] }, { llamar, hoja } = {}) {
  hoja = hoja || (r => correr(FFMPEG, argsHoja(r)));
  llamar = llamar || ((p, partes) => { const g = require('../gemini'); return g.llamarJSON(p, partes, g.TAREAS.historias || g.TAREAS.etiquetaClip); });
  const lista = archivos.filter(a => fs.existsSync(a.ruta)).slice(0, 16), partes = [{ text: `CHISME: ${chisme}\nInvolucrados: ${personas.join(', ')}` }], ok = [];
  for (const a of lista) { try { const b = await hoja(a.ruta); if (!b || !b.length) continue; ok.push(a); partes.push({ text: `Historia ${ok.length} (@${a.usuario}, ${esVideo(a.ruta) ? 'video' : 'foto'}):` }, { inlineData: { mimeType: 'image/jpeg', data: Buffer.from(b).toString('base64') } }); } catch { /* sin hoja: se omite */ } }
  if (!ok.length) return [];
  const r = await llamar(PROMPT, partes), xs = Array.isArray(r && r.historias) ? r.historias : [];
  return ok.map((a, i) => { const x = xs.find(y => Number(y.n) === i + 1) || {}; return { ...a, tipo: esVideo(a.ruta) ? 'video' : 'foto', sirve: x.sirve === true, que: String(x.que || '').slice(0, 200), texto: String(x.texto || '').slice(0, 300), puntaje: Math.max(0, Math.min(10, Number(x.puntaje) || 0)) }; })
    .sort((a, b) => b.puntaje - a.puntaje);
}

// Bajar las historias de cada involucrado y quedarse con las que sirven. usuarioDe(nombre) → usuario de IG o ''. bajar(usuario, dir) → salida de ig-historias.py.
async function paraNoticia({ chisme, personas }, dir, { usuarioDe, bajar, llamar, hoja, log = () => {}, maxPersonas = 4 } = {}) {
  const todas = [], cuentas = [];
  for (const p of (personas || []).slice(0, maxPersonas)) {
    const u = await usuarioDe(p).catch(() => ''); if (!u || cuentas.includes(u)) continue; cuentas.push(u);
    const r = await bajar(u, path.join(dir, u)).catch(e => ({ ok: false, error: e.message }));
    log(`  historias de ${p} (@${u}): ${r.ok ? r.archivos.length : r.error}`);
    if (r.ok) todas.push(...r.archivos.map(a => ({ ...a, usuario: u, persona: p })));
  }
  if (!todas.length) return { cuentas, historias: [], todas };
  const hs = await relevantes(todas, { chisme, personas }, { llamar, hoja });
  return { cuentas, historias: hs.filter(h => h.sirve && h.puntaje >= 6), todas };
}

module.exports = { relevantes, paraNoticia, argsHoja, PROMPT };

// Las historias que sirven entran como clips LOCALES a la carpeta de la persona en la biblioteca (mismo camino que lo importado del
// Selector: src_loc_*, nunca se borran y no van a Drive). Así el motor las etiqueta (biblioteca-indexar-nuevos) y las usa en la frase
// que habla de eso, con la regla de 3 s de siempre. Fotos → video de 5 s vertical con fondo desenfocado. → [{ carpeta, id, persona }]
function argsFoto(jpg, mp4) {
  return ['-y', '-v', 'error', '-loop', '1', '-t', '5', '-i', jpg, '-filter_complex',
    '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2[f];[0:v]scale=1080:1920:force_original_aspect_ratio=decrease[c];[f][c]overlay=(W-w)/2:(H-h)/2,format=yuv420p',
    '-r', '30', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', mp4];
}
function aBiblioteca(historias, { BIB, carpetaDe, ff = a => require('child_process').execFileSync(FFMPEG, a, { timeout: 120000, windowsHide: true }), log = () => {} }) {
  const crypto = require('crypto'), hechos = [];
  const leerJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  for (const h of historias) {
    const carpeta = carpetaDe(h.persona); if (!carpeta) { log(`  ${h.persona}: sin carpeta en la biblioteca, la historia queda solo en Telegram`); continue; }
    const fC = path.join(BIB, `${carpeta}.clips.json`), clips = leerJ(fC, []), id = 'loc_' + crypto.createHash('sha1').update('ig:' + path.basename(h.ruta)).digest('hex').slice(0, 16);
    if (clips.some(c => c.id === id)) { hechos.push({ carpeta, id, persona: h.persona, ya: true }); continue; }
    const dest = path.join(BIB, carpeta, `src_${id}.mp4`); fs.mkdirSync(path.dirname(dest), { recursive: true });
    try { if (h.tipo === 'video') fs.copyFileSync(h.ruta, dest); else ff(argsFoto(h.ruta, dest)); } catch (e) { log(`  no pude preparar la historia de @${h.usuario}: ${e.message}`); continue; }
    const fecha = String(h.fecha || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    clips.push({ id, name: `historia IG @${h.usuario} ${fecha} - ${h.que}`.slice(0, 150), ruta: dest, duracion: null, fecha, origen: 'historia-instagram' });
    fs.writeFileSync(fC, JSON.stringify(clips, null, 1)); hechos.push({ carpeta, id, persona: h.persona });
  }
  return hechos;
}

module.exports.aBiblioteca = aBiblioteca;
module.exports.argsFoto = argsFoto;
