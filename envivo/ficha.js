// FICHA DE UN REALITY: elenco (cómo se escribe y cómo lo oye Whisper, carpeta), y hechos con fecha y fuente. data-motor/realitys/<slug>.json.
// Una vez al día, si está activo, lee titulares gratis (Google News RSS); el modelo local solo CLASIFICA cada titular. El texto de un hecho es
// siempre un titular literal, nunca un resumen del modelo. Estados: 'confirmado' (2 medios o más, sin dudas ni versiones contrarias) o
// 'sin confirmar'. Lo legal, de salud y de pareja nunca se confirma solo. Lo que marque la dueña manda. El narrador recibe SOLO lo confirmado.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const TIPOS = ['eliminado', 'abandono', 'ingreso', 'pelea', 'romance', 'legal', 'salud', 'final', 'desmentido', 'otro'];
const SENSIBLES = ['legal', 'salud', 'romance'], DIA = 864e5;
const llano = t => ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const dirDe = DM => path.join(DM || process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), 'realitys');

function leerTodas(DM) { let l = []; try { l = fs.readdirSync(dirDe(DM)).filter(f => f.endsWith('.json')); } catch { return []; } return l.flatMap(f => { try { return [{ id: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(dirDe(DM), f), 'utf8')) }]; } catch { return []; } }); }
function guardar(ficha, DM) { const { id, ...d } = ficha, f = path.join(dirDe(DM), id + '.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 1)); fs.renameSync(f + '.tmp', f); }
// La ficha que corresponde a un en vivo, por su nombre, título o canal.
const para = (fuente, DM) => { const t = llano([fuente && fuente.nombre, fuente && fuente.titulo].join(' ')); return leerTodas(DM).find(f => [f.nombre, ...(f.alias || [])].some(a => t.includes(llano(a)))) || null; };
const activa = (f, ahora = Date.now()) => f.activo !== false && (!f.hasta || ahora < Date.parse(f.hasta) + DIA);

const personasEn = (ficha, texto) => { const t = llano(texto); return ficha.elenco.filter(p => [p.nombre, ...(p.apodos || [])].some(n => t.includes(llano(n)))).map(p => p.nombre); };
// { 'Bellakath': ['Bellacat', …] }: mismo formato que las grafías de los podcasts (envivo/voces.js)
const grafias = ficha => (ficha ? { ...Object.fromEntries(ficha.elenco.flatMap(p => Object.entries(p.oido || {}))), ...(ficha.oido || {}) } : {});

// ---- titulares
const desescapar = t => String(t || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function leerRss(xml) {
  return (String(xml).match(/<item>[\s\S]*?<\/item>/g) || []).map(x => {
    const c = k => desescapar((new RegExp(`<${k}[^>]*>([\\s\\S]*?)</${k}>`).exec(x) || [])[1]), medio = c('source'); let titulo = c('title');
    if (medio && titulo.endsWith(medio)) titulo = titulo.slice(0, -medio.length).replace(/[\s-]+$/, '');
    const f = Date.parse(c('pubDate')); return { titulo: titulo.slice(0, 260), medio, url: c('link'), fecha: f ? new Date(f).toISOString().slice(0, 10) : '' };
  }).filter(t => t.titulo && t.medio && t.fecha);
}
async function titulares(ficha) {
  const p = ficha.pais === 'mexico' ? 'MX' : 'EC', r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${ficha.busqueda || ficha.nombre}" when:7d`)}&hl=es-419&gl=${p}&ceid=${p}:es-419`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('Google News respondió ' + r.status); return leerRss(await r.text());
}

// Un titular que pregunta, supone o cita a una parte no confirma nada.
const DUDOSO = /[¿?]|habr[íi]a|podr[íi]a|supuest|presunt|rumor|asegura|acusa|seg[úu]n|niega|desmient|favorit|pron[óo]stic|encuesta|tabla de|qui[ée]n(es)? (fue|es|son)|revela|filtra|nominad|riesgo|a punto de|amenaza|quiere|planea/i;
const SISTEMA = `Clasificas titulares de un reality. Para cada uno responde su tipo: "eliminado" (el público o el juego sacó a alguien), "abandono" (alguien se fue por su cuenta), "ingreso" (entra alguien nuevo o regresa), "pelea", "romance", "legal" (abogados, denuncias, retención), "salud", "final" (fecha, premio, finalistas), "desmentido", "otro".
"quien": a quién le pasó, SOLO nombres de la lista de personas del titular (vacío si a ninguna). Responde SOLO JSON: {"r": [{"n": 1, "tipo": "...", "quien": ["..."]}]}`;

// Agrega titulares nuevos a los hechos. Devuelve cuántos hechos nuevos hubo.
async function incorporar(ficha, lista, { llm, ahora = Date.now() } = {}) {
  llm = llm || ((s, u) => require('../memoria/ollama').json(s, u, { tarea: 'reality:titulares' }));
  ficha.hechos = ficha.hechos || []; ficha.vistos = ficha.vistos || [];
  const clave = t => crypto.createHash('md5').update(llano(t.titulo) + t.medio).digest('hex').slice(0, 10), ya = new Set(ficha.vistos);
  const nuevos = []; for (const t of lista) { const k = clave(t); if (ya.has(k) || (ficha.estreno && t.fecha < ficha.estreno) || Date.parse(t.fecha) > ahora + DIA) continue; ya.add(k); nuevos.push({ ...t, k, personas: personasEn(ficha, t.titulo) }); }
  let n = 0;
  for (let i = 0; i < nuevos.length; i += 12) {
    const l = nuevos.slice(i, i + 12), r = await llm(SISTEMA, l.map((t, j) => `${j + 1}. ${t.titulo} [personas: ${t.personas.join(', ') || 'ninguna'}]`).join('\n'));
    const R = Array.isArray(r) ? r : (r && r.r) || [];
    l.forEach((t, j) => {
      const x = R.find(y => Number(y && y.n) === j + 1); if (!x) return; // sin clasificar: se vuelve a intentar mañana
      ficha.vistos.push(t.k);
      const tipo = TIPOS.includes(x.tipo) ? x.tipo : 'otro', quien = [].concat(x.quien || []).filter(q => t.personas.includes(q)).sort();
      if (tipo === 'otro' || (!quien.length && tipo !== 'final')) return;
      const dudoso = DUDOSO.test(t.titulo), fuente = { medio: t.medio, titulo: t.titulo, url: t.url, fecha: t.fecha, ...(dudoso ? { dudoso } : {}) };
      let h = ficha.hechos.find(y => y.tipo === tipo && !y.semilla && y.personas.join() === quien.join() && Math.abs(Date.parse(y.fecha) - Date.parse(t.fecha)) <= 3 * DIA);
      if (!h) { h = { id: crypto.randomBytes(4).toString('hex'), tipo, personas: quien, fecha: t.fecha, texto: t.titulo, estado: 'sin confirmar', fuentes: [] }; ficha.hechos.push(h); n++; }
      h.fuentes.push(fuente); if (t.fecha < h.fecha) h.fecha = t.fecha;
    });
  }
  ficha.vistos = ficha.vistos.slice(-2000); evaluar(ficha); ficha.actualizado = new Date(ahora).toISOString(); return n;
}

const salida = h => ['eliminado', 'abandono'].includes(h.tipo);
function evaluar(ficha) {
  for (const h of ficha.hechos) {
    const firmes = h.fuentes.filter(f => !f.dudoso); if (firmes.length && !h.fijo && !h.semilla) h.texto = (firmes.find(f => f.titulo[0] !== '(') || { titulo: h.texto }).titulo;
    if (h.fijo) continue; delete h.motivo;
    if (h.semilla) { h.estado = 'sin confirmar'; continue; }
    const medios = new Set(firmes.map(f => llano(f.medio))).size;
    const choca = ficha.hechos.some(o => o !== h && o.personas.some(p => h.personas.includes(p)) && ((o.tipo === 'desmentido' && Math.abs(Date.parse(o.fecha) - Date.parse(h.fecha)) <= 4 * DIA)
      || (salida(o) && salida(h) && (o.tipo !== h.tipo || Math.abs(Date.parse(o.fecha) - Date.parse(h.fecha)) > 5 * DIA) && !ficha.hechos.some(v => v.tipo === 'ingreso' && v.personas.some(p => h.personas.includes(p))))));
    h.motivo = choca ? 'hay versiones contrarias' : SENSIBLES.includes(h.tipo) ? 'tema legal, de salud o de pareja: solo lo confirmas tú' : h.tipo === 'desmentido' ? 'es un desmentido' : medios < 2 ? 'falta un segundo medio' : '';
    h.estado = h.motivo ? 'sin confirmar' : 'confirmado'; if (!h.motivo) delete h.motivo;
  }
  ficha.hechos.sort((a, b) => b.fecha.localeCompare(a.fecha));
}
function marcar(ficha, id, estado) { const h = ficha.hechos.find(x => x.id === id); if (!h) throw new Error('hecho desconocido'); if (!['confirmado', 'sin confirmar', 'auto'].includes(estado)) throw new Error('estado inválido'); if (estado === 'auto') delete h.fijo; else { h.fijo = true; h.estado = estado; delete h.motivo; } evaluar(ficha); return h; }

// Para el narrador: solo hechos confirmados de quienes salen en ese tramo, ya ocurridos para la fecha del clip si es un momento pasado.
function contexto(ficha, texto, { hasta = '', max = 5 } = {}) {
  if (!ficha) return ''; const ps = personasEn(ficha, texto); if (!ps.length) return '';
  const hs = (ficha.hechos || []).filter(h => h.estado === 'confirmado' && h.personas.some(p => ps.includes(p)) && (!hasta || h.fecha <= hasta)).slice(0, max);
  return `\n\nDATOS DEL REALITY «${ficha.nombre}» (para escribir bien los nombres y ubicar; no son lo que se oye en el clip). Participantes nombrados: ${ps.join(', ')}.` +
    (hs.length ? ` Publicado por varios medios: ${hs.map(h => `(${h.fecha}) ${h.texto}`).join(' | ')}.` : '') + ' No afirmes salidas, eliminaciones, castigos ni denuncias que no estén en estos datos o en la transcripción.';
}
const paraModelo = ficha => (ficha ? `Participantes de ${ficha.nombre} (escríbelos así): ${ficha.elenco.map(p => p.nombre + ((p.apodos || []).length ? ` (${p.apodos.join(', ')})` : '')).join('; ')}.` : '');

module.exports = { leerTodas, guardar, para, activa, personasEn, grafias, leerRss, titulares, incorporar, evaluar, marcar, contexto, paraModelo, dirDe, DUDOSO };
