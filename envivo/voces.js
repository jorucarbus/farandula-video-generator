// Quién dice cada palabra de un podcast. La separación es LOCAL y gratis (herramientas/voces.py, en su propio venv: no toca el de Whisper) y
// deja en la carpeta del episodio `voces.json` + `voces/` (muestras para oír). El programa solo sabe que hay «Voz A», «Voz B»…: los nombres
// los pone la dueña oyendo la muestra, o se proponen si la voz ya fue nombrada en otro episodio del MISMO podcast (data-motor/voces/podcasts.json).
// Donde hablan encima o la voz no es clara no hay voz ('-'): esa parte va siempre sin nombre.
// voces.json: { participantes: {invitados, conductores}, voces: [{id, nombre, origen, segundos, tono, huella, muestras}], porPalabra: 'AAB-..' }
// porPalabra lleva una letra por palabra de transcripcion.json: voz, '-' (no se sabe) o '.' (esa parte no se analizó).
const fs = require('fs'), path = require('path'), os = require('os');
const { execFile } = require('child_process');
const POD = require('./podcast');

const PY = () => process.env.VOCES_PY || path.join(os.homedir(), 'voces-venv', 'Scripts', 'python.exe');
const MODELOS = () => process.env.VOCES_MODELOS || path.join(os.homedir(), 'voces-venv', 'modelos');
const disponible = () => fs.existsSync(PY()) && fs.existsSync(path.join(MODELOS(), 'segmentacion.onnx'));
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const escribirJ = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); };
const clave = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
const nombres = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(/,|&| y /i)).map(x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 8);

// ---- lo que se recuerda de cada podcast (conductores y voces ya nombradas)
const fMemoria = dir => path.join(dir, '..', '..', 'voces', 'podcasts.json'); // dir = carpeta del episodio
const memoriaDe = (dir, podcast) => (leerJ(fMemoria(dir)) || {})[clave(podcast)] || { nombre: podcast, conductores: [], voces: [] };
function cambiarMemoria(dir, podcast, fn) { if (!clave(podcast)) return; const m = leerJ(fMemoria(dir)) || {}, p = memoriaDe(dir, podcast); fn(p); m[clave(podcast)] = p; escribirJ(fMemoria(dir), m); }

const leer = dir => leerJ(path.join(dir, 'voces.json'));
const guardar = (dir, v) => escribirJ(path.join(dir, 'voces.json'), v);
const fuenteDe = dir => (leerJ(path.join(dir, 'transcripcion.json')) || {}).fuente || {};
const participantesDe = (dir, f, v = leer(dir)) => (v && v.participantes) || { invitados: nombres(f.invitado), conductores: memoriaDe(dir, f.nombre).conductores };
function ponerParticipantes(dir, { invitados, conductores }) {
  const f = fuenteDe(dir), v = leer(dir) || { voces: [], porPalabra: '' }; v.participantes = { invitados: nombres(invitados), conductores: nombres(conductores) };
  guardar(dir, v); cambiarMemoria(dir, f.nombre, p => { p.conductores = v.participantes.conductores; }); return v.participantes;
}

// ---- cómo se escribe cada nombre: { Kreizivoy: ['Crazy Boy', …] } por podcast (dato editable). Se corrige lo que oyó Whisper o escribió el modelo.
const grafiasDe = (dir, podcast) => memoriaDe(dir, podcast).grafias || {};
const leerGrafias = t => Object.fromEntries(String(t || '').split(/[;\n]/).map(l => l.split('=')).filter(x => x.length === 2 && x[0].trim() && x[1].trim()).map(([n, v]) => [n.trim().slice(0, 60), v.split(',').map(x => x.trim()).filter(x => clave(x).length >= 4).slice(0, 20)]));
const CON_TILDE = { a: '[aáà]', e: '[eéè]', i: '[iíì]', o: '[oóò]', u: '[uúüù]' };
function corregirGrafias(texto, grafias = {}) {
  let t = String(texto || '');
  for (const [n, vs] of Object.entries(grafias)) for (const v of [...vs].sort((a, b) => b.length - a.length)) {
    const p = v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9ñ]+/).filter(Boolean).map(w => [...w].map(c => CON_TILDE[c] || c).join('')).join('[\\s-]*');
    if (p) t = t.replace(new RegExp(`(?<![\\p{L}\\d])${p}(?![\\p{L}\\d])`, 'giu'), n);
  }
  return t;
}
// En las palabras con tiempo: «Crazy» + «Boy,» pasan a ser una sola, «Kreizivoy,», que dura lo de las dos.
function grafiasEnPalabras(palabras, grafias = {}) {
  const vs = Object.values(grafias).flat().map(clave); if (!vs.length) return palabras;
  const out = [];
  for (let i = 0; i < palabras.length; i++) {
    let n = 3; for (; n > 0; n--) if (i + n <= palabras.length && vs.includes(clave(palabras.slice(i, i + n).map(p => p.w).join('')))) break;
    if (!n) { out.push(palabras[i]); continue; }
    const g = palabras.slice(i, i + n), u = g[n - 1]; out.push({ ...g[0], w: corregirGrafias(g.map(p => p.w).join(' '), grafias), e: u.e, ...(u.i != null ? { j: u.i } : {}) }); i += n - 1;
  }
  return out;
}

