// Noticia con cita en 5 partes (decisión de la dueña, 2026-12-07): GANCHO (lo más impactante, audio original, al segundo 0) → narrador →
// CONTEXTO (otro trozo original sobre lo mismo) → narrador → REMATE (la parte impactante completa; el video termina ahí).
// Gemini propone los trozos como texto LITERAL en una llamada barata; los tiempos salen de Whisper y las reglas de aquí deciden si valen:
// el gancho no puede cambiar el sentido (dejar fuera un «no», una condición, una pregunta o un «es broma») ni mezclar a dos personas.
const fs = require('fs'), path = require('path');
const { ubicarCita, textoConMarcas, bloquesDeTexto } = require('./citas');
const { palabrasDeGuion, normalizar } = require('../edl/tiemposPalabras');
const VOC = require('./voces'), POD = require('./podcast');

const GANCHO = [1.2, 7], CONTEXTO = [4, 13], REMATE = [4, 18], VENTANA = 150;
const PROMPT = `Eres editor de videos cortos de farándula. Te paso un fragmento de la transcripción de {QUE}; entre « » está la CITA elegida.
Con ella se arma un video así: GANCHO (clip) → narrador → CONTEXTO (clip) → narrador → REMATE (clip, el video termina ahí).
Devuelve trozos COPIADOS PALABRA POR PALABRA de la transcripción (sin corregir, sin unir partes separadas, sin las etiquetas [ ]):
1. "remate": la parte más impactante de la CITA, completa, con la frase entera para que se entienda bien. De 5 a 13 segundos (unas 12 a 35 palabras). Sale de DENTRO de « ».
2. "ganchos": dos opciones distintas, la mejor primero: la frase MÁS CONTUNDENTE del remate (la acusación, la revelación, el golpe o la frase polémica), en 2 a 7 segundos (5 a 18 palabras), que salga de DENTRO del remate, de UNA sola persona.
   Tiene que ser una idea COMPLETA que se entienda sola y deje con ganas de ver el final: termina en la palabra fuerte, no en una coma ni a media frase.
   NO sirven: el arranque de la frase («Yo no sé por qué pero…», «mándame un video»), muletillas, ni la preparación antes del golpe. Si el golpe está al final del remate, el gancho es ese final.
   Nunca cortes un «no», una condición («si…»), una pregunta o una broma de modo que parezca otra cosa.
3. "contexto": otro trozo de 6 a 12 segundos (15 a 35 palabras) que ayude a entender el remate (de quién o de qué habla, cómo empezó), de una idea completa y que hable de LO MISMO. Primero busca en la
   parte de la CITA que no usaste en el remate; si no, justo antes o después. No puede repetir el remate. Cerca en el tiempo no es lo mismo que relacionado: si nada trata del mismo tema, pon "".
Responde SOLO JSON: {"remate": "...", "ganchos": ["...", "..."], "contexto": "..."}`;
const llamarGemini = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.citasEnVivo || g.TAREAS.citas); };

