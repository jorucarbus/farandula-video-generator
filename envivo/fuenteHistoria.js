// Fuente original: cuando un TikTok muestra un pedazo de la historia de un famoso, la encuentra entre las historias que se bajaron
// de su cuenta (huella de audio, envivo/huella.js) y arma con ella una «cita» como las de los en vivos: así la noticia se versiona
// con la fuente misma, con su audio original (envivo/noticiaCita.js), no con lo que contó el creador del TikTok.
const fs = require('fs');
const path = require('path');
const H = require('./huella');

const esVideo = r => /\.(mp4|mov|webm|mkv)$/i.test(r);
// Archivos de gallery-dl: «AAAAMMDDhhmm_id.ext», en UTC.
const horaDe = r => { const m = path.basename(r).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})_/); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z` : null; };

// tiktok: ruta del video del TikTok. archivos: [{ ruta, usuario, persona }]. → coincidencias, la más fuerte primero.
async function buscar(tiktok, archivos, { comparar = H.comparar, log = () => {} } = {}) {
  const out = [];
  for (const a of archivos.filter(x => esVideo(x.ruta))) {
    const r = await comparar(tiktok, a.ruta);
    if (r && r.hallado) { out.push({ ...a, votos: r.votos, ruido: r.ruido, tiktokDesde: r.muestraDesde, tiktokHasta: r.muestraHasta, desde: r.desde, hasta: r.hasta }); log(`Fuente: el TikTok usa la historia de @${a.usuario} ${path.basename(a.ruta)} (${r.votos} coincidencias)`); }
  }
  return out.sort((x, y) => y.votos - x.votos);
}

// Carpeta de «en vivo» hecha de una historia: video, transcripción y una cita con todo lo que se dice en ella.
// → nombre de la carpeta, o null si en la historia nadie habla (solo música): entonces solo sirve para graficar.
async function aEnVivo(h, { DM, pais = 'mexico', chisme = '', transcribir, t = null, texto: dicho = '' }) {
  t = t || await transcribir(h.ruta); const ps = (t && t.palabras) || [];
  if (ps.length < 3) return null;
  const id = path.basename(h.ruta).replace(/\.[^.]+$/, ''), hora = horaDe(h.ruta), nombre = `${(hora || new Date().toISOString()).slice(0, 10)}-historia-${h.usuario}-${id.split('_').pop().slice(-8)}`;
  const dir = path.join(DM, 'en-vivos', nombre); fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(h.ruta, path.join(dir, 'video' + path.extname(h.ruta).toLowerCase()));
  const fuente = { url: `https://www.instagram.com/stories/${h.usuario}/`, titulo: `Historia de Instagram de @${h.usuario}`, canal: '@' + h.usuario, nombre: h.persona || h.usuario, pais, tipo: 'historia', ...(hora ? { momento: hora, fecha: hora.slice(0, 10) } : {}) };
  fs.writeFileSync(path.join(dir, 'transcripcion.json'), JSON.stringify({ ...t, fuente }));
  const t0 = Math.max(0, ps[0].s - 0.2), t1 = ps[ps.length - 1].e + 0.2, texto = String(dicho || ps.map(p => p.w).join(' ')).replace(/\s+/g, ' ').trim();
  const cita = { id: 'cita-01', texto, t0, t1, duracion: +(t1 - t0).toFixed(2), libreAntes: t0, libreDespues: t1, tema: chisme.slice(0, 200), deQue: chisme, sugerencias: [], motivo: 'Lo dijo en su propia historia de Instagram: es la fuente original del chisme.', personas: h.persona ? [h.persona] : [], puntaje: 10, literal: 1, fuenteOriginal: true };
  fs.writeFileSync(path.join(dir, 'citas.json'), JSON.stringify({ fuente, creado: new Date().toISOString(), citas: [cita], descartadas: [] }, null, 1));
  return nombre;
}

// ¿Qué dice la historia? Muchas veces la declaración está ESCRITA en pantalla y de fondo hay música: Whisper solo oye ruido.
// Una llamada barata a Gemini con 3 cuadros y lo que oyó Whisper decide si la persona habla o si lo dicho está escrito.
const PROMPT_LEER = `Es una historia de Instagram. Te paso 3 cuadros y lo que oyó un transcriptor automático (puede ser basura si de fondo hay música).
Responde SOLO este JSON:
{"habla": true|false,  // true solo si alguien habla a cámara y lo transcrito tiene sentido (no letra de canción ni ruido)
 "dice": "lo que dice, corregido y con buena ortografía, o vacío",
 "escrito": "el texto escrito en pantalla, textual y completo (sin emojis), o vacío",
 "quien": "quién aparece o habla, si se sabe",
 "resumen": "una línea: qué muestra la historia"}`;
function argsCuadros(video, salida) { return ['-y', '-v', 'error', '-i', video, '-vf', 'fps=1/4,scale=360:-2,tile=3x1', '-frames:v', '1', salida]; }
async function leer(h, t, { chisme = '', llamar, cuadros } = {}) {
  const os = require('os'), f = path.join(os.tmpdir(), `historia-${Date.now()}.jpg`);
  cuadros = cuadros || (async () => { require('child_process').execFileSync(process.env.FFMPEG || 'ffmpeg', argsCuadros(h.ruta, f), { windowsHide: true, timeout: 60000 }); try { return fs.readFileSync(f).toString('base64'); } finally { fs.rmSync(f, { force: true }); } });
  llamar = llamar || ((p, partes) => { const g = require('../gemini'); return g.llamarJSON(p, partes, g.TAREAS.historias); });
  const oido = ((t && t.palabras) || []).map(p => p.w).join(' ').slice(0, 2000);
  const r = await llamar(PROMPT_LEER, [{ text: `Cuenta: @${h.usuario}${h.persona ? ` (${h.persona})` : ''}\nChisme del que habla el TikTok: ${chisme}\nTranscriptor: «${oido || '(nada)'}»` }, { inlineData: { mimeType: 'image/jpeg', data: await cuadros() } }]);
  return { habla: Boolean(r && r.habla && r.dice), dice: String((r && r.dice) || '').slice(0, 2000), escrito: String((r && r.escrito) || '').slice(0, 2000), quien: String((r && r.quien) || ''), resumen: String((r && r.resumen) || '') };
}

module.exports = { buscar, aEnVivo, leer, horaDe, argsCuadros };