// ---- nombres de las voces
const parecido = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return s / Math.sqrt(x * y || 1); };
// Propone nombre solo si la huella se parece mucho a una voz ya nombrada y bastante menos a las de otras personas.
function reconocer(voces, conocidas, { minimo = 0.6, ventaja = 0.15 } = {}) {
  for (const v of voces) {
    const porNombre = new Map(); for (const c of conocidas) if (c.huella.length === v.huella.length) porNombre.set(c.nombre, Math.max(porNombre.get(c.nombre) ?? -1, parecido(v.huella, c.huella)));
    const [a, b] = [...porNombre].sort((x, y) => y[1] - x[1]);
    if (a && a[1] >= minimo && a[1] - (b ? b[1] : 0) >= ventaja) { v.nombre = a[0]; v.origen = 'recordada'; }
  }
  return voces;
}
function nombrar(dir, id, nombre) {
  const v = leer(dir), x = v && v.voces.find(y => y.id === id); if (!x) throw new Error('voz desconocida');
  x.nombre = nombres([nombre])[0] || ''; x.origen = x.nombre ? 'confirmada' : ''; guardar(dir, v);
  const episodio = path.basename(dir);
  cambiarMemoria(dir, fuenteDe(dir).nombre, p => { p.voces = p.voces.filter(y => !(y.episodio === episodio && y.voz === id)); if (x.nombre) p.voces.push({ nombre: x.nombre, huella: x.huella, episodio, voz: id }); p.voces = p.voces.slice(-60); });
  return x;
}
// Corrige quién dice un trozo (palabras desde..hasta, ambas incluidas). voz = letra o '-' (no se sabe).
function corregirParte(dir, desde, hasta, voz) {
  const v = leer(dir), n = v && v.porPalabra.length;
  if (!n || !Number.isInteger(desde) || !Number.isInteger(hasta) || desde < 0 || hasta < desde || hasta >= n || hasta - desde > 400) throw new Error('parte inválida');
  if (voz !== '-' && !v.voces.some(x => x.id === voz)) throw new Error('voz desconocida');
  v.porPalabra = v.porPalabra.slice(0, desde) + voz.repeat(hasta - desde + 1) + v.porPalabra.slice(hasta + 1); guardar(dir, v);
}

// ---- limpieza de los cambios de voz: Whisper y la separación difieren en una o dos palabras en cada relevo.
const mayus = w => /^[¿¡"«(]*\p{Lu}/u.test(w), cierra = w => /[.?!…]["»”)]*$/.test(w);
function suavizar(palabras, letras) {
  const L = [...letras], W = palabras.map(p => p.w), sabe = c => c !== '-' && c !== '.';
  const tramos = () => { const o = []; L.forEach((c, i) => { const u = o[o.length - 1]; if (u && u.c === c) u.b = i; else o.push({ c, a: i, b: i }); }); return o; };
  const poner = (a, b, c) => { for (let i = a; i <= b; i++) L[i] = c; };
  // una palabra suelta en minúscula a mitad de frase no es otra persona
  for (const t of tramos()) if (sabe(t.c) && t.a === t.b && t.a > 0 && t.b < L.length - 1 && !mayus(W[t.a]) && !cierra(W[t.a - 1])) L[t.a] = '-';
  // relevo adelantado: «…se me vinieron De | hecho tengo» → «De» es de quien sigue
  for (let i = 0; i + 1 < L.length; i++) if (sabe(L[i]) && sabe(L[i + 1]) && L[i] !== L[i + 1] && mayus(W[i]) && !cierra(W[i]) && !mayus(W[i + 1])) L[i] = L[i + 1];
  for (const [k, t] of tramos().entries()) {
    if (t.c !== '-') continue;
    const T = tramos(), x = T.findIndex(y => y.a === t.a), a = T[x - 1], b = T[x + 1], n = t.b - t.a + 1; if (x < 0) continue;
    const trozo = W.slice(t.a, t.b + 1), pregunta = /[¿?]/.test(trozo.join(' '));
    if (a && b && a.c === b.c && sabe(a.c)) { if (n <= 3 && !pregunta && palabras[b.a].s - palabras[a.b].e < 2.5) poner(t.a, t.b, a.c); continue; }
    // sigue la frase de quien venía hablando hasta que empieza otra
    let i = t.a; if (a && sabe(a.c) && !cierra(W[a.b])) { while (i <= t.b && !mayus(W[i]) && (i === t.a || !cierra(W[i - 1]))) i++; if (i - t.a <= 5) poner(t.a, i - 1, a.c); else i = t.a; }
    // y la última palabra con mayúscula abre la frase de quien sigue
    if (b && sabe(b.c) && t.b >= i && !mayus(W[b.a])) { let j = t.b; while (j > i && !mayus(W[j]) && !cierra(W[j - 1])) j--; if (mayus(W[j]) && t.b - j < 3 && !W.slice(j, t.b + 1).some(cierra)) poner(j, t.b, b.c); }
  }
  return L.join('');
}

