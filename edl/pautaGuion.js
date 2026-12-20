// PAUTA DEL GUION AUTOMÁTICO: que el guion use TODOS los datos de la noticia, tenga picante y no invente nada.
// Pedido de la dueña (2026-11-25): "que sepa poner picante a la noticia, si no queda como un robot leyendo el periódico; que tenga en cuenta
// todos los datos; si necesita llenar, que sea con los mismos datos; la estructura de storytelling es indispensable; y todo automático con Gemini".
// Acá viven las tres piezas que lo hacen posible SIN intervención de Claude:
//   1) extraerHechos   → la lista de datos de la noticia (una llamada barata); es la verdad contra la que se mide el guion.
//   2) bloqueMaterial  → lo que se le entrega al guionista: crónica + DATOS OBLIGATORIOS + permiso de picante + prohibición de inventar.
//   3) cobertura / inventados → chequeos SIN modelo (cero tokens): qué datos faltan y qué datos nuevos aparecieron. Si fallan, hay UN reintento.
const MAX_HECHOS = 20;
const normalizar = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Números en palabras (1-31 y decenas) → cifras, para comparar "veintiséis de noviembre" con "26 de noviembre".
const NUM = { uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30 };
function aDigitos(texto) {
  return normalizar(texto).replace(/\btreinta y (uno|una)\b/g, '31').replace(/\b[a-z]+\b/g, w => (NUM[w] !== undefined && !['una', 'uno'].includes(w) ? String(NUM[w]) : w));
}
const STOP = new Set('para como pero porque cuando donde desde hasta entre sobre tambien ademas esta este estos estas esas esos ellos ellas aquel aquella tiene tienen sera seran habia hacia segun todo todos toda todas otra otro otros otras mismo misma muy mas menos cada solo todavia aunque mientras'.split(' '));
const clave = t => [...new Set((normalizar(aDigitos(t)).match(/[a-z0-9ñ]+/g) || []).filter(w => /\d/.test(w) || (w.length >= 5 && !STOP.has(w))).map(w => (/\d/.test(w) ? w : w.slice(0, 5))))];

const PROMPT_HECHOS = `Extraes los DATOS de una noticia de farándula. Recibes el texto base y devuelves SOLO JSON: {"hechos":[{"texto":"...","confirmado":true|false}]}
- Entre 6 y ${MAX_HECHOS} datos ATÓMICOS (uno por afirmación), con las mismas palabras, nombres, fechas y cifras del texto. No inventes ni interpretes.
- Incluye TODO lo que sea concreto: quién, qué, dónde, cuándo, citas textuales, cifras, fechas, premios, antecedentes, quién la acompañó, qué dijo.
- Cada dato corto: máximo 25 palabras. Una CITA textual larga se reduce a su fragmento más fuerte (máximo 20 palabras), copiado tal cual, entre comillas simples.
- "confirmado":false solo si el texto lo presenta como rumor, versión sin confirmar o "según fuentes".`;

async function extraerHechos(material, { llamar = null } = {}) {
  if (!llamar) { const gemini = require('../gemini'); llamar = (p, m) => gemini.llamarJSON(p, m, gemini.TAREAS.fragmentacion); }
  const r = await llamar(PROMPT_HECHOS, material);
  const hechos = (Array.isArray(r && r.hechos) ? r.hechos : []).filter(h => h && typeof h.texto === 'string' && h.texto.trim()).slice(0, MAX_HECHOS)
    .map(h => (h.confirmado === false ? { texto: h.texto.trim(), confirmado: false } : { texto: h.texto.trim() }));
  if (hechos.length < 3) throw new Error('el modelo devolvió menos de 3 datos');
  return hechos;
}

