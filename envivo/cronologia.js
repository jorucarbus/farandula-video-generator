// Cronología: qué pasó y cuándo, juntando todo lo que la superapp ya sabe.
// Fuentes: citas de en vivos (hora real = inicio del tramo + segundo de la cita), podcasts (día de publicación),
// videos de TikTok vigilados (hora de subida + chisme), historias de Instagram guardadas (hora del archivo)
// y hechos de las fichas de realitys (día). No llama a ningún modelo: solo lee lo que ya está en disco.
const fs = require('fs');
const path = require('path');

const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch { return []; } };

// Hora en que empezó el tramo grabado. «momento» la trae exacta; un directo grabado en vivo
// lleva al final del título la hora de la PC (Ecuador, UTC-5) en que empezó a grabarse.
function inicioDe(f, zonaPC = '-05:00') {
  if (f.momento && Date.parse(f.momento)) return Date.parse(f.momento);
  const m = String(f.titulo || '').match(/(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})\s*$/);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:00${zonaPC}`) : null;
}
// Día suelto (sin hora): se ubica al mediodía de Ecuador para que caiga en su día.
const dia = s => (/^\d{4}-\d{2}-\d{2}/.test(String(s || '')) ? Date.parse(String(s).slice(0, 10) + 'T12:00:00-05:00') : null);

// Eventos de una carpeta de en vivo o podcast (también se usa al despacharla, para el historial).
function eventosDe(DM, d) {
  const c = leerJ(path.join(DM, 'en-vivos', d, 'citas.json')), out = []; if (!c) return out;
  const f = c.fuente || {}, pod = f.tipo === 'podcast', base = pod ? null : inicioDe(f);
  for (const x of c.citas || []) {
    const t = pod ? dia(f.publicado) : base != null ? base + (Number(x.t0) || 0) * 1000 : null;
    if (t == null) continue;
      out.push({ t, soloDia: pod, fuente: pod ? 'podcast' : 'en vivo', quien: /watch\?v=/.test(f.nombre || '') ? (f.canal || '').trim() || f.nombre : f.nombre || d, texto: x.tema || '', detalle: x.texto || '', puntaje: x.puntaje ?? null, personas: x.personas || [], carpeta: d, cita: x.id, url: f.url || '' });
  }
  return out;
}
const deEnVivos = DM => dirs(path.join(DM, 'en-vivos')).flatMap(d => eventosDe(DM, d));

// Historial: lo que ya se despachó (la grabación se borró; quedan las citas en texto). Una línea JSON por evento.
const HIST = DM => path.join(DM, 'historial', 'eventos.jsonl');
function deHistorial(DM) {
  let txt = ''; try { txt = fs.readFileSync(HIST(DM), 'utf8'); } catch { return []; }
  return txt.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function alHistorial(DM, eventos) {
  if (!eventos.length) return; fs.mkdirSync(path.dirname(HIST(DM)), { recursive: true });
  fs.appendFileSync(HIST(DM), eventos.map(e => JSON.stringify({ ...e, guardado: new Date().toISOString() })).join('\n') + '\n');
}

function deTikTok(DM) {
  const DIR = path.join(DM, 'tiktok'), out = [];
  for (const d of dirs(DIR)) {
    const a = leerJ(path.join(DIR, d, 'analisis.json')); if (!a) continue;
    const i = leerJ(path.join(DIR, d, 'video.info.json')) || {}, t = i.timestamp ? i.timestamp * 1000 : dia(String(i.upload_date || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'));
    if (t == null) continue;
    out.push({ t, soloDia: !i.timestamp, fuente: 'tiktok', quien: '@' + (a.cuenta || d.split('-')[0]), texto: a.chisme || a.titulo || '', detalle: a.resumen || '', puntaje: a.puntaje ?? null, personas: a.personas || [], url: a.url || '' });
  }
  return out;
}

// Archivos de gallery-dl: «AAAAMMDDhhmm_id.ext», en UTC.
const horaArchivo = f => { const m = path.basename(String(f)).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})_/); return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`) : null; };

function deHistorias(DM) {
  const v = leerJ(path.join(DM, 'tiktok', 'vigia.json')) || {}, out = [], vistas = new Set();
  for (const tj of Object.values(v.tarjetas || {})) {
    for (const h of tj.historias || []) {
      const t = (h.archivos || []).map(horaArchivo).filter(Boolean).sort()[0]; if (!t) continue;
      const k = `${h.usuario}|${t}`; if (vistas.has(k)) continue; vistas.add(k);
      out.push({ t, soloDia: false, fuente: 'historia IG', quien: h.usuario ? '@' + h.usuario : h.persona || '', texto: h.que || '', detalle: '', puntaje: null, personas: h.persona ? [h.persona] : [], url: h.usuario ? `https://www.instagram.com/${h.usuario}/` : '' });
    }
  }
  return out;
}

function deFichas(DM) {
  const DIR = path.join(DM, 'realitys'), out = [];
  let fs_ = []; try { fs_ = fs.readdirSync(DIR).filter(x => x.endsWith('.json')); } catch { return out; }
  for (const n of fs_) {
    const f = leerJ(path.join(DIR, n)); if (!f || !Array.isArray(f.hechos)) continue;
    for (const h of f.hechos) { const t = dia(h.fecha); if (t == null) continue; out.push({ t, soloDia: true, fuente: 'ficha', quien: f.nombre || n, texto: h.texto || '', detalle: h.estado === 'confirmado' ? 'confirmado' : 'sin confirmar', puntaje: null, personas: [], url: ((h.fuentes || [])[0] || {}).url || '' }); }
  }
  return out;
}

const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Todo junto, de lo más nuevo a lo más viejo. «buscar» filtra por texto, persona o quién (sin tildes).
function armar(DM, { buscar = '', dias = 0, ahora = Date.now() } = {}) {
  const vivos = deEnVivos(DM), clave = e => e.carpeta && e.cita ? e.carpeta + '|' + e.cita : null, ya = new Set(vivos.map(clave));
  let l = [...vivos, ...deHistorial(DM).filter(e => !ya.has(clave(e))), ...deTikTok(DM), ...deHistorias(DM), ...deFichas(DM)];
  if (dias > 0) l = l.filter(e => e.t >= ahora - dias * 864e5);
  const q = sinTildes(buscar).trim();
  if (q) l = l.filter(e => q.split(/\s+/).every(p => sinTildes([e.texto, e.detalle, e.quien, ...e.personas].join(' ')).includes(p)));
  return l.sort((a, b) => b.t - a.t);
}

module.exports = { armar, eventosDe, deHistorial, alHistorial, inicioDe, horaArchivo, deEnVivos, deTikTok, deHistorias, deFichas };