// ---- separación. audio = wav del episodio completo; sin él se usan los videos que haya (la grabación o los tramos de las citas).
const correr = (cmd, args, env, timeout) => new Promise((ok, mal) => execFile(cmd, args, { windowsHide: true, timeout, maxBuffer: 1 << 24, env: { ...process.env, ...env } }, (e, so, se) => (e ? mal(new Error(String(se || e.message).trim().split('\n').pop().slice(0, 300))) : ok(String(so).trim()))));
async function separar(dir, { audio = null, tr = leerJ(path.join(dir, 'transcripcion.json')), log = () => {}, ejecutar = correr } = {}) {
  if (!tr || !(tr.palabras || []).length) throw new Error('el episodio no tiene transcripción');
  if (ejecutar === correr && !disponible()) throw new Error('falta instalar la separación de voces (' + PY() + ')');
  const f = tr.fuente || {}, completo = POD.videosDe(dir).find(x => /^video\./.test(path.basename(x))), tramos = POD.leerTramos(dir);
  const audios = audio ? [{ ruta: audio, desde: 0 }] : completo ? [{ ruta: completo, desde: 0 }] : Object.values(tramos).map(t => ({ ruta: path.join(dir, 'tramos', t.archivo), desde: t.desde })).filter(x => fs.existsSync(x.ruta));
  if (!audios.length) throw new Error('ya no está el audio ni el video de este episodio');
  const citas = audio || completo ? null : ((leerJ(path.join(dir, 'citas.json')) || leerJ(path.join(dir, 'citas.parcial.json')) || {}).citas || []).filter(c => tramos[c.id]);
  const idx = tr.palabras.map((p, i) => i).filter(i => !citas || citas.some(c => tr.palabras[i].s >= tramos[c.id].desde && tr.palabras[i].e <= c.t1 + 3.5));
  const part = participantesDe(dir, f), cuantas = part.invitados.length && part.conductores.length ? part.invitados.length + part.conductores.length : null;
  const dV = path.join(dir, 'voces'), ped = path.join(dir, 'voces.pedido.tmp'), sal = path.join(dir, 'voces.salida.tmp'), t0 = Date.now();
  const ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static');
  try {
    fs.writeFileSync(ped, JSON.stringify({ modelos: MODELOS(), cuantas, audios, palabras: idx.map(i => ({ w: tr.palabras[i].w, s: tr.palabras[i].s, e: tr.palabras[i].e })) }));
    log(await ejecutar(PY(), [path.join(__dirname, '..', 'herramientas', 'voces.py'), ped, sal], { FFMPEG_BIN: ffmpeg, PYTHONIOENCODING: 'utf-8' }, 3 * 3600000));
    const r = JSON.parse(fs.readFileSync(sal, 'utf8')), L = Array(tr.palabras.length).fill('.');
    idx.forEach((i, k) => { L[i] = r.palabras[k].v || '-'; });
    fs.rmSync(dV, { recursive: true, force: true }); fs.mkdirSync(dV, { recursive: true });
    for (const v of r.voces) {
      const ms = []; // hasta 3 muestras cortas para reconocerla de oído
      for (const [k, m] of v.muestras.entries()) { const n = `${v.id}-${k + 1}.mp3`; try { await ejecutar(ffmpeg, ['-y', '-v', 'error', '-ss', String(m.a), '-t', String(+(m.b - m.a).toFixed(2)), '-i', audios[m.audio].ruta, '-vn', '-ac', '1', '-b:a', '96k', path.join(dV, n)], {}, 120000); ms.push(n); } catch { /* sin esa muestra */ } }
      v.muestras = ms; v.nombre = ''; v.origen = '';
    }
    const v = { creado: new Date().toISOString(), parcial: Boolean(citas), participantes: part, voces: reconocer(r.voces, memoriaDe(dir, f.nombre).voces), porPalabra: suavizar(tr.palabras, L.join('')) };
    guardar(dir, v); log(`  voces separadas en ${Math.round((Date.now() - t0) / 1000)} s`); return v;
  } finally { for (const x of [ped, sal]) fs.rmSync(x, { force: true }); }
}