const PICANTE = `TONO (importante): cuenta la noticia con chisme y gancho, como una amiga que se la cuenta a otra: frases cortas, preguntas al espectador, ironía suave, énfasis en lo más jugoso de los DATOS. NO suenes a periódico.
PARA LLENAR ESPACIO no inventes: vuelve sobre los mismos DATOS desde otro ángulo (el contraste, el antes y el después, la cuenta regresiva, lo que significa, la pregunta que deja) o háblale al espectador.
PROHIBIDO: agregar hechos, intenciones, motivos, reacciones, resultados, citas o cifras que no estén en los DATOS; decir qué hará, piensa o siente alguien si los DATOS no lo dicen; metáforas que afirmen algo nuevo (p. ej. que alguien va a quitarle algo a otra persona). Una cita textual se copia tal cual y puede acortarse a su frase más fuerte (máximo 20 palabras).
RITMO (lo que hace que se vea hasta el final): frases cortas, casi todas de 6 a 14 palabras y NINGUNA de más de 20; una idea por frase, sin cadenas de subordinadas ni gerundios encadenados; alterna con alguna frase de 3 a 5 palabras para dar golpe. Abre con el dato más fuerte o una pregunta que enganche (nada de titular genérico ni frases de efecto vacías). Ordena por lo más jugoso, no por el orden en que llegaron los datos.
CIERRE: remata sobre lo que acaba de pasar (giro, contraste o pregunta abierta). PROHIBIDO cerrar o rellenar con fechas, edades, año o lugar de nacimiento, estudios o títulos de alguien: eso no es chisme. Tampoco los metas en el medio salvo que los DATOS OBLIGATORIOS los traigan.
NOMBRES: el programa, evento o grupo se llama EXACTAMENTE como en la crónica; no lo cambies ni lo mezcles con otro de nombre parecido.
FORMATO: fechas y cifras con dígitos (26 de noviembre, 12 de diciembre, 0,99 dólares), no en letras.`;

// corto = canal de ~30 s: no caben todos los datos, así que se pide elegir los más fuertes (y solo afirmar esos).
function bloqueMaterial(cronica, hechos, nota = '', { corto = false, esquema = null } = {}) {
  const titulo = corto ? 'DATOS DISPONIBLES (el guion es MUY corto: elige los 4 o 5 más fuertes y llamativos; no hace falta usarlos todos; son lo único que puedes afirmar)' : 'DATOS OBLIGATORIOS (TODOS deben aparecer en el guion; son lo único que puedes afirmar)';
  const linea = (h, i) => `${i + 1}. ${h.texto}${h.confirmado === false ? ' [NO CONFIRMADO: cuéntalo como versión, no como hecho]' : ''}`;
  const base = hechos.map((h, i) => ({ h, i })).filter(x => !x.h.contexto && !x.h.comentario), ctx = hechos.map((h, i) => ({ h, i })).filter(x => x.h.contexto);
  // El contexto de internet es OPCIONAL: antes entraba con los datos obligatorios y el guion se llenaba de antecedentes (dónde nació, qué estudió, fechas).
  const opcional = ctx.length ? `

=== CONTEXTO OPCIONAL (de internet; usa como mucho 1 o 2 si de verdad suben el chisme; si no, IGNÓRALO; nunca para cerrar el video) ===
${ctx.map(x => linea(x.h, x.i)).join('\n')}
=== FIN DEL CONTEXTO ===` : '';
  // Noticia de una cita con pocos datos: el narrador comenta el tema en general (envivo/temaCita.js), sin venderlo como noticia.
  const com = hechos.filter(h => h.comentario), comentario = com.length ? `

=== COMENTARIO DEL NARRADOR (ideas generales sobre el tema; completa el guion con ellas, dichas con tus palabras y en tono de chisme) ===
${com.map(h => '- ' + h.texto).join('\n')}
Al menos la MITAD del guion es este comentario, con un lado y el otro. Háblale al espectador con frases cortas y palabras de todos los días; nada de lenguaje de informe ni de «queda abierto el debate». No digas que hubo polémica, críticas o burlas si los DATOS no lo dicen.
Preséntalas como comentario («hay quien dice…», «muchos piensan…», «¿tú qué harías?»). NUNCA como dato, ni en boca de alguien del episodio, ni como lo que esa persona piensa o siente. Sin cifras.
=== FIN DEL COMENTARIO ===` : '';
  return `${cronica}

${esquema && !corto ? require('./esquemaGuion').bloque(esquema, hechos) + '\nTODAS las ideas del esquema deben estar; son lo único que puedes afirmar.' : `=== ${titulo} ===
${base.map(x => linea(x.h, x.i)).join('\n')}
=== FIN DE LOS DATOS ===`}${comentario}${opcional}

=== PAUTA DE TONO ===
${PICANTE}
=== FIN DE LA PAUTA ===${nota ? `

${nota}` : ''}`;
}

