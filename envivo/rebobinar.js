// Traer un momento PASADO de un directo de YouTube que sigue al aire (YouTube guarda unos 4 días y medio en trozos de 5 s).
//  - Con la hora: se baja el video de ese tramo y sigue como un en vivo normal (Whisper, citas, recortes).
//  - Solo con el tema: se baja el audio de la ventana (~23 MB/h), Whisper local, y se buscan los minutos que hablan de eso. Todo en la PC, gratis.
const fs = require('fs'), path = require('path');
const { spawn, execFile } = require('child_process');
const { bloquesDeTexto } = require('./citas');

const MAX_DIAS = 4.6, MAX_VIDEO = 120, MAX_AUDIO = 12 * 60;
const ZONAS = { mexico: '-06:00', ecuador: '-05:00' };

// «2026-12-05T03:40» escrito por la dueña + país de la hora → instante real. Valida que YouTube todavía lo guarde.
function instante(local, zona, minutos, { ahora = Date.now(), max = MAX_VIDEO } = {}) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(String(local))) throw new Error('elige el día y la hora');
  const iso = `${local}:00${ZONAS[zona] || ZONAS.ecuador}`, t = Date.parse(iso), m = Math.round(Number(minutos));
  if (!t) throw new Error('hora inválida');
  if (!(m >= 1 && m <= max)) throw new Error(`la duración va de 1 a ${max} minutos`);
  if (t + m * 60000 > ahora - 60000) throw new Error('ese tramo todavía no termina de emitirse');
  if (ahora - t > MAX_DIAS * 864e5) throw new Error('YouTube solo guarda unos 4 días y medio de un directo: ese momento ya no está');
  return { iso, t, minutos: m };
}

// Devuelve el número del primer trozo. tipo: 'video' (1080p; baja a 720p si no hay) o 'audio' (48 kbps)
function bajar(url, tipo, iso, minutos, salida, { log = () => {}, py = process.env.PYTHON_YTDLP || 'python' } = {}) {
  return new Promise((ok, mal) => {
    const p = spawn(py, [path.join(__dirname, '..', 'herramientas', 'rebobinar.py'), url, tipo, iso, String(minutos), salida], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let cola = '', ult = 0, trozo = null; const leer = d => { const m = /segmentos (\d+) a/.exec(d); if (m) trozo = m[1]; cola = (cola + d).slice(-3000); if (Date.now() - ult > 15000) { ult = Date.now(); log('  ' + String(d).trim().split(/\r?\n/).pop().slice(0, 140)); } };
    p.stdout.on('data', leer); p.stderr.on('data', leer); p.on('error', mal);
    p.on('close', c => (c === 0 ? ok(trozo) : mal(new Error(cola.trim().split(/\r?\n/).pop().slice(0, 300) || 'no se pudo bajar ese tramo'))));
  });
}

async function bajarVideo(url, iso, minutos, carpeta, op = {}) {
  const v = path.join(carpeta, 'trozo-v.mp4'), a = path.join(carpeta, 'trozo-a.mp4'), sal = path.join(carpeta, 'video.mkv'), tmp = path.join(carpeta, 'trozo.mkv');
  const trozo = await bajar(url, 'video', iso, minutos, v, op); if (!trozo) throw new Error('no se supo desde qué trozo bajó el video');
  await bajar(url, 'audio-alto', 'sq:' + trozo, minutos, a, op); // el mismo trozo: calculado aparte puede caer 5 s corrido
  await new Promise((ok, mal) => execFile(process.env.FFMPEG_GRABAR || 'ffmpeg', ['-y', '-v', 'error', '-i', v, '-i', a, '-map', '0:v', '-map', '1:a', '-c', 'copy', tmp], { timeout: 1800000, windowsHide: true }, (e, _o, s) => (e ? mal(new Error('ffmpeg: ' + String(s || e.message).slice(-300))) : ok())));
  fs.renameSync(tmp, sal); for (const f of [v, a]) fs.rmSync(f, { force: true });
  return sal;
}

// ---- buscar por tema
const llano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ');
const VACIAS = new Set('para como pero porque cuando donde esta este esto esos esas sobre entre desde hasta tiene tenia todo toda todos todas muy mas que con por los las una uno del momento dice dijo habla hablan cuenta'.split(' '));
const raices = t => [...new Set(llano(t).split(/\s+/).filter(w => w.length > 3 && !VACIAS.has(w)).map(w => w.slice(0, 6)))];
const coseno = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return s / Math.sqrt(x * y || 1); };

