// Contexto del protagonista para el guion, sacado de lo que la superapp ya sabe (envivo/cronologia.js: citas de en vivos y su
// historial, TikToks analizados, historias, fichas). Sin modelo y sin internet: solo lo que está en disco.
//  - antecedentes: lo que le pasó ANTES a esa persona (otros días / otros temas). Le da al gemelo otro matiz sin inventar:
//    «la temporada pasada ya lo habían usado de meme tirando huevos», «hace dos días retó a Deiby…».
//  - lecturas: cómo contaron ESTE MISMO hecho los creadores (la perspectiva humana y el TONO: si se ríen, si es broma o pelea).
//    En el #80 (Carlos Alberto, 2026-12-11) el guion habló de «humillación» cuando en la casa era una broma de bienvenida.
const path = require('path');
const C = require('../envivo/cronologia');
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const VACIAS = new Set('para pero porque como cuando donde desde hasta sobre entre tras ante contra este esta estos estas todo toda todos todas tambien ademas luego despues antes ahora mansion reality casa participantes programa'.split(' '));
const claves = t => new Set((norm(t).match(/[a-zñ0-9]+/g) || []).filter(w => w.length >= 4 && !VACIAS.has(w)).map(w => w.slice(0, 5)));
const { BIO } = require('./pautaGuion');
// Un antecedente solo sirve si toca lo de hoy: comparte un tema o a otra persona de la noticia. Sin eso el guion se iba por la
// tangente («nació en…», un pleito de otro tema). Biografía (nacimiento, estudios, edad) y fichas sueltas nunca entran.
const GENERICAS = new Set([...claves('temporada participante participantes compañeros compañera video videos clips contenido comentarios comentó dijo dice creador creadora redes seguidores polémica polémicos intensa fuerte reality')]);
function tocaHoy(texto, base, nombre) { const fuera = claves(nombre); return [...claves(texto)].filter(w => !fuera.has(w) && !GENERICAS.has(w) && base.has(w)).length >= 2; }
const fecha = t => new Date(t).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' }).replace('.', '');

// ¿Este evento cuenta el mismo hecho que la noticia? (parte de sus palabras clave, sin contar el nombre de la persona)
function mismoHecho(texto, base, nombre) {
  const fuera = claves(nombre), k = [...claves(texto)].filter(w => !fuera.has(w)); if (k.length < 3) return false;
  return k.filter(w => base.has(w)).length / k.length >= 0.4;
}

// personas: nombres a buscar (la primera es la protagonista). hoy: textos de la noticia (tema, datos, indicación).
// ahora: fecha de la noticia (lo posterior no cuenta). Devuelve { antecedentes: [...], lecturas: [...] } de líneas cortas.
function contexto(DM, personas, hoy, { dias = 21, ahora = Date.now(), max = 6, armar = C.armar } = {}) {
  const base = claves([].concat(hoy).join(' ')), vistos = new Set(), antecedentes = [], lecturas = [];
  for (const nombre of (personas || []).filter(Boolean).slice(0, 2)) {
    for (const e of armar(DM, { buscar: nombre, dias, ahora })) {
      if (e.t > ahora + 3600e3 || !e.texto) continue;
      const k = norm(e.texto).slice(0, 80); if (vistos.has(k)) continue; vistos.add(k);
      const de = e.fuente === 'tiktok' ? `según ${e.quien} en TikTok` : e.fuente === 'historia' ? `historia de ${e.quien}` : e.fuente === 'ficha' ? 'ficha del reality' : `${e.fuente} ${e.quien || ''}`.trim();
      if (mismoHecho(e.texto, base, nombre) || mismoHecho(`${e.texto} ${e.detalle || ''}`, base, nombre)) { if (e.fuente === 'tiktok' && lecturas.length < 4) lecturas.push(`${e.quien}: ${String(e.detalle || e.texto).slice(0, 260)}`); }
      else if (antecedentes.length < max && e.fuente !== 'ficha' && !BIO.test(`${e.texto} ${e.detalle || ''}`) && tocaHoy(e.texto, base, nombre)) antecedentes.push(`(${fecha(e.t)}, ${de}) ${String(e.texto).slice(0, 220)}`);
    }
  }
  return { antecedentes, lecturas };
}