// ¿Qué datos del hecho aparecen en el guion? Un dato cuenta como cubierto si al menos el 60 % de sus palabras clave (cifras y palabras de 5+ letras,
// comparadas por sus primeras 5 letras para tolerar conjugaciones) están en el guion. Sin modelo, determinista.
function cobertura(script, hechos) {
  const enGuion = new Set(clave(script)), faltan = [];
  hechos = hechos.filter(h => !h.contexto && !h.comentario); // el contexto de internet es opcional: no cuenta como dato faltante
  const falta = h => { const k = clave(h.texto); return k.length && k.filter(w => enGuion.has(w)).length / k.length < 0.6; };
  if (hechos.some(h => h.grupo)) { // con esquema: cuenta por IDEA (grupo de datos que dicen lo mismo): basta que uno de sus datos esté
    const grupos = new Map(); hechos.forEach((h, i) => { const g = h.grupo || 'd' + i; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push({ h, i }); });
    for (const xs of grupos.values()) if (xs.every(x => falta(x.h))) faltan.push({ n: xs[0].i + 1, texto: xs.map(x => x.h.texto).join(' / ') });
    return { total: grupos.size, faltan, pct: grupos.size ? (grupos.size - faltan.length) / grupos.size : 1 };
  }
  hechos.forEach((h, i) => { if (falta(h)) faltan.push({ n: i + 1, texto: h.texto }); });
  return { total: hechos.length, faltan, pct: hechos.length ? (hechos.length - faltan.length) / hechos.length : 1 };
}

