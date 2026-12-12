// Varias historias de Instagram sobre un MISMO tema → un solo video. Antes las historias llegaban a Telegram solo para mirarlas.
//  1) leer: cada historia se transcribe y Gemini (barato) dice si alguien habla, qué está escrito y qué muestra (fuenteHistoria.leer).
//  2) agrupar: una llamada barata junta las que tratan el mismo tema; las sueltas quedan como grupo de una.
//  3) pedido: si en el grupo alguien habla, sus historias se pegan en un solo video y salen como «cita» con su audio original
//     (como un en vivo); lo escrito en pantalla va textual en la indicación. Si nadie habla, se versiona desde el texto literal.
const fs = require('fs');
const path = require('path');
const FH = require('./fuenteHistoria');

const esVideo = r => /\.(mp4|mov|webm|mkv)$/i.test(r);
const horaEc = r => { const m = path.basename(r).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})_/); return m ? new Date(Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`) - 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : ''; };

// Foto: un solo cuadro (el mosaico de 3 cuadros de los videos no sale con una imagen).
function fotoBase64(ruta, { ffmpeg = process.env.FFMPEG || 'ffmpeg' } = {}) { const o = path.join(require('os').tmpdir(), `foto-${process.pid}-${Date.now()}.jpg`); try { require('child_process').execFileSync(ffmpeg, ['-y', '-v', 'error', '-i', ruta, '-vf', 'scale=540:-2', '-frames:v', '1', o], { windowsHide: true, timeout: 60000 }); return fs.readFileSync(o).toString('base64'); } finally { fs.rmSync(o, { force: true }); } }

// hs: [{ ruta, usuario, persona }]. transcribir(ruta) → { palabras }. → [{ ...h, habla, dice, escrito, resumen }] en orden de hora.
async function leer(hs, { transcribir, leerUna = FH.leer, chisme = '', log = () => {} } = {}) {
  const out = [];
  for (const h of [...hs].sort((a, b) => path.basename(a.ruta).localeCompare(path.basename(b.ruta)))) {
    try {
      const t = esVideo(h.ruta) ? await transcribir(h.ruta).catch(() => ({ palabras: [] })) : { palabras: [] };
      out.push({ ...h, ...(await leerUna(h, t, { chisme, ...(esVideo(h.ruta) ? {} : { cuadros: async () => fotoBase64(h.ruta) }) })) });
    } catch (e) { log(`Historias: no pude leer ${path.basename(h.ruta)}: ${e.message}`); }
  }
  return out;
}

const PROMPT_AGRUPAR = `Te paso historias de Instagram numeradas (qué muestran, qué dicen, qué está escrito). Júntalas por TEMA: van en un mismo grupo
solo las que hablan del mismo asunto (la misma pelea, el mismo anuncio, la misma respuesta…). Las que no tienen nada de chisme
(publicidad, comida, paisaje, rutina sin nada que contar) NO van en ningún grupo.
Responde SOLO JSON: {"grupos":[{"tema":"una línea, como titular de chisme","historias":[1,2]}]}`;

// → [{ tema, historias: [índices] }], los grupos con más historias primero.
async function agrupar(leidas, { llamar } = {}) {
  if (!leidas.length) return [];
  llamar = llamar || ((p, u) => { const g = require('../gemini'); return g.llamarJSON(p, u, g.TAREAS.historias); });
  const lista = leidas.map((h, i) => `${i + 1}. [${horaEc(h.ruta) || 's/h'}] ${h.resumen || ''}${h.dice ? ` · DICE: «${h.dice.slice(0, 400)}»` : ''}${h.escrito ? ` · ESCRITO: «${h.escrito.slice(0, 400)}»` : ''}`).join('\n');
  const r = await llamar(PROMPT_AGRUPAR, lista), usadas = new Set();
  return (Array.isArray(r && r.grupos) ? r.grupos : []).map(g => ({ tema: String(g.tema || '').slice(0, 160), historias: [...new Set((g.historias || []).map(n => Number(n) - 1))].filter(i => leidas[i] && !usadas.has(i) && usadas.add(i)) }))
    .filter(g => g.tema && g.historias.length).sort((a, b) => b.historias.length - a.historias.length);
}

// Texto con lo que dicen y escriben las historias del grupo, en orden: va como indicación (o como fuente si nadie habla).
function textoDe(hs, persona) {
  return hs.map(h => `- ${horaEc(h.ruta) ? horaEc(h.ruta) + ' (hora de Ecuador): ' : ''}${h.dice ? `dijo «${h.dice}»` : ''}${h.dice && h.escrito ? '; ' : ''}${h.escrito ? `escribió en pantalla «${h.escrito}»` : ''}${!h.dice && !h.escrito ? h.resumen : ''}`).join('\n')
    .replace(/^/, `Historias de Instagram de ${persona}, contadas en orden (textuales; es la fuente original):\n`);
}

// Pega las historias en video donde alguien habla (en orden) en un solo archivo vertical. → ruta, o la única si es una.
function pegar(hs, salida, { ffmpeg = process.env.FFMPEG || 'ffmpeg', correr = (c, a) => require('child_process').execFileSync(c, a, { windowsHide: true, timeout: 300000 }) } = {}) {
  if (hs.length === 1) return hs[0].ruta;
  const f = hs.map((_, i) => `[${i}:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[v${i}];[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`).join(';')
    + ';' + hs.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${hs.length}:v=1:a=1[v][a]`;
  correr(ffmpeg, ['-y', '-v', 'error', ...hs.flatMap(h => ['-i', h.ruta]), '-filter_complex', f, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '20', '-c:a', 'aac', salida]);
  return salida;
}

// Qué pedir para un grupo. → { tipo: 'cita', video, dice } (hay que armar el en vivo con aEnVivo) o { tipo: 'texto', texto }.
function plan(hs, persona) {
  const hablan = hs.filter(h => h.habla && h.dice && esVideo(h.ruta)), texto = textoDe(hs, persona);
  return hablan.length ? { tipo: 'cita', hablan, dice: hablan.map(h => h.dice).join(' '), indicacion: texto } : { tipo: 'texto', texto };
}

module.exports = { leer, agrupar, textoDe, pegar, plan, horaEc, PROMPT_AGRUPAR };
