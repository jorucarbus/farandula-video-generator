// EL TEMA de una cita (pedido de la dueña, 2026-12-08: «te alejaste mucho»). Antes de escribir nada se fija en una frase de qué habla la cita, y
// de ahí salen los datos, la crónica, el título, los dos ángulos y el contexto. Lo demás que se dijo cerca se descarta aquí, antes del guion:
// cerca en el tiempo no significa relacionado. Los otros momentos del mismo tema se buscan en TODO el episodio, en la PC y gratis; luego una sola
// llamada a Gemini lee esos tramos (reemplaza a la lectura y a los encuadres de siempre).
const fs = require('fs'), path = require('path');
const { bloquesDeTexto, textoConMarcas, mmss } = require('./citas');

const CERCA = 75, MOMENTOS = 8;
const llano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ');
const limpio = (t, n = 300) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
const lista = v => (Array.isArray(v) ? v : []);

// Tramos de ~30 s fuera de los alrededores de la cita que comparten sus palabras raras («chompa») o su sentido (bge-m3, si Ollama responde).
async function momentos(palabras, cita, { pista = '', embeber = null, max = MOMENTOS } = {}) {
  const { raices } = require('./rebobinar');
  const bs = bloquesDeTexto(palabras, { cada: 30 }).filter(b => b.texto.split(' ').length >= 8 && (b.t1 < cita.t0 - CERCA || b.t0 > cita.t1 + CERCA)); if (!bs.length) return [];
  const consulta = [cita.texto, cita.tema, cita.deQue, ...(cita.personas || []), pista].filter(Boolean).join(' '), T = raices(consulta), L = bs.map(b => new Set(raices(b.texto)));
  const peso = new Map(T.map(w => { const n = L.filter(l => l.has(w)).length; return [w, n ? Math.log(bs.length / n) : 0]; })), lex = L.map(l => T.reduce((s, w) => s + (l.has(w) ? peso.get(w) : 0), 0)), mx = Math.max(...lex) || 1;
  let sem = bs.map(() => 0);
  try {
    embeber = embeber || (t => require('../memoria/ollama').embeber(t, { tarea: 'envivo:tema' }));
    const [q] = await embeber([consulta.slice(0, 2000)]), v = []; for (let i = 0; i < bs.length; i += 32) v.push(...await embeber(bs.slice(i, i + 32).map(b => b.texto.slice(0, 2000))));
    const cos = a => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * q[i]; x += a[i] * a[i]; y += q[i] * q[i]; } return s / Math.sqrt(x * y || 1); }, cs = v.map(cos), lo = Math.min(...cs), hi = Math.max(...cs); sem = cs.map(c => (c - lo) / (hi - lo || 1));
  } catch { /* sin Ollama: solo por palabras */ }
  return bs.map((b, i) => ({ t0: b.t0, t1: b.t1, p: lex[i] / mx + sem[i] })).sort((a, b) => b.p - a.p).slice(0, max).sort((a, b) => a.t0 - b.t0);
}

// «hace como cuatro años» en un momento y «hace 5 años» en la cita: el narrador no da el número.
const N = 'dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|[0-9]{1,2}', ANIOS = new RegExp(`(?:hace )?(?:(?:ya|como|unos|casi|más de) )*(?<![a-z0-9])(${N}) años(?! de edad)`, 'gi'), VALOR = 'cero un dos tres cuatro cinco seis siete ocho nueve diez once doce'.split(' ');
const aniosDe = t => new Set([...String(t).matchAll(ANIOS)].map(m => { const i = VALOR.indexOf(m[1].toLowerCase()); return i >= 0 ? String(i) : m[1]; }));
const sinAnios = t => String(t).replace(ANIOS, m => (/^H/.test(m) ? 'Hace años' : 'hace años'));

