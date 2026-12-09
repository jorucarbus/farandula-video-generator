// Citas con más potencial de un en vivo. Gemini lee SOLO el texto de Whisper (barato; nunca el video) y propone frases
// LITERALES con su tema, por qué pegan y a quién nombran. Los tiempos NO los decide el modelo: cada cita se busca palabra
// por palabra en la transcripción (alineación local) y t0/t1 salen de Whisper. Si la cita no aparece casi literal
// (el modelo la parafraseó o la inventó), se descarta: así nunca se recorta algo que la persona no dijo.
const { normalizar } = require('../edl/tiemposPalabras');
const { etiqueta, mismaVoz } = require('./voces');

const mmss = s => { const t = Math.max(0, Math.round(s)); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const aSegundos = v => {
  if (typeof v === 'number') return v;
  const p = String(v || '').trim().split(':').map(Number);
  if (!p.length || p.some(n => !Number.isFinite(n))) return null;
  return p.reduce((acc, n) => acc * 60 + n, 0);
};

// Texto con una marca de tiempo cada ~`cada` segundos: el modelo ubica la cita y nosotros la buscamos cerca.
// Con voces separadas (envivo/voces.js), cada cambio de persona lleva su etiqueta: [Voz A], [Catrina] o [¿?].
function bloquesDeTexto(palabras, { cada = 20 } = {}) {
  const bloques = []; let actual = null, antes = null;
  for (const p of palabras) {
    if (!actual || p.s - actual.t0 >= cada) { actual = { t0: p.s, t1: p.e, palabras: [] }; bloques.push(actual); antes = null; }
    if (p.v && !(antes && mismaVoz(antes, p))) actual.palabras.push(`[${etiqueta(p)}]`);
    antes = p.v ? p : null;
    actual.palabras.push(p.w); actual.t1 = p.e;
  }
  return bloques.map(b => ({ t0: b.t0, t1: b.t1, texto: b.palabras.join(' ').replace(/\s+/g, ' ').trim() }));
}
const textoConMarcas = bloques => bloques.map(b => `[${mmss(b.t0)}] ${b.texto}`).join('\n');

// Ventanas de ~`minutos` para en vivos largos (cada una va en su propia llamada; las citas se juntan al final).
function ventanas(palabras, { minutos = 40 } = {}) {
  const out = []; let v = null;
  for (const p of palabras) { if (!v || p.s - v[0].s >= minutos * 60) { v = []; out.push(v); } v.push(p); }
  return out;
}

// Whisper suele estirar la primera palabra tras una pausa hacia atrás (absorbe el silencio) y a veces la última hacia
// adelante. Una palabra no dura más de ~0,25 s + 0,09 s por letra: lo que sobra se recorta del lado de la pausa.
const durMax = w => 0.25 + 0.09 * normalizar(w).length;
const inicioReal = p => +Math.max(p.s, p.e - durMax(p.w)).toFixed(3);
const finReal = p => +Math.min(p.e, p.s + durMax(p.w)).toFixed(3);

// Alineación LOCAL (Smith-Waterman) de las palabras de la cita contra la transcripción: devuelve el tramo de Whisper
// que mejor la contiene. aciertos/total dice qué tan literal es. Casi-igual (mismo comienzo de 4+ letras) cuenta medio.
function ubicarCita(cita, palabras, { cerca = null, radio = 240 } = {}) {
  const c = String(cita).split(/\s+/).map(normalizar).filter(Boolean);
  if (!c.length || !palabras.length) return null;
  let desde = 0, hasta = palabras.length;
  if (cerca != null) {
    while (desde < palabras.length && palabras[desde].e < cerca - radio) desde++;
    while (hasta > desde && palabras[hasta - 1].s > cerca + radio) hasta--;
    if (hasta - desde < c.length) { desde = 0; hasta = palabras.length; }
  }
  const w = palabras.slice(desde, hasta).map(p => normalizar(p.w));
  const n = c.length, m = w.length;
  const igual = (a, b) => a === b ? 2 : (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4) ? 1 : -1);
  let prev = new Float64Array(m + 1), mejor = 0, mi = 0, mj = 0;
  const H = [prev];
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(m + 1);
    for (let j = 1; j <= m; j++) {
      const v = Math.max(0, prev[j - 1] + igual(c[i - 1], w[j - 1]), prev[j] - 1, cur[j - 1] - 1);
      cur[j] = v; if (v > mejor) { mejor = v; mi = i; mj = j; }
    }
    H.push(cur); prev = cur;
  }
  if (!mejor) return null;
  // Vuelta atrás: dónde empieza el tramo y cuántas palabras de la cita calzaron.
  let i = mi, j = mj, aciertos = 0;
  while (i > 0 && j > 0 && H[i][j] > 0) {
    const s = igual(c[i - 1], w[j - 1]);
    if (H[i][j] === H[i - 1][j - 1] + s) { if (s > 0) aciertos += s === 2 ? 1 : 0.5; i--; j--; }
    else if (H[i][j] === H[i - 1][j] - 1) i--;
    else j--;
  }
  const a = desde + j, b = desde + mj - 1;
  return { desde: a, hasta: b, t0: inicioReal(palabras[a]), t1: finReal(palabras[b]),
    // Hasta dónde se puede abrir el margen del recorte sin meter la palabra vecina.
    libreAntes: a > 0 ? palabras[a - 1].e : 0, libreDespues: b + 1 < palabras.length ? palabras[b + 1].s : null, literal: +(aciertos / n).toFixed(2),
    texto: palabras.slice(a, b + 1).map(p => p.w).join(' ').replace(/\s+/g, ' ').trim() };
}

