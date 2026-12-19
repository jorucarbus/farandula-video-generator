// LA CITA POR LINK: en la pausa del guion pegas el link del video que hace noticia (la historia, el TikTok o el clip donde habla
// la persona). Se baja, se escucha con Whisper (en la PC, gratis) y:
//  - si tiene VOCES: se vuelve una cita como las de los en vivo (carpeta data-motor/en-vivos/link-<hash>/ con video.mp4,
//    transcripcion.json y citas.json). El guion lleva la marca [CITA] donde mejor calza; al armar, la locución se pausa y entra
//    el fragmento con su audio original (scripts/insertar-cita.js, como siempre). Tú mueves la marca y agrandas o achicas el tramo.
//  - si son SOLO IMÁGENES: va como toma sobre la voz (edl/insertos.js), en la frase que mejor calza.
// El tramo que eliges se guarda en guion.json → cita.tramo { t0, t1 } (no toca la cita original del en vivo).
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const MAX_AUTO = 20; // segundos del tramo que se propone solo (tú lo puedes agrandar)
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const VACIAS = new Set('que de la el los las y a en un una por con para no se lo su es al del mi me yo nos le si ya mas pero como muy todo esto eso ese esa este esta porque cuando donde tiene tenia hay fue era son estan esta'.split(' '));
const raices = t => new Set((norm(t).match(/[a-z0-9ñ]+/g) || []).filter(w => w.length > 3 && !VACIAS.has(w)).map(w => w.slice(0, 5)));
const dirDe = url => 'link-' + crypto.createHash('sha1').update(String(url).trim()).digest('hex').slice(0, 10);
const rotulo = url => { const u = String(url); const m = /tiktok\.com\/(@[\w.-]+)/i.exec(u); if (m) return 'TIKTOK · ' + m[1];
  const ig = /instagram\.com\/(?:stories\/)?([\w.]+)/i.exec(u); if (ig && !['p', 'reel', 'reels', 'tv', 'stories'].includes(ig[1].toLowerCase())) return 'INSTAGRAM · @' + ig[1];
  if (/instagram\./i.test(u)) return 'INSTAGRAM'; if (/youtu\.?be/i.test(u)) return 'YOUTUBE'; if (/facebook\.|fb\.watch/i.test(u)) return 'FACEBOOK'; return 'VIDEO'; };

// ¿Habla alguien? Al menos 4 palabras y 1,5 s de voz.
const tieneVoces = pal => pal.length >= 4 && pal.reduce((s, p) => s + Math.max(0, p.e - p.s), 0) >= 1.5;

// Tramo propuesto: si todo lo hablado cabe en MAX_AUTO s, todo; si no, la ventana que más se parece al guion (empieza en una pausa).
function elegirTramo(pal, script, max = MAX_AUTO) {
  if (!pal.length) return null;
  if (pal[pal.length - 1].e - pal[0].s <= max) return { t0: pal[0].s, t1: pal[pal.length - 1].e };
  const G = raices(script); let mejor = null;
  for (let i = 0; i < pal.length; i++) {
    if (i > 0 && pal[i].s - pal[i - 1].e < 0.25 && !/[.?!]$/.test(pal[i - 1].w)) continue; // empieza tras una pausa o fin de frase
    let j = i, puntos = 0; while (j + 1 < pal.length && pal[j + 1].e - pal[i].s <= max) j++;
    for (let k = i; k <= j; k++) for (const r of raices(pal[k].w)) if (G.has(r)) puntos++;
    const v = puntos + (j - i) * 0.02; if (!mejor || v > mejor.v) mejor = { v, t0: pal[i].s, t1: pal[j].e };
  }
  return { t0: mejor.t0, t1: mejor.t1 };
}
const textoDe = (pal, t0, t1) => pal.filter(p => (p.s + p.e) / 2 >= t0 && (p.s + p.e) / 2 <= t1).map(p => p.w).join(' ').replace(/\s+/g, ' ').trim();