const PROMPT = `Eres editor de un canal de farándula. Te paso la CITA elegida de un {QUE} (entre « »), lo que se dijo CERCA y otros MOMENTOS del mismo
episodio que quizá traten de lo mismo (M1, M2…). Entiende la conversación y fija EL TEMA. La transcripción es automática (puede oír mal los nombres).
Quién habla va entre corchetes: [nombre]; [Voz A] o [¿?] = no se sabe. Sin corchetes = no se sabe quién lo dice.
1. "tema": de qué habla la CITA, en UNA frase corta. Solo de la cita: lo que se dijo cerca sobre otra cosa no es el tema.
2. "de_que": una frase para quien no vio el episodio: quién lo dice, a quién o de quién, y por qué. Si algo no se sabe, dilo («no se dice a quién»).
3. "usar": qué MOMENTOS tratan DEL MISMO TEMA (p. ej. ["M2"]). Que nombren a la misma persona no basta.
4. "datos": lo concreto que se dijo sobre ESE tema, uno por línea, máximo 25 palabras, diciendo quién lo dijo («Luisao opina que…»). Atribuye a cada
   persona SOLO lo que va tras su nombre; si no se sabe quién, escribe «en el episodio se dijo que…». Nada de otros temas (origen del nombre, otros
   negocios, otras peleas, pullas de paso contra otra gente como «las que hacen tal cosa siempre…»). No completes la idea de uno con lo que dijo otro. Si una cifra o una fecha cambia de un momento a otro, no la pongas. Sin frases dolorosas ajenas al tema.
5. "fuera": nombres de médicos, clínicas, negocios, marcas o perfiles que alguien recomienda de paso. No pueden salir en los datos.
6. "angulos": DOS miradas distintas al MISMO tema, para dos videos. Cada una: "titulo" y "instruccion" (por dónde entrar, en una frase). Respetan el TONO de lo que se ve: si es broma, juego o relajo entre ellos, ningún ángulo lo vuelve humillación, castigo o abuso.
7. "comentario": de 7 a 10 ideas sobre el tema EN GENERAL para que el narrador comente: lo que se opina a favor y en contra, la presión de las redes, el
   dilema, situaciones cotidianas que todos reconocen. Como se lo dirías a una amiga, no como un ensayo: frases de 8 a 16 palabras, palabras simples
   (p. ej. «Hay quien lleva un año en el gimnasio y no ve ni un cambio.»). Son comentario, no noticia: sin cifras, estudios, nombres ni hechos, y sin decir qué piensa o siente nadie del episodio.
8. "personas": nombres propios de quienes tienen que ver con el tema.
Responde SOLO JSON: {"tema":"","de_que":"","usar":[],"datos":["..."],"fuera":[],"angulos":[{"titulo":"","instruccion":""},{"titulo":"","instruccion":""}],"comentario":["..."],"personas":[]}`;
const llamarGemini = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.temaCita); };