const PROMPT = `Eres editor de un canal de farándula en TikTok y YouTube Shorts. Te paso la transcripción automática de un en vivo
(con marcas [mm:ss] cada ~20 s; puede tener errores de oído). Busca las CITAS con más potencial viral: lo más
controversial, una revelación, una acusación, una confesión, una indirecta a otra persona, una frase picante o
emotiva que funcione sola como gancho de una noticia.

REGLAS:
1. "cita": copia las palabras EXACTAS de la transcripción (tal como están escritas, sin corregir ni resumir),
   de 8 a 70 palabras, una idea completa que se entienda sola. No unas frases separadas.
2. "aprox": la marca [mm:ss] del bloque donde empieza.
3. "tema": de qué habla, en una línea. "de_que": para quien no vio el video, una frase con quién lo dice, a quién o de quién habla y por qué (si algo
   no se sabe, dilo). "sugerencias": 2 o 3 maneras cortas (4 a 10 palabras) de enfocar la noticia («céntrate en la deuda», «compara con lo que él dijo»). "motivo": por qué pegaría (qué genera: polémica, sorpresa, ternura…).
4. "personas": nombres propios de quienes nombra o de quien se habla (vacío si nadie).
5. "puntaje": 1 a 10 de potencial viral. Sé exigente: saludos, publicidad, lectura de comentarios o charla
   sin contenido no son citas.
6. Máximo {MAX} citas, ordenadas de mejor a peor. Si no hay nada aprovechable, responde [].
Responde SOLO un array JSON: [{"cita": "...", "aprox": "12:34", "tema": "...", "de_que": "...", "sugerencias": ["..."], "motivo": "...", "personas": ["..."], "puntaje": 8}]`;

// Podcast: conversan varias personas y Whisper no las separa. El modelo propone quién habla; confirmarHabla decide si se le cree.
const PROMPT_PODCAST = PROMPT.replace('transcripción automática de un en vivo', 'transcripción automática de un episodio de podcast ya publicado,\ndonde conversan conductor(es) e invitado(s) SIN separar quién habla')
  .replace('6. Máximo', `6. "rol": quién dice la cita: "invitado", "conductor" o "no_claro". Dedúcelo del diálogo (quién pregunta y quién responde
   sobre su propia vida). "quien": su nombre propio SOLO si lo sabes por los datos del episodio o por el diálogo; si no, "".
   Ante cualquier duda pon "no_claro": atribuirle a alguien una frase ajena es el peor error.
   Ojo: si la frase habla de la persona en tercera persona o la trata de "tú" ("dicen que Gina está con él"), la dice OTRO.
   La cita debe ser de UNA sola persona: no mezcles la pregunta de uno con la respuesta de otro.
7. "tiempo": "atemporal" si da igual cuándo lo dijo (anécdota, chiste, confesión, historia de vida, forma de ser), o "coyuntural" si
   opina sobre un hecho, pelea, pareja, elección o situación de ESE momento y hoy se entendería distinto.
   Contar algo que le pasó (cómo reaccionó su familia, cómo conoció a su pareja, cómo la cambió ser madre) es "atemporal" aunque nombre a
   su pareja o un embarazo. Responder a una polémica o anunciar una decisión de ese momento es "coyuntural". Ante la duda, "atemporal".
   "momento": solo si es coyuntural, qué vivía la persona entonces, de 3 a 10 palabras en pasado y tercera persona, empezando con "cuando"
   ("cuando recién se separaba de Juan", "cuando esperaba a su primer hijo"), SOLO con datos del episodio; si no hay, "".
8. Máximo`).replace('"puntaje": 8}]', '"rol": "invitado", "quien": "...", "tiempo": "atemporal", "momento": "", "puntaje": 8}]');

