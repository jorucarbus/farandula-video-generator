// GUION VISUAL (pedido de ella, 2026-12-17): antes de armar, una llamada barata lee el guion COMPLETO y elige 3 a 5
// momentos visuales con sentido para la historia (la revelación, el giro, el golpe), en vez de un adorno por frase.
// Cada momento: frase, técnica (por ahora letras animadas), estilo según el tono, el texto (palabras LITERALES de la frase),
// tono y ambiente (para la luz). Además dice en qué frases un gráfico de verdad ayuda (solo si el número ES la noticia).
// El código valida todo; lo que no pase se descarta. aplicar() lo vuelca sobre las escenas del director:
//   - en la frase del momento entra la pieza de letras (y salen las insignias de esa frase: una sola cosa fuerte);
//   - las insignias del resto se racionan (a una cada ~4 frases, nunca pegadas a un momento);
//   - un gráfico de barras que el guion visual no pidió se cambia por el video.
const fs = require('fs'), path = require('path');
const { normalizar, tokens, MAX_EXTRAS } = require('./director');

const TONOS = ['golpe', 'burla', 'tristeza', 'sorpresa', 'romance', 'misterio', 'alegria'];
const AMBIENTES = ['neutro', 'playa', 'fiesta', 'encierro', 'escandalo', 'romance', 'noche', 'tristeza'];
const ETIQUETAS = ['REVELADO', 'CONFIRMADO', 'FILTRADO', 'EXCLUSIVO'];
const NEON = { fiesta: 'rosa', noche: 'azul', romance: 'rosa', playa: 'amarillo', escandalo: 'rojo', encierro: 'azul', tristeza: 'azul', neutro: 'rojo' };

const ELEMENTOS = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'lottie', 'noto', 'catalogo.json'), 'utf8')); } catch { return []; } })();
const MEDIOS = ['avion', 'auto', 'velero', 'bus'];
const hay = tipo => { try { return require('../lienzo/plantillas').aprobadas(tipo).length > 0; } catch { return false; } };
// Estilos de letras disponibles (los aprobados; con PLANTILLAS_PRUEBA=1 también los por aprobar)
function estilos() {
  try { return require('../lienzo/plantillas').aprobadas('letras').map(f => ({ id: f.id, nombre: f.nombre, descripcion: f.descripcion })); } catch { return []; }
}

const PROMPT = (lista, errores = [], extra = { escena: false, recorrido: false }) => `Eres director de arte de videos verticales de farándula (chisme contado). Te paso el guion ya partido en frases numeradas.
Elige de 3 a 5 MOMENTOS VISUALES: los instantes que más pesan en la historia (la revelación, el giro, la acusación, el golpe, el remate, la ironía).
NO uno por frase: el resto del video queda limpio con la toma y los subtítulos. Nunca la frase 1. Nunca dos momentos en frases seguidas.
En cada momento se escriben en pantalla con letras animadas 1 a 5 palabras (máximo 30 letras en total, para que quepan grandes) COPIADAS TAL CUAL de esa frase (las palabras clave, sin cambiar ni agregar nada; puedes ponerlas en mayúsculas).
Estilos de letras (elige el que pegue con el tono de ESA frase; varía, no repitas el mismo estilo más de 2 veces):
${lista.map(e => `- ${e.id}: ${e.descripcion}`).join('\n')}
Campos de cada momento:
- "frase": número de la frase
- "estilo": uno de la lista
- "texto": las palabras literales
- "cambio": SOLO con letras-tachado (máximo 16 letras): la palabra literal de la misma frase que corrige a "texto" (ej. texto "amigas", cambio "rivales"); si no hay ese contraste en la frase, no uses letras-tachado
- "etiqueta": SOLO con letras-revela: una de ${ETIQUETAS.join(', ')}
- "tono": uno de ${TONOS.join(', ')}
- "ambiente": el lugar o clima de la historia en ese momento, uno de ${AMBIENTES.join(', ')}
- "motivo": por qué ese momento importa (una frase corta)
${extra.escena ? `OTRA técnica (en vez de letras, como máximo 2 veces): "estilo": "escena" = una tarjeta con el AMBIENTE y 1 a 3 emojis animados de lo que pasa (dónde está o qué hace la persona: playa, fiesta, viaje, detención, boda, ruptura…). Campos: "elementos": 1 a 3 de esta lista según el hecho [${ELEMENTOS.map(e => e.id).join(', ')}], "etiqueta": 2 a 6 palabras COPIADAS de la frase (o "").
` : ''}${extra.recorrido ? `OTRA técnica (como máximo 1 vez, solo si la frase dice que alguien VIAJÓ, se mudó o fue DE un lugar A otro y nombra los dos lugares): "estilo": "recorrido", "desde" y "hasta": los nombres de lugar COPIADOS de la frase, "medio": uno de ${MEDIOS.join(', ')}.
` : ''}Además "graficos": lista de números de frase donde un gráfico de barras SÍ ayuda porque el número ES la noticia (cifras de dinero, vistas, votos). Edades, años o fechas sueltas NO. Normalmente queda vacía.
${errores.length ? `Tu respuesta anterior tenía errores, corrígelos: ${errores.join('; ')}\n` : ''}Responde SOLO JSON: {"momentos":[{"frase":3,"estilo":"...","texto":"...","tono":"...","ambiente":"...","motivo":"..."}],"graficos":[]}`;