// Dónde va la [CITA] en un texto: tras la oración que más se parece a lo que se dice en la cita (si nada se parece, tras la primera).
function lugarEnTexto(texto, citaTexto) {
  const s = String(texto || ''), C = raices(citaTexto), frases = []; let m; const re = /[^.!?:…]+[.!?:…]+["»”]?|[^.!?:…]+$/g;
  while ((m = re.exec(s))) { if (!m[0].trim()) continue; if (/\[(CITA|GANCHO|CONTEXTO|REMATE)\b/i.test(m[0])) continue; const R = raices(m[0]); let n = 0; for (const r of R) if (C.has(r)) n++; frases.push({ fin: m.index + m[0].length, n }); }
  if (!frases.length) return s.length;
  const max = Math.max(...frases.map(f => f.n)); return (max > 0 ? frases.find(f => f.n === max) : frases[0]).fin;
}
const ponerMarca = (texto, car) => (String(texto).slice(0, car).replace(/\s+$/, '') + ' [CITA] ' + String(texto).slice(car).replace(/^\s+/, '')).trim();

// Baja, escucha y deja la carpeta lista. Devuelve { dir, habla, palabras, duracion, tramo, texto, fuente, video }.
const enCurso = new Map();
function preparar(DM, url, { script = '', log = () => {}, bajar = null, escuchar = null, convertir = null, duracionDe = null } = {}) {
  url = String(url).trim(); const id = dirDe(url), dE = path.join(DM, 'en-vivos', id), video = path.join(dE, 'video.mp4'), fT = path.join(dE, 'transcripcion.json');
  if (enCurso.has(dE)) return enCurso.get(dE);
  const p = (async () => {
    fs.mkdirSync(dE, { recursive: true });
    if (!fs.existsSync(video)) {
      log(`Cita por link: bajando ${url}`);
      const tmp = await (bajar || (u => require('../fuentes').descargarVideo(u)))(url);
      try { await (convertir || require('./insertos').aH264)(tmp, video + '.tmp.mp4'); fs.renameSync(video + '.tmp.mp4', video); } finally { try { fs.unlinkSync(tmp); } catch { /* temporal */ } }
    }
    let tr = null; try { tr = JSON.parse(fs.readFileSync(fT, 'utf8')); } catch { /* falta escucharla */ }
    if (!tr) {
      log('Cita por link: escuchando el video (Whisper en la PC)…');
      const w = await (escuchar || (f => require('./tiemposPalabras').ejecutarWhisper(f, { modelo: 'small', vad: true, timeout: 900000 })))(video);
      const duracion = Number(w.duracion) || Number(await (duracionDe || (f => require('../video').obtenerDuracion(f)))(video)) || 0;
      tr = { fuente: { tipo: 'link', momento: true, nombre: rotulo(url), url }, palabras: (w.palabras || []).filter(x => x && x.w && Number.isFinite(x.s) && Number.isFinite(x.e)).map(x => ({ w: String(x.w).trim(), s: +x.s, e: +x.e })), duracion };
      fs.writeFileSync(fT, JSON.stringify(tr, null, 1));
    }
    const habla = tieneVoces(tr.palabras), tramo = habla ? elegirTramo(tr.palabras, script) : null;
    if (habla) fs.writeFileSync(path.join(dE, 'citas.json'), JSON.stringify({ fuente: tr.fuente, citas: [{ id: 'cita-link', t0: tramo.t0, t1: tramo.t1, libreAntes: tramo.t0, libreDespues: tramo.t1, texto: textoDe(tr.palabras, tramo.t0, tramo.t1) }] }, null, 1));
    return { dir: id, habla, palabras: tr.palabras, duracion: tr.duracion, tramo, texto: tramo ? textoDe(tr.palabras, tramo.t0, tramo.t1) : '', fuente: tr.fuente, video };
  })().finally(() => enCurso.delete(dE));
  enCurso.set(dE, p); return p;
}

// Tramo elegido a mano (agrandar o achicar): dentro del video, mínimo 1 s y máximo 90 s.
function limpiarTramo(t0, t1, duracion) {
  let a = Math.max(0, Number(t0) || 0), b = Math.min(Number(duracion) || Infinity, Number(t1) || 0);
  if (!(b - a >= 1)) throw new Error('el tramo de la cita debe durar al menos 1 s');
  if (b - a > 90) b = a + 90;
  return { t0: +a.toFixed(2), t1: +b.toFixed(2) };
}

module.exports = { preparar, elegirTramo, lugarEnTexto, ponerMarca, textoDe, limpiarTramo, tieneVoces, dirDe, rotulo, MAX_AUTO };
