// DIRIGIR EL GUION con texto (pedido de la dueña, 2026-12-08): antes («¿Por dónde quieres que vaya?») y al aprobarlo («Dirígelo»).
// Cada noticia guarda sus indicaciones en direccion.json; se acumulan, se pueden quitar y cada reescritura deja la versión anterior en versiones/<n>/.
// Una llamada parte del guion ACTUAL y cambia solo lo pedido; si la indicación cambia el tema o el ángulo lo dice («alcance: tema») y
// scripts/noticia-a-video.js rehace desde la crónica. Las indicaciones mandan sobre el estilo automático, no permiten inventar hechos ni saltar las reglas fijas.
const fs = require('fs'), path = require('path');
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const escribir = (f, d) => { fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 1)); fs.renameSync(f + '.tmp', f); };
const archivo = dir => path.join(dir, 'direccion.json');
const limpio = t => String(t || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, 4000);

function leer(dir) {
  const d = leerJ(archivo(dir)); if (d) return d;
  const l = leerJ(path.join(dir, 'lectura.json')), t = limpio(l && l.instruccion); // lo que escribió antes de empezar es la primera indicación
  return { indicaciones: t ? [{ id: 1, texto: t, inicial: true }] : [], quitadas: [], versiones: 0, pendiente: false };
}
const texto = dir => leer(dir).indicaciones.map(i => i.texto).join('\n');
const numeros = dir => { try { return fs.readdirSync(path.join(dir, 'versiones')).filter(x => /^\d+$/.test(x)).map(Number).sort((a, b) => a - b); } catch { return []; } };

function pedir(dir, nueva) {
  const d = leer(dir), t = limpio(nueva); if (!t && !d.quitadas.length) throw new Error('escribe qué quieres cambiar');
  if (!fs.existsSync(path.join(dir, 'guion.json'))) throw new Error('todavía no hay guion');
  const n = (numeros(dir).pop() || 0) + 1, v = path.join(dir, 'versiones', String(n)); fs.mkdirSync(v, { recursive: true });
  for (const a of ['guion.json', 'lectura.json', 'puntaje.json']) if (fs.existsSync(path.join(dir, a))) fs.copyFileSync(path.join(dir, a), path.join(v, a));
  escribir(path.join(v, 'direccion.json'), { ...d, quitadas: [] });
  if (t) d.indicaciones.push({ id: Math.max(0, ...d.indicaciones.map(i => i.id)) + 1, texto: t, cuando: new Date().toISOString() });
  escribir(archivo(dir), { ...d, pendiente: true, error: null }); return d;
}
function quitar(dir, id) {
  const d = leer(dir), x = d.indicaciones.find(i => i.id === Number(id)); if (!x) throw new Error('esa indicación ya no está');
  d.indicaciones = d.indicaciones.filter(i => i !== x); d.quitadas = [...(d.quitadas || []), x.texto]; escribir(archivo(dir), d); return d;
}
// Deja todo como estaba antes de la última reescritura.
function volver(dir, { error = null } = {}) {
  const n = numeros(dir).pop(); if (!n) throw new Error('no hay una versión anterior');
  const v = path.join(dir, 'versiones', String(n)); for (const a of ['guion.json', 'lectura.json', 'puntaje.json']) if (fs.existsSync(path.join(v, a))) fs.copyFileSync(path.join(v, a), path.join(dir, a));
  const d = leerJ(path.join(v, 'direccion.json')) || { indicaciones: [], quitadas: [] }; escribir(archivo(dir), { ...d, pendiente: false, error });
  fs.rmSync(v, { recursive: true, force: true }); for (const a of ['palabras.json', 'distribucion.json']) fs.rmSync(path.join(dir, a), { force: true });
  return d;
}
const pendiente = dir => { const d = leerJ(archivo(dir)); return d && d.pendiente ? d : null; };
const listo = dir => { const d = leer(dir); escribir(archivo(dir), { ...d, quitadas: [], pendiente: false, error: null }); };
const ver = dir => { const d = leer(dir); return { indicaciones: d.indicaciones, quitadas: (d.quitadas || []).length, versiones: numeros(dir).length, error: d.error || null }; };

const PROMPT = `Eres guionista de videos cortos de farándula. La DUEÑA del canal leyó el GUION ACTUAL y te dice cómo lo quiere. Haz lo que pide.
1. Parte del GUION ACTUAL: conserva palabra por palabra lo que no pidió cambiar.
2. Sus indicaciones mandan sobre cualquier regla de estilo o estructura. Todas valen a la vez; si dos chocan, gana la última. Lo que ella afirma en una indicación vale como dato.
3. No inventes hechos, cifras, citas, intenciones ni sentimientos: solo los DATOS. El COMENTARIO general (si hay) se puede usar como comentario del narrador, nunca como dato ni en boca de nadie.
4. Español neutro de Ecuador (nada de vosotros ni voseo). Fechas y cifras con dígitos. Frases cortas.
5. "alcance": "texto" si se puede con los DATOS de abajo (tono, orden, quitar, agregar un comentario, más corto, otro cierre, centrarse en algo que ya está).
   "tema" si cambia de qué trata el video, su protagonista o el ángulo central, o pide algo que los DATOS no traen: en ese caso deja "script" vacío, se volverá a leer la fuente.
6. "titulo" y "descripcion": solo si ya no calzan con el guion nuevo o ella lo pidió; si no, "". Título de 5 a 11 palabras; descripción de 1 o 2 frases sin hashtags.
Responde SOLO JSON: {"alcance":"texto","script":"el guion completo","titulo":"","descripcion":""}`;
const llamarGemini = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.dirigirGuion); };
async function reescribir({ script, direccion, hechos = [], cronica = '', clips = '', hermano = '', largo = '', titulo = '', nota = '', llamar = llamarGemini }) {
  const I = direccion.indicaciones || [], q = direccion.quitadas || [], de = c => hechos.filter(h => Boolean(h.comentario) === c).map(h => '- ' + h.texto).join('\n');
  const r = await llamar(PROMPT, [`INDICACIONES DE LA DUEÑA:\n${I.map((x, i) => `${i + 1}. ${x.texto}${i === I.length - 1 && I.length > 1 ? ' (LA NUEVA)' : ''}`).join('\n') || '(ninguna)'}`, q.length && `YA NO VALEN (deshaz lo que se hizo por ellas):\n${q.map(x => '- ' + x).join('\n')}`,
    `TÍTULO ACTUAL: ${titulo}\nGUION ACTUAL:\n${script}`, `DATOS:\n${de(false)}`, de(true) && `COMENTARIO:\n${de(true)}`, cronica && `CRÓNICA (contexto):\n${cronica}`, clips && `CLIPS ORIGINALES QUE SUENAN EN EL VIDEO (obligatorio respetarlo):\n${clips}`,
    hermano && `OTRO CANAL PUBLICA ESTE GUION; no copies sus frases:\n${hermano}`, largo && `LARGO: ${largo}, salvo que ella pida otro.`, nota].filter(Boolean).join('\n\n')) || {};
  const s = String(r.script || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (r.alcance === 'tema') return { alcance: 'tema' };
  if (s.length < 80) throw new Error('el modelo no devolvió el guion');
  return { alcance: 'texto', script: s, titulo: String(r.titulo || '').trim().slice(0, 120), descripcion: String(r.descripcion || '').replace(/#\S+/g, '').trim().slice(0, 400) };
}

module.exports = { leer, texto, pedir, quitar, volver, pendiente, listo, ver, reescribir, PROMPT };