const S_PALABRAS = `Te doy el tema de un momento de un reality o un en vivo en español (México o Ecuador). Responde SOLO JSON:
{"frases": [6 frases cortas que la gente diría en voz alta durante ESE momento, con su forma de hablar], "palabras": [12 palabras sueltas que se oirían]}. No pongas nombres que no estén en el tema.`;
const S_JUEZ = `Te paso un TEMA y un tramo de la transcripción automática de un reality o en vivo (los nombres pueden estar mal oídos).
Di si en este tramo ESTÁ PASANDO o se cuenta el tema. Responde SOLO JSON: {"puntaje": 0-10, "frase": "la frase literal del tramo que mejor lo muestra"}.
0-3 no tiene que ver; 4-6 se menciona de lado; 7-8 se habla claramente de eso; 9-10 es el momento mismo.`;

// palabras: transcripción de Whisper. Devuelve hasta `max` momentos [{ t0, t1, puntaje, frase }] del más probable al menos.
async function buscarTema(palabras, tema, { llm, embeber, log = () => {}, max = 5, candidatos = 30, contexto = '' } = {}) {
  const O = require('../memoria/ollama');
  llm = llm || ((s, u) => O.json(s, u, { tarea: 'envivo:momento' })); embeber = embeber || (t => O.embeber(t, { tarea: 'envivo:momento' }));
  const bs = bloquesDeTexto(palabras, { cada: 60 }).filter(b => b.texto.split(' ').length >= 8); if (!bs.length) return [];
  let x = {}; try { x = await llm(S_PALABRAS, tema + (contexto ? '\n' + contexto : '')); } catch { /* solo con el tema */ }
  const lista = v => (Array.isArray(v) ? v.map(String) : []), frases = lista(x.frases).slice(0, 8);
  const T = raices(tema), E = raices(lista(x.palabras).join(' ')).filter(w => !T.includes(w)), L = bs.map(b => llano(b.texto).split(/\s+/).map(w => w.slice(0, 6)));
  const peso = w => { const n = L.filter(l => l.includes(w)).length; return n ? Math.log(1 + bs.length / n) : 0; }, P = new Map([...T.map(w => [w, peso(w) * 2]), ...E.map(w => [w, peso(w)])]);
  const lex = L.map(l => [...P].reduce((s, [w, p]) => s + (l.includes(w) ? p : 0), 0)), mx = Math.max(...lex) || 1;
  let sem = bs.map(() => 0);
  try {
    const q = await embeber([tema, ...frases]), v = []; for (let i = 0; i < bs.length; i += 32) v.push(...await embeber(bs.slice(i, i + 32).map(b => b.texto.slice(0, 2000))));
    const cs = v.map(a => Math.max(...q.map(b => coseno(a, b)))), lo = Math.min(...cs), hi = Math.max(...cs); sem = cs.map(c => (c - lo) / (hi - lo || 1));
  } catch (e) { log('  sin búsqueda por significado: ' + e.message); }
  const base = bs.map((b, i) => lex[i] / mx + sem[i]), suave = base.map((s, i) => s + 0.5 * ((base[i - 1] || 0) + (base[i + 1] || 0)) / 2);
  const orden = suave.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]).slice(0, candidatos), r = [];
  for (const [s, i] of orden) {
    let j = null; try { j = await llm(S_JUEZ, `TEMA: ${tema}\n${contexto}\nTRAMO: ${bs[i].texto.slice(0, 3500)}`); } catch { /* queda con su parecido */ }
    const p = j && Number.isFinite(Number(j.puntaje)) ? Math.max(0, Math.min(10, Number(j.puntaje))) : 4, fr = String((j && j.frase) || '').trim();
    r.push({ i, s, p, frase: fr && llano(bs[i].texto).replace(/\s+/g, ' ').includes(llano(fr).replace(/\s+/g, ' ').trim()) ? fr.slice(0, 200) : bs[i].texto.slice(0, 200) });
  }
  return agrupar(r, bs).slice(0, max);
}
// Minutos buenos a menos de 4 min entre sí son el mismo momento; varios seguidos pesan más que uno suelto.
function agrupar(r, bs, { minimo = 5, junto = 240 } = {}) {
  const g = [];
  for (const x of r.filter(y => y.p >= minimo).sort((a, b) => a.i - b.i)) { const b = bs[x.i], u = g[g.length - 1]; if (u && b.t0 - u.t1 < junto && b.t1 - u.t0 < 1200) { u.t1 = b.t1; u.xs.push(x); } else g.push({ t0: b.t0, t1: b.t1, xs: [x] }); }
  return g.map(m => { const t = m.xs.slice().sort((a, b) => b.p - a.p || b.s - a.s)[0]; return { t0: Math.round(m.t0), t1: Math.round(m.t1), minutos: m.xs.length, puntaje: t.p, orden: t.p + 0.5 * Math.min(8, m.xs.length - 1) + t.s / 10, frase: t.frase }; }).sort((a, b) => b.orden - a.orden);
}

module.exports = { instante, bajar, bajarVideo, buscarTema, agrupar, raices, ZONAS, MAX_VIDEO, MAX_AUDIO };