// ¿Aparecieron cifras o nombres propios que NO están en el material? (determinista) Cifras: números de 10 en adelante o con decimales.
// Nombres: palabras con mayúscula que no abren frase, de 4+ letras, que no están en el material.
function inventados(script, base) {
  const nb = normalizar(aDigitos(base)), ns = aDigitos(script);
  const cifrasBase = new Set((nb.match(/\d+(?:[.,]\d+)*/g) || []).map(x => x.replace(/[.,]/g, '')));
  const numeros = [...new Set((ns.match(/\d+(?:[.,]\d+)*/g) || []).filter(x => x.replace(/[.,]/g, '').length >= 2 && !cifrasBase.has(x.replace(/[.,]/g, ''))))];
  const nombres = new Set(), baseN = normalizar(base);
  const reP = /[A-Za-zÁÉÍÓÚÑÜáéíóúñü]+/g, texto = String(script);
  for (const m of texto.matchAll(reP)) {
    const w = m[0]; if (w.length < 4 || !/^[A-ZÁÉÍÓÚÑ]/.test(w)) continue;
    const previo = texto.slice(0, m.index).trimEnd(); // lo que va antes, sin espacios
    if (!previo || /[.!?…¿¡«»“”"]$/.test(previo)) continue; // abre frase o cita
    if (!baseN.includes(normalizar(w))) nombres.add(w);
  }
  return { numeros, nombres: [...nombres] };
}


// ---- pulido: repetidos, relleno y largo (todo sin modelo) ----
const partir = s => String(s).replace(/\s+/g, ' ').trim().split(/(?<=[.!?…»])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«"“0-9])/).filter(Boolean);

// Fechas repetidas ("26 de noviembre" dos veces) y frases casi iguales (misma carga de palabras clave).
function repetidos(script) {
  const out = [], fechas = aDigitos(script).match(/\b\d{1,2} de [a-z]+/g) || [], vistas = new Set();
  for (const f of fechas) { if (vistas.has(f) && !out.includes(f)) out.push(f); vistas.add(f); }
  const fr = partir(script).map(f => ({ f, k: new Set(clave(f)) }));
  for (let i = 0; i < fr.length; i++) for (let j = i + 1; j < fr.length; j++) {
    const comun = [...fr[i].k].filter(w => fr[j].k.has(w)).length, union = new Set([...fr[i].k, ...fr[j].k]).size;
    if (fr[i].k.size >= 4 && fr[j].k.size >= 4 && comun / union >= 0.5) out.push(`frases casi iguales: "${fr[i].f.slice(0, 50)}…" y "${fr[j].f.slice(0, 50)}…"`);
  }
  return out;
}

// Último recurso, sin modelo: si tras los reintentos queda una frase igual o casi igual (80 % de sus palabras clave) a otra anterior,
// se quita la de después. Las preguntas y lo que va entre comillas no se tocan. Devuelve { script, quitadas }.
function quitarDuplicadas(script) {
  const fr = partir(script), vistas = [], quitadas = [], quedan = [];
  for (const f of fr) {
    const k = new Set(clave(f)), igual = vistas.some(v => { if (v.size < 3 || k.size < 3) return false; const c = [...k].filter(w => v.has(w)).length; return c / new Set([...k, ...v]).size >= 0.8; });
    if (igual && !/[?«»"“]/.test(f)) { quitadas.push(f); continue; } vistas.push(k); quedan.push(f);
  }
  return { script: quitadas.length ? quedan.join(' ') : String(script), quitadas };
}

// Relleno: frases afirmativas (no preguntas ni citas) cuyas palabras clave casi no aparecen en NINGÚN dato de la noticia.
function relleno(script, hechos) {
  const dat = new Set(hechos.flatMap(h => clave(h.texto)));
  return partir(script).filter(f => !/[?»]/.test(f) && !f.includes('«')).filter(f => { const k = clave(f); return k.length >= 4 && k.filter(w => dat.has(w)).length / k.length < 0.25; });
}

// Datos de biografía (nacimiento, estudios) que NO vienen en los datos de la noticia: relleno que mata el ritmo. Determinista, sin modelo.
const BIO = /(?<![\p{L}])(nacid[oa]s?|naci[oó]|originari[oa]s?|oriund[oa]s?|licenciad[oa]s?|titulad[oa]s?|abogad[oa]s? por|egresad[oa]s?|estudi[oó]|cumpli[oó] \d+ años|años de edad)(?![\p{L}])/iu;
function biograficos(script, hechos) {
  const propios = hechos.filter(h => !h.contexto).map(h => h.texto).join(' ');
  return partir(script).filter(f => BIO.test(f) && !BIO.test(propios));
}

// Ritmo: una frase de más de 22 palabras se lee como locutor de noticiero. Determinista, sin modelo.
const largas = script => partir(script).filter(f => (f.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g) || []).length > 22);

function problemas(script, hechos, base, { maxPalabras = null, corto = false } = {}) {
  const c = cobertura(script, hechos), inv = inventados(script, base);
  const lista = [];
  if (c.faltan.length && !corto) lista.push(`faltan datos: ${c.faltan.map(f => f.texto).join(' | ')}`);
  if (inv.numeros.length) lista.push(`cifras que no están en la noticia: ${inv.numeros.join(', ')}`);
  if (inv.nombres.length) lista.push(`nombres que no están en la noticia: ${inv.nombres.join(', ')}`);
  const rep = repetidos(script), rel = hechos.some(h => h.comentario) ? [] : relleno(script, hechos), n = (script.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g) || []).length, largo = maxPalabras && n > maxPalabras;
  const lar = largas(script); if (lar.length > 2) lista.push(`ritmo: ${lar.length} frases de más de 22 palabras; parte cada una en dos o tres frases cortas (6 a 14 palabras): ${lar.slice(0, 3).map(f => '"' + f.slice(0, 60) + '…"').join(' | ')}`);
  const bio = biograficos(script, hechos); if (bio.length) lista.push(`datos de biografía sin relación con la noticia (nacimiento, estudios): quítalos y no cierres con ellos: ${bio.map(f => '"' + f.slice(0, 70) + '…"').join(' | ')}`);
  if (rep.length) lista.push(`repeticiones: ${rep.join(' | ')}`);
  if (rel.length > 1) lista.push(`frases de relleno sin ningún dato (quítalas o reemplázalas por un dato que aún no hayas usado): ${rel.map(f => '"' + f.slice(0, 70) + '…"').join(' | ')}`);
  if (largo) lista.push(`demasiado largo: ${n} palabras, el máximo es ${maxPalabras}; quita relleno, no datos`);
  return { cobertura: c, inventados: inv, repetidos: rep, relleno: rel, palabras: n, lista, ok: (corto || c.pct >= 0.85) && !inv.numeros.length && !inv.nombres.length && !rep.length && rel.length <= 1 && !largo && !bio.length && lar.length <= 2 };
}

function notaDeCorreccion(p) {
  return `CORRECCIÓN: el intento anterior de este guion tuvo estos problemas: ${p.lista.join('; ')}. Escríbelo de nuevo incluyendo TODOS los DATOS OBLIGATORIOS, sin ninguna cifra ni nombre que no esté en ellos, y conservando el tono de chisme. LA LONGITUD NO CAMBIA: respeta el número de palabras pedido; para que quepan los datos, sé más conciso con cada uno.`;
}

module.exports = { quitarDuplicadas, largas, BIO, biograficos, repetidos, relleno, extraerHechos, bloqueMaterial, cobertura, inventados, problemas, notaDeCorreccion, aDigitos, PICANTE, PROMPT_HECHOS };