// ---- uso: palabras con su voz (p.v letra, p.n nombre o '') y diálogo de una cita
function ponerVoces(tr, v) {
  if (!tr || !v || !v.porPalabra || v.porPalabra.length !== (tr.palabras || []).length) return false;
  const n = Object.fromEntries(v.voces.map(x => [x.id, x.nombre || '']));
  tr.palabras.forEach((p, i) => { const c = v.porPalabra[i]; if (c !== '.') { p.v = c; p.n = n[c] || ''; p.i = i; } }); return true;
}
// Deja la transcripción lista para usarse: voces (si están separadas) y nombres bien escritos.
function preparar(tr, dir, v = leer(dir)) { const hay = ponerVoces(tr, v); if (tr && tr.palabras) tr.palabras = grafiasEnPalabras(tr.palabras, grafiasDe(dir, (tr.fuente || {}).nombre)); return hay; }
const deCita = (palabras, c) => (palabras || []).filter(w => w.s >= c.t0 - 0.05 && w.e <= c.t1 + 0.05);
// Turnos seguidos de la misma PERSONA: dos voces con el mismo nombre son una sola.
const mismaVoz = (a, b) => a.v === b.v || Boolean(a.n && a.n === b.n);
function turnos(palabras) {
  const o = [];
  for (const p of palabras) { if (!p.v) continue; const u = o[o.length - 1]; if (u && mismaVoz(u, p)) { u.texto += ' ' + p.w; u.hasta = p.j ?? p.i; u.palabras++; } else o.push({ v: p.v, n: p.n, desde: p.i, hasta: p.j ?? p.i, palabras: 1, texto: p.w }); }
  return o;
}
const etiqueta = t => t.n || (t.v === '-' ? '¿?' : 'Voz ' + t.v);
// Quién dice la mayor parte de la cita. Con nombre solo si esa voz lo tiene y dice al menos la mitad.
function principal(ts) {
  const c = new Map(); let total = 0; for (const t of ts) { total += t.palabras; if (t.v !== '-') c.set(etiqueta(t), (c.get(etiqueta(t)) || 0) + t.palabras); }
  const m = [...c].sort((a, b) => b[1] - a[1])[0], t = m && ts.find(x => etiqueta(x) === m[0]); return m && m[1] >= total / 2 ? { nombre: t.n, voz: t.v } : { nombre: '', voz: null };
}
const esDialogo = ts => new Set(ts.filter(t => t.v !== '-').map(etiqueta)).size > 1;
// Agrega a cada cita su diálogo y quién la dice (la voz manda sobre lo que supuso el modelo leyendo el texto).
function decorar(dir, citas, v = leer(dir)) {
  const G = grafiasDe(dir, fuenteDe(dir).nombre); citas = citas.map(c => ({ ...c, texto: corregirGrafias(c.texto, G), tema: corregirGrafias(c.tema, G), motivo: corregirGrafias(c.motivo, G) }));
  if (!v || !v.porPalabra) return citas;
  const tr = leerJ(path.join(dir, 'transcripcion.json')); if (!preparar(tr, dir, v)) return citas;
  return citas.map(c => {
    const ts = turnos(deCita(tr.palabras, c)); if (!ts.length) return c;
    const p = principal(ts);
    return { ...c, dialogo: ts, esDialogo: esDialogo(ts), habla: { rol: p.nombre ? (v.participantes.conductores.includes(p.nombre) ? 'conductor' : 'invitado') : 'no_claro', nombre: p.nombre, seguro: Boolean(p.nombre), voz: p.voz } };
  });
}
const textoDialogo = ts => ts.map(t => `${etiqueta(t)}: ${t.texto}`).join('\n');

module.exports = { separar, disponible, leer, ponerParticipantes, participantesDe, memoriaDe, cambiarMemoria, nombres, nombrar, reconocer, corregirParte, suavizar, grafiasDe, leerGrafias, corregirGrafias, grafiasEnPalabras, preparar, ponerVoces, deCita, turnos, mismaVoz, etiqueta, principal, esDialogo, decorar, textoDialogo, fuenteDe };

// node envivo/voces.js <carpeta del episodio>: separa las voces de un episodio ya analizado (sin Gemini).
if (require.main === module) {
  const dir = path.resolve(process.argv[2] || ''), marca = path.join(dir, 'voces.estado.json');
  separar(dir, { log: console.log }).then(() => fs.rmSync(marca, { force: true })).catch(e => { console.error('ERROR:', e.message); escribirJ(marca, { error: e.message }); process.exitCode = 1; });
}