const llamarGemini = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.guionNarrativo); };

// ¿Las palabras de `texto` salen seguidas y en orden en la frase? (sin importar mayúsculas, tildes ni signos)
function literal(frase, texto) {
  const f = tokens(frase), t = tokens(texto); if (!t.length || t.length > 6) return false;
  for (let i = 0; i + t.length <= f.length; i++) if (t.every((w, k) => f[i + k] === w)) return true;
  return false;
}
// El texto en pantalla con la ortografía de la frase (tildes y signos ¡! ¿? si los tiene), en mayúsculas si el modelo lo pidió así.
function textoDeFrase(frase, texto) {
  const pal = String(frase).match(/[¡¿]?[\p{L}\p{N}][\p{L}\p{N}.,]*[!?]?/gu) || [], t = tokens(texto), lim = w => normalizar(w).replace(/[^a-z0-9ñ]/g, '');
  for (let i = 0; i + t.length <= pal.length; i++) if (t.every((w, k) => lim(pal[i + k]) === w)) {
    let s = pal.slice(i, i + t.length).join(' ').replace(/[.,]+$/, ''); if (/[¡]/.test(s) && !/!/.test(s)) s += '!'; if (/[¿]/.test(s) && !/\?/.test(s)) s += '?';
    return String(texto).trim() === String(texto).trim().toUpperCase() ? s.toUpperCase() : s;
  }
  return String(texto).trim();
}