// Con las voces separadas el modelo ve quién dice cada parte, y un intercambio con gracia vale como diálogo.
const PROMPT_VOCES = PROMPT_PODCAST.replace('SIN separar quién habla', 'y cada cambio de voz va marcado entre corchetes:\n[nombre], [Voz A] (no se sabe el nombre) o [¿?] (no se distingue la voz)')
  .replace('La cita debe ser de UNA sola persona: no mezcles la pregunta de uno con la respuesta de otro.', `Puede ser de una sola persona o un DIÁLOGO corto si las réplicas le suman (chiste, pulla, pregunta y respuesta). No copies las
   etiquetas entre corchetes dentro de "cita". En un diálogo, "quien" es la persona que dice lo principal.`);

const plano = t => ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim() + ' ';
// { rol, nombre, seguro }: es una SUGERENCIA (el modelo solo lee texto y se equivoca); al pedir la noticia siempre se confirma quién habla. El nombre solo vale si aparece en el invitado que escribió la dueña, en el título o en la descripción (nunca
// uno inventado u oído a medias). Si es invitado sin nombre y la dueña puso el invitado, es ese.
function confirmarHabla(p, { invitado = '', titulo = '', descripcion = '' } = {}, texto = '') {
  const rol = ['invitado', 'conductor'].includes(p.rol) ? p.rol : 'no_claro'; let nombre = String(p.quien || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (nombre && !plano(`${invitado} | ${titulo} | ${descripcion}`).includes(plano(nombre))) nombre = '';
  if (rol === 'invitado' && invitado && !/,|&| y /i.test(invitado)) nombre = invitado;
  // Si la frase nombra a quien supuestamente habla («de que Gina está con él por interés»), casi siempre la dice otra persona.
  const seNombra = nombre && plano(nombre).trim().split(' ').some(w => w.length >= 4 && plano(texto).includes(` ${w} `));
  if (seNombra) return { rol: 'no_claro', nombre: '', seguro: false };
  return { rol, nombre, seguro: Boolean(rol !== 'no_claro' && nombre) };
}

// «cuando esperaba a su bebé»: corto, sin cifras, y con nombres propios que de verdad salgan en el episodio. Si no cumple, ''.
function limpiarMomento(m, fuente) {
  const t = String(m || '').replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim().replace(/^C/, 'c');
  if (!/^cuando /.test(t) || t.split(' ').length > 12 || /[\d.:;?!«»"]/.test(t)) return '';
  return (t.match(/\p{Lu}[\p{L}]+/gu) || []).every(n => fuente.includes(plano(n))) ? t : '';
}

const llamarGemini = (prompt, texto) => { const g = require('../gemini'); return g.llamarJSON(prompt, texto, g.TAREAS.citasEnVivo || g.TAREAS.citas); };

// transcripcion: { duracion, palabras: [{w,s,e}] } (salida de whisper_palabras.py)
async function extraerCitas(transcripcion, { max = 10, nombre = '', pais = '', minSeg = 2.5, maxSeg = 75, literalMin = 0.7, podcast = null, elenco = '',
  llamar = llamarGemini, log = () => {} } = {}) {
  let palabras = (transcripcion.palabras || []).filter(p => p.w && Number.isFinite(p.s));
  // Podcast: el adelanto del inicio (frases cortadas que se repiten completas después) no da citas.
  const adelanto = podcast ? require('./adelanto').finAdelanto(palabras) : 0;
  if (adelanto) { palabras = palabras.filter(p => p.s >= adelanto); log(`  adelanto del inicio: se saltan los primeros ${adelanto} s`); }
  if (palabras.length < 20) return { citas: [], descartadas: [], aviso: 'la transcripción casi no tiene voz' };
  const contexto = podcast ? [`Podcast: ${nombre}`, podcast.titulo && `Episodio: ${podcast.titulo}`, podcast.invitado && `Invitado: ${podcast.invitado}`, podcast.publicado && `Publicado: ${podcast.publicado}`, pais && `País: ${pais}`, podcast.descripcion && `Descripción: ${podcast.descripcion.slice(0, 1200)}`].filter(Boolean).join('\n') : [nombre && `En vivo de: ${nombre}`, pais && `País: ${pais}`, elenco].filter(Boolean).join('. ');
  const propuestas = [];
  for (const v of ventanas(palabras)) {
    const texto = (contexto ? contexto + '\n\n' : '') + textoConMarcas(bloquesDeTexto(v));
    const r = await llamar((podcast ? (v.some(p => p.v) ? PROMPT_VOCES : PROMPT_PODCAST) : PROMPT).replace('{MAX}', String(max)), texto);
    if (Array.isArray(r)) propuestas.push(...r);
  }
  const todo = podcast ? plano([podcast.invitado, podcast.titulo, podcast.descripcion, ...palabras.map(p => p.w)].join(' ')) : '';
  const citas = [], descartadas = [];
  for (const p of propuestas) {
    p.cita = String(p.cita || '').replace(/\[[^\]]{1,60}\]/g, ' ').replace(/\s+/g, ' ').trim();
    const u = ubicarCita(p.cita || '', palabras, { cerca: aSegundos(p.aprox) });
    const motivoNo = !u ? 'no aparece en la transcripción' : u.literal < literalMin ? `solo ${Math.round(u.literal * 100)} % literal`
      : (u.t1 - u.t0) < minSeg ? 'demasiado corta' : (u.t1 - u.t0) > maxSeg ? 'demasiado larga' : null;
    if (motivoNo) { descartadas.push({ cita: p.cita, motivo: motivoNo }); continue; }
    if (citas.some(c => u.t0 < c.t1 && c.t0 < u.t1)) { descartadas.push({ cita: p.cita, motivo: 'se solapa con otra' }); continue; }
    citas.push({ texto: u.texto, t0: u.t0, t1: u.t1, duracion: +(u.t1 - u.t0).toFixed(2), libreAntes: u.libreAntes, libreDespues: u.libreDespues, tema: String(p.tema || '').trim(),
      deQue: String(p.de_que || '').replace(/\s+/g, ' ').trim().slice(0, 300), sugerencias: (Array.isArray(p.sugerencias) ? p.sugerencias : []).map(x => String(x || '').trim().slice(0, 90)).filter(Boolean).slice(0, 3),
      motivo: String(p.motivo || '').trim(), personas: Array.isArray(p.personas) ? p.personas.filter(Boolean) : [],
      ...(podcast ? { tiempo: p.tiempo === 'coyuntural' ? 'coyuntural' : 'atemporal', momento: p.tiempo === 'coyuntural' ? limpiarMomento(p.momento, todo) : '', habla: confirmarHabla(p, podcast, u.texto) } : {}), puntaje: Number(p.puntaje) || 0, literal: u.literal, textoModelo: p.cita });
  }
  citas.sort((a, b) => b.puntaje - a.puntaje || a.t0 - b.t0);
  const top = citas.slice(0, max).map((c, i) => ({ id: `cita-${String(i + 1).padStart(2, '0')}`, ...c }));
  log(`  ${propuestas.length} propuestas, ${top.length} citas ubicadas, ${descartadas.length} descartadas`);
  return { citas: top, descartadas, ...(adelanto ? { adelanto } : {}) };
}

module.exports = { extraerCitas, ubicarCita, inicioReal, finReal, bloquesDeTexto, textoConMarcas, ventanas, mmss, aSegundos, PROMPT, PROMPT_PODCAST, PROMPT_VOCES, confirmarHabla, limpiarMomento };