const cierra = w => /[.?!…]["»”)]*$/.test(w);
const CAMBIA = new Set('no ni nunca jamás nadie nada tampoco sin imagínate supongamos dicen dice dijo dijeron disque dizque supuestamente casi ojalá'.split(' ')), CONDICION = new Set(['si', 'aunque']);
const ENLACE = new Set(['porque', 'pues', 'entonces', 'pero', 'sino']); // después de esto empieza otra idea: «no es así porque | yo te di una chompa»
const DESMIENTE = /\b(mentira|broma|bromeando|chiste|falso|jugando|ya quisiera)\b|^(no es cierto|no es verdad)\b/;
const plano = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const dur = (P, a, b) => P[b].e - P[a].s;
// ¿Empieza o termina una idea entre la palabra i y la i+1? (punto, cambio de voz o pausa)
const corteEntre = (P, i) => i < 0 || i + 1 >= P.length || cierra(P[i].w) || P[i + 1].s - P[i].e > 0.6 || Boolean(P[i].v && P[i + 1].v && P[i].v !== '-' && P[i + 1].v !== '-' && !VOC.mismaVoz(P[i], P[i + 1]));

// Whisper a veces no pone puntos pero sí mayúscula al empezar otra frase («…la chompa Y yo me contacté»); un nombre propio no cuenta.
const ARRANCA = /^[¿¡]?(Y|O|Pero|Pues|Porque|Entonces|Yo|Tú|Él|Ella|Que|Cuando|No|Sí|Si|Era|Es|Lo|La|El|Los|Las|Me|Te|Se|Para|Con|Como|Ahora|Quiero|De|Por|Ya|Mi|Un|Una|Hay|Está|Claro|Oye|Igual|Así|Más|Ver|Eso|Ese|Esa)(?![\p{L}])/u;
const OTRA = /^(Y|O|Pero|Yo|Entonces|Ella|Él|Claro|Oye|No|Sí|Pues)$/, SOBRA = new Set(['porque', 'pues', 'entonces', 'y']);
const corteSuave = (P, i) => corteEntre(P, i) || ARRANCA.test(P[i + 1].w);

// Devuelve {a, b} (índices en P) con el gancho corregido si hace falta, o { no: motivo }.
function revisarGancho(P, a, b) {
  let i = a; while (!corteSuave(P, i - 1) && a - i < 12) i--;                       // inicio de la frase (también «…amigas | Yo he escuchado»)
  const antes = P.slice(i, a).map(p => p.w.toLowerCase().replace(/[^\p{L}]/gu, '')), enlace = antes.map(w => ENLACE.has(w)).lastIndexOf(true);
  let nueva = -1; for (let k = i; k <= a; k++) if (k > i && (OTRA.test(P[k].w) || (k === a && ENLACE.has(P[k].w.toLowerCase())))) nueva = k - i;
  if (antes.some((w, k) => (CONDICION.has(w) && antes.length - k <= 8) || (CAMBIA.has(w) && k > enlace && k >= nueva))) a = i;
  while (a < b && SOBRA.has(P[a].w.toLowerCase()) && dur(P, a + 1, b) >= GANCHO[0]) a++; // «Porque yo hace 5 años…» arranca en «yo»
  // muy largo: retrocede solo hasta donde empieza otra idea («yo estoy con esa persona | Y punto»), nunca a media frase
  if (dur(P, a, b) > GANCHO[1]) { let k = a + 1; while (k < b && (dur(P, k, b) > GANCHO[1] || !corteSuave(P, k - 1))) k++; if (k < b && dur(P, k, b) >= GANCHO[0] && corteSuave(P, b)) a = k; }
  if (dur(P, a, b) > GANCHO[1]) { let q = b - 1; while (q > a && (dur(P, a, q) > GANCHO[1] || !(corteEntre(P, q) || OTRA.test(P[q + 1].w)))) q--; if (q > a) b = q; }
  let f = b; while (!corteEntre(P, f) && f - b < 12) f++;                           // fin de la frase
  if (/\?["»”)]*$/.test(P[f].w) && f !== b) b = f;
  if (/\?/.test(P[b].w) && !/^¿/.test(P[a].w)) a = Math.min(a, i);
  // «Mentira» de OTRA persona es debate, no retractación: solo cuenta lo que sigue diciendo quien habla
  const quien = P[b].v && P[b].v !== '-' ? P[b].n || P[b].v : null, mismo = p => !quien || !p.v || p.v === '-' || (p.n || p.v) === quien;
  const sigue = plano(P.slice(b + 1, Math.min(P.length, Math.max(f, b + 7) + 1)).filter(p => p.s - P[b].e < 4 && mismo(p)).map(p => p.w).join(' '));
  if (DESMIENTE.test(sigue)) return { no: 'justo después lo desmiente o era broma' };
  if (/^(si|pero si|aunque|a menos|siempre y cuando|solo si|solo que)\b/.test(sigue) && f > b) return { no: 'deja fuera una condición' };
  if (new Set(P.slice(a, b + 1).filter(p => p.v && p.v !== '-').map(p => p.n || p.v)).size > 1) return { no: 'mezcla a dos personas' };
  // no termina a media frase: se corre hasta la coma, pausa o frase siguiente; si no cabe, retrocede a la anterior
  const acaba = k => corteSuave(P, k) || /[,;:]$/.test(P[k].w) || P[k + 1].s - P[k].e > 0.2 || /^(porque|pero|y|cuando|aunque)$/i.test(P[k + 1].w);
  let q = b; while (!corteSuave(P, q) && dur(P, a, q) <= GANCHO[1]) q++;
  if (dur(P, a, q) > GANCHO[1]) { q = b; while (!acaba(q) && dur(P, a, q) <= GANCHO[1]) q++; if (dur(P, a, q) > GANCHO[1]) { q = b; while (q > a && !acaba(q)) q--; } } b = q;
  const d = dur(P, a, b); if (d < GANCHO[0] || d > GANCHO[1]) return { no: `dura ${d.toFixed(1)} s` };
  return { a, b };
}

const parte = (P, a, b) => { const u = ubicarExacto(P, a, b); return { t0: u.t0, t1: u.t1, libreAntes: u.libreAntes, libreDespues: u.libreDespues, duracion: +(u.t1 - u.t0).toFixed(2), texto: P.slice(a, b + 1).map(p => p.w).join(' ') }; };
const { inicioReal, finReal } = require('./citas');
const ubicarExacto = (P, a, b) => ({ t0: inicioReal(P[a]), t1: finReal(P[b]), libreAntes: a > 0 ? P[a - 1].e : 0, libreDespues: b + 1 < P.length ? P[b + 1].s : null });

// palabras: las del episodio ya preparadas. Devuelve { ganchos: [0 a 2], contexto | null, remate, avisos }; sin ganchos no hay uno honesto.
async function proponer(palabras, cita, { podcast = true, persona = '', tema = '', momentos = [], llamar = llamarGemini } = {}) {
  // momentos: otros tramos del episodio sobre el mismo tema (envivo/temaCita.js). Con tema, lo cercano solo cuenta a ~1 minuto.
  const V = tema ? 60 : VENTANA, fijo = cita.contextoFijo, otros = fijo ? [...momentos, fijo] : momentos;
  const P = palabras.filter(p => (p.s >= cita.t0 - V && p.e <= cita.t1 + V) || otros.some(m => p.s >= m.t0 - 0.05 && p.e <= m.t1 + 0.05)), en = p => p.s >= cita.t0 - 0.05 && p.e <= cita.t1 + 0.05, avisos = [];
  const c0 = P.findIndex(en), c1 = P.length - 1 - [...P].reverse().findIndex(en); if (c0 < 0) return null;
  const texto = [P.slice(0, c0), P.slice(c0, c1 + 1), P.slice(c1 + 1)].map(x => textoConMarcas(bloquesDeTexto(x))); texto[1] = `«${texto[1]}»`;
  let r = {}; try { r = await llamar(PROMPT.replace('{QUE}', podcast ? 'un podcast' : 'un en vivo') + (persona ? `
Los ganchos los dice ${persona}.` : '') + (tema ? `
TEMA del video: ${tema}. El contexto tiene que tratar de eso y entenderse solo.` : ''), texto.join('\n')) || {}; } catch (e) { avisos.push('sin propuesta del modelo: ' + e.message); }
  const buscar = (t, a, b, min = 0.75) => { const s = String(t || '').replace(/\[[^\]]{1,60}\]/g, ' ').trim(); if (!s || b < a) return null; const u = ubicarCita(s, P.slice(a, b + 1)); return u && u.literal >= min ? { a: a + u.desde, b: a + u.hasta } : null; };
  let R = buscar(r.remate, c0, c1);
  if (!R || dur(P, R.a, R.b) < 3) R = { a: c0, b: c1 };
  // candidatos a gancho: los del modelo y, de respaldo, las frases del propio remate
  const cand = (Array.isArray(r.ganchos) ? r.ganchos : []).map(t => buscar(t, R.a, R.b, 0.8)).filter(Boolean);
  const resp = []; for (let i = R.a, k = R.a; i <= R.b; i++) if (corteEntre(P, i) || i === R.b) { resp.push({ a: k, b: i, respaldo: true }); k = i + 1; }
  cand.push(...resp.reverse().sort((x, y) => cierra(P[y.b].w) - cierra(P[x.b].w)));
  const ganchos = [], pr = VOC.principal(VOC.turnos(P.slice(c0, c1 + 1))), voz = persona && P.slice(c0, c1 + 1).some(p => p.n === persona) ? persona : pr.nombre || pr.voz; // el gancho lo dice quien dice lo principal
  for (const x of cand) {
    const g = revisarGancho(P, x.a, x.b);
    if (g.no) { if (!x.respaldo) avisos.push(`gancho «${P.slice(x.a, x.b + 1).map(p => p.w).join(' ')}» descartado: ${g.no}`); continue; }
    if (voz && P.slice(g.a, g.b + 1).some(p => p.v && p.v !== '-' && (p.n || p.v) !== voz)) { if (!x.respaldo) avisos.push('gancho descartado: lo dice otra persona'); continue; }
    if (g.a < c0 || g.b > c1 || ganchos.some(y => g.a <= y.b && y.a <= g.b) || (x.respaldo && ganchos.length)) continue;
    ganchos.push(g); if (ganchos.length === 2) break;
  }
  if (!ganchos.length) return { ganchos, contexto: null, remate: null, avisos };
  // remate largo: se queda en las frases que rodean al gancho (primero lo que sigue), hasta ~14 s
  if (dur(P, R.a, R.b) > REMATE[1]) {
    const g = ganchos[0], lim = R; let a = g.a, b = g.b;
    const fin = i => { let k = i; while (k < lim.b && !corteSuave(P, k)) k++; return k; }, ini = i => { let k = i; while (k > lim.a && !corteSuave(P, k - 1)) k--; return k; };
    a = ini(a); b = fin(b);
    for (let sigue = true; sigue && dur(P, a, b) < 9;) { sigue = false; if (b < lim.b) { const n = fin(b + 1); if (dur(P, a, n) <= REMATE[1]) { b = n; sigue = true; } } if (dur(P, a, b) < 9 && a > lim.a) { const n = ini(a - 1); if (dur(P, n, b) <= REMATE[1]) { a = n; sigue = true; } } }
    R = { a, b }; for (let k = ganchos.length - 1; k > 0; k--) if (ganchos[k].a < a || ganchos[k].b > b) ganchos.splice(k, 1);
  }
  R = { a: Math.min(R.a, ...ganchos.map(g => g.a)), b: Math.max(R.b, ...ganchos.map(g => g.b)) };
  // el remate tiene que dar más que el gancho; si no, va la cita entera
  if (dur(P, R.a, R.b) < Math.max(...ganchos.map(g => dur(P, g.a, g.b))) + 1.2) R = { a: c0, b: c1 };
  while (R.b < c1 && !corteSuave(P, R.b) && dur(P, R.a, R.b) < 16) R.b++; // frase entera
  // el contexto lo dice sobre todo quien dice la cita (si las voces están separadas)
  const suyo = (y, parte = 0.6) => { const c = P.slice(y.a, y.b + 1).filter(p => p.v && p.v !== '-'); return !voz || !c.length || c.filter(p => (p.n || p.v) === voz).length >= c.length * parte; };
  let K = null; const x = buscar(r.contexto, 0, P.length - 1);
  if (r.contexto && !x) avisos.push('contexto descartado: no es literal');
  if (x) { // en frases enteras
    for (let k = 0; k < 4 && x.a > 0 && !corteSuave(P, x.a - 1); k++) x.a++;
    for (let k = 0; k < 6 && x.b < P.length - 1 && !corteSuave(P, x.b); k++) x.b++;
    if (!corteSuave(P, x.b)) { let k = x.b - 1; while (k > x.a && !corteSuave(P, k)) k--; if (k > x.a) x.b = k; }
    while (x.b > x.a && /^(pero|y|o|porque|que|entonces)$/i.test(P[x.b].w)) x.b--; // sin colgar un «pero»
    // largo: se queda con el final, desde donde empieza una frase
    if (dur(P, x.a, x.b) > CONTEXTO[1]) for (const corte of [corteEntre, corteSuave]) { let k = x.a + 1; while (k < x.b && (dur(P, k, x.b) > CONTEXTO[1] || !corte(P, k - 1))) k++; if (dur(P, k, x.b) >= 5) { x.a = k; break; } }
    const d = dur(P, x.a, x.b);
    if (x.a <= R.b && R.a <= x.b) avisos.push('contexto descartado: se cruza con el remate'); else if (!suyo(x)) avisos.push('contexto descartado: casi todo lo dice otra persona'); else if (/(\.\.\.|…)$/.test(P[x.b].w)) avisos.push('contexto descartado: queda a medias'); else if (d < CONTEXTO[0] || d > CONTEXTO[1]) avisos.push(`contexto descartado: dura ${d.toFixed(1)} s`); else K = x;
  }
  // el trozo que eligió la dueña manda: va tal cual
  if (fijo) { const a = P.findIndex(p => p.s >= fijo.t0 - 0.05), b = P.map(p => p.e <= fijo.t1 + 0.05).lastIndexOf(true); if (a >= 0 && b > a && !(a <= R.b && R.a <= b)) K = { a, b }; }
  // sin propuesta útil: lo que quedó de la misma cita, si alcanza (pegado al remate, en frases enteras)
  if (!K) for (const [a, b, atras] of [[c0, R.a - 1, true], [R.b + 1, c1, false]]) {
    if (b - a < 8 || !corteEntre(P, atras ? b : a - 1)) continue; // unas palabras sueltas del remate no son contexto
    let x = null;
    if (atras) { for (let i = b; i >= a; i--) if ((i === a || corteSuave(P, i - 1)) && dur(P, i, b) >= CONTEXTO[0] && dur(P, i, b) <= 12) x = { a: i, b }; } else for (let i = a; i <= b; i++) if ((i === b || corteSuave(P, i)) && dur(P, a, i) >= CONTEXTO[0] && dur(P, a, i) <= 12) x = { a, b: i };
    if (x) { K = x; break; }
  }
  // ni eso: frases suyas a menos de 45 s que nombren lo mismo que el remate (solo con voces separadas: si no, no se sabe de quién son)
  if (!K && voz) {
    const raiz = y => new Set(P.slice(y.a, y.b + 1).map(p => plano(p.w).replace(/[^a-zñ]/g, '')).filter(w => w.length > 4).map(w => w.slice(0, 5))), tema = raiz(R); let mejor = 1;
    for (let a = 1; a < P.length; a++) { if (!corteEntre(P, a - 1) && !OTRA.test(P[a].w)) continue; for (let b = a; b < P.length && dur(P, a, b) <= 12; b++) {
      const y = { a, b }; if (dur(P, a, b) < 5 || !corteEntre(P, b) || /(\.\.\.|…)$/.test(P[b].w) || (a <= R.b && R.a <= b) || P[a].s > P[R.b].e + 45 || P[b].e < P[R.a].s - 45 || !P[a].v || !suyo(y, 0.85) || P.slice(a, b + 1).some(p => /\?/.test(p.w))) continue;
      const n = [...raiz(y)].filter(w => tema.has(w)).length; if (n > mejor) { mejor = n; K = y; } } }
  }
  return { ganchos: ganchos.map(g => parte(P, g.a, g.b)), contexto: K && parte(P, K.a, K.b), remate: parte(P, R.a, R.b), avisos };
}

// ---- video de un trozo: la grabación, o un tramo que lo contenga entero. null = hay que bajarlo.
function videoDeParte(dir, p) {
  const v = POD.videosDe(dir).find(x => /^video\./.test(path.basename(x))); if (v) return { ruta: v, base: 0 };
  for (const t of Object.values(POD.leerTramos(dir))) { const r = path.join(dir, 'tramos', t.archivo); if (fs.existsSync(r) && p.t0 - 0.4 >= t.desde && p.t1 + 0.4 <= (t.hasta ?? t.desde + duracion(r))) return { ruta: r, base: t.desde }; }
  return null;
}
const duracion = f => { try { return Number(require('child_process').execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8', windowsHide: true })) || 0; } catch { return 0; } };
// Sin el audio del episodio, el inicio del tramo se mide con Whisper: sus palabras contra las de la transcripción.
function inicioPorPalabras(tramo, episodio, cerca) {
  const E = episodio.filter(p => p.s > cerca - 40 && p.e < cerca + 60), dif = [], usado = t => normalizar(t);
  for (let i = 0; i + 2 < tramo.length; i++) { const k = tramo.slice(i, i + 3).map(p => usado(p.w)).join(' '), s = E.map((_, j) => j).filter(j => E.slice(j, j + 3).map(p => usado(p.w)).join(' ') === k); if (s.length === 1) dif.push(E[s[0] + 1].e - tramo[i + 1].e); }
  if (dif.length < 4) return { desde: null, parecido: 0 };
  dif.sort((a, b) => a - b); const m = dif[dif.length >> 1]; return { desde: +m.toFixed(3), parecido: +(dif.filter(d => Math.abs(d - m) < 0.25).length / dif.length).toFixed(2) };
}
async function bajarParte(dir, id, p, tr, { log = () => {}, bajarTramos = POD.bajarTramos, whisper = null } = {}) {
  const oir = whisper || (f => require('../edl/tiemposPalabras').ejecutarWhisper(f, { modelo: process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo', dispositivo: process.env.WHISPER_DEVICE || 'auto' }));
  const malas = await bajarTramos((tr.fuente || {}).url, dir, [{ id, t0: p.t0, t1: p.t1 }], null, { duracion: tr.duracion, log, medir: async (f, _w, c, a) => inicioPorPalabras((await oir(f)).palabras, tr.palabras, a) });
  return malas.length ? null : videoDeParte(dir, p);
}

// ---- las partes dentro del guion. cita.partes = { gancho, contexto, remate }; cada una con `caracter` si la dueña movió su marca.
const frasesDe = s => { const o = []; let m; const re = /[^.!?:…]+[.!?:…]+["»”]?\s*|[^.!?:…]+$/g; while ((m = re.exec(s))) if (m[0].trim()) o.push({ texto: m[0], ini: m.index, fin: m.index + m[0].length }); return o; };
function puntos(script, partes) {
  const s = String(script || ''), F = frasesDe(s), n = s.length, propio = p => Number.isInteger(p.caracter) && p.caracter >= 0 && p.caracter <= n;
  const medio = F.slice(0, -1).map(f => f.fin).sort((a, b) => Math.abs(a - n * 0.5) - Math.abs(b - n * 0.5))[0] ?? Math.round(n / 2);
  return ['gancho', 'contexto', 'remate'].filter(k => partes[k]).map(k => ({ tipo: k, ...partes[k], caracter: propio(partes[k]) ? partes[k].caracter : { gancho: 0, contexto: medio, remate: n }[k] }))
    .map(p => ({ ...p, palabrasAntes: palabrasDeGuion(s.slice(0, p.caracter)).length })).sort((a, b) => a.caracter - b.caracter);
}
const limpio = t => String(t).replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
function marcar(script, partes) {
  let o = '', k = 0; const s = String(script);
  for (const p of puntos(s, partes)) { o += s.slice(k, p.caracter).trim() + `\n\n[${p.tipo.toUpperCase()}: «${limpio(p.texto)}»]\n\n`; k = p.caracter; }
  return (o + s.slice(k).trim()).trim().replace(/\n{3,}/g, '\n\n');
}
const RE_MARCA = /\[(GANCHO|CONTEXTO|REMATE)\b[^\]]*\]/gi;
const quitar = t => String(t).replace(RE_MARCA, ' ').replace(/\s+/g, ' ').trim();
// Lee el texto devuelto por la dueña: marca movida = entra ahí; [GANCHO] o [CONTEXTO] borrados = el video sale sin ellos; el remate siempre va.
function leerMarcas(texto, partes) {
  const t = String(texto), out = {}; let m; RE_MARCA.lastIndex = 0;
  while ((m = RE_MARCA.exec(t))) { const k = m[1].toLowerCase(); if (partes[k] && !out[k]) { const antes = quitar(t.slice(0, m.index)); out[k] = { ...partes[k], caracter: antes ? Math.min(quitar(t).length, antes.length) : 0 }; } }
  if (!out.remate) out.remate = { ...partes.remate, caracter: undefined };
  return { gancho: null, contexto: null, ...out };
}

// Palabras de narración: el total queda como un video de hoy (~75 s) y la voz ocupa al menos la mitad.
// Los clips de la cita se ven a 1,1× (da ritmo; la voz conserva su tono con atempo). CITA_VELOCIDAD=1 lo apaga.
const VELOCIDAD = Math.min(1.5, Math.max(1, Number(process.env.CITA_VELOCIDAD) || 1.1));
const segundosClips = ps => ['gancho', 'contexto', 'remate'].reduce((t, k) => t + (ps[k] ? ps[k].duracion / VELOCIDAD + 0.5 : 0), 0);
// Con pocos datos baja (para no rellenar con otros temas), pero el video nunca queda en menos de ~62 s.
const palabrasNarrador = (ps, datos = Infinity) => { const c = segundosClips(ps), n = Math.min(165, Math.max(90, c * 2.65, (75 - c) * 2.65)); return Math.round(Math.max(85, (66 - c) * 2.75, Math.min(n, datos))); };

function instruccion(ps, persona, f = {}, regla = '') {
  const donde = f.tipo === 'podcast' ? `en el podcast ${f.nombre}` : 'en un en vivo', c = t => { const x = limpio(t); return x.length > 320 ? x.slice(0, 317) + '…' : x; };
  return `El video ABRE con un clip donde ${persona || 'la persona'} dice ${donde}: «${c(ps.gancho.texto)}». Tu guion empieza justo después: NO escribas otro gancho ni repitas esa frase; la primera frase dice el nombre de quien habla y de quién o de qué habla. Cuenta SOLO este asunto: otros temas del episodio no entran, y menos los dolorosos (violencia, salud, intentos de quitarse la vida). ` +
    (ps.contexto ? `A la mitad del guion se oye otro clip original: «${c(ps.contexto.texto)}»; la segunda mitad sigue desde ahí. ` : '') +
    `El video TERMINA con el clip completo: «${c(ps.remate.texto)}». No lo cuentes ni lo parafrasees antes. La ÚLTIMA frase del guion lo deja servido y termina en dos puntos (:). Sin despedida, sin pregunta al público y sin nada después. ` +
    `${f.tipo === 'podcast' ? `Di que fue ${donde}. ` : ''}${regla}`.trim();
}
// El guionista a veces copia renglones de la transcripción como si fueran narración («Dile que te devuelva la chompa.»): esa frase se quita.
function quitarEco(script, transcripcion) {
  const T = ' ' + palabrasDeGuion(transcripcion).map(x => x.norm).join(' ') + ' ', F = frasesDe(String(script)).map(x => x.texto.trim()), fuera = [];
  const eco = t => { const w = palabrasDeGuion(t).map(x => x.norm); for (let i = 0; i + 6 <= w.length; i++) if (T.includes(` ${w.slice(i, i + 6).join(' ')} `)) return true; return false; };
  const q = F.filter((t, i) => { if (i && i < F.length - 1 && F.length - fuera.length > 4 && eco(t)) { fuera.push(t); return false; } return true; });
  return { script: q.join(' '), fuera };
}
// El guionista suele cerrar con una pregunta o una moraleja: se quita y la última frase queda terminando en ':'.
function asegurarCierre(script) {
  let F = frasesDe(String(script || '').trim()).map(x => x.texto.trim().replace(/\?:$/, '?')); const antes = F.join(' ');
  const d = F.map(x => /:$/.test(x)).lastIndexOf(true);
  if (d >= 0 && d < F.length - 1 && d >= F.length * 0.6) F = F.slice(0, d + 1);
  while (F.length > 3 && /\?["»”]?$/.test(F[F.length - 1])) F.pop();
  const u = F.length - 1; if (u >= 0 && !/:$/.test(F[u])) F[u] = /[^.]\.$/.test(F[u]) ? F[u].replace(/\.$/, '.') + ' Y así lo dijo:' : F[u] + ' Así lo dijo:';
  const s = F.join(' '); return { script: s, cambiado: s !== antes };
}

module.exports = { VELOCIDAD, proponer, revisarGancho, videoDeParte, bajarParte, inicioPorPalabras, puntos, marcar, quitar, leerMarcas, instruccion, quitarEco, asegurarCierre, palabrasNarrador, segundosClips, PROMPT };