function validar(r, beats, lista, extra = { escena: false, recorrido: false }, ocupadas = []) {
  const errores = [], ids = new Set(lista.map(e => e.id)), momentos = [], usados = new Map();
  for (const m of Array.isArray(r && r.momentos) ? r.momentos : []) {
    const n = Number(m.frase), b = beats[n - 1], err = x => errores.push(`frase ${m.frase}: ${x}`);
    if (!b) { err('no existe'); continue; }
    if (n === 1) { err('nunca la frase 1'); continue; }
    if (ocupadas.includes(n)) { err(`frase ${n}: el tercio de abajo ya tiene otra tarjeta`); continue; }
    if (momentos.some(x => Math.abs(x.beat - n) <= 1)) { err('pegado a otro momento'); continue; }
    if (m.estilo === 'escena' && extra.escena) {
      const els = (Array.isArray(m.elementos) ? m.elementos : []).filter(e => ELEMENTOS.some(x => x.id === e)).slice(0, 3);
      if (!els.length) { err('escena sin elementos de la lista'); continue; } if ((usados.get('escena') || 0) >= 2) { err('ya hay 2 escenas'); continue; }
      const et = m.etiqueta && literal(b.frase, m.etiqueta) ? textoDeFrase(b.frase, m.etiqueta) : '';
      momentos.push({ beat: n, estilo: 'escena', elementos: els, etiqueta: et, texto: et, ancla: tokens(et || b.frase)[0], tono: TONOS.includes(m.tono) ? m.tono : 'sorpresa', ambiente: AMBIENTES.includes(m.ambiente) ? m.ambiente : 'neutro', motivo: String(m.motivo || '').slice(0, 160) });
      usados.set('escena', (usados.get('escena') || 0) + 1); if (momentos.length === 5) break; continue;
    }
    if (m.estilo === 'recorrido' && extra.recorrido) {
      if (usados.get('recorrido')) { err('ya hay un recorrido'); continue; }
      if (!m.desde || !m.hasta || !literal(b.frase, m.desde) || !literal(b.frase, m.hasta) || normalizar(m.desde) === normalizar(m.hasta)) { err('recorrido sin los dos lugares literales'); continue; }
      momentos.push({ beat: n, estilo: 'recorrido', desde: textoDeFrase(b.frase, m.desde), hasta: textoDeFrase(b.frase, m.hasta), medio: MEDIOS.includes(m.medio) ? m.medio : 'avion', texto: m.desde, ancla: tokens(m.desde)[0], tono: 'sorpresa', ambiente: AMBIENTES.includes(m.ambiente) ? m.ambiente : 'neutro', motivo: String(m.motivo || '').slice(0, 160) });
      usados.set('recorrido', 1); if (momentos.length === 5) break; continue;
    }
    if (!ids.has(m.estilo)) { err(`estilo "${m.estilo}" no está en la lista`); continue; }
    if (!literal(b.frase, m.texto)) { err(`"${m.texto}" no está literal en la frase`); continue; }
    if ((usados.get(m.estilo) || 0) >= 2) { err(`el estilo ${m.estilo} ya va 2 veces`); continue; }
    const x = { beat: n, estilo: m.estilo, texto: textoDeFrase(b.frase, m.texto), tono: TONOS.includes(m.tono) ? m.tono : 'golpe', ambiente: AMBIENTES.includes(m.ambiente) ? m.ambiente : 'neutro', motivo: String(m.motivo || '').slice(0, 160) };
    if (m.estilo === 'letras-tachado') { if (!m.cambio || !literal(b.frase, m.cambio) || normalizar(m.cambio) === normalizar(m.texto)) { err('tachado sin una palabra literal que corrija'); continue; } x.cambio = textoDeFrase(b.frase, m.cambio); }
    if (m.estilo === 'letras-revela') { x.etiqueta = ETIQUETAS.includes(m.etiqueta) ? m.etiqueta : ''; if (x.etiqueta === 'CONFIRMADO' && /(^|\s)(no|ni|nunca|jam[aá]s|sin)(\s|$)/i.test(` ${x.texto} ${b.frase}`)) x.etiqueta = 'EXCLUSIVO'; } // «CONFIRMADO» sobre «NO ESTÁ CONFIRMADA» se contradice
    if (m.estilo === 'letras-neon') x.color = NEON[x.ambiente];
    momentos.push(x); usados.set(m.estilo, (usados.get(m.estilo) || 0) + 1);
    if (momentos.length === 5) break;
  }
  const graficos = (Array.isArray(r && r.graficos) ? r.graficos : []).map(Number).filter(n => beats[n - 1]);
  momentos.sort((a, b) => a.beat - b.beat);
  if (momentos.length < Math.min(3, Math.floor(beats.length / 3))) errores.push(`solo ${momentos.length} momentos válidos: hacen falta 3`);
  return { momentos, graficos, errores };
}

// beats: [{frase}]. Devuelve { momentos, graficos, avisos, origen }. Sin estilos aprobados no llama al modelo.
const BAJAS = ['cifra', 'lista', 'mapa', 'grafico', 'cita']; // principales que ya ocupan el tercio inferior
async function proponer(beats, { tema = '', llamar = llamarGemini, maxReintentos = 1, ocupadas = [] } = {}) {
  const lista = estilos(), avisos = [], extra = { escena: hay('escena') && ELEMENTOS.length > 0, recorrido: hay('recorrido') };
  if (!lista.length) return { momentos: [], graficos: [], avisos: ['sin estilos de letras aprobados'], origen: 'ninguno' };
  const mensaje = (tema ? `TEMA: ${tema}\n` : '') + (ocupadas.length ? `NO elijas momentos en las frases ${ocupadas.join(', ')}: ahí el tercio de abajo ya tiene otra tarjeta.\n` : '') + beats.map((b, i) => `${i + 1}. ${b.frase}`).join('\n');
  let errores = [], mejor = null;
  for (let k = 0; k <= maxReintentos; k++) {
    let r; try { r = await llamar(PROMPT(lista, errores, extra), mensaje); } catch (e) { avisos.push('el modelo falló: ' + String(e.message).slice(0, 100)); break; }
    const v = validar(r, beats, lista, extra, ocupadas); if (!mejor || v.momentos.length > mejor.momentos.length) mejor = v;
    if (!v.errores.length) break; errores = v.errores.slice(0, 6);
  }
  if (!mejor) return { momentos: [], graficos: [], avisos, origen: 'ninguno' };
  if (mejor.errores.length) avisos.push('descartado: ' + mejor.errores.join('; '));
  return { momentos: mejor.momentos, graficos: mejor.graficos, avisos, origen: 'llm' };
}