// Bloque para el material del guion. gemelo=true: este video ENTRA por los antecedentes (el otro cuenta lo de hoy).
function bloque(ctx, { gemelo = false, persona = '' } = {}) {
  if (!ctx || (!ctx.antecedentes.length && !ctx.lecturas.length)) return '';
  const l = [];
  if (ctx.lecturas.length) l.push(`=== CÓMO LO CONTARON LOS CREADORES (para el TONO y la mirada humana; no son datos nuevos) ===\n${ctx.lecturas.map(x => '- ' + x).join('\n')}\nTONO: cuéntalo con el tono que muestran la fuente y estos creadores. Si para ellos es broma, juego o desmadre de la casa, NO lo conviertas en humillación, castigo, abuso ni drama. Si ellos lo ven grave, puedes decirlo. No exageres más que la fuente.\n=== FIN ===`);
  if (ctx.antecedentes.length) l.push(`=== ANTECEDENTES DE ${(persona || 'LA PROTAGONISTA').toUpperCase()} (pasaron ANTES; son reales y se pueden afirmar con su fecha o como «días atrás») ===\n${ctx.antecedentes.map(x => '- ' + x).join('\n')}\n${gemelo
    ? 'ESTE ES TU MATIZ: cuenta lo de hoy conectándolo con 1 o 2 de estos antecedentes (patrón, revancha, «no es la primera vez»…). El otro canal cuenta solo lo de hoy. Abre SIEMPRE con lo de hoy, nunca con un antecedente.'
    : 'Usa como mucho UNO, solo si explica lo de hoy. El centro es lo que pasó hoy.'}\nNo mezcles fechas: lo de antes es de antes. PROHIBIDO irte por la tangente: nada de biografía (dónde nació, edad, estudios, carrera) ni antecedentes que no expliquen lo de hoy.\n=== FIN ===`);
  return l.join('\n\n');
}

// MEMORIA POR PERSONA (memoria/base.js, embeddings locales en Ollama, gratis). contexto() solo mira 21 días y por palabras; la memoria
// encuentra lo de MÁS ATRÁS que trata de lo mismo con otras palabras. Entra como antecedente (con fecha), con los mismos filtros:
// nada de biografía, nada del mismo hecho de hoy, máximo 2. Sin Ollama o si tarda, no pasa nada: el guion sale como antes.
async function conMemoria(ctx, persona, hoy, { ahora = Date.now(), base, disponible = () => require('../memoria/ollama').disponible('bge-m3'), excluir = '', timeoutMs = 90000 } = {}) {
  if (!persona || !ctx) return { agregadas: 0 };
  const trabajo = (async () => {
    if (!(await disponible())) return { agregadas: 0, motivo: 'Ollama apagado' };
    const B = base || require('../memoria/base').crearBase();
    if (!base) { const F = require('../memoria/fuentes'), DM = path.join(__dirname, '..', 'data-motor'); await B.agregar([...F.deEnVivos(path.join(DM, 'en-vivos')), ...F.deNoticias(path.join(DM, 'noticias'))].filter(e => !excluir || (e.fuente && e.fuente.ref) !== excluir)); }
    const textoHoy = [].concat(hoy).join(' '), cl = claves(textoHoy), corte = new Date(ahora - 3 * 864e5).toISOString().slice(0, 10);
    const ya = new Set(ctx.antecedentes.map(a => norm(a).replace(/^\([^)]*\)\s*/, '').slice(0, 60)));
    const rs = (await B.contexto(persona, textoHoy.slice(0, 1500), { k: 6, minimo: 0.55, hasta: corte }))
      .filter(e => e.confirmado && !BIO.test(e.texto) && !mismoHecho(e.texto, cl, persona) && !ya.has(norm(e.texto).slice(0, 60))).slice(0, 2);
    for (const e of rs) ctx.antecedentes.push(`(${fecha(e.fecha + 'T12:00:00Z')}, ${e.tipo === 'dijo' ? 'lo dijo en' : 'se informó en'} ${e.fuente.tipo === 'noticia' ? 'una noticia' : 'un en vivo'}) ${String(e.texto).slice(0, 220)}`);
    return { agregadas: rs.length };
  })();
  return Promise.race([trabajo, new Promise(r => setTimeout(() => r({ agregadas: 0, motivo: 'la memoria tardó demasiado' }), timeoutMs).unref())]).catch(e => ({ agregadas: 0, motivo: e.message }));
}

module.exports = { contexto, conMemoria, bloque, mismoHecho };