// tr.palabras ya preparadas (voces y grafías). indicacion = lo que pidió la dueña: manda sobre el criterio del modelo.
async function preparar(tr, cita, { persona = '', indicacion = '', conocidos = [], podcast = true, elenco = '', regla = '', llamar = llamarGemini, embeber = null } = {}) {
  const P = tr.palabras || [], fijo = cita.contextoFijo, ms = await momentos(P, cita, { pista: indicacion, embeber });
  if (fijo && !ms.some(m => fijo.t0 >= m.t0 && fijo.t1 <= m.t1)) ms.push({ t0: fijo.t0 - 5, t1: fijo.t1 + 5 });
  const trozo = (a, b) => textoConMarcas(bloquesDeTexto(P.filter(p => p.s >= a && p.e <= b)));
  const texto = [`${podcast ? 'Podcast' : 'En vivo de'}: ${(tr.fuente || {}).nombre || ''}`, persona && `Lo principal de la cita lo dice ${persona}.`, cita.deQueEditado && `La dueña del canal aclara de qué habla: ${cita.deQue}`,
    ...conocidos.map(c => `Dato confirmado: cuando dicen ${lista(c.dicen).join(' o ')} hablan de ${c.nombre}.`), elenco, regla, indicacion && `LO QUE PIDE LA DUEÑA (manda sobre tu criterio para el tema, los ángulos y el comentario; no permite inventar hechos): ${indicacion}`,
    `\nCERCA (antes):\n${trozo(cita.t0 - CERCA, cita.t0 - 0.01)}`, `\nCITA:\n«${trozo(cita.t0 - 0.05, cita.t1 + 0.05)}»`, `\nCERCA (después):\n${trozo(cita.t1 + 0.01, cita.t1 + CERCA)}`, ...ms.map((m, i) => `\nM${i + 1}:\n${trozo(m.t0 - 0.01, m.t1 + 0.01)}`)].filter(Boolean).join('\n');
  const r = await llamar(PROMPT.replace('{QUE}', podcast ? 'podcast' : 'en vivo'), texto) || {};
  const tema = limpio(r.tema, 200); if (!tema) throw new Error('el modelo no dijo el tema de la cita');
  const fuera = lista(r.fuera).map(x => limpio(x, 60)).filter(x => x.length > 3 && !llano(indicacion).includes(llano(x).trim())), sinFuera = t => !fuera.some(f => llano(t).includes(llano(f).trim()));
  const datos = lista(r.datos).map(x => limpio(x)).filter(x => x && sinFuera(x)).slice(0, 14), usar = new Set(lista(r.usar).map(String));
  const del = ms.filter((m, i) => usar.has(`M${i + 1}`) || (fijo && fijo.t0 >= m.t0 && fijo.t1 <= m.t1)), chocan = aniosDe([cita, ...del].map(m => P.filter(p => p.s >= m.t0 - 0.05 && p.e <= m.t1 + 0.05).map(p => p.w).join(' ')).join(' | ')).size > 1;
  return { tema, deQue: cita.deQueEditado ? cita.deQue : limpio(r.de_que), datos: chocan ? datos.map(sinAnios) : datos, donde: (tr.fuente || {}).nombre || '', fuera, indicacion, sinAnios: chocan,
    angulos: lista(r.angulos).filter(a => a && a.instruccion).slice(0, 2).map((a, i) => ({ marco: `ángulo ${i + 1}`, titulo: limpio(a.titulo, 120), instruccion: limpio(a.instruccion, 400) })),
    comentario: lista(r.comentario).map(x => limpio(x, 200)).filter(x => x && !/\d/.test(x) && sinFuera(x)).slice(0, 9), personas: lista(r.personas).map(x => limpio(x, 60)).filter(x => x && sinFuera(x)),
    momentos: del.map(m => ({ t0: +m.t0.toFixed(2), t1: +m.t1.toFixed(2), desde: mmss(m.t0) })) };
}
// La lectura con la forma de siempre ({ acta, hechos }), hecha solo con lo del tema.
const lecturaDe = (T, f = {}) => ({ acta: { hechos: `TEMA: ${T.tema}\nSe dijo en ${f.tipo === 'podcast' ? 'el podcast' : 'el en vivo de'} ${f.nombre || ''}.\n${T.deQue}\n${T.datos.map(d => '- ' + d).join('\n')}`, personas: T.personas, fuenteResumen: `${f.tipo === 'podcast' ? 'Podcast' : 'En vivo de'} ${f.nombre || ''}: ${T.tema}` },
  hechos: [...T.datos.map(texto => ({ texto })), ...T.comentario.map(texto => ({ texto, comentario: true }))] });
const interes = T => `El tema del video es SOLO este: ${T.tema}.`;