// Vuelca el guion visual sobre las escenas del director (devuelve escenas nuevas y la lista de cambios).
function aplicar(escenas, gv, beats) {
  const cambios = [], mom = new Map((gv.momentos || []).map(m => [m.beat, m])), cerca = n => [...mom.keys()].some(b => Math.abs(b - n) <= 1);
  const out = escenas.map(e => ({ ...e, extras: [...(e.extras || [])] }));
  let ultimaInsignia = -99; const cada = Math.max(3, Math.round(beats.length / 4));
  for (const e of out) {
    let m = mom.get(e.beat);
    if (m && BAJAS.includes(e.principal)) { cambios.push(`frase ${e.beat}: momento «${m.texto || m.estilo}» fuera (el tercio de abajo ya tiene ${e.principal})`); m = null; }
    if (m) {
      const fuera = e.extras.filter(x => ['insignia', 'lupa'].includes(x.tipo)).length; e.extras = e.extras.filter(x => !['insignia', 'lupa'].includes(x.tipo));
      while (e.extras.length >= MAX_EXTRAS) e.extras.pop();
      if (m.estilo === 'escena') { e.extras.push({ tipo: 'escena', elementos: m.elementos, etiqueta: m.etiqueta, ambiente: m.ambiente, ancla: m.ancla }); cambios.push(`frase ${e.beat}: escena ${m.elementos.join('+')} (${m.ambiente})`); continue; }
      if (m.estilo === 'recorrido') { e.extras.push({ tipo: 'recorrido', desde: m.desde, hasta: m.hasta, medio: m.medio, ambiente: m.ambiente, ancla: m.ancla }); cambios.push(`frase ${e.beat}: recorrido ${m.desde} → ${m.hasta} (${m.medio})`); continue; }
      const ancla = tokens(m.texto)[0];
      e.extras.push({ tipo: 'letras', plantilla: m.estilo, texto: m.texto, ...(m.cambio ? { cambio: m.cambio } : {}), ...(m.etiqueta ? { etiqueta: m.etiqueta } : {}), ...(m.color ? { color: m.color } : {}), tono: m.tono, ambiente: m.ambiente, ancla });
      cambios.push(`frase ${e.beat}: ${m.estilo} «${m.texto}${m.cambio ? ' → ' + m.cambio : ''}» (${m.tono}, ${m.ambiente})${fuera ? ` · fuera ${fuera} insignia(s)` : ''}`);
      continue;
    }
    const ins = e.extras.filter(x => x.tipo === 'insignia');
    if (ins.length) {
      const dejar = !cerca(e.beat) && e.beat - ultimaInsignia >= cada;
      e.extras = e.extras.filter(x => x.tipo !== 'insignia' || (dejar && x === ins[0]));
      if (dejar) ultimaInsignia = e.beat;
      const quitadas = ins.length - (dejar ? 1 : 0); if (quitadas) cambios.push(`frase ${e.beat}: ${quitadas} insignia(s) menos`);
    }
    if (e.principal === 'grafico' && !(gv.graficos || []).includes(e.beat)) { e.principal = 'video'; delete e.grafico; cambios.push(`frase ${e.beat}: gráfico cambiado por el video (el número no es la noticia)`); }
  }
  return { escenas: out, cambios };
}

function guardar(dir, gv, cambios) { try { fs.writeFileSync(path.join(dir, 'guion-visual.json'), JSON.stringify({ ...gv, cambios }, null, 1)); } catch { /* opcional */ } }

module.exports = { BAJAS, ELEMENTOS, MEDIOS, proponer, aplicar, validar, literal, textoDeFrase, guardar, estilos, PROMPT, TONOS, AMBIENTES };
