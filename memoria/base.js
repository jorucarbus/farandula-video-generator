// MEMORIA POR PERSONA: lo que cada famoso DIJO (citas literales de en vivos / entrevistas) y lo que SE DIJO de él/ella (hechos de las
// noticias leídas), con fecha y fuente. Sirve para darle al guion CONTEXTO preciso («hace dos semanas dijo lo contrario») y para detectar
// contradicciones, que son un ángulo de noticia. Regla: es contexto, nunca hechos nuevos; el guion solo puede citar lo que esté aquí
// con su fuente, y lo `confirmado: false` (quién habla sin verificar) no se usa para afirmar nada.
// Archivo: data-motor/memoria/base.json (MEMORIA_ARCHIVO lo cambia). Vectores con bge-m3 en Ollama local (gratis).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { claveFonetica, distancia } = require('../famosos');

const ARCHIVO = () => process.env.MEMORIA_ARCHIVO || path.join(__dirname, '..', 'data-motor', 'memoria', 'base.json');
const hash = t => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
const coseno = (a, b) => { let p = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { p += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return p / (Math.sqrt(x * y) || 1); };
const aVec = b64 => Array.from(new Float32Array(Uint8Array.from(Buffer.from(b64, 'base64')).buffer)); // copia: Buffer puede venir de un bloque compartido
const deVec = v => Buffer.from(new Float32Array(v).buffer).toString('base64');

function crearBase({ archivo = ARCHIVO(), embeber = null } = {}) {
  let db = { personas: {}, entradas: [] };
  try { db = JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch { /* vacía */ }
  const guardar = () => { fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo + '.tmp', JSON.stringify(db)); fs.renameSync(archivo + '.tmp', archivo); };
  const emb = embeber || (t => require('./ollama').embeber(t));
  const vecs = new Map();
  const vecDe = e => { if (!vecs.has(e.id)) vecs.set(e.id, aVec(e.vec)); return vecs.get(e.id); };

  // Nombre → id de persona. Misma clave fonética, o a un sonido de distancia (Bucaram/Bucarán), es la misma persona.
  function persona(nombre, { crear = true } = {}) {
    const k = claveFonetica(String(nombre || ''));
    if (!k || k.replace(/ /g, '').length < 4) return null;
    if (db.personas[k]) return k;
    const cerca = Object.keys(db.personas).find(x => x.length >= 6 && Math.abs(x.length - k.length) <= 1 && distancia(x, k) <= 1);
    if (cerca) { const p = db.personas[cerca]; if (!p.nombres.includes(nombre)) p.nombres.push(nombre); return cerca; }
    if (!crear) return null;
    db.personas[k] = { nombre, nombres: [nombre] };
    return k;
  }

  // e: { nombre, tipo: 'dijo'|'dicen', texto, fecha 'AAAA-MM-DD', fuente: {tipo, ref, url?, t0?}, tema?, confirmado? }
  // Idempotente: la misma persona + texto + fuente no se duplica. Devuelve las entradas nuevas (sin vector aún).
  function preparar(lista) {
    const nuevas = [];
    for (const e of lista) {
      const p = persona(e.nombre); if (!p || !String(e.texto || '').trim()) continue;
      const id = hash(`${p}|${e.tipo}|${String(e.texto).trim()}`);
      if (db.entradas.some(x => x.id === id) || nuevas.some(x => x.id === id)) continue;
      nuevas.push({ id, persona: p, tipo: e.tipo === 'dijo' ? 'dijo' : 'dicen', texto: String(e.texto).trim().slice(0, 2000), fecha: e.fecha, fuente: e.fuente || {}, tema: e.tema || undefined, confirmado: e.confirmado !== false });
    }
    return nuevas;
  }

  async function agregar(lista, { lote = 32 } = {}) {
    const nuevas = preparar(lista);
    for (let i = 0; i < nuevas.length; i += lote) {
      const parte = nuevas.slice(i, i + lote), v = await emb(parte.map(x => (x.tema ? x.tema + '. ' : '') + x.texto));
      parte.forEach((x, j) => { x.vec = deVec(v[j]); db.entradas.push(x); });
      guardar();
    }
    return nuevas;
  }

  // Lo más relacionado con `tema` de esa persona (similitud ≥ minimo), lo más nuevo primero entre los empates cercanos.
  async function contexto(nombre, tema, { k = 6, minimo = 0.45, soloConfirmado = true, hasta } = {}) {
    const p = persona(nombre, { crear: false }); if (!p) return [];
    const [q] = await emb([tema]);
    return db.entradas.filter(e => e.persona === p && (!soloConfirmado || e.confirmado) && (!hasta || e.fecha <= hasta))
      .map(e => ({ ...e, vec: undefined, sim: +coseno(q, vecDe(e)).toFixed(3) })).filter(e => e.sim >= minimo)
      .sort((a, b) => b.sim - a.sim).slice(0, k).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  }

  // Candidatas a contradicción: misma persona, ANTES de la entrada, mismo tema (similitud alta). El juicio final lo hace `juzgar`
  // (un modelo local) y luego una persona: esto solo propone.
  function parecidas(entrada, { minimo = 0.6, k = 5 } = {}) {
    const v = vecDe(entrada);
    return db.entradas.filter(e => e.persona === entrada.persona && e.id !== entrada.id && e.fecha <= entrada.fecha)
      .map(e => ({ e, sim: coseno(v, vecDe(e)) })).filter(x => x.sim >= minimo).sort((a, b) => b.sim - a.sim).slice(0, k);
  }

  return { db: () => db, persona, preparar, agregar, contexto, parecidas, guardar, entrada: id => db.entradas.find(e => e.id === id) };
}

const SISTEMA_JUEZ = 'Comparas dos afirmaciones sobre la misma persona. Responde SOLO JSON {"contradice": true|false, "explicacion": "una frase"}. ' +
  'contradice=true solo si ambas no pueden ser ciertas a la vez o la persona cambió de postura sobre lo mismo. Temas distintos, matices o hechos complementarios: false.';

// Juzga si dos entradas se contradicen (modelo local por defecto). llm(sistema, usuario) → objeto.
async function juzgar(a, b, llm = (s, u) => require('./ollama').json(s, u, { tarea: 'memoria:contradiccion' })) {
  const r = await llm(SISTEMA_JUEZ, `ANTES (${a.fecha}, ${a.tipo === 'dijo' ? 'lo dijo ella/él' : 'se dijo de ella/él'}): «${a.texto}»\nDESPUÉS (${b.fecha}, ${b.tipo === 'dijo' ? 'lo dijo ella/él' : 'se dijo de ella/él'}): «${b.texto}»`);
  return { contradice: Boolean(r && r.contradice), explicacion: String((r && r.explicacion) || '').slice(0, 300) };
}

// Bloque para el prompt del guion. Deja explícito que es contexto y de dónde sale cada cosa.
function bloqueContexto(nombre, entradas) {
  if (!entradas.length) return '';
  const linea = e => `- ${e.fecha} · ${e.tipo === 'dijo' ? 'ella/él dijo' : 'se informó'}: «${e.texto.slice(0, 400)}» (fuente: ${e.fuente.url || e.fuente.ref || e.fuente.tipo})`;
  return `=== CONTEXTO PREVIO DE ${nombre.toUpperCase()} (solo contexto: NO son hechos de esta noticia; si lo usas, di cuándo fue y no lo presentes como nuevo) ===\n${entradas.map(linea).join('\n')}`;
}

module.exports = { crearBase, juzgar, bloqueContexto, coseno, SISTEMA_JUEZ };