const PROMPT_REVISAR = `Revisas el guion de un video corto de farándula, frase por frase. Te paso el TEMA, los DATOS de lo que se dijo, el COMENTARIO general permitido y las frases numeradas.
Marca SOLO las frases que: (a) no tratan del TEMA; (b) le atribuyen a alguien algo que los DATOS no dicen de esa persona; (c) presentan un comentario general como dato o como opinión de alguien del episodio;
(d) recomiendan o nombran un negocio, médico o perfil (contar que alguien opinó algo no es recomendar); (e) inventan reacciones del público, de las redes o de los presentes («encendió la polémica», «desató burlas», «soltó veneno») o exageran lo que se dijo. El comentario general sobre el tema, las preguntas, las frases que presentan un clip y el lenguaje vivo de chisme («ardió», «se le fue encima», «sin anestesia») sobre algo que sí pasó están BIEN.
Para cada una da "nueva": la frase reescrita sobre el tema, del mismo largo y con el mismo tono vivo, sin inventar ni sonar a acta, y sin empezar con el nombre de la persona si la frase anterior ya lo dice; o "" si sobra. Responde SOLO JSON: [{"n": 3, "motivo": "...", "nueva": "..."}] o [].`;
const llamarBarato = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.citasEnVivo); };
const frases = s => String(s).match(/[^.!?:…]+[.!?:…]+["»”]?\s*|[^.!?:…]+$/g) || [];
// Antes de mostrarlo: cada frase del narrador habla del tema. Devuelve { script, cambios: [{ antes, nueva, motivo }] }.
async function revisar(script, T, { indicaciones = '', antecedentes = [], llamar = llamarBarato } = {}) {
  const F = frases(script).map(f => f.trim()).filter(Boolean), cambios = [];
  const r = await llamar(PROMPT_REVISAR, [`TEMA: ${T.tema}\n${T.deQue}${T.donde ? ` Se dijo en ${T.donde} (nombrarlo está bien).` : ''}`, `DATOS:\n${T.datos.join('\n')}`, `COMENTARIO:\n${T.comentario.join('\n')}`, antecedentes.length && `ANTECEDENTES REALES DE LA PROTAGONISTA (pasaron antes; mencionarlos está bien, no son fuera del tema):\n${antecedentes.join('\n')}`, T.fuera.length && `NO NOMBRAR: ${T.fuera.join(', ')}`, indicaciones && `Pedido por la dueña (está bien): ${indicaciones}`, `FRASES:\n${F.map((f, i) => `${i + 1}. ${f}`).join('\n')}`].filter(Boolean).join('\n\n'));
  for (const x of lista(r)) {
    const i = Number(x && x.n) - 1; if (!F[i] || cambios.some(c => c.i === i)) continue;
    const nueva = limpio(x.nueva, 260); if (!nueva && (i === 0 || i === F.length - 1 || F.length - cambios.filter(c => !c.nueva).length <= 5)) continue; // la primera y la última no se borran
    cambios.push({ i, antes: F[i], nueva: /:$/.test(F[i]) ? nueva.replace(/[.:]*$/, ':') : nueva, motivo: limpio(x.motivo, 160) });
  }
  const s = cambios.length ? F.map((f, i) => { const c = cambios.find(y => y.i === i); return c ? c.nueva : f; }).filter(Boolean).join(' ') : script;
  return { script: T.sinAnios ? sinAnios(s) : s, cambios };
}

// Cambiar campos de una cita en citas.json (indicación, «de qué habla»…) sin pisar el resto.
function cambiarCita(dir, id, cambio) {
  const f = path.join(dir, 'citas.json'), c = JSON.parse(fs.readFileSync(f, 'utf8')), x = (c.citas || []).find(y => y.id === id); if (!x) throw new Error('cita desconocida');
  cambio(x, c); fs.writeFileSync(f + '.tmp', JSON.stringify(c, null, 2)); fs.renameSync(f + '.tmp', f); return x;
}
const conocidosDe = dir => { try { return lista(JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')).conocidos); } catch { return []; } };

module.exports = { momentos, preparar, lecturaDe, interes, revisar, cambiarCita, conocidosDe, PROMPT };
