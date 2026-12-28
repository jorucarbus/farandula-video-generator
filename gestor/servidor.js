// Superapp: gestor de la biblioteca + Selector de videos + crear video, en una sola ventana (http://127.0.0.1:3100).
// Local y solo local: escucha en 127.0.0.1. El Selector (Python, puerto 8765) sigue siendo un proceso aparte; aquí se incrusta.
// Uso: node gestor/servidor.js     (o INICIAR-SUPERAPP.bat, que además arranca el Selector)
require('dotenv').config({ quiet: true });
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { lanzarOculto } = require('../herramientas/lanzar-oculto');
const G = require('./biblioteca');
const clipsDrive = require('../edl/clipsDrive');
const respaldo = require('../edl/respaldoIndice');
const { TIPOS: TIPOS_TOMA } = require('../edl/biblioteca');
const canales = require('../canales');

const PUERTO = Number(process.env.GESTOR_PUERTO) || 3100, RAIZ = G.RAIZ, MINIS = path.join(G.DM, 'gestor', 'minis');
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const ok = (res, datos) => res.json(datos), mal = (res, e, c = 400) => res.status(c).json({ error: e.message || String(e) });
const carpetaValida = c => /^[\p{L}\p{N}_ .-]+$/u.test(c || '');

// ---------------------------------------------------------------- lectura
app.get('/api/resumen', (req, res) => { try { ok(res, { ...G.resumenCarpetas(), canales: Object.values(canales.cargar()).map(f => ({ clave: canales.normalizar(f.nombre), nombre: f.nombre, hermano: f.hermano || null, monetiza: f.monetiza !== false })) }); } catch (e) { mal(res, e, 500); } });

app.get('/api/clips', (req, res) => {
  try { const { tipo, carpeta } = req.query; ok(res, tipo === 'selector' ? G.clipsDeSelector(carpeta) : G.clipsDeBiblioteca(carpeta)); } catch (e) { mal(res, e); }
});

app.get('/api/papelera', (req, res) => ok(res, G.enPapelera()));

// Miniatura (primer cuadro útil) con caché en disco. La ruta debe estar en las carpetas permitidas.
app.get('/miniatura', (req, res) => {
  const ruta = String(req.query.ruta || '');
  if (!G.rutaPermitida(ruta) || !fs.existsSync(ruta)) return res.status(404).end();
  // ?primero=1 (videos listos): el PRIMER cuadro, que es la portada; sin eso, un cuadro del segundo 1 (clips de la biblioteca).
  // La clave incluye la fecha y el tamaño del archivo: si el video se vuelve a renderizar, la miniatura se rehace sola.
  const primero = req.query.primero === '1', st = fs.statSync(ruta);
  const mini = path.join(MINIS, crypto.createHash('sha1').update(ruta + (primero ? `|p|${st.mtimeMs}|${st.size}` : '')).digest('hex').slice(0, 20) + '.jpg');
  const servir = () => res.sendFile(mini, { maxAge: primero ? 0 : '7d' });
  if (fs.existsSync(mini)) return servir();
  fs.mkdirSync(MINIS, { recursive: true });
  execFile(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-v', 'error', ...(primero ? [] : ['-ss', '1']), '-i', ruta, '-frames:v', '1', '-vf', primero ? 'scale=360:-2' : 'scale=270:-2', '-q:v', primero ? '3' : '5', mini], { timeout: 20000 }, e => {
    if (e) return execFile(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-v', 'error', '-i', ruta, '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '5', mini], { timeout: 20000 }, e2 => (e2 ? res.status(500).end() : servir()));
    servir();
  });
});

// Miniatura guardada en el índice (sirve aunque el video ya no esté en disco).
app.get('/mini', (req, res) => {
  const { carpeta, id } = req.query; if (!/^[\p{L}\p{N}_ .-]+$/u.test(carpeta || '') || !/^[\w-]+$/.test(id || '')) return res.status(400).end();
  const f = path.join(G.BIB, `${carpeta}.minis`, `${id}.jpg`); if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f, { maxAge: '30d' });
});

// Reproducir un clip que está solo en Drive: se transmite desde Drive, con rangos, sin guardarlo en el disco.
app.get('/video-drive', async (req, res) => {
  try {
    const { carpeta, id } = req.query; if (!/^[\p{L}\p{N}_ .-]+$/u.test(carpeta || '') || !/^[\w-]+$/.test(id || '')) return res.status(400).end();
    if (!G.clipsDeBiblioteca(carpeta).some(c => c.id === id && !/^loc_/.test(c.id))) return res.status(404).end();
    const r = await require('../drive').streamArchivo(id, req.headers.range || null);
    res.status(r.status || 200); const cab = h => (r.headers && typeof r.headers.get === 'function' ? r.headers.get(h) : r.headers && r.headers[h]); for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) { const v = cab(h); if (v) res.setHeader(h, v); }
    r.data.on('error', () => res.end()); req.on('close', () => r.data.destroy && r.data.destroy()); r.data.pipe(res);
  } catch (e) { if (!res.headersSent) res.status(502).end(); }
});

// Reproducción del clip (con rangos, para poder avanzar en el video).
app.get('/video', (req, res) => {
  const ruta = String(req.query.ruta || '');
  if (!G.rutaPermitida(ruta) || !fs.existsSync(ruta)) return res.status(404).end();
  res.sendFile(path.resolve(ruta));
});

// ---------------------------------------------------------------- ver un video fuera de casa: a Telegram o a la carpeta temporal de Drive
const compartir = require('./compartirVideo').crearCompartir({ puerto: PUERTO, carpetaDrive: process.env.REMOTO_DRIVE || 'G:\\Mi unidad\\Superapp remoto (temporal)', enviarTelegram: (m, c) => { if (!botTG) throw new Error('el bot de Telegram no está activo'); return botTG.enviar(m, c); }, log: (...a) => anotar(...a) });
app.post('/api/video-a-telegram', async (req, res) => { try { ok(res, await compartir.aTelegram(String((req.body || {}).src || ''), (req.body || {}).titulo)); } catch (e) { mal(res, e); } });
app.post('/api/video-a-drive', async (req, res) => { try { ok(res, await compartir.aDrive(String((req.body || {}).src || ''))); } catch (e) { mal(res, e); } });

// ---------------------------------------------------------------- acciones en grupo
app.post('/api/papelera', (req, res) => { try { ok(res, G.aPapelera(Array.isArray(req.body.rutas) ? req.body.rutas : [], { motivo: req.body.motivo || 'manual' })); } catch (e) { mal(res, e); } });
app.post('/api/restaurar', (req, res) => { try { ok(res, G.restaurar(Array.isArray(req.body.rutas) ? req.body.rutas : [])); } catch (e) { mal(res, e); } });
app.post('/api/limpiar-faltantes', (req, res) => { try { if (!G.carpetasBiblioteca().includes(req.body.carpeta)) throw new Error('carpeta desconocida'); ok(res, G.limpiarFaltantes(req.body.carpeta)); } catch (e) { mal(res, e); } });
// Sube lo que bajó el Selector a Drive: carpeta del artista (existente = actualización; si no existe se crea). Va por la cola porque tarda; el índice se arma solo la próxima vez que se use el artista (o ahora, si se pide).
app.post('/api/subir-selector', async (req, res) => {
  try {
    const { rutas, carpeta, indexar, borrar } = req.body || {};
    if (!Array.isArray(rutas) || !rutas.length) throw new Error('elige al menos un video');
    const buenas = rutas.filter(r => G.rutaPermitida(r, [path.join(G.SELECTOR_DIR, 'Descargas')]) && fs.existsSync(r)); if (!buenas.length) throw new Error('esos videos no están en las descargas del Selector');
    const nombre = require('../edl/subirFamosos').nombreDeCarpeta(carpeta); if (!/^[\w.-]{2,60}$/.test(nombre)) throw new Error('nombre de carpeta inválido (letras, números, guion o guion bajo)');
    let mapa = {}; try { mapa = await carpetasDrive(true); } catch (e) { throw new Error('No pude leer Drive: ' + String(e.message).slice(0, 120)); }
    const existe = require('../edl/subirFamosos').buscarExistente(nombre, mapa); // lanza si es ambigua
    const tmp = path.join(G.DM, 'tmp'); fs.mkdirSync(tmp, { recursive: true }); const lista = path.join(tmp, `subida-${Date.now()}.json`); fs.writeFileSync(lista, JSON.stringify({ rutas: buenas }));
    const pasos = [{ ...node('subir-selector-a-drive.js', nombre, lista, ...(borrar ? ['--borrar'] : [])), titulo: `Subir ${buenas.length} video(s) a Drive: ${existe ? existe.nombre + ' (carpeta existente)' : nombre + ' (carpeta NUEVA)'}` }];
    if (indexar) pasos.push({ ...node('biblioteca-indexar-nuevos.js', existe ? existe.nombre : nombre), opcional: true, titulo: 'Indexar lo nuevo (etiquetas con Gemini, calidad, rostros)' });
    ok(res, { id: encolar(`Selector → Drive: ${buenas.length} video(s) a ${existe ? existe.nombre : nombre}`, pasos).id, carpeta: existe ? existe.nombre : nombre, nueva: !existe, omitidos: rutas.length - buenas.length });
  } catch (e) { mal(res, e); }
});
// Tomas de paso (edl/tomasDePaso.js): videos de la persona en YouTube/TikTok/Instagram → planos limpios con su cara confirmada → su carpeta (se crea si falta)
function pedirTomas(persona, { auto = false } = {}) {
  persona = String(persona || '').replace(/\s+/g, ' ').trim(); if (!/^[\p{L}][\p{L} .'-]{2,58}$/u.test(persona)) throw new Error('nombre inválido');
  const SF = require('../edl/subirFamosos'), CO = require('../edl/clipsDeOtros'), existente = require('../edl/protocoloCarpetas').carpetaDeNombre(persona, G.carpetasBiblioteca(), require('../edl/aliasPersonas').cargar().alias), carpeta = existente || SF.nombreDeCarpeta(persona);
  // por carpeta, no por nombre: «Cintia Cosio» y «Cintia Cossio» son la misma
  if (trabajos.some(t => ['en cola', 'corriendo'].includes(t.estado) && t.tomasDe === carpeta.toLowerCase())) throw new Error('ya estoy buscando tomas de ' + persona);
  const t = encolar(`Tomas de paso: ${persona}${auto ? ' (automático)' : ''}`, [{ ...node('tomas-de-paso.js', '--persona', persona, '--carpeta', carpeta), titulo: 'Buscar, cortar y guardar tomas de paso' }], { tomasDe: carpeta.toLowerCase() });
  return { id: t.id, carpeta, nueva: !existente };
}
// ARTISTAS (pestaña de la superapp): la dueña da el nombre y sus cuentas; quedan en el registro de fuentes y se buscan sus tomas de paso.
const TP = require('../edl/tomasDePaso');
function fichaArtista(k, x) {
  const SF = require('../edl/subirFamosos'), CO = require('../edl/clipsDeOtros'), P = require('../edl/personas'), IGP = leerJ(path.join(G.DM, 'instagram-personas.json')) || {};
  const carpeta = CO.buscarCarpeta(x.nombre, G.carpetasBiblioteca()) || null, clips = carpeta ? G.clipsDeBiblioteca(carpeta) : [], ig = IGP[k] || {};
  const aprobada = P.fotoAprobada(x.nombre, carpeta), cara = aprobada ? 'aprobada' : ig.foto && fs.existsSync(ig.foto) ? 'instagram' : 'sin cara';
  const t = [...trabajos].reverse().find(j => j.tomasDe === String(carpeta || SF.nombreDeCarpeta(x.nombre)).toLowerCase() || j.titulo === `Tomas de paso: ${x.nombre}`);
  const log = t ? String(t.log || '').split('\n').filter(l => /^(Cara|Candidatos|  (youtube|tiktok|instagram|bajado|Instagram|no se)|Tomas guardadas|Drive|Indexado|FALLO|Ninguna)/.test(l)).slice(-14) : [];
  return { nombre: x.nombre, carpeta, clips: clips.length, tomas: clips.filter(c => /^toma-/.test(c.nombre || '')).length, cara, img: aprobada && carpeta ? imgCara(carpeta) : cara === 'instagram' ? '/api/artista-foto?k=' + encodeURIComponent(k) : null,
    cuentas: { youtube: x.youtube ? x.youtube.url : '', tiktok: x.tiktok || '', tiktokListo: Boolean(TP.secDe(x.tiktok, x)), tiktokVideo: Boolean(x.tiktokVideo), instagram: x.instagram || ig.usuario || '', x: x.x || '', facebook: x.facebook || '', facebookVideos: (x.facebookVideos || []).length },
    dondeSale: (x.dondeSale || []).map(c => c.canal), usados: (x.usados || []).length, trabajo: t ? { id: t.id, estado: t.estado, log } : null };
}
app.get('/api/artistas', (req, res) => { try { ok(res, { artistas: Object.entries(TP.leerReg()).map(([k, x]) => fichaArtista(k, x)).sort((a, b) => a.nombre.localeCompare(b.nombre)) }); } catch (e) { mal(res, e); } });
app.get('/api/artista-foto', (req, res) => { try { const ig = (leerJ(path.join(G.DM, 'instagram-personas.json')) || {})[String(req.query.k || '')]; if (!ig || !ig.foto || !G.rutaPermitida(ig.foto, [path.join(G.DM, 'personas')]) || !fs.existsSync(ig.foto)) return res.status(404).end(); res.sendFile(path.resolve(ig.foto)); } catch (e) { mal(res, e); } });
// Acepta links o @usuario. → { youtube:{url}, tiktok, tiktokVideo, instagram, x, facebook } (vacíos fuera)
function cuentasDe(b) {
  const usuario = (v, re) => { v = String(v || '').trim(); if (!v) return ''; const m = re.exec(v); const u = (m ? m[1] : v).replace(/^@/, '').replace(/[/?#].*$/, ''); if (!/^[\w.-]{2,40}$/.test(u)) throw new Error('cuenta inválida: ' + v.slice(0, 60)); return u; };
  const out = {}, yt = String(b.youtube || '').trim();
  if (yt) { const m = /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/((?:@[\w.-]+)|(?:channel\/[\w-]+)|(?:c\/[\w.-]+))/i.exec(yt) || (/^@[\w.-]+$/.test(yt) ? [0, yt] : null); if (!m) throw new Error('el YouTube va como link del canal (https://www.youtube.com/@canal) o @canal'); out.youtube = { url: 'https://www.youtube.com/' + m[1] }; }
  const tt = String(b.tiktok || '').trim(), vid = /tiktok\.com\/@([\w.-]+)\/video\/(\d+)/i.exec(tt);
  if (vid) { out.tiktok = vid[1]; out.tiktokVideo = 'https://www.tiktok.com/@' + vid[1] + '/video/' + vid[2]; } else if (tt) out.tiktok = usuario(tt, /tiktok\.com\/@([\w.-]+)/i);
  const ttv = /tiktok\.com\/@([\w.-]+)\/video\/(\d+)/i.exec(String(b.tiktokVideo || '')); if (ttv) { out.tiktokVideo = 'https://www.tiktok.com/@' + ttv[1] + '/video/' + ttv[2]; out.tiktok = out.tiktok || ttv[1]; }
  if (b.instagram) out.instagram = usuario(b.instagram, /instagram\.com\/([\w.-]+)/i);
  if (b.x) out.x = usuario(b.x, /(?:x|twitter)\.com\/([\w.-]+)/i);
  // Facebook no deja listar los videos de un perfil: además de la página, se aceptan links de videos/reels suyos (se bajan uno por uno)
  const fbs = String(b.facebook || '').split(/[\s,]+/).filter(Boolean), esVideoFb = l => /facebook\.com\/(?:reel\/|watch\/?\?v=|[\w.-]+\/videos\/|share\/[rv]\/)|fb\.watch\//i.test(l);
  const fbVid = fbs.filter(esVideoFb).map(l => (/^https?:/.test(l) ? l : 'https://' + l).split('&')[0]), fbPag = fbs.find(l => !esVideoFb(l));
  if (fbVid.length) out.facebookVideos = fbVid.slice(0, 8);
  if (fbPag) out.facebook = usuario(fbPag, /facebook\.com\/([\w.-]+)/i);
  return out;
}
app.post('/api/artista', (req, res) => {
  try {
    const nombre = String(req.body.nombre || '').replace(/\s+/g, ' ').trim(); if (!/^[\p{L}][\p{L} .'-]{2,58}$/u.test(nombre)) throw new Error('escribe el nombre del artista');
    const c = cuentasDe(req.body || {});
    TP.anotar(nombre, x => { x.nombre = nombre; if (c.youtube) x.youtube = { canal: x.youtube && x.youtube.url === c.youtube.url ? x.youtube.canal : '', url: c.youtube.url };
      if (c.tiktok && c.tiktok !== x.tiktok) { x.tiktok = c.tiktok; delete x.tiktokSec; } if (c.tiktokVideo) x.tiktokVideo = c.tiktokVideo;
      for (const k of ['instagram', 'x', 'facebook']) if (c[k]) x[k] = c[k]; if (c.facebookVideos) x.facebookVideos = [...new Set([...(x.facebookVideos || []), ...c.facebookVideos])].slice(-12); x.aMano = true; });
    if (c.instagram) { // la cuenta que da la dueña manda: se olvida lo que se había buscado (y la foto, si era de otra cuenta)
      const f = path.join(G.DM, 'instagram-personas.json'), r = leerJ(f) || {}, k = TP.norm(nombre), prev = r[k] || {};
      if (prev.usuario !== c.instagram) { r[k] = { usuario: c.instagram, fecha: new Date().toISOString().slice(0, 10), aMano: true }; require('../edl/respaldoIndice').escribirSeguro(f, r); }
    }
    let trabajo = null; if (req.body.buscar !== false) trabajo = pedirTomas(nombre);
    ok(res, { ficha: fichaArtista(TP.norm(nombre), TP.deReg(nombre)), trabajo });
  } catch (e) { mal(res, e); }
});
// Cara que el motor no conoce: ella pega links donde sale la persona y se triangula (scripts/cara-referencias.js), luego sus tomas de paso
// Galería de PLANTILLAS animadas (lienzo/plantillas.js): ella ve la muestra de cada una y la aprueba o la rechaza; solo las aprobadas salen en los videos
app.get('/api/plantillas', (req, res) => {
  try {
    const PL = require('../lienzo/plantillas'), dirM = path.join(RAIZ, 'data-motor', 'plantillas-muestras');
    ok(res, { plantillas: PL.catalogo().map(f => { const m = path.join(dirM, f.id + '.mp4'); return { id: f.id, tipo: f.tipo, nombre: f.nombre, descripcion: f.descripcion, estado: PL.estadoDe(f.id), muestra: fs.existsSync(m) ? Math.round(fs.statSync(m).mtimeMs) : null }; }) });
  } catch (e) { mal(res, e); }
});
app.get('/api/plantillas/muestra/:id', (req, res) => {
  if (!/^[a-z0-9-]+$/.test(req.params.id)) return res.status(400).end();
  const f = path.join(RAIZ, 'data-motor', 'plantillas-muestras', req.params.id + '.mp4'); if (!fs.existsSync(f)) return res.status(404).end(); res.sendFile(f);
});
app.post('/api/plantillas/estado', (req, res) => { try { ok(res, require('../lienzo/plantillas').fijarEstado(String(req.body.id || ''), String(req.body.estado || ''))); } catch (e) { mal(res, e); } });
app.post('/api/plantillas/muestras', (req, res) => { try { const j = encolar('Muestras de plantillas', [{ ...node('muestras-plantillas.js', ...(req.body.todas ? ['--todas'] : [])), titulo: 'Grabar las muestras de las plantillas nuevas o cambiadas' }]); ok(res, { id: j.id }); } catch (e) { mal(res, e); } });
app.post('/api/referencias', (req, res) => {
  try {
    const persona = String(req.body.persona || '').replace(/\s+/g, ' ').trim(); if (!/^[\p{L}][\p{L} .'-]{2,58}$/u.test(persona)) throw new Error('nombre inválido');
    const links = require('../scripts/cara-referencias').limpiarLinks(req.body.links); if (links.length < 2) throw new Error('pega al menos 2 links distintos donde salga ' + persona);
    const t = req.body.id ? trabajos.find(x => String(x.id) === String(req.body.id)) : null, noticia = t && t.nombres ? ['--noticia', dirNoticia(t.nombres[0])] : [];
    const j = encolar(`Cara por referencias: ${persona}`, [{ ...node('cara-referencias.js', '--persona', persona, '--links', links.join('|'), ...noticia), titulo: `Triangular la cara de ${persona} (${links.length} links) y buscar sus tomas` }]);
    ok(res, { id: j.id, links: links.length });
  } catch (e) { mal(res, e); }
});
app.post('/api/tomas-de-paso', (req, res) => { try { ok(res, pedirTomas(req.body.persona)); } catch (e) { mal(res, e); } });
// Automático: personas de los TikToks vigilados de las últimas 24 h sin carpeta o con menos de 5 clips. Cada persona como mucho
// una vez por semana (registro data-motor/fuentes-personas.json) y 2 por día en total.
// PROTOCOLO DE CARPETAS (edl/protocoloCarpetas.js): mínimo 30 tomas buenas por persona, meta 60. Cuando el carril pesado está libre y no hay
// nada en cola, se manda UNA vuelta de tomas de paso de la persona que más falta hace (la más nombrada bajo 30 primero). Cada 10 min.
// También entran las personas de los TikToks vigilados de las últimas 24 h (antes eran las «tomas automáticas»).
function estadoProtocolo() {
  const PC = require('../edl/protocoloCarpetas'), T = require('../edl/tomasDePaso'), CO = require('../edl/clipsDeOtros'), dirTT = path.join(G.DM, 'tiktok'), extras = [];
  try { for (const d of fs.readdirSync(dirTT, { withFileTypes: true }).filter(x => x.isDirectory())) { const a = leerJ(path.join(dirTT, d.name, 'analisis.json')); if (!a || Date.now() - Date.parse(a.creado || 0) > 864e5 || (a.puntaje || 0) < 7) continue; extras.push(...(a.personas || [])); } } catch { /* sin vigía */ }
  const carpetas = G.carpetasBiblioteca();
  return PC.estado({ dirNoticias: path.join(G.DM, 'noticias'), reg: T.leerReg(), carpetaDe: n => PC.carpetaDeNombre(n, carpetas, require('../edl/aliasPersonas').cargar().alias), clipsDe: c => G.clipsDeBiblioteca(c), extras }).map(p => (extras.some(e => T.norm(e) === T.norm(p.nombre)) && !p.menciones ? { ...p, menciones: 1 } : p));
}
function protocoloCarpetas() {
  try {
    // apagado por defecto (pedido de ella 2026-12-27: gastaba Gemini y sacaba pocas tomas); PROTOCOLO_CARPETAS=1 lo vuelve a prender
    if (process.env.PROTOCOLO_CARPETAS !== '1' || trabajos.some(t => t.estado === 'en cola' || (t.estado === 'corriendo' && carrilDe(t) === 'pesado'))) return;
    const PC = require('../edl/protocoloCarpetas'), T = require('../edl/tomasDePaso'), P = require('../edl/personas'), IGP = leerJ(path.join(G.DM, 'instagram-personas.json')) || {};
    const lista = estadoProtocolo();
    for (let i = 0; i < 8; i++) {
      const p = PC.siguiente(lista); if (!p) return; p.espera = true; // no se repite en esta pasada
      T.anotar(p.nombre, y => { y.nombre = y.nombre || p.nombre; y.protocolo = { ...(y.protocolo || {}), ultima: new Date().toISOString() }; }); // aunque falle, espera 6 h
      const ig = IGP[T.norm(p.nombre)] || {}, cara = P.fotoAprobada(p.nombre, p.carpeta) || (ig.foto && fs.existsSync(ig.foto));
      if (!cara) { T.anotar(p.nombre, y => { y.protocolo = { ...(y.protocolo || {}), sinCara: new Date().toISOString().slice(0, 10) }; }); continue; } // sin su cara no se confirma nada
      const r = pedirTomas(p.nombre, { auto: true }); anotar(`Protocolo de carpetas: ${p.nombre} (${p.buenas} buenas de ${PC.MINIMO}/${PC.META}, ${p.menciones} menciones) → #${r.id}`); return;
    }
  } catch (e) { anotar('Protocolo de carpetas: ' + e.message); }
}
setInterval(protocoloCarpetas, 600e3).unref(); setTimeout(protocoloCarpetas, 300e3).unref();
// Resumen diario por Telegram (8 a. m.): quién sigue bajo 30 y a quién le faltan cuentas
let resumenProtocoloDia = null;
setInterval(() => { try { const d = new Date(), hoy = d.toISOString().slice(0, 10); if (d.getHours() !== 8 || resumenProtocoloDia === hoy || !botTG) return; resumenProtocoloDia = hoy; botTG.enviar('sendMessage', { text: require('../edl/protocoloCarpetas').resumen(estadoProtocolo()) }).catch(() => {}); } catch (e) { anotar('Resumen de carpetas: ' + e.message); } }, 300e3).unref();
app.get('/api/protocolo', (req, res) => { try { const PC = require('../edl/protocoloCarpetas'), l = estadoProtocolo(); ok(res, { minimo: PC.MINIMO, meta: PC.META, resumen: PC.resumen(l), personas: l.filter(p => p.menciones || p.aMano).sort((a, b) => b.menciones - a.menciones || a.buenas - b.buenas) }); } catch (e) { mal(res, e); } });
app.post('/api/importar', (req, res) => { try { ok(res, G.importarDeSelector(Array.isArray(req.body.rutas) ? req.body.rutas : [], req.body.carpeta, { mover: Boolean(req.body.mover) })); } catch (e) { mal(res, e); } });

// ---------------------------------------------------------------- trabajos en segundo plano (uno a la vez: comparten GPU/CPU y la rotación de clips)
// Dos carriles: 'ligero' (guion y carpetas: casi todo es Gemini y descargas) corre a la par del 'pesado' (voz, render, tomas, todo lo demás),
// así tus guiones salen para aprobar aunque otro video se esté armando. Cupo por carril en CUPO (antes uno a la vez).
// CARRIL_PESADO (2026-12-27): con la compresión en la RTX caben 2 videos pesados a la vez (antes 1). Contadores, no booleanos.
const CUPO = { pesado: Math.max(1, Number(process.env.CARRIL_PESADO || 2)), ligero: Math.max(1, Number(process.env.CARRIL_LIGERO || 3)) }; // ligero: guiones (casi todo Gemini y descargas) de varios videos a la vez
const trabajos = [], corriendoEn = { pesado: 0, ligero: 0 }, hijos = new Map(); // hijos: id del trabajo → proceso del paso que corre (para «Parar»)
const FASES_LIGERAS = new Set(['Guion', 'Carpetas']);
// una fase sin pasos (Distribución: solo espera tu aprobación) no hace trabajo: va por el carril ligero para no hacer fila detrás de un render
const carrilDe = t => { const f = t.fases && t.fases.length > 1 && t.fases[t.fase]; return f && (FASES_LIGERAS.has(f.titulo) || !(f.pasos || []).length) ? 'ligero' : 'pesado'; };
const CRONO = require('./tiempos').crear(path.join(G.DM, 'gestor', 'tiempos'));
// Los trabajos se guardan en disco (data-motor/gestor/trabajos.json): si el gestor se cierra o se reinicia, un guion que esperaba
// aprobación sigue ahí al volver; lo que estaba corriendo queda "interrumpido" con un botón Reanudar (lo ya hecho se reutiliza).
const F_TRABAJOS = path.join(G.DM, 'gestor', 'trabajos.json');
let sucio = false;
function guardarTrabajos() {
  sucio = false;
  try { fs.mkdirSync(path.dirname(F_TRABAJOS), { recursive: true }); const tmp = F_TRABAJOS + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(trabajos.slice(-200))); fs.renameSync(tmp, F_TRABAJOS); } catch (e) { anotar('No pude guardar los trabajos:', e.message); }
}
const marcar = () => { sucio = true; };
setInterval(() => { if (sucio) guardarTrabajos(); }, 2000).unref();
function cargarTrabajos() {
  let l = null; try { l = JSON.parse(fs.readFileSync(F_TRABAJOS, 'utf8')); } catch { return; }
  if (!Array.isArray(l)) return;
  for (const t of l) {
    if (t.estado === 'corriendo') { t.estado = 'interrumpido'; t.paso = null; t.log = (t.log || '') + '\n⚠ El gestor se cerró mientras corría este paso. Pulsa «Reanudar»: lo ya hecho (lectura, guion, voz) se reutiliza.\n'; }
    trabajos.push(t);
  }
}
// Registro del servidor: si el gestor se cae, aquí queda por qué (antes se cerraba sin dejar rastro y la página solo decía NetworkError).
const F_LOG = path.join(G.DM, 'gestor', 'servidor.log');
function anotar(...partes) {
  const s = `[${new Date().toISOString()}] ${partes.map(x => (x && x.stack) || String(x)).join(' ')}\n`;
  try { fs.mkdirSync(path.dirname(F_LOG), { recursive: true }); fs.appendFileSync(F_LOG, s); } catch { /* sin registro */ }
}
// Un trabajo tiene FASES. Cada fase corre sus pasos y puede terminar en una PAUSA que espera tu aprobación ('guion', 'carpetas'): mientras espera no ocupa la cola,
// así otro video puede avanzar. Un trabajo sin fases (índice, rerender…) es una sola fase, como siempre.
function encolar(titulo, pasos, extra = {}) { const t = { id: trabajos.reduce((m, x) => Math.max(m, x.id), 0) + 1, titulo, estado: 'en cola', log: '', creado: new Date().toISOString(), inicio: null, fin: null, pasos, fases: [{ titulo: 'Trabajo', pasos }], fase: 0, ...extra }; trabajos.push(t); guardarTrabajos(); bombear(); return t; }
function bombear() {
  for (const c of Object.keys(corriendoEn)) while (corriendoEn[c] < CUPO[c]) { const t = trabajos.find(x => x.estado === 'en cola' && carrilDe(x) === c); if (!t) break; correrTrabajo(t, c); }
}
async function correrTrabajo(t, carril) {
  corriendoEn[carril]++; CRONO.espera(t.id, `en cola (carril ${carril})`, t.desdeEstado || t.creado); t.estado = 'corriendo'; t.inicio = t.inicio || new Date().toISOString(); t.pausa = null; guardarTrabajos();
  try {
    const f = t.fases[t.fase]; let fallo = false; t.etapa = f.titulo;
    for (const p of f.pasos) {
      t.paso = p.titulo || p.cmd + ' ' + p.args.join(' '); t.log += `\n▶ ${t.paso}\n`; CRONO.pasoEmpieza(t.id, `${f.titulo} · ${String(p.titulo || p.args.slice(0, 3).join(' ')).slice(0, 90)}`);
      if (t.parar) { t.estado = 'pausado'; t.parar = false; t.log += '\n⏸ Parado por ti.\n'; fallo = true; break; }
      const code = await new Promise(r => { const h = spawn(p.cmd, p.args, { cwd: RAIZ, env: { ...process.env, COSTO_TRABAJO: String(t.id), ...(t.creyente ? { VOZ_FORZADA: 'gratis' } : {}) }, windowsHide: true }); hijos.set(t.id, h); const a = c => { t.log = (t.log + c).slice(-12000); CRONO.salida(t.id, c); marcar(); }; h.stdout.on('data', a); h.stderr.on('data', a); h.on('error', e => { a(String(e)); r(1); }); h.on('close', r); });
      hijos.delete(t.id); CRONO.cierraPaso(t.id);
      if (t.parar) { t.estado = 'pausado'; t.parar = false; t.log += '\n⏸ Parado por ti. «Reanudar» repite este paso; lo ya hecho (guion, voz…) se reutiliza.\n'; fallo = true; break; }
      if (code !== 0 && !p.opcional) { t.estado = 'falló'; t.log += `\n✖ terminó con código ${code}\n`; fallo = true; break; }
      // Un paso opcional que falla no frena el video, pero NO puede pasar callado (el link del evento de Mara Topic falló y nadie se enteró)
      if (code !== 0 && p.opcional && /tomas-de-evento/.test(p.titulo || '')) {
        const err = ((t.log.match(/FALLO (.+)/g) || []).pop() || 'falló').replace(/^FALLO /, '').slice(0, 300), msg = `No pude sacar tomas del evento: ${err}. El video sigue con las carpetas aprobadas.`;
        t.avisos = [...(t.avisos || []), msg].slice(-5); t.log += `\n⚠ ${msg}\n`;
        if (botTG) botTG.enviar('sendMessage', { text: `⚠ #${t.id} · ${msg}` }).catch(() => {});
      }
    }
    t.paso = null;
    if (t.cancelar) { descartar(t); fallo = true; }
    if (!fallo) { t.fase++; if (f.pausa) { t.estado = 'por aprobar'; t.pausa = f.pausa; setImmediate(revisarCreyente); if (f.pausa === 'guion') try { previaDeTrabajo(t); } catch (e) { anotar('Voz previa:', e.message); } } else t.estado = t.fase >= t.fases.length ? 'listo' : 'en cola'; }
  } catch (e) { t.estado = 'falló'; t.paso = null; t.log += String(e); }
  if (t.estado === 'listo' || t.estado === 'falló') { t.fin = new Date().toISOString(); try { const d = path.join(G.DM, 'gestor', 'logs'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `trabajo-${t.id}.log`), t.log); } catch { /* opcional */ } }
  t.desdeEstado = new Date().toISOString(); if (t.estado === 'por aprobar') CRONO.marca(t.id, `pausa: espera tu aprobación (${t.pausa})`); if (['listo', 'falló'].includes(t.estado)) CRONO.resumen(t.id);
  corriendoEn[carril]--; guardarTrabajos(); bombear();
}
// Índice de una carpeta: baja de Drive lo que falte (temporal), mide calidad y rostros, etiqueta (opcional), guarda miniaturas y libera el disco (salvo carpetas recurrentes).
function pasosDeIndice(carpeta, etiquetar, opcionalTraer) {
  const traer = node('biblioteca-traer.js', carpeta); if (opcionalTraer) traer.opcional = true; // carpetas que no son de Drive (importadas del Selector) no se bajan
  return [traer, ...(etiquetar ? [node('biblioteca-etiquetar-local.js', carpeta)] : []), node('calidad-clips.js', carpeta), py('rostros-clips.py', carpeta), { ...node('letras-clips.js', carpeta), opcional: true }, node('biblioteca-minis.js', carpeta), node('biblioteca-purgar.js', carpeta, '--si-no-recurrente'), { ...node('biblioteca-respaldar.js', carpeta), opcional: true }];
}
const node = (script, ...args) => ({ cmd: process.execPath, args: [path.join(RAIZ, 'scripts', script), ...args], titulo: `${script} ${args.join(' ')}` });
const PY = require('../herramientas/python').pyRostros; // el python con mediapipe, no el primero del PATH
const py = (script, ...args) => ({ cmd: PY().cmd, args: [...PY().pre, path.join(RAIZ, 'scripts', script), ...args], titulo: `${script} ${args.join(' ')}`, opcional: true });
const archivoTG = require('./archivoRutas')(app, { DM: G.DM, encolar, node, ok, mal });

app.get('/api/trabajos', (req, res) => ok(res, trabajos.map(({ pasos, fases, ...t }) => ({ ...t, atras: pausaAnterior({ ...t, fases }),  etapas: (fases || []).map(f => ({ titulo: f.titulo, pausa: f.pausa || null, vacia: !f.pasos.length })), log: t.log.slice(-2500) })).reverse()));

// Preparar una carpeta: medir calidad y rostros (gratis, local) y, si se pide, etiquetar con Gemini (cuesta llamadas).
app.post('/api/preparar', (req, res) => {
  try {
    const { carpeta, etiquetar } = req.body || {}; if (!carpetaValida(carpeta) || !G.carpetasBiblioteca().includes(carpeta)) throw new Error('carpeta desconocida');
    ok(res, { id: encolar(`Actualizar índice de ${carpeta}${etiquetar ? ' (con etiquetas de Gemini)' : ''}`, pasosDeIndice(carpeta, etiquetar, true)).id });
  } catch (e) { mal(res, e); }
});

// Crear video desde un link: uno solo o con su gemelo (canal hermano). Usa la tubería automática (Gemini + voz ElevenLabs).
app.post('/api/crear-video', async (req, res) => {
  try {
    const { link, canal, carpeta, gemelo, fuentes: fuentesTexto, instruccion, web, trama, revisarGuion, revisarCarpetas, creyente } = req.body || {};
    // Varias fuentes en una caja (links uno por línea y/o texto pegado). "link" suelto sigue valiendo (compatibilidad).
    const FM = require('../edl/fuentesMultiples'), fuentes = FM.parsearFuentes(fuentesTexto || link || '');
    if (!fuentes.length) throw new Error('pon al menos una fuente: un link que empiece con http:// o https://, o pega el texto de la noticia (mínimo una línea de 20 letras)');
    // carpeta: 'auto' (se detecta desde la noticia leyendo las carpetas de Drive) o cualquier carpeta de Drive / de la biblioteca
    if (carpeta !== 'auto') { const mapa = await carpetasDrive(false).catch(() => ({})); if (!carpetaValida(carpeta) || !(G.carpetasBiblioteca().includes(carpeta) || mapa[carpeta])) throw new Error('esa carpeta no existe en Drive ni en la biblioteca; elige otra o usa la detección automática'); }
    const ficha = canales.obtener(canal); if (!ficha) throw new Error('canal desconocido');
    const nombre = `gestor-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36)}`;
    const tmpP = path.join(G.DM, 'tmp'); fs.mkdirSync(tmpP, { recursive: true }); const fPedido = path.join(tmpP, `pedido-${nombre}.json`);
    const hermano = gemelo ? canales.hermanoDe(canal) : null; if (gemelo && !hermano) throw new Error(`"${ficha.nombre}" no tiene canal hermano en canales.json`);
    fs.writeFileSync(fPedido, JSON.stringify({ fuentes, instruccion: String(instruccion || '').slice(0, 4000), web: Boolean(web), trama: Boolean(trama), canal: ficha.nombre, carpeta, gemelo: Boolean(gemelo), revisarGuion: revisarGuion !== false, revisarCarpetas: revisarCarpetas !== false }));
    const titulo = `${creyente ? '🙏 ' : ''}Video: ${ficha.nombre}${gemelo ? ' + gemelo' : ''} · ${FM.etiquetaDe(fuentes[0])}${fuentes.length > 1 ? ` (+${fuentes.length - 1} fuente(s))` : ''}${web ? ' · con contexto web' : ''}`;
    const v = armarVideo({ nombre, fPedido, canalesDe: [ficha].concat(hermano ? [hermano] : []), carpeta, gemelo, revG: Boolean(creyente) || revisarGuion !== false, revC: Boolean(creyente) || revisarCarpetas !== false }); // creyente: las pausas existen (material incluido) pero se aprueban solas
    const t = encolar(titulo, v.fases[0].pasos, { fases: v.fases, nombres: v.nombres, carpetaElegida: carpeta, canales: v.canales, ...(creyente ? { creyente: true } : {}) });
    ok(res, { id: t.id, creado: t.creado, salidas: v.nombres.map(n => `${n}.mp4`), nombres: v.nombres });
  } catch (e) { mal(res, e); }
});
// Resumen de tema: buscar en el historial del vigía (videos de @soyeddynieblas, @dayanechrissel… ya transcritos) y pasarlos como fuentes.
app.get('/api/vigia-historial', (req, res) => { try { ok(res, require('../edl/historialVigia').buscar(G.DM, { q: req.query.q, dias: req.query.dias }).map(({ texto, ...x }) => x)); } catch (e) { mal(res, e); } });
app.post('/api/vigia-fuentes', (req, res) => { try { const H = require('../edl/historialVigia'), ids = new Set(req.body.ids || []); const items = H.buscar(G.DM, { q: req.body.q, dias: req.body.dias }).filter(x => ids.has(x.id)); if (!items.length) throw new Error('marca al menos un video'); ok(res, { fuentes: H.aFuentes(items), instruccion: H.INSTRUCCION, n: items.length }); } catch (e) { mal(res, e); } });
// Fases de un video: guion (se detiene a que lo apruebes) → carpetas → distribución → voz, render y subida. Cada aprobación se puede desmarcar: sin ellas corre de corrido.
function armarVideo({ nombre, fPedido, canalesDe, carpeta, gemelo, revG, revC }) {
  const nombres = canalesDe.map((c, i) => (i === 0 ? nombre : `${nombre}-${c.clave}`));
  const render = (n, c, ...extra) => node('noticia-a-video.js', ...extra, '--fuentes-json', fPedido, '--canal', c.nombre, '--carpeta', carpeta, '--nombre', n, ...(n === nombre ? [] : ['--desde', nombre]), ...(gemelo ? ['--gemelos'] : []), '--salida', path.join(G.DM, 'renders', `${n}.mp4`));
  // al final de cada video se sube a Drive: "para publicar" / subcarpeta de su canal (paso opcional: si falla, el video queda local y se reintenta con scripts/publicar-en-drive.js)
  const subir = (n, c) => ({ ...node('publicar-en-drive.js', n, '--canal', c.nombre), opcional: true, titulo: `Subir a Drive: para publicar / ${c.nombre}` });
  const pasos = [...nombres.map((n, i) => render(n, canalesDe[i])), ...nombres.map((n, i) => subir(n, canalesDe[i]))], fases = [];
  if (revG || revC) fases.push({ titulo: 'Guion', pasos: nombres.map((n, i) => render(n, canalesDe[i], '--hasta-guion')), pausa: revG ? 'guion' : null });
  // Material: antes de pedirte las carpetas, se buscan tomas de paso en internet de quien no tiene carpeta o tiene pocas (scripts/material.js)
  if (revC) fases.push({ titulo: 'Carpetas', pasos: [{ ...node('material.js', '--noticia', dirNoticia(nombre)), opcional: true, titulo: 'Material: tomas de quien no tiene carpeta (PC → internet)' }], pausa: 'carpetas' }, { titulo: 'Distribución', pasos: [], pausa: 'distribucion' });
  fases.push({ titulo: 'Voz y video', pasos });
  return { nombres, fases, canales: canalesDe.map(c => c.nombre) };
}
// Agenda de en vivos (etapa 4): vigila canales y programados, graba en procesos aparte y avisa al terminar (Telegram si está activo).
let botTG = null; // lo crea iniciarServicio si hay TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID
const pedirPropio = async (ruta, cuerpo) => { const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
// Volver a mandar al bot las tarjetas (audio + botones) de un podcast o en vivo ya analizado: para escucharlas lejos de la PC.
app.post('/api/envivo-reavisar', async (req, res) => {
  try { const carpeta = path.basename(String((req.body || {}).carpeta || '')), dir = path.join(G.DM, 'en-vivos', carpeta);
    if (!carpeta || !fs.existsSync(path.join(dir, 'citas.json'))) throw new Error('no encuentro las citas de ' + carpeta); if (!botTG) throw new Error('bot de Telegram inactivo');
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'citas.json'), 'utf8')), fu = c.fuente || {};
    await avisosEV.avisar({ carpeta, nombre: fu.nombre || carpeta, titulo: fu.titulo || '', pais: fu.pais || 'ecuador', tipo: fu.tipo === 'podcast' || fs.existsSync(path.join(dir, 'tramos.json')) ? 'podcast' : 'envivo', estado: 'listo' }); ok(res, { ok: true }); } catch (e) { mal(res, e); }
});
// El script de un directo avisa aquí las citas fuertes que encuentra mientras graba (envivo/alPaso.js).
app.post('/api/envivo-al-paso', async (req, res) => {
  try { const b = req.body || {}, carpeta = path.basename(String(b.carpeta || '')), ids = (Array.isArray(b.ids) ? b.ids : []).filter(x => /^cita-\d{2}$/.test(x));
    if (!carpeta || !ids.length) throw new Error('faltan carpeta o citas'); if (!botTG) throw new Error('bot de Telegram inactivo');
    await avisosEV.avisarAlPaso(carpeta, ids); ok(res, { ok: true }); } catch (e) { mal(res, e); }
});
const avisosEV = require('./enVivoTelegram').crearAvisos({ DM: G.DM, estado: () => agendaEV.estado(), guardar: () => agendaEV.guardar(), enviar: (m, c) => { if (!botTG) throw new Error('bot de Telegram inactivo'); return botTG.enviar(m, c); }, accion: pedirPropio, log: (...a) => anotar(...a) });
const agendaEV = require('../envivo/agenda').crearAgenda({ DM: G.DM, infoDe: u => require('../envivo/grabar').infoDe(u), log: (...a) => { anotar(...a); console.log(...a); },
  lanzar: (args, logF) => { const fd = fs.openSync(logF, 'a'); const h = lanzarOculto(process.execPath, ['-r', 'dotenv/config', path.join(RAIZ, 'scripts', 'en-vivo-citas.js'), ...args], { cwd: RAIZ, salida: fd, env: { ...process.env, COSTO_TRABAJO: '', COSTO_ETIQUETA: 'envivo:' + path.basename(args[args.indexOf('--carpeta') + 1] || '') } }); fs.closeSync(fd); return h.pid; },
  vivo: pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } },
  detener: pid => require('../envivo/grabar').detenerArbol(pid),
  alTerminar: async g => { if (clipTT && await clipTT.alTerminar(g)) return; if (botTG) await avisosEV.avisar(g); } });
const despiertoEV = require('../envivo/despierto').crearDespierto({ log: (...a) => { anotar(...a); console.log(...a); } });
app.get('/api/costos', (req, res) => { try { ok(res, require('../costos/resumen').resumen({ desde: new Date(Date.now() - Math.min(366, Math.max(1, Number(req.query.dias) || 7)) * 864e5) })); } catch (e) { mal(res, e); } });
// Despacho de en vivos (envivo/despacho.js): no toca lo que se graba ni lo que usa un trabajo sin terminar.
function despacharEV(solo = null) {
  const enUso = new Set(trabajos.filter(t => !['listo', 'descartado'].includes(t.estado)).flatMap(t => (t.nombres || []).map(n => { const g = leerJ(path.join(dirNoticia(n), 'guion.json')) || leerJ(path.join(G.DM, 'tmp', `pedido-${n}.json`)); return g && g.cita && g.cita.envivo; })).filter(Boolean));
  const activas = new Set(agendaEV.estado().grabaciones.filter(g => g.estado === 'grabando' && g.carpeta).map(g => path.basename(g.carpeta)));
  return require('../envivo/despacho').despachar({ DM: G.DM, horas: Number(process.env.EV_GUARDAR_HORAS) || 48, enUso, activas, solo, log: anotar });
}
require('./enVivoRutas')(app, { DM: G.DM, encolar, armarVideo, canales, ok, mal, agenda: agendaEV, despierto: despiertoEV, despachar: despacharEV });
// Videos huérfanos: guion escrito en data-motor/noticias/gestor-* pero sin trabajo que lo espere (el gestor se cerró antes de guardar trabajos.json,
// como pasó el 2026-11-28). Se reconstruyen desde el pedido guardado en data-motor/tmp y quedan esperando la aprobación donde iban.
function recuperarHuerfanos() {
  const dN = path.join(G.DM, 'noticias'), dT = path.join(G.DM, 'tmp'), recuperados = [];
  let dirs = []; try { dirs = fs.readdirSync(dN); } catch { return recuperados; }
  const conocidos = new Set(trabajos.flatMap(t => t.nombres || []));
  for (const nombre of dirs) {
    if (!/^gestor-\d{4}-\d{2}-\d{2}-[a-z0-9]+$/.test(nombre) || conocidos.has(nombre)) continue;
    const dir = path.join(dN, nombre), fPedido = path.join(dT, `pedido-${nombre}.json`), g = leerJ(path.join(dir, 'guion.json')), pedido = leerJ(fPedido);
    if (!g || !pedido || fs.existsSync(path.join(dir, 'descartado.json')) || fs.existsSync(path.join(G.DM, 'renders', `${nombre}.mp4`))) continue;
    if (Date.now() - fs.statSync(path.join(dir, 'guion.json')).mtimeMs > 4 * 864e5) continue; // solo lo reciente
    const ficha = canales.obtener(pedido.canal || g.canal); if (!ficha) continue;
    const gemelos = dirs.filter(d => d.startsWith(nombre + '-')), hermano = gemelos.length ? canales.hermanoDe(ficha.nombre) : null;
    const canalesDe = [ficha].concat(hermano && gemelos.includes(`${nombre}-${hermano.clave}`) ? [hermano] : []);
    if (canalesDe.slice(1).some((c, i) => !leerJ(path.join(dN, `${nombre}-${c.clave}`, 'guion.json')))) continue; // el gemelo no alcanzó a escribir su guion
    const carpeta = pedido.carpeta || 'auto', v = armarVideo({ nombre, fPedido, canalesDe, carpeta, gemelo: canalesDe.length > 1, revG: true, revC: pedido.revisarCarpetas !== false });
    // ¿Dónde iba? Sin carpetas aprobadas → el guion; con carpetas → la distribución.
    const conCarpetas = v.nombres.every(n => fs.existsSync(path.join(dN, n, 'carpetas.json'))), iPausa = v.fases.findIndex(f => f.pausa === (conCarpetas && pedido.revisarCarpetas !== false ? 'distribucion' : 'guion'));
    const titulo = `Video: ${ficha.nombre}${canalesDe.length > 1 ? ' + gemelo' : ''} · ${require('../edl/fuentesMultiples').etiquetaDe((pedido.fuentes || [])[0] || { tipo: 'texto', contenido: g.titulo || '' })} · recuperado`;
    const t = { id: trabajos.reduce((m, x) => Math.max(m, x.id), 0) + 1, titulo, estado: 'por aprobar', pausa: v.fases[iPausa].pausa, fase: iPausa + 1, fases: v.fases, pasos: v.fases[v.fases.length - 1].pasos, nombres: v.nombres, carpetaElegida: carpeta, canales: v.canales,
      log: `⚠ Recuperado: el gestor se cerró mientras este video esperaba tu aprobación. Sigue donde iba (${v.fases[iPausa].pausa}).\n`, creado: new Date(fs.statSync(fPedido).mtimeMs).toISOString(), inicio: null, fin: null };
    trabajos.push(t); recuperados.push(t.id);
  }
  if (recuperados.length) guardarTrabajos();
  return recuperados;
}
// Reanudar un video interrumpido (el gestor se cerró a medio paso) o que falló: vuelve a correr la fase donde quedó; lo ya hecho se reutiliza.
app.post('/api/reanudar', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)); if (!t || !['interrumpido', 'falló', 'pausado'].includes(t.estado)) throw new Error('ese trabajo no está parado, interrumpido ni falló');
    t.estado = 'en cola'; t.fin = null; t.desdeEstado = new Date().toISOString(); t.log += '\n↻ Reanudado\n'; guardarTrabajos(); bombear(); ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});
// «Parar»: corta el paso que corre (y todo lo que lanzó: ffmpeg, python…) y deja el trabajo en 'pausado'; «Reanudar» lo repite reutilizando lo ya hecho.
function pararPaso(t) { t.parar = true; const h = hijos.get(t.id) || null; if (h && h.pid) execFile('taskkill', ['/PID', String(h.pid), '/T', '/F'], { windowsHide: true }, () => {}); }
app.post('/api/parar', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)); if (!t) throw new Error('no encuentro ese trabajo');
    if (t.estado === 'en cola') { t.estado = 'pausado'; t.log += '\n⏸ Parado por ti antes de empezar este paso.\n'; guardarTrabajos(); return ok(res, { id: t.id, estado: t.estado }); }
    if (t.estado !== 'corriendo') throw new Error('ese trabajo no está corriendo ni en cola');
    pararPaso(t);
    ok(res, { id: t.id, estado: 'parando' });
  } catch (e) { mal(res, e); }
});
// «← Paso anterior»: vuelve a la aprobación anterior (de distribución a carpetas, de carpetas a guion, del video al último paso aprobado).
// No se borra nada: si al volver a aprobar cambias el guion, la voz se rehace sola; carpetas y distribución se vuelven a proponer.
function pausaAnterior(t) {
  if (!t.fases || !['por aprobar', 'pausado', 'falló', 'interrumpido', 'en cola'].includes(t.estado)) return null;
  const pos = t.estado === 'por aprobar' ? t.fase - 1 : t.fase;
  for (let q = Math.min(pos, t.fases.length) - 1; q >= 0; q--) if (t.fases[q].pausa) return { fase: q, pausa: t.fases[q].pausa };
  return null;
}
app.post('/api/atras', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)); if (!t) throw new Error('no encuentro ese trabajo');
    if (t.estado === 'corriendo') throw new Error('primero páralo con «Parar»');
    const a = pausaAnterior(t); if (!a) throw new Error('no hay un paso anterior que se pueda revisar');
    t.fase = a.fase + 1; t.estado = 'por aprobar'; t.pausa = a.pausa; t.fin = null; t.propuestaDistribucion = null;
    t.log += `
← Volviste a revisar: ${{ guion: 'el guion', carpetas: 'las carpetas', distribucion: 'la distribución', compilado: 'el guion del compilado' }[a.pausa] || a.pausa}
`;
    guardarTrabajos(); if (a.pausa === 'guion') try { previaDeTrabajo(t, 'volviste al guion'); } catch { /* opcional */ } ok(res, { id: t.id, pausa: a.pausa });
  } catch (e) { mal(res, e); }
});
app.get('/api/salud', (req, res) => ok(res, { ok: true, corriendo: corriendoEn.pesado + corriendoEn.ligero > 0, carriles: corriendoEn, trabajos: trabajos.length, pid: process.pid }));

// ---------------------------------------------------------------- aprobar el guion y las carpetas antes de gastar voz y render
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const dirNoticia = n => path.join(G.DM, 'noticias', n);
const contar = t => (String(t).match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g) || []).length;
function pendiente(id, pausa) { const t = trabajos.find(x => x.id === Number(id)); if (!t || !t.fases || t.estado !== 'por aprobar' || (pausa && t.pausa !== pausa)) throw new Error(pausa ? `ese trabajo no está esperando la aprobación de ${{ guion: 'su guion', carpetas: 'sus carpetas', distribucion: 'su distribución por guion', compilado: 'el guion del compilado' }[pausa] || pausa}` : 'ese trabajo no está esperando aprobación'); return t; }
const seguir = t => { if (t.pausa) CRONO.espera(t.id, `por tu aprobación (${t.pausa})`, t.desdeEstado); t.desdeEstado = new Date().toISOString(); t.estado = 'en cola'; t.pausa = null; guardarTrabajos(); bombear(); };
const DG = require('../edl/dirigirGuion');
// Voz de cada video: la elige la dueña al aprobar (gratis = voz local, eleven = ElevenLabs). Sin elegir, la regla de siempre (vozLocal.toca).
const vozDe = g => g.voz || (require('../vozLocal').toca(g, g.canal) ? 'gratis' : 'eleven');
app.get('/api/voz', (req, res) => { try { const t = trabajos.find(x => x.id === Number(req.query.id)); if (!t || !t.nombres) throw new Error('trabajo desconocido'); ok(res, t.nombres.map(n => { const g = leerJ(path.join(dirNoticia(n), 'guion.json')); return g ? { nombre: n, canal: g.canal, voz: vozDe(g), hecha: fs.existsSync(path.join(dirNoticia(n), 'palabras.json')) } : null; }).filter(Boolean)); } catch (e) { mal(res, e); } });
app.post('/api/voz', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)), voz = req.body.voz; if (!t || !t.nombres) throw new Error('trabajo desconocido'); if (!['gratis', 'eleven'].includes(voz)) throw new Error('voz inválida');
    const ns = req.body.nombre ? t.nombres.filter(n => n === req.body.nombre) : t.nombres;
    for (const n of ns) { if (fs.existsSync(path.join(dirNoticia(n), 'palabras.json'))) throw new Error('la voz de ese video ya está hecha'); const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f); if (!g) throw new Error('no encuentro el guion de ' + n); g.voz = voz; fs.writeFileSync(f, JSON.stringify(g, null, 2)); }
    ok(res, { voz, nombres: ns });
  } catch (e) { mal(res, e); }
});
// VOZ PREVIA: la voz gratis lee el guion apenas queda esperando tu aprobación, para escucharlo antes de decidir (gratis o ElevenLabs).
// Corre en su propia cola (una a la vez) y no frena los videos. Lista: se manda también a Telegram para oírla lejos de la PC.
const VP = require('../edl/vozPrevia');
const colaPrevia = require('./vozPreviaCola').crearCola({ RAIZ, dirNoticia, log: (...a) => anotar(...a), alTerminar: (n, ok) => avisarPrevia(n, ok) });
const esperaGuion = n => trabajos.find(x => x.estado === 'por aprobar' && x.pausa === 'guion' && (x.nombres || []).includes(n));
function previaDeTrabajo(t, motivo = '') { if (process.env.SIN_VOZ_PREVIA === '1' || process.env.NODE_TEST_CONTEXT) return; if (t && t.estado === 'por aprobar' && t.pausa === 'guion' && Array.isArray(t.nombres)) for (const n of t.nombres) colaPrevia.encolar(n, { motivo }); }
async function avisarPrevia(n, ok) {
  const t = esperaGuion(n); if (!ok || !t || !botTG) return; const e = VP.estado(dirNoticia(n)), g = leerJ(path.join(dirNoticia(n), 'guion.json')) || {};
  if (e.actual === false) return;
  try { await botTG.enviar('sendAudio', { caption: `🎧 #${t.id} · voz gratis del guion · ${g.canal || ''}\n${(g.titulo || '').slice(0, 200)}`.slice(0, 1000), title: (g.titulo || n).slice(0, 60), performer: g.canal || 'Voz gratis', _archivo: { campo: 'audio', ruta: VP.rutas(dirNoticia(n)).audio } }); anotar(`Voz previa ${n}: enviada a Telegram para escucharla`); } catch (err) { anotar('Voz previa a Telegram:', err.message); }
}
app.get('/api/voz-previa', (req, res) => {
  try { const n = path.basename(String(req.query.nombre || '')), g = leerJ(path.join(dirNoticia(n), 'guion.json')); if (!g) throw new Error('no encuentro ese guion');
    const e = VP.estado(dirNoticia(n), String(g.script || '').trim()), pend = colaPrevia.pendiente(n);
    ok(res, { nombre: n, ...e, estado: pend && e.estado !== 'haciendo' ? 'en cola' : e.estado, audio: e.estado === 'lista' ? `/api/voz-previa-audio?nombre=${encodeURIComponent(n)}&v=${encodeURIComponent(e.version || '')}` : null });
  } catch (e) { mal(res, e); }
});
// «Escuchar con mis cambios»: la voz gratis lee el texto que tienes en pantalla (sin guardarlo todavía).
app.post('/api/voz-previa', (req, res) => {
  try { const t = pendiente(req.body.id), n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese guion no es de este trabajo');
    const g = leerJ(path.join(dirNoticia(n), 'guion.json')); if (!g) throw new Error('no encuentro ese guion');
    const texto = typeof req.body.guion === 'string' ? require('../envivo/noticiaCita').leerGuionMarcado(req.body.guion, g.cita).script : null;
    if (texto !== null && (texto.length < 80 || texto.length > 3500)) throw new Error('el guion debe tener entre 80 y 3500 letras');
    ok(res, colaPrevia.encolar(n, { script: texto && texto !== String(g.script || '').trim() ? texto : null, motivo: texto ? 'con tus cambios' : 'pedida' }));
  } catch (e) { mal(res, e); }
});
app.get('/api/voz-previa-audio', (req, res) => { const n = path.basename(String(req.query.nombre || '')), f = VP.rutas(dirNoticia(n)).audio; if (!/^[\w-]+$/.test(n) || !fs.existsSync(f)) return res.status(404).end(); res.sendFile(f, { headers: { 'cache-control': 'no-store' } }); });
// CAMBIAR DE CANAL antes de hacer el video (en cualquier aprobación): se conservan el guion, tu edición y la voz previa;
// cambian el logo y colores, la carpeta de Drive y la regla de voz del canal (si no elegiste una a mano).
app.post('/api/cambiar-canal', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)); if (!t || !t.fases || t.estado !== 'por aprobar' || t.corregir || t.compilado) throw new Error('solo se cambia el canal de un video nuevo que espera tu aprobación');
    const n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese video no es de este trabajo');
    const ficha = canales.obtener(req.body.canal); if (!ficha) throw new Error('canal desconocido');
    const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f); if (!g) throw new Error('no encuentro el guion');
    if (fs.existsSync(path.join(dirNoticia(n), 'palabras.json'))) throw new Error('la voz de ese video ya está hecha');
    const antes = g.canal; if (antes === ficha.nombre) return ok(res, { canal: antes, voz: vozDe(g) });
    g.canal = ficha.nombre; g.canalAntes = antes; fs.writeFileSync(f, JSON.stringify(g, null, 2));
    for (const fase of t.fases) for (const p of fase.pasos || []) { if (!Array.isArray(p.args)) continue; const iN = p.args.indexOf('--nombre'), deN = (iN >= 0 && p.args[iN + 1] === n) || p.args[1] === n, iC = p.args.indexOf('--canal');
      if (deN && iC >= 0 && p.args[iC + 1] === antes) { p.args[iC + 1] = ficha.nombre; if (p.titulo) p.titulo = p.titulo.split(antes).join(ficha.nombre); } }
    const i = t.nombres.indexOf(n); if (Array.isArray(t.canales)) t.canales[i] = ficha.nombre; t.titulo = String(t.titulo || '').split(antes).join(ficha.nombre);
    const otro = (t.canales || []).filter((c, k) => k !== i).includes(ficha.nombre), menciona = new RegExp(String(antes).split(' ')[0], 'i').test(g.script || '');
    const avisos = [otro ? `el otro video de este trabajo ya es de ${ficha.nombre}` : '', menciona ? `el guion nombra a "${antes}": cámbialo en el texto` : ''].filter(Boolean);
    t.log += `\n⇄ ${n}: pasa de ${antes} a ${ficha.nombre} (se conservan el guion y la voz previa)${avisos.length ? ' · ⚠ ' + avisos.join(' · ') : ''}\n`; guardarTrabajos();
    ok(res, { canal: ficha.nombre, voz: vozDe(g), avisos });
  } catch (e) { mal(res, e); }
});
// TUS LINKS: videos que pegaste y soltaste sobre una palabra del guion (edl/insertos.js). Se guardan al momento; se bajan al hacer el video.
app.post('/api/insertos', (req, res) => {
  try { const t = pendiente(req.body.id), n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese guion no es de este trabajo');
    const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f); if (!g) throw new Error('no encuentro el guion');
    const texto = typeof req.body.guion === 'string' ? require('../envivo/noticiaCita').leerGuionMarcado(req.body.guion, g.cita).script : g.script;
    g.insertos = require('../edl/insertos').limpiar(req.body.insertos, texto); fs.writeFileSync(f, JSON.stringify(g, null, 2)); ok(res, { insertos: g.insertos });
  } catch (e) { mal(res, e); }
});
// El video de un link se baja ya al pegarlo, para elegir en pantalla qué parte va (se guarda en noticias/<video>/insertos/; el armado lo reusa).
app.post('/api/inserto-bajar', async (req, res) => {
  try { const t = pendiente(req.body.id), n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese guion no es de este trabajo');
    const url = String(req.body.url || '').trim(); if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('ese link no sirve');
    const b = await require('../edl/insertos').bajarUno(dirNoticia(n), url, { log: m => anotar(m.trim()) });
    ok(res, { video: `/api/inserto-video?nombre=${encodeURIComponent(n)}&f=${b.archivo}`, duracion: Number(b.duracion) || 0 });
  } catch (e) { mal(res, e); }
});
// LA CITA POR LINK (edl/citaLink.js): pegas el link del video que hace noticia; con voces entra como cita (la locución se pausa),
// solo imágenes va como toma sobre la voz. Bajar y escuchar tarda ≈1 min: la pantalla espera la respuesta.
// cual: 1 = la cita ([CITA]); 2, 3 = las otras pegadas por link ([CITA 2], [CITA 3], en g.citasExtra). Devuelve el guion visto desde esa cita.
const cualDe = v => Math.max(1, Math.min(3, Number(v) || 1)), vistaCita = (g, cual) => (cual > 1 ? (g && (g.citasExtra || [])[cual - 2] ? { ...g, cita: g.citasExtra[cual - 2] } : null) : g);
const PARTES = ['gancho', 'contexto', 'remate'], parteDe = (g, p) => g.cita && g.cita.partes && PARTES.includes(p) && g.cita.partes[p] ? p : null;
// parte: en una cita en partes, el tramo de esa parte (el que elegiste o el original)
const textoCita = (g, dE, parte) => { try { const t = JSON.parse(fs.readFileSync(path.join(dE, 'transcripcion.json'), 'utf8')); if (parte) { const tm = (g.cita.partesTramo || {})[parte] || g.cita.partes[parte]; return { tr: t, t0: tm.t0, t1: tm.t1 }; } const c = (JSON.parse(fs.readFileSync(path.join(dE, 'citas.json'), 'utf8')).citas || []).find(x => x.id === g.cita.id) || {}, tm = g.cita.tramo || c; return { tr: t, t0: tm.t0, t1: tm.t1 }; } catch { return null; } };
// Historias de Instagram que el vigía ya guardó (data-motor/tiktok/<video>/historias/<usuario>/), de las personas del guion, de los últimos 10 días.
// f: ruta relativa a data-motor, validada. Se ofrecen en la pausa del guion para usarlas como cita (con voces) o como toma.
function historiaDe(f) {
  const rel = String(f || ''); if (!/^tiktok\/[\w.-]+\/historias\/[\w.]+\/\d{12}_\d+\.(mp4|mov|webm)$/.test(rel)) throw new Error('esa historia no sirve');
  const ruta = path.join(G.DM, rel); if (!fs.existsSync(ruta)) throw new Error('esa historia ya no está guardada');
  const [, , , usuario, archivo] = rel.split('/'); return { ruta, usuario, url: `https://www.instagram.com/stories/${usuario}/${archivo.replace(/^\d{12}_|\.\w+$/g, '')}/` };
}
function historiasGuardadas(g) {
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), ig = leerJ(path.join(G.DM, 'instagram-personas.json')) || {}, texto = norm([g.titulo, g.script, ...(g.personas || []).map(p => p.nombre)].join(' '));
  const usuarios = new Map(Object.entries(ig).filter(([k, v]) => v && v.usuario && texto.includes(norm(k))).map(([k, v]) => [v.usuario.toLowerCase(), k]));
  const base = path.join(G.DM, 'tiktok'), out = [], limite = Date.now() - 10 * 864e5;
  for (const d of (fs.existsSync(base) ? fs.readdirSync(base) : [])) { const h = path.join(base, d, 'historias'); if (!fs.existsSync(h)) continue;
    for (const u of fs.readdirSync(h)) { if (!usuarios.has(u.toLowerCase())) continue;
      for (const a of fs.readdirSync(path.join(h, u))) { if (!/^\d{12}_\d+\.(mp4|mov|webm)$/i.test(a)) continue; const st = fs.statSync(path.join(h, u, a)); if (st.mtimeMs < limite) continue;
        const m = a.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/); out.push({ f: ['tiktok', d, 'historias', u, a].join('/'), usuario: u, persona: usuarios.get(u.toLowerCase()), hora: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z` }); } } }
  return [...new Map(out.map(x => [x.usuario + path.basename(x.f), x])).values()].sort((a, b) => b.hora.localeCompare(a.hora)).slice(0, 16);
}
app.get('/api/historias-guardadas', (req, res) => { try { const n = path.basename(String(req.query.nombre || '')), g = leerJ(path.join(dirNoticia(n), 'guion.json')); if (!g) return ok(res, { historias: [] }); const lec = leerJ(path.join(dirNoticia(n), 'lectura.json')) || {}; ok(res, { historias: historiasGuardadas(g).map(x => ({ ...x, video: '/api/historia-video?f=' + encodeURIComponent(x.f) })), menciona: /historia/i.test(JSON.stringify(lec.cronica || '') + ' ' + g.script) }); } catch (e) { mal(res, e); } });
app.get('/api/historia-video', (req, res) => { try { res.sendFile(path.resolve(historiaDe(req.query.f).ruta)); } catch { res.status(404).end(); } });
app.post('/api/cita-link', async (req, res) => {
  try { const t = pendiente(req.body.id, 'guion'), n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese guion no es de este trabajo');
    const hist = req.body.archivo ? historiaDe(req.body.archivo) : null; // una historia ya guardada por el vigía: no se baja nada
    const url = hist ? hist.url : String(req.body.url || '').trim(); if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('ese link no sirve');
    const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f); if (!g) throw new Error('no encuentro el guion');
    if (g.cita && !/^link-/.test(String(g.cita.envivo || ''))) throw new Error('este video ya tiene la cita de un en vivo o podcast');
    const CL = require('../edl/citaLink'), NC = require('../envivo/noticiaCita'), texto = typeof req.body.guion === 'string' ? req.body.guion : (g.borrador || NC.guionMarcado(g));
    const r = await CL.preparar(G.DM, url, { script: g.script, log: m => anotar(m), ...(hist ? { bajar: async () => { const tmp = path.join(G.DM, 'tmp', 'historia-' + Date.now() + path.extname(hist.ruta)); fs.copyFileSync(hist.ruta, tmp); return tmp; } } : {}) });
    if (!r.habla) { // solo imágenes: va como toma sobre la voz, en la frase que más se parece (luego la mueves)
      const IN = require('../edl/insertos'), limpio = NC.leerGuionMarcado(texto, g.cita).script, car = CL.lugarEnTexto(limpio, (g.titulo || '') + ' ' + g.script.slice(0, 200)), palabra = IN.palabras(limpio.slice(0, car)).length;
      g.insertos = IN.limpiar([...(g.insertos || []), { url, palabra: Math.max(0, palabra - 1), dura: 3, pos: 'tarjeta' }], limpio); fs.writeFileSync(f, JSON.stringify(g, null, 2));
      return ok(res, { habla: false, insertos: g.insertos, aviso: 'Ese video no tiene voces: va como toma en la tarjeta, sobre la locución (máx. 3 s). Muévelo o cámbiale la parte.' });
    }
    const nueva = { envivo: r.dir, id: 'cita-link', persona: r.fuente.nombre, texto: r.texto, duracion: +(r.tramo.t1 - r.tramo.t0).toFixed(2), tramo: r.tramo, link: url };
    const yaEs = [g.cita, ...(g.citasExtra || [])].findIndex(x => x && x.link === url);
    if (g.cita && yaEs < 0) { // otra cita más: se suma con [CITA 2] / [CITA 3] en la oración que más se parece (sin tocar las que ya están)
      const k = (g.citasExtra || []).length + 2; if (k > 3) throw new Error('ya hay 3 citas en este video: quita una para poner otra');
      const lugar = CL.lugarEnTexto(texto, r.texto), marcado = (String(texto).slice(0, lugar).replace(/\s+$/, '') + ` [CITA ${k}] ` + String(texto).slice(lugar).replace(/^\s+/, '')).trim();
      g.citasExtra = [...(g.citasExtra || []), nueva]; g.citasExtra = NC.leerGuionMarcado(marcado, g.cita, g.citasExtra).extras;
      if (g.borrador) g.borrador = marcado; fs.writeFileSync(f, JSON.stringify(g, null, 2));
      return ok(res, { habla: true, marcado, visto: g.borrador || NC.guionMarcado(g), cita: nueva, cual: k });
    }
    const sinCita = String(texto).replace(/\s*\[CITA\]\s*/gi, ' ').replace(/[ \t]+/g, ' ').trim(), marcado = CL.ponerMarca(sinCita, CL.lugarEnTexto(sinCita, r.texto));
    if (yaEs > 0) { g.citasExtra[yaEs - 1] = { ...nueva, caracter: g.citasExtra[yaEs - 1].caracter }; fs.writeFileSync(f, JSON.stringify(g, null, 2)); return ok(res, { habla: true, marcado: texto, visto: g.borrador || NC.guionMarcado(g), cita: nueva, cual: yaEs + 1 }); }
    g.cita = { envivo: r.dir, id: 'cita-link', persona: r.fuente.nombre, texto: r.texto, duracion: +(r.tramo.t1 - r.tramo.t0).toFixed(2), tramo: r.tramo, link: url, caracter: CL.lugarEnTexto(g.script, r.texto) };
    if (g.borrador) g.borrador = marcado; fs.writeFileSync(f, JSON.stringify(g, null, 2));
    ok(res, { habla: true, marcado, visto: g.borrador || NC.guionMarcado(g), cita: g.cita });
  } catch (e) { mal(res, e); }
});
app.get('/api/cita-info', (req, res) => {
  try { const n = path.basename(String(req.query.nombre || '')), cual = cualDe(req.query.cual), g = vistaCita(leerJ(path.join(dirNoticia(n), 'guion.json')), cual); if (!g || !g.cita) return ok(res, { cita: null });
    const partes = g.cita.partes ? PARTES.filter(p => g.cita.partes[p]) : null, parte = partes ? (parteDe(g, String(req.query.parte || '')) || partes[0]) : null;
    const dE = path.join(G.DM, 'en-vivos', path.basename(String(g.cita.envivo || ''))), x = textoCita(g, dE, parte); if (!x) return ok(res, { cita: { persona: g.cita.persona, partes: Boolean(g.cita.partes) } });
    const pal = (x.tr.palabras || []).filter(p => p.s >= x.t0 - 90 && p.e <= x.t1 + 90), v = require('../envivo/podcast').videoDeCita(dE, g.cita.id), mp4 = v && /\.mp4$/i.test(v.ruta) && v.base === 0;
    ok(res, { cita: { persona: g.cita.persona, link: g.cita.link || null, partes: Boolean(g.cita.partes), lista: partes, parte, t0: x.t0, t1: x.t1, duracion: x.tr.duracion || null, palabras: pal, video: mp4 ? `/api/cita-video?nombre=${encodeURIComponent(n)}&cual=${cual}` : null, deLink: /^link-/.test(g.cita.envivo), cual } });
  } catch (e) { mal(res, e); }
});
app.get('/api/cita-video', (req, res) => {
  const n = path.basename(String(req.query.nombre || '')), g = vistaCita(leerJ(path.join(dirNoticia(n), 'guion.json')), cualDe(req.query.cual)); if (!g || !g.cita) return res.status(404).end();
  const v = require('../envivo/podcast').videoDeCita(path.join(G.DM, 'en-vivos', path.basename(String(g.cita.envivo || ''))), g.cita.id); if (!v || !/\.mp4$/i.test(v.ruta)) return res.status(404).end();
  res.sendFile(path.resolve(v.ruta));
});
// Agrandar o achicar la cita: el tramo se guarda en el guion (cita.tramo); la cita original del en vivo no se toca.
app.post('/api/cita-tramo', (req, res) => {
  try { const t = pendiente(req.body.id, 'guion'), n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese guion no es de este trabajo');
    const f = path.join(dirNoticia(n), 'guion.json'), cual = cualDe(req.body.cual), gR = leerJ(f), g = vistaCita(gR, cual); if (!g || !g.cita) throw new Error('este guion no tiene esa cita');
    if (cual > 1) { const x = textoCita(g, path.join(G.DM, 'en-vivos', path.basename(String(g.cita.envivo || '')))), tm = require('../edl/citaLink').limpiarTramo(req.body.t0, req.body.t1, x && x.tr.duracion), ex = gR.citasExtra[cual - 2];
      Object.assign(ex, { tramo: tm, duracion: +(tm.t1 - tm.t0).toFixed(2), texto: x ? require('../edl/citaLink').textoDe(x.tr.palabras || [], tm.t0, tm.t1) : ex.texto }); fs.writeFileSync(f, JSON.stringify(gR, null, 2)); return ok(res, { tramo: tm, texto: ex.texto }); }
    const parte = parteDe(g, String(req.body.parte || '')); if (g.cita.partes && !parte) throw new Error('falta decir qué parte de la cita (gancho, contexto o remate)');
    const x = textoCita(g, path.join(G.DM, 'en-vivos', path.basename(String(g.cita.envivo || ''))), parte), tm = require('../edl/citaLink').limpiarTramo(req.body.t0, req.body.t1, x && x.tr.duracion);
    if (parte) { g.cita.partesTramo = { ...(g.cita.partesTramo || {}), [parte]: tm }; fs.writeFileSync(f, JSON.stringify(g, null, 2)); return ok(res, { tramo: tm, texto: x ? require('../edl/citaLink').textoDe(x.tr.palabras || [], tm.t0, tm.t1) : '' }); }
    g.cita = { ...g.cita, tramo: tm, duracion: +(tm.t1 - tm.t0).toFixed(2), texto: x ? require('../edl/citaLink').textoDe(x.tr.palabras || [], tm.t0, tm.t1) : g.cita.texto }; fs.writeFileSync(f, JSON.stringify(g, null, 2)); ok(res, { tramo: tm, texto: g.cita.texto });
  } catch (e) { mal(res, e); }
});
// Quita la marca de la cita n del texto y renumera las de después.
const renumerarCitas = (t, n) => String(t).replace(/\s*\[CITA(?:\s*(\d))?\]\s*/gi, (m, d) => { const k = Number(d || 1); return k === n ? ' ' : k > n ? ` ${k - 1 === 1 ? '[CITA]' : `[CITA ${k - 1}]`} ` : m; }).replace(/[ \t]+/g, ' ').trim();
app.post('/api/cita-quitar', (req, res) => {
  try { const t = pendiente(req.body.id, 'guion'), n = path.basename(String(req.body.nombre || '')); if (!(t.nombres || []).includes(n)) throw new Error('ese guion no es de este trabajo');
    const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f), cual = cualDe(req.body.cual), v = vistaCita(g, cual); if (!v || !v.cita || !/^link-/.test(String(v.cita.envivo || ''))) throw new Error('solo se quita aquí una cita que pegaste por link');
    // se quita esa y las de después suben un número ([CITA 2] pasa a ser [CITA], [CITA 3] a [CITA 2])
    const todas = [g.cita, ...(g.citasExtra || [])]; todas.splice(cual - 1, 1); if (todas.length) { g.cita = todas[0]; g.citasExtra = todas.slice(1); } else { delete g.cita; delete g.citasExtra; } if (g.citasExtra && !g.citasExtra.length) delete g.citasExtra;
    if (g.borrador) g.borrador = renumerarCitas(g.borrador, cual); fs.writeFileSync(f, JSON.stringify(g, null, 2)); ok(res, { visto: g.borrador || g.script });
  } catch (e) { mal(res, e); }
});
app.get('/api/inserto-video', (req, res) => {
  const n = path.basename(String(req.query.nombre || '')), a = String(req.query.f || ''); if (!/^src-[0-9a-f]{10}\.mp4$/.test(a)) return res.status(400).end();
  const f = path.join(dirNoticia(n), 'insertos', a); if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(path.resolve(f));
});
app.get('/api/guion-pendiente', (req, res) => {
  try {
    const t = pendiente(req.query.id, 'guion');
    ok(res, { id: t.id, titulo: t.titulo, guiones: t.nombres.map(n => { const g = leerJ(path.join(dirNoticia(n), 'guion.json')); if (!g) throw new Error('no encuentro el guion de ' + n); const c = g.control || {};
      return { nombre: n, canal: g.canal, canalAntes: g.canalAntes || null, insertos: g.insertos || [], titulo: g.titulo, voz: vozDe(g), direccion: DG.ver(dirNoticia(n)), script: g.borrador || require('../envivo/noticiaCita').guionMarcado(g), cita: g.cita ? { persona: g.cita.persona, texto: g.cita.texto, duracion: g.cita.duracion } : null, palabras: g.palabras, datosCubiertosPct: c.datosCubiertosPct, faltan: c.faltan || [], posiblesInventos: c.posiblesInventos || [], cambiosRevision: (g.cambiosRevision || []).length }; }) });
  } catch (e) { mal(res, e); }
});
// guiones: { nombre: textoDelGuion }. Si el texto cambió se rehacen las frases con su rol (1 llamada barata) para que las tomas sigan el guion nuevo; la voz aún no se ha pagado.
// VIDEO CREYENTE (gestor/creyente.js): el video marcado se aprueba solo y con voz gratis (botón «Creyente» junto a «Crear video»).
const CREY = require('./creyente');
const leerPropio = async ruta => { const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
let creyenteOcupado = false;
async function revisarCreyente() { if (creyenteOcupado || !trabajos.some(CREY.pendiente)) return; creyenteOcupado = true; try { await CREY.revisar(trabajos, { pedir: pedirPropio, leerApi: leerPropio, log: (...a) => anotar(...a), avisar: txt => (botTG ? botTG.enviar('sendMessage', { text: txt }).catch(() => {}) : null) }); } catch (e) { anotar('Creyente:', e.message); } finally { creyenteOcupado = false; } }
setInterval(revisarCreyente, 3000).unref();
app.post('/api/aprobar-guion', async (req, res) => {
  try {
    const t = pendiente(req.body.id, 'guion'), editados = req.body.guiones || {}, cambios = [], cambiosCita = [];
    // `vistos`: el texto que la pantalla mostró al abrirse. Si el guion cambió después, aprobar mandaría el viejo: se pide recargar.
    for (const n of t.nombres) { const v = (req.body.vistos || {})[n], g = leerJ(path.join(dirNoticia(n), 'guion.json')); if (typeof v === 'string' && g && v !== (g.borrador || require('../envivo/noticiaCita').guionMarcado(g))) throw new Error('el guion cambió mientras tenías esta pantalla abierta: recarga la página para ver la versión nueva'); }
    for (const n of t.nombres) {
      const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f), NC = require('../envivo/noticiaCita'), crudo = typeof editados[n] === 'string' ? editados[n] : (g && g.borrador) || null, leido = crudo === null ? null : NC.leerGuionMarcado(crudo, g && g.cita, g && g.citasExtra), nuevo = leido && leido.script;
      // noticia con cita: las marcas [GANCHO] [CONTEXTO] [REMATE] (o [CITA]) dicen dónde entra cada clip; si las mueve, entran donde las dejó
      const citaNueva = leido && leido.cita, extrasNuevos = leido && leido.extras;
      if (g && g.borrador) { delete g.borrador; if (nuevo === g.script) cambiosCita.push({ f, g }); }
      if (g && nuevo === g.script && (citaNueva || extrasNuevos) && crudo !== NC.guionMarcado(g)) { cambiosCita.push({ f, g: { ...g, cita: citaNueva || g.cita, ...(extrasNuevos ? { citasExtra: extrasNuevos } : {}) } }); continue; }
      if (!g || nuevo === null || nuevo === g.script) continue;
      if (nuevo.length < 80 || nuevo.length > 3500) throw new Error(`el guion de ${n} debe tener entre 80 y 3500 letras`);
      const lectura = leerJ(path.join(dirNoticia(n), 'lectura.json')) || {}, cron = lectura.cronica && (typeof lectura.cronica === 'string' ? lectura.cronica : lectura.cronica.cronica) || '';
      const b = await require('../edl/guionABeats').guionABeats(nuevo, cron, { hechosDados: lectura.hechos || g.hechos });
      cambios.push({ f, g: { ...g, ...(citaNueva ? { cita: citaNueva } : g.cita ? { cita: { ...g.cita, caracter: undefined, ...(g.cita.partes ? { partes: Object.fromEntries(Object.entries(g.cita.partes).map(([k, p]) => [k, p && { ...p, caracter: undefined }])) } : {}) } } : {}), ...(extrasNuevos ? { citasExtra: extrasNuevos } : {}), script: nuevo, beats: b.beats, hechos: b.hechos, palabras: contar(nuevo), origen: String(g.origen || '').replace(/ \+ editado a mano$/, '') + ' + editado a mano' } });
    }
    for (const c of cambiosCita) fs.writeFileSync(c.f, JSON.stringify(c.g, null, 2)); // solo se movió la cita: la voz no cambia
    for (const c of cambios) { fs.writeFileSync(c.f, JSON.stringify(c.g, null, 2)); for (const a of ['palabras.json', 'distribucion.json']) { try { fs.unlinkSync(path.join(path.dirname(c.f), a)); } catch { /* aún no existía */ } } } // texto nuevo: la voz se rehace y el reparto por frase (índices viejos) se vuelve a proponer
    t.log += '\n✔ Guion aprobado' + (cambios.length ? ` (${cambios.length} editado(s) a mano)` : '') + '\n'; seguir(t);
    ok(res, { id: t.id, editados: cambios.length });
  } catch (e) { mal(res, e); }
});
// Otra versión del guion: borra el guion escrito (la lectura de la noticia se conserva) y lo escribe de nuevo. Cuesta una pasada de Gemini por canal.
app.post('/api/rehacer-guion', (req, res) => {
  try {
    const t = pendiente(req.body.id, 'guion');
    if (t.corregir) throw new Error('al corregir un video ya hecho, cambia el texto a mano (otra versión con Gemini rehace todo y se pierde el que aprobaste)');
    for (const n of t.nombres) for (const a of ['guion.json', 'puntaje.json', 'carpetas.json', 'distribucion.json']) { try { fs.unlinkSync(path.join(dirNoticia(n), a)); } catch { /* ya no estaba */ } }
    t.fase = 0; t.log += '\n↻ Escribiendo otra versión del guion\n'; seguir(t); ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});
// «Dirígelo»: reescribe con lo que pide la dueña SOLO los videos elegidos (nombres). Lo que tenga editado a mano en pantalla (guiones) es el punto de partida y no se pierde.
const guardarBorradores = (t, guiones = {}) => { for (const n of t.nombres) { const f = path.join(dirNoticia(n), 'guion.json'), g = leerJ(f), s = typeof guiones[n] === 'string' ? guiones[n].trim() : null; if (g && s && s.length >= 80 && s.length <= 3500 && s !== (g.borrador || require('../envivo/noticiaCita').guionMarcado(g))) fs.writeFileSync(f, JSON.stringify({ ...g, borrador: s }, null, 2)); } };
const elegidos = (t, b) => { const l = t.nombres.filter(n => (Array.isArray(b.nombres) ? b.nombres : t.nombres).includes(n)); if (!l.length) throw new Error('elige qué video'); return l; };
app.post('/api/dirigir-guion', (req, res) => {
  try {
    const b = req.body || {}, t = pendiente(b.id, 'guion'), l = elegidos(t, b), texto = String(b.texto || '').trim(); if (t.corregir) throw new Error('al corregir un video ya hecho, cambia el texto a mano');
    if (!texto && !l.some(n => (DG.leer(dirNoticia(n)).quitadas || []).length)) throw new Error('escribe qué quieres cambiar'); if (texto.length > 4000) throw new Error('máximo 4000 letras');
    guardarBorradores(t, b.guiones); for (const n of l) if (texto || (DG.leer(dirNoticia(n)).quitadas || []).length) DG.pedir(dirNoticia(n), texto);
    if (t.tg && t.tg.mensajes) t.tg.renovar = '✍️ Reescribiendo con tu indicación (te llega cuando esté)';
    t.fase = 0; t.log += `\n✍ Reescribiendo ${l.length === t.nombres.length ? 'el guion' : l.join(', ')} con tu indicación: «${texto}»\n`; seguir(t); ok(res, { id: t.id, nombres: l });
  } catch (e) { mal(res, e); }
});
app.post('/api/dirigir-quitar', (req, res) => { try { const t = pendiente(req.body.id, 'guion'), [n] = elegidos(t, { nombres: [req.body.nombre] }); DG.quitar(dirNoticia(n), req.body.indicacion); ok(res, DG.ver(dirNoticia(n))); } catch (e) { mal(res, e); } });
app.post('/api/guion-anterior', (req, res) => {
  try { const t = pendiente(req.body.id, 'guion'), [n] = elegidos(t, { nombres: [req.body.nombre] }); guardarBorradores(t, { ...(req.body.guiones || {}), [n]: null }); DG.volver(dirNoticia(n)); if (t.tg && t.tg.mensajes) t.tg.renovar = '↩ Volviste a la versión anterior'; t.log += `\n↩ ${n}: versión anterior del guion\n`; guardarTrabajos(); ok(res, { id: t.id }); } catch (e) { mal(res, e); }
});
function descartar(t) {
  t.estado = 'descartado'; t.pausa = null; t.cancelar = false; t.fin = new Date().toISOString();
  if (t.corregir) { const r = restaurarCorreccion(t.nombres[0]); t.log += `\n✖ Corrección descartada: el video queda como estaba${r ? ` (${r} archivo(s) restaurados)` : ''}\n`; guardarTrabajos(); return; }
  for (const n of t.nombres || []) { try { fs.writeFileSync(path.join(dirNoticia(n), 'descartado.json'), JSON.stringify({ fecha: t.fin })); } catch { /* la carpeta puede no existir */ } } // para no "recuperarlo" al reiniciar
  guardarTrabajos();
}
app.post('/api/descartar-video', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)); if (!t || !t.fases || !['por aprobar', 'interrumpido', 'falló', 'pausado', 'en cola'].includes(t.estado)) throw new Error('ese trabajo no se puede descartar ahora (si está corriendo, primero páralo)');
    descartar(t); ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});
// «Cancelar»: descarta el trabajo esté como esté. Si corre, corta el paso y bombear() lo descarta en cuanto el proceso se cierra.
app.post('/api/cancelar', (req, res) => {
  try {
    const t = trabajos.find(x => x.id === Number(req.body.id)); if (!t || !t.fases) throw new Error('no encuentro ese trabajo');
    if (['listo', 'descartado'].includes(t.estado)) throw new Error(t.estado === 'listo' ? 'ese trabajo ya terminó' : 'ese trabajo ya estaba cancelado');
    if (t.estado === 'corriendo') { t.cancelar = true; pararPaso(t); } else descartar(t);
    ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});

// ---------------------------------------------------------------- compilado diario de YouTube (16:9): eliges las noticias, apruebas el guion y recién ahí se paga la voz
const dirCompilado = n => path.join(G.DM, 'compilados', path.basename(String(n || '')));
// Canales de YouTube: el canal TikTok que monetiza aporta las noticias; su hermano es el nombre del canal de YouTube (Embajadores del Chisme → La Naple).
function canalesCompilado() { return Object.values(canales.cargar()).filter(f => f.monetiza !== false && f.hermano && canales.obtener(f.hermano)).map(f => ({ canal: f.nombre, youtube: canales.obtener(f.hermano).nombre })); }
app.get('/api/compilado/noticias', (req, res) => {
  try {
    const dN = path.join(G.DM, 'noticias'), lista = canalesCompilado(), elegido = lista.find(c => c.youtube === req.query.youtube) || lista[0]; if (!elegido) throw new Error('no hay canales con hermano en canales.json');
    const norm = canales.normalizar, noticias = [];
    for (const d of fs.readdirSync(dN)) {
      if (!/^gestor-\d{4}-\d{2}-\d{2}-[a-z0-9]+$/.test(d) || fs.existsSync(path.join(dN, d, 'descartado.json'))) continue;
      const f = path.join(dN, d, 'guion.json'), g = leerJ(f); if (!g || norm(g.canal || '') !== norm(elegido.canal) || !fs.existsSync(path.join(dN, d, 'lectura.json'))) continue;
      noticias.push({ id: d, titulo: g.titulo || d, fecha: new Date(fs.statSync(f).mtimeMs).toISOString(), video: fs.existsSync(path.join(G.DM, 'renders', `${d}.mp4`)) });
    }
    noticias.sort((a, b) => b.fecha.localeCompare(a.fecha));
    ok(res, { canales: lista, elegido, noticias: noticias.slice(0, 30) });
  } catch (e) { mal(res, e); }
});
app.post('/api/compilado', (req, res) => {
  try {
    const elegido = canalesCompilado().find(c => c.youtube === (req.body || {}).youtube); if (!elegido) throw new Error('canal de YouTube desconocido');
    const ids = [...new Set(Array.isArray(req.body.ids) ? req.body.ids : [])].filter(x => /^gestor-\d{4}-\d{2}-\d{2}-[a-z0-9]+$/.test(x) && fs.existsSync(path.join(G.DM, 'noticias', x, 'guion.json')));
    if (ids.length < 2 || ids.length > 8) throw new Error('elige entre 2 y 8 noticias');
    // la fecha de publicación la eliges (a veces se edita hoy para mañana): sale en pantalla y en el nombre del archivo de Drive; la voz no la dice
    const d = new Date(), hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, pedida = String(req.body.fecha || '');
    if (pedida && (!/^\d{4}-\d{2}-\d{2}$/.test(pedida) || Math.abs(new Date(pedida + 'T12:00') - new Date(hoy + 'T12:00')) > 7 * 864e5)) throw new Error('la fecha debe estar a menos de 7 días de hoy');
    const fecha = pedida || hoy;
    // nombre único por trabajo: si hoy ya hubo otro compilado del canal, no reutiliza su guion ni su voz
    const nombre = `compilado-${fecha}-${canales.normalizar(elegido.youtube)}-${Date.now().toString(36).slice(-5)}`;
    const paso = (...extra) => ({ ...node('compilado-diario.js', '--canal', elegido.canal, '--youtube', elegido.youtube, '--ids', ids.join(','), '--fecha', fecha, '--nombre', nombre, ...extra), titulo: extra.length ? 'Guion del compilado' : 'Voz, tomas, render, miniatura y subida a Drive' });
    const fases = [{ titulo: 'Guion', pasos: [paso('--hasta-guion')], pausa: 'compilado' }, { titulo: 'Voz y video', pasos: [paso()] }];
    const t = encolar(`Compilado YouTube: ${elegido.youtube} · ${ids.length} noticias`, fases[0].pasos, { fases, compilado: nombre, canales: [elegido.youtube] });
    ok(res, { id: t.id, creado: t.creado, nombre });
  } catch (e) { mal(res, e); }
});
app.get('/api/compilado-pendiente', (req, res) => {
  try {
    const t = pendiente(req.query.id, 'compilado'), g = leerJ(path.join(dirCompilado(t.compilado), 'guion.json')); if (!g) throw new Error('no encuentro el guion del compilado');
    const titulos = Object.fromEntries((g.fuentes || []).map((id, i) => [i + 1, (leerJ(path.join(dirNoticia(id), 'guion.json')) || {}).titulo || id]));
    ok(res, { id: t.id, nombre: t.compilado, youtube: g.youtube, titulo: g.titulo, descripcion: g.descripcion, intro: g.intro, cierre: g.cierre, estimadaSeg: g.estimadaSeg, palabras: g.palabras, avisos: g.avisos || [], noticias: g.noticias.map(x => ({ ...x, origen: titulos[x.n] || '' })) });
  } catch (e) { mal(res, e); }
});
app.post('/api/aprobar-compilado', (req, res) => {
  try {
    const t = pendiente(req.body.id, 'compilado'), dir = dirCompilado(t.compilado), f = path.join(dir, 'guion.json'), g = leerJ(f); if (!g) throw new Error('no encuentro el guion del compilado');
    const r = require('../edl/guionCompilado').editar(g, req.body.guion || {});
    fs.writeFileSync(f, JSON.stringify({ ...r.g, editado: r.cambio.voz || r.cambio.graficos ? new Date().toISOString() : g.editado }, null, 2));
    // si el texto cambió, lo que dependía del texto viejo se rehace (normalmente aún no existe: la voz se paga después de aprobar)
    const borrar = [...(r.cambio.voz ? ['voz.mp3', 'palabras.json', 'cortes.json'] : []), ...(r.cambio.graficos ? ['graficos.json'] : [])];
    for (const a of borrar) { try { fs.unlinkSync(path.join(dir, a)); } catch { /* no estaba */ } }
    t.log += `\n✔ Guion del compilado aprobado${r.cambio.voz ? ' (editado a mano)' : ''}\n`; seguir(t);
    ok(res, { id: t.id, editado: r.cambio.voz });
  } catch (e) { mal(res, e); }
});
app.post('/api/rehacer-compilado', (req, res) => {
  try {
    const t = pendiente(req.body.id, 'compilado'), dir = dirCompilado(t.compilado), g = leerJ(path.join(dir, 'guion.json')) || {};
    // las noticias quitadas (o marcadas para quitar ahora) no vuelven en la nueva versión
    const quitar = [...new Set([...(g.quitadas || []), ...(Array.isArray(req.body.quitar) ? req.body.quitar : [])])].map(n => (g.fuentes || [])[n - 1]).filter(Boolean);
    const fEx = path.join(dir, 'excluir.json'), ex = [...new Set([...(leerJ(fEx) || []), ...quitar])];
    if (ex.length) fs.writeFileSync(fEx, JSON.stringify(ex));
    for (const a of ['guion.json', 'voz.mp3', 'palabras.json', 'cortes.json', 'graficos.json']) { try { fs.unlinkSync(path.join(dir, a)); } catch { /* no estaba */ } }
    t.fase = 0; t.log += '\n↻ Escribiendo otra versión del guion del compilado\n'; seguir(t); ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});
// Archivos del compilado terminado: el video, la miniatura y si ya está en Drive.
app.get('/api/compilado-info', (req, res) => {
  try {
    const n = path.basename(String(req.query.nombre || '')), dir = dirCompilado(n), g = leerJ(path.join(dir, 'guion.json')) || {};
    ok(res, { nombre: n, titulo: g.titulo || '', descripcion: g.descripcion || '', video: fs.existsSync(path.join(dir, `${n}.mp4`)), miniatura: fs.existsSync(path.join(dir, `${n}.miniatura.jpg`)), drive: leerJ(path.join(dir, `${n}.drive.json`)) });
  } catch (e) { mal(res, e); }
});
app.get('/compilado-archivo', (req, res) => {
  const n = path.basename(String(req.query.nombre || '')), ext = req.query.tipo === 'jpg' ? '.miniatura.jpg' : '.mp4', f = path.join(dirCompilado(n), n + ext);
  if (!/^compilado-[\w-]+$/.test(n) || !fs.existsSync(f)) return res.status(404).end(); res.sendFile(f);
});

// Carpetas: propuesta sin IA (alias, nombres de la noticia, nombres del guion). Lo dudoso llega SIN marcar. Se puede cambiar la principal y sumar cualquier carpeta que se pasó por alto.
async function todasLasCarpetas(refrescar = false) { const mapa = await carpetasDrive(refrescar).catch(() => ({})); return [...new Set([...G.carpetasBiblioteca(), ...Object.keys(mapa)])].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })); }
// «Del episodio»: trozos del mismo podcast o en vivo de la cita (envivo/episodio.js). Solo existe para las noticias de esa cita.
const EP = require('../envivo/episodio');
function episodioDe(g) { if (!g || !g.cita || !g.cita.envivo) return null; const carpeta = EP.carpetaDe(g.cita.envivo, g.cita.id), d = EP.datos(carpeta); return d && { carpeta, rotulo: d.rotulo, tomas: d.tomas, escenas: d.escenas || {} }; }
const episodiosDe = t => t.nombres.map(n => episodioDe(leerJ(path.join(dirNoticia(n), 'guion.json')))).filter(Boolean).map(e => e.carpeta);
app.get('/api/episodio-captura', (req, res) => { const f = EP.captura(String(req.query.carpeta || ''), String(req.query.jpg || '')); if (!f) return res.status(404).end(); res.sendFile(path.resolve(f)); });
function propuestaDe(t, n, todas) {
  const g = leerJ(path.join(dirNoticia(n), 'guion.json')) || {}, lectura = leerJ(path.join(dirNoticia(n), 'lectura.json')) || {};
  const PR = require('../edl/propuestaCarpetas'), alias = require('../edl/aliasPersonas').cargar().alias, ep = episodioDe(g); let p = PR.proponer({ guion: g, lectura, carpetas: todas, alias, cotejar: require('../famosos').cotejar });
  if (g.cita) p = PR.conCita(p, { persona: g.cita.persona, episodio: ep && ep.carpeta, principal: !ep || ep.tomas.filter(x => !x.escena).length >= EP.MIN_PRINCIPAL, rotulo: ep && ep.rotulo, carpetas: todas, alias });
  const usadas = t.corregir ? leerJ(path.join(dirNoticia(n), 'carpetas.json')) : null; // corrección: parte de las carpetas que usó el video
  if (usadas && usadas.protagonista && usadas.protagonista.carpeta) {
    const ya = [usadas.protagonista, ...(usadas.otras || [])].map(o => o.carpeta);
    p.protagonista = { carpeta: usadas.protagonista.carpeta, nombres: usadas.protagonista.nombres || [], motivo: 'la que usó el video', segura: true };
    p.otras = [...(usadas.otras || []).map(o => ({ carpeta: o.carpeta, nombres: o.nombres || [], motivo: 'la que usó el video', segura: true })), ...(p.otras || []).filter(o => !ya.includes(o.carpeta)).map(o => ({ ...o, segura: false }))];
    return { nombre: n, canal: g.canal, titulo: g.titulo, propuesta: p };
  }
  if (t.carpetaElegida && t.carpetaElegida !== 'auto') { // la carpeta que elegiste al crear el video manda como principal
    const antes = p.protagonista; p.otras = p.otras.filter(o => o.carpeta !== t.carpetaElegida);
    if (antes && antes.carpeta !== t.carpetaElegida) p.otras.unshift({ ...antes, motivo: 'la detectó la noticia', segura: antes.segura });
    p.protagonista = { carpeta: t.carpetaElegida, nombres: [], motivo: 'la elegiste al crear el video', segura: true };
  }
  return { nombre: n, canal: g.canal, titulo: g.titulo, propuesta: p };
}
app.get('/api/carpetas-pendiente', async (req, res) => {
  try {
    const t = pendiente(req.query.id, 'carpetas'), todas = await todasLasCarpetas(req.query.refrescar === '1'), locales = new Set(G.carpetasBiblioteca());
    ok(res, { id: t.id, titulo: t.titulo, todas: [...todas, ...new Set(episodiosDe(t))].map(c => ({ nombre: c, local: locales.has(c) })), videos: t.nombres.map(n => ({ ...propuestaDe(t, n, todas), material: leerJ(path.join(dirNoticia(t.nombres[0]), 'material.json')) })) });
  } catch (e) { mal(res, e); }
});
// carpetas: { nombre: { protagonista: 'Carpeta', otras: ['Carpeta', …] } }
app.post('/api/aprobar-carpetas', async (req, res) => {
  try {
    const t = pendiente(req.body.id, 'carpetas'), pedido = req.body.carpetas || {}, escribir = [];
    let todas = new Set(await todasLasCarpetas()); // la lista de Drive se guarda 10 min: si falta alguna pedida (carpeta recién creada), se vuelve a leer
    if (Object.values(pedido).some(c => c && [c.protagonista, ...(Array.isArray(c.otras) ? c.otras : [])].some(x => x && !todas.has(x)))) todas = new Set(await todasLasCarpetas(true));
    for (const n of t.nombres) {
      const c = pedido[n]; if (!c || !c.protagonista) throw new Error(`falta la carpeta principal de ${n}`);
      const otras = [...new Set((Array.isArray(c.otras) ? c.otras : []).filter(x => x !== c.protagonista))];
      const eps = episodiosDe(t);
      for (const x of [c.protagonista, ...otras]) if (!carpetaValida(x) || !(todas.has(x) || eps.includes(x))) throw new Error(`la carpeta "${x}" no existe en Drive ni en la biblioteca`);
      const p = propuestaDe(t, n, [...todas]).propuesta, nombresDe = k => [p.protagonista, ...p.otras].filter(Boolean).filter(o => o.carpeta === k).flatMap(o => o.nombres || []);
      escribir.push([path.join(dirNoticia(n), 'carpetas.json'), { protagonista: { carpeta: c.protagonista, nombres: nombresDe(c.protagonista) }, otras: otras.map(k => ({ carpeta: k, nombres: nombresDe(k) })), aprobado: new Date().toISOString() }]);
    }
    // Link del evento en YouTube (la noticia vino de un texto pero el evento está grabado): antes del reparto se sacan tomas de ahí
    // para cada carpeta aprobada (scripts/tomas-de-evento.js). Paso opcional: si falla, el video sigue con las tomas de siempre.
    const evento = String(req.body.evento || '').trim(), idEv = evento && require('../scripts/tomas-de-evento').idYT(evento);
    if (evento && !idEv) throw new Error('el link del evento tiene que ser un video de YouTube');
    const fEv = t.fases[t.fase]; // la fase que sigue (Distribución): sus pasos corren antes de su pausa
    if (fEv) fEv.pasos = fEv.pasos.filter(p => !/tomas-de-evento/.test(p.titulo || ''));
    if (idEv && fEv) {
      const cs = [...new Set(escribir.flatMap(([, d]) => [d.protagonista, ...d.otras]).map(x => x.carpeta))], ns = cs.map(c => { const d = escribir.map(([, x]) => [x.protagonista, ...x.otras].find(o => o.carpeta === c)).find(Boolean); return (d && d.nombres && d.nombres[0]) || ''; });
      fEv.pasos.push({ ...node('tomas-de-evento.js', '--url', 'https://www.youtube.com/watch?v=' + idEv, '--carpetas', cs.join(','), '--nombres', ns.join('|'), '--guion', path.join(dirNoticia(t.nombres[0]), 'guion.json'), '--momentos-salida', path.join(dirNoticia(t.nombres[0]), 'tomas-evento.json')), opcional: true, titulo: `tomas-de-evento: ${cs.join(', ')} desde ${idEv}` });
      t.evento = 'https://www.youtube.com/watch?v=' + idEv;
    }
    for (const [f, d] of escribir) fs.writeFileSync(f, JSON.stringify(d, null, 1));
    t.propuestaDistribucion = null; // si cambiaron las carpetas, la propuesta de reparto se vuelve a calcular
    t.log += `\n✔ Carpetas aprobadas: ${escribir.map(([, d]) => d.protagonista.carpeta + (d.otras.length ? ' + ' + d.otras.map(o => o.carpeta).join(', ') : '')).join(' | ')}${idEv ? ` · tomas del evento ${t.evento}` : ''}\n`; seguir(t);
    ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});

// Distribución por guion: qué carpeta pone las tomas de cada frase. Propuesta: Gemini reparte las frases entre las carpetas APROBADAS (1 llamada barata, se guarda para no repetirla);
// si falla, cada frase que nombra a una persona va a su carpeta y el resto a la principal. Se aprueba frase por frase, como en la app vieja.
const nombreDeCarpeta = (c, nombres) => (nombres && nombres[0]) || c.replace(/_/g, ' ');
async function distribucionDe(t, n) {
  t.propuestaDistribucion = t.propuestaDistribucion || {}; if (t.propuestaDistribucion[n]) return t.propuestaDistribucion[n];
  const g = leerJ(path.join(dirNoticia(n), 'guion.json')) || { beats: [] }, ap = leerJ(path.join(dirNoticia(n), 'carpetas.json')) || {}, CO = require('../edl/clipsDeOtros');
  const prot = ap.protagonista || {}, todas = [prot, ...(ap.otras || [])].filter(x => x && x.carpeta).map(x => ({ carpeta: x.carpeta, nombres: x.nombres || [], nombre: nombreDeCarpeta(x.carpeta, x.nombres) }));
  // «Del episodio» no es una persona: no entra al reparto de Gemini. Cada frase trae ya su toma propuesta (solo se usa si la frase va con el episodio).
  const ep = episodioDe(g), conEp = ep && todas.some(x => x.carpeta === ep.carpeta), libres = conEp ? ep.tomas.filter(x => !x.escena) : [], episodio = conEp ? { carpeta: ep.carpeta, tomas: ep.tomas.map(x => ({ id: x.id, dice: x.dice, escena: x.escena || null, img: `/api/episodio-captura?carpeta=${encodeURIComponent(ep.carpeta)}&jpg=${x.jpg}` })) } : null;
  const frases = (g.beats || []).map((b, i) => { const esc = conEp && ep.escenas[EP.claveFrase(b.frase)]; return { i, frase: b.frase, carpeta: esc ? ep.carpeta : prot.carpeta, ...(conEp ? { clip: esc || (libres.length ? libres[i % libres.length].id : null), suceso: Boolean(esc) } : {}) }; });
  let origen = 'todas con la principal';
  const previa = t.corregir ? leerJ(path.join(dirNoticia(n), 'distribucion.json')) : null, validas = new Set(todas.map(x => x.carpeta));
  if (previa && previa.frases && frases.every(f => validas.has(previa.frases[f.i]))) { // corrección sin cambios de texto ni de carpetas: el reparto que usó el video
    for (const f of frases) { f.carpeta = previa.frases[f.i]; if (conEp && (previa.clips || {})[f.i]) f.clip = previa.clips[f.i]; }
    return (t.propuestaDistribucion[n] = { episodio, nombre: n, canal: g.canal, titulo: g.titulo, protagonista: prot.carpeta, carpetas: todas.map(x => ({ carpeta: x.carpeta, nombre: x.nombre })), frases, origen: 'la que usó el video' });
  }
  const personas = todas.filter(x => !EP.es(x.carpeta));
  if (personas.length >= 2 || (personas.length && EP.es(prot.carpeta))) {
    let mapa = null; try { if (personas.length >= 2) mapa = await CO.elegirCarpetas(g.beats, personas.map(x => ({ nombre: x.nombre, carpeta: x.carpeta, colectivo: false }))); origen = 'Gemini'; } catch { mapa = null; }
    if (mapa && EP.es(prot.carpeta)) for (const [i, c] of mapa) { const o = personas.find(x => x.carpeta === c); if (!o || ![o.nombre, ...o.nombres].some(a => CO.frasesQueLaNombran(g.beats, a, { min: 3 }).includes(i))) mapa.delete(i); } // con el episodio de principal, otra carpeta solo en las frases que nombran a esa persona
    if (!mapa || !mapa.size) { mapa = new Map(); origen = 'por los nombres de cada frase'; for (const o of personas.filter(x => x.carpeta !== prot.carpeta)) { const alias = [o.nombre, ...o.nombres]; for (const a of alias) for (const i of CO.frasesQueLaNombran(g.beats, a, { min: 3 })) if (!mapa.has(i)) mapa.set(i, o.carpeta); } }
    for (const f of frases) if (mapa.has(f.i) && !f.suceso) f.carpeta = mapa.get(f.i);
  }
  return (t.propuestaDistribucion[n] = { episodio, nombre: n, canal: g.canal, titulo: g.titulo, protagonista: prot.carpeta, carpetas: todas.map(x => ({ carpeta: x.carpeta, nombre: x.nombre })), frases, origen });
}
// Tomas de una carpeta para elegirlas a mano en la distribución: etiquetadas, de 3 s o más, sin letras encima sin arreglo. Miniatura si el clip está en la PC.
function tomasDeCarpeta(carpeta) {
  if (!/^[\w .\-áéíóúñÁÉÍÓÚÑ]+$/.test(String(carpeta || ''))) throw new Error('carpeta inválida');
  const B = path.join(G.DM, 'biblioteca'), clips = leerJ(path.join(B, carpeta + '.clips.json')) || [], et = leerJ(path.join(B, carpeta + '.etiquetas.json')) || {};
  const ok = new Set(require('../edl/letrasEnToma').ordenar(carpeta, Object.keys(et)));
  return clips.filter(c => et[c.id] && ok.has(c.id) && !et[c.id].escena && ((et[c.id].duracion || c.duracion) == null || (et[c.id].duracion || c.duracion) >= 3))
    .map(c => ({ id: c.id, desc: et[c.id].descripcion || '', dice: et[c.id].dice || '', dur: et[c.id].duracion || c.duracion, img: fs.existsSync(path.join(B, carpeta + '.minis', c.id + '.jpg')) ? `/mini?carpeta=${encodeURIComponent(carpeta)}&id=${encodeURIComponent(c.id)}` : c.ruta && fs.existsSync(c.ruta) ? '/miniatura?ruta=' + encodeURIComponent(c.ruta) : null }))
    .sort((a, b) => Boolean(b.img) - Boolean(a.img));
}
app.get('/api/tomas-carpeta', (req, res) => { try { ok(res, { tomas: tomasDeCarpeta(String(req.query.carpeta || '')) }); } catch (e) { mal(res, e); } });
app.get('/api/distribucion-pendiente', async (req, res) => {
  try { const t = pendiente(req.query.id, 'distribucion'); ok(res, { id: t.id, titulo: t.titulo, avisos: t.avisos || [], videos: (await Promise.all(t.nombres.map(n => distribucionDe(t, n)))).map(v => ({ ...v, carpetas: v.carpetas.map(c => ({ ...c, letras: EP.es(c.carpeta) ? null : LETRAS.resumen(c.carpeta, (leerJ(path.join(G.DM, 'biblioteca', `${c.carpeta}.clips.json`)) || []).map(x => x.id)) })) })) }); } catch (e) { mal(res, e); }
});
// clips (opcional): { nombre: { "0": id de la toma del episodio } }
// distribucion: { nombre: { "0": "Carpeta", "1": "Carpeta", … } } (índice de frase, desde 0)
app.post('/api/aprobar-distribucion', async (req, res) => {
  try {
    const t = pendiente(req.body.id, 'distribucion'), pedido = req.body.distribucion || {}, escribir = [];
    for (const n of t.nombres) {
      const base = await distribucionDe(t, n), validas = new Set(base.carpetas.map(c => c.carpeta)), dado = pedido[n] || {}, frases = {}, clips = {}, pedidos = (req.body.clips || {})[n] || {}, ids = new Set(((base.episodio || {}).tomas || []).map(x => x.id));
      for (const f of base.frases) { const c = dado[String(f.i)] !== undefined ? dado[String(f.i)] : f.carpeta; if (!validas.has(c)) throw new Error(`la frase ${f.i + 1} de ${n} apunta a una carpeta que no está aprobada: "${c}"`); frases[f.i] = c; const k = pedidos[String(f.i)] || f.clip; if (base.episodio && c === base.episodio.carpeta) { if (ids.has(k)) clips[f.i] = k; } else if (pedidos[String(f.i)]) { if (!tomasDeCarpeta(c).some(x => x.id === k)) throw new Error(`la toma elegida para la frase ${f.i + 1} no es de la carpeta ${c}`); clips[f.i] = k; } }
      escribir.push([path.join(dirNoticia(n), 'distribucion.json'), { frases, ...(Object.keys(clips).length ? { clips } : {}), aprobado: new Date().toISOString() }]);
    }
    for (const [f, d] of escribir) fs.writeFileSync(f, JSON.stringify(d, null, 1));
    t.log += '\n✔ Distribución por guion aprobada\n'; seguir(t); ok(res, { id: t.id });
  } catch (e) { mal(res, e); }
});

// ---------------------------------------------------------------- caras aprobadas (una vez por persona; círculos, protagonista, portadas y miniaturas)
const CA = require('../edl/carasAprobadas');
const imgCara = (carpeta, i) => `/api/cara-img?carpeta=${encodeURIComponent(carpeta)}${i === undefined ? '' : '&i=' + i}&v=${Date.now()}`;
app.get('/api/cara', (req, res) => { try { const c = String(req.query.carpeta || ''), e = CA.estado(c); ok(res, { carpeta: c, estado: e.estado, img: e.estado === 'aprobada' ? imgCara(c) : null }); } catch (e) { mal(res, e); } });
app.get('/api/caras', (req, res) => { try { ok(res, { caras: G.carpetasBiblioteca().map(c => { const e = CA.estado(c); return { carpeta: c, estado: e.estado, img: e.estado === 'aprobada' ? imgCara(c) : null }; }) }); } catch (e) { mal(res, e); } });
app.get('/api/caras-candidatas', async (req, res) => {
  try { const c = String(req.query.carpeta || ''); if (!G.carpetasBiblioteca().includes(c)) throw new Error('esa carpeta no está en la biblioteca local (sin clips medidos no hay caras que mostrar)'); const l = await CA.candidatas(c); ok(res, { carpeta: c, candidatas: l.map(x => ({ i: x.i, origen: x.origen, img: imgCara(c, x.i) })) }); } catch (e) { mal(res, e); }
});
app.get('/api/cara-img', (req, res) => {
  try {
    const c = String(req.query.carpeta || ''), s = CA.slugCarpeta(c); if (!/^[a-z0-9ñ-]+$/.test(s)) throw new Error('carpeta inválida');
    const f = req.query.i !== undefined ? path.join(CA.DIR, 'candidatas', s, `k${Number(req.query.i) | 0}.jpg`) : path.join(CA.DIR, `${s}.jpg`);
    if (!fs.existsSync(f)) return res.status(404).end();
    if (req.query.i === undefined) { // la aprobada se muestra ya recortada en círculo
      const out = path.join(CA.DIR, 'candidatas', `${s}-aprobada.jpg`); fs.mkdirSync(path.dirname(out), { recursive: true });
      const j = JSON.parse(fs.readFileSync(path.join(CA.DIR, `${s}.rostro.json`), 'utf8'));
      return require('../edl/personas').prepararCirculo(f, { rostro: j.rostro, mira: 'frente' }, { lado: 'izq', salida: out }).then(() => res.sendFile(out)).catch(e => mal(res, e));
    }
    res.sendFile(f);
  } catch (e) { mal(res, e); }
});
app.post('/api/aprobar-cara', (req, res) => {
  try { const { carpeta, i, ninguna } = req.body || {}; if (!G.carpetasBiblioteca().includes(carpeta)) throw new Error('carpeta desconocida'); const e = ninguna ? CA.marcarNinguna(carpeta) : CA.aprobar(carpeta, i); ok(res, { carpeta, estado: e.estado, img: e.estado === 'aprobada' ? imgCara(carpeta) : null }); } catch (e) { mal(res, e); }
});

// ---------------------------------------------------------------- carpetas de Drive (las mismas que usa la app de farándula)
// Se detectan solas: GOOGLE_DRIVE_FOLDER_ID del .env es la carpeta de famosos; cada subcarpeta es una persona. Lista en caché 10 min.
let cacheDrive = null;
async function carpetasDrive(refrescar) {
  if (!refrescar && cacheDrive && Date.now() - cacheDrive.t < 600000) return cacheDrive.mapa;
  const mapa = await require('../drive').obtenerCarpetasFamosos(); cacheDrive = { t: Date.now(), mapa }; return mapa;
}
app.get('/api/drive/carpetas', async (req, res) => {
  try {
    const mapa = await carpetasDrive(req.query.refrescar === '1'), locales = new Map(G.resumenCarpetas().biblioteca.map(c => [c.nombre, c]));
    const remotos = await respaldo.listarRemotos().catch(() => new Map()); // el índice respaldado en Drive también cuenta como "ya etiquetada" (hecha desde otra PC)
    ok(res, Object.keys(mapa).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })).map(n => ({ nombre: n, local: locales.has(n), clipsLocales: locales.has(n) ? locales.get(n).clips : 0, etiquetada: remotos.has(respaldo.nombreRemoto(n, 'etiquetas')) || Boolean(locales.has(n) && locales.get(n).etiquetados) })));
  } catch (e) { mal(res, new Error('No pude leer Drive: ' + String(e.message).slice(0, 160)), 502); }
});
app.get('/api/drive/contar', async (req, res) => {
  try {
    const mapa = await carpetasDrive(false), id = mapa[req.query.carpeta]; if (!id) throw new Error('carpeta desconocida');
    const v = await require('../drive').listarVideos(id); ok(res, { videos: v.length, segundos: Math.round(v.reduce((s, x) => s + (x.duracion || 0), 0)) });
  } catch (e) { mal(res, e); }
});
// Traer una carpeta de Drive a disco y medir calidad y rostros (gratis). Etiquetar con Gemini es un paso aparte (cuesta).
app.post('/api/drive/indexar', async (req, res) => {
  try {
    const { carpeta, etiquetar } = req.body || {}; const mapa = await carpetasDrive(false);
    if (!carpetaValida(carpeta) || !mapa[carpeta]) throw new Error('carpeta desconocida');
    ok(res, { id: encolar(`Indexar de Drive: ${carpeta}${etiquetar ? ' (con etiquetas de Gemini)' : ''}`, pasosDeIndice(carpeta, Boolean(etiquetar), false)).id });
  } catch (e) { mal(res, e); }
});

// Lo llama el Selector cuando termina de bajar videos directo al disco de Drive: espera a que Drive los termine de subir y etiqueta SOLO lo nuevo (Gemini).
app.post('/api/drive/auto-etiquetar', (req, res) => {
  try {
    const { carpeta } = req.body || {}; if (!carpetaValida(carpeta)) throw new Error('carpeta inválida');
    const pasos = [{ ...node('esperar-drive.js', carpeta), opcional: true, titulo: 'Esperar a que Drive termine de subir los videos' }, { ...node('biblioteca-indexar-nuevos.js', carpeta), titulo: 'Etiquetar lo nuevo (Gemini, calidad, rostros)' }];
    ok(res, { id: encolar(`Etiquetar videos nuevos de ${carpeta}`, pasos).id });
  } catch (e) { mal(res, e); }
});

// Corregir una etiqueta a mano (tipo, descripción, lugar, vestuario, personas). Queda marcada como editada: en una fusión con Drive gana sobre la automática.
app.post('/api/etiqueta', async (req, res) => {
  try {
    const { carpeta, id, cambios } = req.body || {}; if (!G.carpetasBiblioteca().includes(carpeta) || !/^[\w-]+$/.test(id || '')) throw new Error('carpeta o clip desconocido');
    const f = respaldo.rutaLocal(carpeta, 'etiquetas'), todas = JSON.parse(fs.readFileSync(f, 'utf8')), t = todas[id]; if (!t) throw new Error('ese clip todavía no tiene etiqueta');
    const c = cambios || {}, n = { ...t };
    if (c.tipo !== undefined) { if (!TIPOS_TOMA.includes(c.tipo)) throw new Error('tipo no válido: ' + TIPOS_TOMA.join(', ')); n.tipo = c.tipo; }
    if (c.descripcion !== undefined) n.descripcion = String(c.descripcion).slice(0, 300);
    if (c.lugar !== undefined) n.lugar = String(c.lugar).slice(0, 80);
    if (c.vestuario !== undefined) n.vestuario = (Array.isArray(c.vestuario) ? c.vestuario : String(c.vestuario).split(',')).map(x => String(x).trim()).filter(Boolean).slice(0, 6);
    if (c.personas !== undefined) { const p = Math.round(Number(c.personas)); if (!Number.isFinite(p) || p < 0 || p > 50) throw new Error('personas debe ser un número de 0 a 50'); n.personas = p; }
    n.editado = new Date().toISOString(); todas[id] = n; respaldo.escribirSeguro(f, todas);
    respaldo.respaldarCarpeta(carpeta).catch(() => {}); // a Drive, sin esperar
    ok(res, { etiqueta: n });
  } catch (e) { mal(res, e); }
});
app.get('/api/tipos', (req, res) => ok(res, TIPOS_TOMA));
// Respaldo del índice en Drive: estado y botón manual.
app.post('/api/respaldar', async (req, res) => { try { ok(res, await respaldo.respaldarTodas()); } catch (e) { mal(res, new Error('No pude respaldar en Drive: ' + String(e.message).slice(0, 140)), 502); } });

// ---------------------------------------------------------------- sesiones de las redes
// El Selector (puerto 8765) lee las cookies del perfil de Firefox de la superapp. Aquí solo se le PREGUNTA si hay sesión iniciada (sí/no y un mensaje);
// la superapp nunca ve ni muestra las cookies.
const SELECTOR_URL = process.env.SELECTOR_URL || 'http://127.0.0.1:8765';

// El gestor también ENCIENDE el Selector: al arrancar, cada 30 s si se cayó (PC suspendida, ventana cerrada…) y con el botón "Iniciar todo".
// No lo enciende si DETENER-SUPERAPP.bat dejó detener.flag. Se lanza aparte (detached): sobrevive si el gestor se reinicia.
const RAIZ_REPO = path.join(__dirname, '..');
const SEL_DIR = process.env.SELECTOR_DIR || path.join(RAIZ_REPO, '..', 'selector-videos');
const SEL_PERFIL = path.join(RAIZ_REPO, '..', 'superapp-firefox-perfil');
const F_DETENER = path.join(G.DM, 'gestor', 'detener.flag');
let selUltimoArranque = 0;
const selectorVivo = () => new Promise(r => { const s = require('net').connect(8765, '127.0.0.1'); const fin = v => { s.destroy(); r(v); }; s.once('connect', () => fin(true)); s.once('error', () => fin(false)); s.setTimeout(2000, () => fin(false)); });
async function encenderSelector(forzar = false) {
  if (await selectorVivo()) return { selector: 'encendido' };
  if (!forzar && fs.existsSync(F_DETENER)) return { selector: 'apagado (detenido a propósito)' };
  if (!fs.existsSync(path.join(SEL_DIR, 'selector_tiktok.py'))) return { selector: 'no encuentro ' + SEL_DIR };
  if (!forzar && Date.now() - selUltimoArranque < 45e3) return { selector: 'arrancando' };
  selUltimoArranque = Date.now();
  const env = { ...process.env, SELECTOR_NAVEGADOR: 'firefox', SELECTOR_PERFIL_FIREFOX: SEL_PERFIL };
  const hijo = lanzarOculto('cmd.exe', ['/c', path.join(__dirname, 'lanzar-selector.bat'), SEL_DIR, path.join(G.DM, 'selector.log')], { env });
  console.log('Selector encendido por el gestor (pid', hijo.pid + ')');
  return { selector: 'arrancando' };
}
app.get('/api/servicios', async (req, res) => ok(res, { gestor: 'encendido', selector: await selectorVivo() ? 'encendido' : 'apagado' }));
app.post('/api/iniciar-todo', async (req, res) => {
  try { fs.unlinkSync(F_DETENER); } catch {}
  const r = await encenderSelector(true);
  for (let i = 0; i < 20 && r.selector === 'arrancando' && !(await selectorVivo()); i++) await new Promise(z => setTimeout(z, 1000));
  ok(res, { gestor: 'encendido', selector: await selectorVivo() ? 'encendido' : r.selector === 'arrancando' ? 'no respondió: mira data-motor/selector.log' : r.selector });
});

app.get('/api/sesiones', async (req, res) => {
  const redes = [['ig', 'Instagram'], ['tt', 'TikTok'], ['x', 'X'], ['fb', 'Facebook']], out = [];
  for (const [plat, nombre] of redes) {
    try {
      const r = await fetch(SELECTOR_URL + '/api/sesion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ plat }), signal: AbortSignal.timeout(15000) });
      const j = await r.json(); out.push({ plat, nombre, ok: Boolean(j.ok), mensaje: String(j.mensaje || '').slice(0, 300) });
    } catch (e) { out.push({ plat, nombre, ok: false, mensaje: 'El Selector no responde (¿está abierto? INICIAR-SUPERAPP.bat lo arranca).' }); }
  }
  // YouTube: el Selector no la revisa; se mira directo en el perfil (edl/sesionYoutube.js)
  out.push({ plat: 'yt', nombre: 'YouTube', ...require('../edl/sesionYoutube').estado() });
  ok(res, out);
});

// Caché de videos en disco: ver cuánto ocupa, marcar carpetas "recurrentes" (se quedan) y liberar espacio.
app.get('/api/cache', (req, res) => ok(res, { uso: clipsDrive.uso(), recurrentes: clipsDrive.recurrentes(), manuales: clipsDrive.recurrentesManuales(), ttlHoras: clipsDrive.TTL_HORAS, topeGB: clipsDrive.TOPE_GB }));
app.post('/api/recurrente', (req, res) => { try { ok(res, { recurrentes: clipsDrive.marcarRecurrente(req.body.carpeta, Boolean(req.body.si)) }); } catch (e) { mal(res, e); } });
// Protección del pecho por carpeta (edl/proteccion.js): nivel, sticker o difuminado, y lo que se hizo con cada toma
const PROT = require('../edl/proteccion'), LETRAS = require('../edl/letrasEnToma');
app.get('/api/proteccion', (req, res) => { try { const c = String(req.query.carpeta || ''), x = PROT.config()[c] || {}; ok(res, { nivel: x.nivel || null, modo: x.modo || 'sticker', adulta: x.adulta === true, tomas: x.tomas || {}, hechas: PROT.resumen(c), stickers: PROT.STICKERS }); } catch (e) { mal(res, e); } });
app.post('/api/proteccion', (req, res) => { try { const { carpeta, id, cambio, nivel, modo, adulta } = req.body; ok(res, id ? { tomas: PROT.cambiarToma(carpeta, id, cambio || null) } : PROT.guardar(carpeta, { nivel: nivel || null, modo, adulta })); } catch (e) { mal(res, e); } });
app.post('/api/letras', (req, res) => { try { const { carpeta, id, cambio } = req.body; ok(res, { cambio: LETRAS.cambiar(carpeta, id, cambio || null), letras: LETRAS.estadoDe(LETRAS.datos(carpeta)[id]) }); } catch (e) { mal(res, e); } });
app.get('/api/proteccion-captura', (req, res) => { const f = path.resolve(PROT.CACHE, String(req.query.jpg || '')); if (!f.startsWith(path.resolve(PROT.CACHE) + path.sep) || !f.endsWith('.jpg') || !fs.existsSync(f)) return res.status(404).end(); res.sendFile(f); });
app.post('/api/purgar', (req, res) => { try { if (!G.carpetasBiblioteca().includes(req.body.carpeta)) throw new Error('carpeta desconocida'); ok(res, clipsDrive.purgar(req.body.carpeta)); } catch (e) { mal(res, e); } });
// Mandar clips a la PAPELERA DE DRIVE (recuperable ~30 días) y sacarlos del índice. Solo clips que están en el índice de la carpeta.
app.post('/api/drive/papelera', async (req, res) => {
  try {
    const { carpeta, ids } = req.body || {}; if (!G.carpetasBiblioteca().includes(carpeta)) throw new Error('carpeta desconocida');
    const clips = G.clipsDeBiblioteca(carpeta), validos = (Array.isArray(ids) ? ids : []).filter(id => clips.some(c => c.id === id && !/^loc_/.test(c.id)));
    const drive = require('../drive'), hechos = [], fallos = [];
    for (const id of validos) { try { await drive.enviarAPapelera(id); hechos.push(id); } catch (e) { fallos.push({ id, error: String(e.message).slice(0, 100) }); } }
    if (hechos.length) { const f = path.join(G.BIB, `${carpeta}.clips.json`), act = JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, f + '.bak'); fs.writeFileSync(f, JSON.stringify(act.filter(c => !hechos.includes(c.id)), null, 1)); for (const id of hechos) { const p = clipsDrive.rutaClip(carpeta, id); try { fs.unlinkSync(p); } catch {} } }
    ok(res, { hechos: hechos.length, fallos });
  } catch (e) { mal(res, e); }
});

// Videos ya renderizados (para verlos desde la misma ventana).
// Estado de publicación de los videos listos: data-motor/renders/estado-publicacion.json { "<nombre>.mp4": { publicado, fecha, linkPost } }
const F_PUBLICADOS = path.join(G.DM, 'renders', 'estado-publicacion.json');
const leerPublicados = () => { try { return JSON.parse(fs.readFileSync(F_PUBLICADOS, 'utf8')); } catch { return {}; } };
app.get('/api/renders', (req, res) => {
  const dir = path.join(G.DM, 'renders'); if (!fs.existsSync(dir)) return ok(res, []); const est = leerPublicados();
  const guion = n => { try { return JSON.parse(fs.readFileSync(path.join(G.DM, 'noticias', n.replace(/\.mp4$/i, ''), 'guion.json'), 'utf8')); } catch { return null; } };
  const vistasTodas = require('../edl/exitos').leerVistas(G.DM);
  const juicio = n => { try { const j = JSON.parse(fs.readFileSync(path.join(G.DM, 'noticias', n.replace(/\.mp4$/i, ''), 'juicio.json'), 'utf8')); return { puntaje: j.puntaje, resumen: j.resumen || '', problemas: (j.problemas || []).slice(0, 8) }; } catch { return null; } };
  ok(res, fs.readdirSync(dir).filter(f => /\.mp4$/i.test(f) && !/\.(anterior|rerender)\.mp4$/i.test(f) && !/^prueba/.test(f) && !/^layout-prueba/.test(f)).map(f => { const st = fs.statSync(path.join(dir, f)), g = guion(f), e = est[f] || {};
    return { nombre: f, ruta: path.join(dir, f), tam: st.size, fecha: st.mtime, canal: (g && g.canal) || '(sin canal)', titulo: g && g.titulo || '', juicio: juicio(f), vistas: (vistasTodas[f] || {}).vistas ?? null, publicado: Boolean(e.publicado), fechaPublicado: e.fecha || null, linkPost: e.linkPost || '', enDrive: fs.existsSync(path.join(dir, f.replace(/.mp4$/i, '.drive.json'))) }; }).sort((a, b) => b.fecha - a.fecha).slice(0, 200));
});
// Compilados de YouTube (16:9): viven en data-motor/compilados/<nombre>/, no en renders. "Publicado" se guarda en el mismo registro (clave <nombre>.mp4).
const listarCompilados = () => { const dir = path.join(G.DM, 'compilados'); let ds = []; try { ds = fs.readdirSync(dir); } catch { return []; }
  return ds.filter(n => /^compilado-[\w-]+$/.test(n) && fs.existsSync(path.join(dir, n, `${n}.mp4`))).map(n => { const d = path.join(dir, n), st = fs.statSync(path.join(d, `${n}.mp4`)), g = leerJ(path.join(d, 'guion.json')) || {}, dr = leerJ(path.join(d, `${n}.drive.json`));
    return { nombre: n, titulo: g.titulo || n, descripcion: g.descripcion || '', youtube: g.youtube || '(sin canal)', fechaPublicacion: g.fecha || null, fecha: st.mtime, tam: st.size, miniatura: fs.existsSync(path.join(d, `${n}.miniatura.jpg`)), enDrive: Boolean(dr), linkDrive: dr && dr.link || null }; }); };
app.get('/api/compilados', (req, res) => { try { const est = leerPublicados(); ok(res, listarCompilados().map(c => { const e = est[c.nombre + '.mp4'] || {}; return { ...c, publicado: Boolean(e.publicado), fechaPublicado: e.fecha || null }; }).sort((a, b) => b.fecha - a.fecha)); } catch (e) { mal(res, e); } });
// Volver a renderizar un video que ya existe, con el código actual: reutiliza lectura, guion y voz (no gasta ElevenLabs ni vuelve a leer la noticia).
// Renderiza a un archivo aparte y SOLO si termina bien reemplaza el video (si falla, el anterior queda intacto). Subir a Drive es opcional.
app.post('/api/rerender', (req, res) => {
  try {
    const { nombre, subir = true } = req.body || {}, n = path.basename(String(nombre || '')).replace(/\.mp4$/i, ''); // la subida a Drive es automática (subir:false solo si se pide a propósito)
    if (!/^[\w-]+$/.test(n) || !fs.existsSync(path.join(G.DM, 'renders', n + '.mp4'))) throw new Error('video desconocido');
    const dirN = path.join(G.DM, 'noticias', n), leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
    const g = leerJ(path.join(dirN, 'guion.json')), lec = leerJ(path.join(dirN, 'lectura.json'));
    if (!g || !lec || !fs.existsSync(path.join(dirN, 'palabras.json'))) throw new Error('este video no tiene guion/lectura/voz guardados (¿es de una prueba?); no se puede rehacer sin volver a pagar la lectura y la voz');
    const ficha = canales.obtener(g.canal); if (!ficha) throw new Error(`el canal "${g.canal}" ya no existe en canales.json`);
    const carpeta = (leerJ(path.join(dirN, 'render.json')) || {}).carpeta || 'auto';
    ok(res, { id: encolar(`Rehacer: ${g.titulo || n}${subir ? ' + subir a Drive' : ''}`, pasosRehacer(n, ficha, carpeta, subir)).id, carpeta });
  } catch (e) { mal(res, e); }
});
// Rehacer un video ya hecho: render a un archivo temporal, reemplaza el anterior SOLO si salió bien y sube una copia nueva a Drive.
function pasosRehacer(n, ficha, carpeta, subir = true) {
  const salidaTemp = path.join(G.DM, 'renders', `${n}.rerender.mp4`);
  return [
    node('noticia-a-video.js', '--canal', ficha.nombre, '--carpeta', carpeta, '--nombre', n, '--salida', salidaTemp),
    { ...node('reemplazar-render.js', n), titulo: 'Reemplazar el video anterior por el nuevo' },
    ...(subir ? [{ ...node('publicar-en-drive.js', n, '--canal', ficha.nombre, '--forzar'), opcional: true, titulo: `Subir a Drive: para publicar / ${ficha.nombre} (copia nueva; la anterior no se borra)` }] : []),
  ];
}
// Corregir UN video ya terminado (principal o gemelo, cada uno por su lado): vuelve a pasar por guion → carpetas → distribución,
// ya llenos con lo que usó ese video, y al aprobar se rehace solo ese. Si el texto no cambia, la voz se reutiliza (no gasta ElevenLabs).
// Antes de tocar nada se guarda una copia (corregir-respaldo/): si descartas la corrección, el video queda como estaba.
const ARCH_CORREGIR = ['guion.json', 'palabras.json', 'carpetas.json', 'distribucion.json'];
function restaurarCorreccion(n) {
  const d = path.join(dirNoticia(n), 'corregir-respaldo'); if (!fs.existsSync(d)) return 0; let r = 0;
  for (const a of ARCH_CORREGIR) { const o = path.join(d, a), dst = path.join(dirNoticia(n), a); if (fs.existsSync(o)) { fs.copyFileSync(o, dst); r++; } else { try { fs.unlinkSync(dst); } catch { /* no estaba */ } } }
  fs.rmSync(d, { recursive: true, force: true }); return r;
}
app.post('/api/corregir', (req, res) => {
  try {
    const n = path.basename(String((req.body || {}).nombre || '')).replace(/\.mp4$/i, '');
    if (!/^[\w-]+$/.test(n) || !fs.existsSync(path.join(G.DM, 'renders', n + '.mp4'))) throw new Error('video desconocido');
    const dirN = dirNoticia(n), g = leerJ(path.join(dirN, 'guion.json'));
    if (!g || !leerJ(path.join(dirN, 'lectura.json')) || !fs.existsSync(path.join(dirN, 'palabras.json'))) throw new Error('este video no tiene guion/lectura/voz guardados; no se puede corregir');
    const fichaAntes = canales.obtener(g.canal); if (!fichaAntes) throw new Error(`el canal "${g.canal}" ya no existe en canales.json`);
    // Cambiar de canal (ej. Chismex → Embajadores): se rehace con el logo/colores del canal nuevo, se sube a SU carpeta y la copia vieja de Drive va a la papelera.
    const pedidoCanal = (req.body || {}).canal, ficha = pedidoCanal ? canales.obtener(pedidoCanal) : fichaAntes;
    if (!ficha) throw new Error(`no conozco el canal "${pedidoCanal}"`);
    const mover = ficha.nombre !== fichaAntes.nombre;
    const abierta = trabajos.find(x => x.corregir && x.nombres && x.nombres[0] === n && !['listo', 'descartado'].includes(x.estado));
    if (abierta) throw new Error(`ya hay una corrección abierta de este video (#${abierta.id}): termínala o descártala en Crear video`);
    const resp = path.join(dirN, 'corregir-respaldo'); fs.rmSync(resp, { recursive: true, force: true }); fs.mkdirSync(resp, { recursive: true });
    for (const a of ARCH_CORREGIR) if (fs.existsSync(path.join(dirN, a))) fs.copyFileSync(path.join(dirN, a), path.join(resp, a));
    const fDrive = path.join(G.DM, 'renders', `${n}.drive.json`);
    if (mover) {
      if (fs.existsSync(fDrive)) fs.copyFileSync(fDrive, path.join(resp, 'drive-anterior.json'));
      fs.writeFileSync(path.join(dirN, 'guion.json'), JSON.stringify({ ...g, canal: ficha.nombre, canalAntes: fichaAntes.nombre }, null, 2)); // si se descarta, se restaura el guion del respaldo
    }
    const carpeta = (leerJ(path.join(dirN, 'render.json')) || {}).carpeta || 'auto';
    const cierre = [...(mover ? [{ ...node('mover-drive-anterior.js', n), opcional: true, titulo: `Mandar a la papelera de Drive la copia vieja de ${fichaAntes.nombre}` }] : []), { ...node('limpiar-correccion.js', n), opcional: true, titulo: 'Borrar la copia de respaldo de la corrección' }];
    const fases = [{ titulo: 'Guion', pasos: [], pausa: 'guion' }, { titulo: 'Carpetas', pasos: [], pausa: 'carpetas' }, { titulo: 'Distribución', pasos: [], pausa: 'distribucion' },
      { titulo: 'Voz y video', pasos: [...pasosRehacer(n, ficha, carpeta), ...cierre] }];
    const menciona = mover && new RegExp(fichaAntes.nombre.split(' ')[0], 'i').test(g.script || '');
    const t = { id: trabajos.reduce((m, x) => Math.max(m, x.id), 0) + 1, titulo: mover ? `Pasar a ${ficha.nombre} (era ${fichaAntes.nombre}) · ${g.titulo || n}` : `Corregir: ${ficha.nombre} · ${g.titulo || n}`, estado: 'por aprobar', pausa: 'guion', fase: 1, fases, pasos: fases[3].pasos,
      nombres: [n], carpetaElegida: carpeta, canales: [ficha.nombre], corregir: true, creado: new Date().toISOString(), inicio: null, fin: null,
      log: (mover ? `⇄ Pasa de ${fichaAntes.nombre} a ${ficha.nombre}: se rehace con su logo y colores, se sube a su carpeta de Drive y la copia vieja va a la papelera (recuperable 30 días).\n${menciona ? `⚠ El guion nombra a "${fichaAntes.nombre}": cámbialo en el texto.\n` : ''}` : '') + `✎ Corrección de ${n}: revisa guion, carpetas y distribución; al final se rehace solo este video.\n` };
    trabajos.push(t); guardarTrabajos(); ok(res, { id: t.id, creado: t.creado, titulo: t.titulo });
  } catch (e) { mal(res, e); }
});
// Vistas de un video publicado (las anota el usuario). Los que pasan de 100 mil sirven de referencia para juzgar guiones y planes (edl/exitos.js).
app.post('/api/vistas', (req, res) => {
  try {
    const { nombre, vistas } = req.body || {}; const n = path.basename(String(nombre || '')); if (!/^[\w.-]+\.mp4$/i.test(n) || !fs.existsSync(path.join(G.DM, 'renders', n))) throw new Error('video desconocido');
    const v = Number(String(vistas).replace(/[\s.,]/g, '')); if (!Number.isFinite(v) || v < 0 || v > 1e10) throw new Error('escribe un número de vistas (ej. 125000)');
    const EX = require('../edl/exitos'), todas = EX.leerVistas(G.DM); todas[n] = { vistas: Math.round(v), fecha: new Date().toISOString() };
    require('../edl/respaldoIndice').escribirSeguro(EX.archivoVistas(G.DM), todas); ok(res, { ...todas[n], exito: todas[n].vistas >= EX.UMBRAL });
  } catch (e) { mal(res, e); }
});
app.post('/api/render-publicado', (req, res) => {
  try {
    const { nombre, publicado, linkPost } = req.body || {}; const n = path.basename(String(nombre || '')), comp = n.replace(/\.mp4$/i, '');
    if (!/^[\w.-]+\.mp4$/i.test(n) || !(fs.existsSync(path.join(G.DM, 'renders', n)) || fs.existsSync(path.join(G.DM, 'compilados', comp, n)))) throw new Error('video desconocido');
    const est = leerPublicados(); est[n] = publicado ? { publicado: true, fecha: new Date().toISOString(), linkPost: String(linkPost || '').slice(0, 300) } : { publicado: false };
    require('../edl/respaldoIndice').escribirSeguro(F_PUBLICADOS, est); ok(res, est[n]);
    // Drive: publicado = a la subcarpeta «archivo» del canal; desmarcado = de vuelta (edl/archivoDrive.js). En segundo plano: Drive no frena la respuesta.
    const AD = require('../edl/archivoDrive'); (publicado ? AD.archivar : AD.desarchivar)(n).then(r => { if (r.movidos || (r.fallos && r.fallos.length)) console.log(`Drive ${publicado ? 'archivo' : 'desarchivo'} ${n}: ${r.movidos} movido(s)${r.fallos && r.fallos.length ? ' · fallos: ' + r.fallos.join('; ') : ''}`); }).catch(e => console.log(`Drive archivo ${n}: ${String(e.message).slice(0, 120)}`));
  } catch (e) { mal(res, e); }
});
// Ficha de publicación de un video listo: lo que se pega en las redes (título, descripción, hashtags) y de dónde salió. Sale del guion guardado junto al render.
app.get('/api/render-info', (req, res) => {
  const nombre = path.basename(String(req.query.nombre || '')).replace(/\.mp4$/i, ''); if (!/^[\w.-]+$/.test(nombre)) return res.status(400).json({ error: 'nombre inválido' });
  if (/^compilado-/.test(nombre)) { const g = leerJ(path.join(G.DM, 'compilados', nombre, 'guion.json')); if (!g) return ok(res, { sinFicha: true }); return ok(res, { portada: false, titulo: g.titulo || '', descripcion: g.descripcion || '', hashtags: [], canal: 'YouTube ' + (g.youtube || ''), fuente: '', palabras: g.palabras || null, guion: g.script || '' }); }
  const dir = path.join(G.DM, 'noticias', nombre), leer = f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };
  const g = leer('guion.json'), l = leer('lectura.json'); if (!g) return ok(res, { sinFicha: true });
  const portada = fs.existsSync(path.join(G.DM, 'renders', nombre + '.portada.jpg')) || fs.existsSync(path.join(G.DM, 'renders', nombre + '.portada.png'));
  ok(res, { portada, titulo: g.titulo || '', descripcion: g.descripcion || '', hashtags: g.hashtags || [], canal: g.canal || '', fuente: l && l.fuente || '', palabras: g.palabras || null, guion: g.script || '', datosCubiertosPct: g.control && g.control.datosCubiertosPct });
});
// Portada 9:16 del video (JPG para subir a mano; la misma imagen va incrustada en el primer cuadro del video).
app.get('/portada', (req, res) => {
  const n = path.basename(String(req.query.nombre || '')).replace(/\.mp4$/i, ''); if (!/^[\w.-]+$/.test(n)) return res.status(400).end();
  const f = ['.portada.jpg', '.portada.png'].map(e => path.join(G.DM, 'renders', n + e)).find(x => fs.existsSync(x)); if (!f) return res.status(404).end();
  if (req.query.descargar) res.setHeader('Content-Disposition', `attachment; filename="${n}-portada${path.extname(f)}"`); res.sendFile(f);
});
app.get('/render', (req, res) => { const f = path.join(G.DM, 'renders', path.basename(String(req.query.nombre || ''))); if (!/\.mp4$/i.test(f) || !fs.existsSync(f)) return res.status(404).end(); res.sendFile(f); });

const limpiarCaducadosYa = () => { try { const r = clipsDrive.limpiarCaducados(); if (r.borrados) console.log(`Caché: ${r.borrados} videos viejos liberados (${(r.bytes / 1e6).toFixed(0)} MB)`); } catch (e) { console.log('Caché: no pude limpiar:', e.message); } };
const respaldarYa = () => respaldo.respaldarTodas().then(r => { if (r.subidos) console.log(`Índice respaldado en Drive: ${r.subidos} archivos`); }).catch(e => console.log('Respaldo del índice: no pude (', String(e.message).slice(0, 80), ')'));
const iniciar = () => {
  // Un error suelto (un stream de Drive que se corta, un archivo bloqueado…) ya no tumba el gestor: se anota y sigue atendiendo.
  process.on('uncaughtException', e => { anotar('ERROR no capturado (el gestor sigue):', e); console.error(e); });
  process.on('unhandledRejection', e => { anotar('Promesa rechazada (el gestor sigue):', e); });
  process.on('exit', c => { guardarTrabajos(); anotar(`El gestor se cierra (código ${c})`); });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(s, () => process.exit(0));
  cargarTrabajos(); const rec = recuperarHuerfanos();
  anotar(`Arranca el gestor (pid ${process.pid}); trabajos guardados: ${trabajos.length}${rec.length ? `; recuperados: #${rec.join(', #')}` : ''}`);
  if (rec.length) console.log(`Recuperé ${rec.length} video(s) que esperaban aprobación: #${rec.join(', #')}`);
  bombear();
  return iniciarServicio();
};
let vigiaTT = null, clipTT = null;
const iniciarServicio = () => { respaldo.restaurarFaltantes().then(t => { if (t.length) console.log(`Índice restaurado de Drive: ${t.length} archivos`); }).catch(() => {}).then(respaldarYa); setInterval(respaldarYa, 3600e3).unref(); limpiarCaducadosYa(); setInterval(limpiarCaducadosYa, 3600e3).unref();
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID && !process.env.SIN_TELEGRAM) {
    // Control remoto: pedir videos con un link, aprobar carpetas y reparto, recibir el video listo o el fallo, /estado.
    let fotosP = null; // caras por fotos que ella manda (gestor/fotosPersona.js)
    const control = require('./telegramControl').crearControl({ trabajos, guardar: guardarTrabajos, enviar: (m, c) => bot.enviar(m, c), accion: pedirPropio, leer: async ruta => { const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; },
      canales: () => Object.values(canales.cargar()).map(f => ({ ...f, clave: canales.normalizar(f.nombre), hermano: f.hermano ? canales.normalizar(f.hermano) : null, monetiza: f.monetiza !== false })), ficha: n => leerJ(path.join(dirNoticia(n), 'guion.json')), renders: path.join(G.DM, 'renders'), estadoArchivo: path.join(G.DM, 'gestor', 'telegram-control.json'), archivar: process.env.SIN_ARCHIVO_AL_TERMINAR ? null : async archivo => { const A = require('../archivo/archivador'); for (let i = 0; i < 30 && !(await A.salud()); i++) { await archivoTG.encender(); await new Promise(z => setTimeout(z, 2000)); } return A.archivarRender(G.DM, archivo, { log: (...a) => anotar(...a) }); }, info: u => require('../envivo/grabar').infoDe(u), log: (...a) => anotar(...a) });
    const bot = botTG = require('./telegramBot').crearBot({ token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID, trabajos, guardar: guardarTrabajos, alBoton: async (...a) => await avisosEV.alBoton(...a) || (vigiaTT && await vigiaTT.alBoton(...a)) || control.alBoton(...a), alMensaje: async m => (fotosP && await fotosP.alMensaje(m)) || await avisosEV.alMensaje(m) || await control.alMensaje(m) || Boolean(vigiaTT && await vigiaTT.alRespuesta(m, id => bot.raiz(id))), estadoArchivo: path.join(G.DM, 'gestor', 'telegram.json'), log: (...a) => anotar(...a),
      leerGuiones: t => t.nombres.map(n => { const g = leerJ(path.join(dirNoticia(n), 'guion.json')); if (!g) throw new Error('no encuentro el guion de ' + n); return { nombre: n, canal: g.canal, titulo: g.titulo, voz: vozDe(g), script: g.borrador || require('../envivo/noticiaCita').guionMarcado(g), error: DG.ver(dirNoticia(n)).error, palabras: g.palabras, cita: g.cita ? (g.cita.partes ? 'partes' : true) : false }; }),
      accion: pedirPropio });
    { const tok = process.env.TELEGRAM_BOT_TOKEN, oculto = e => String(e && e.message || e).split(tok).join('***');
      const bajar = async id => { try { const j = await (await fetch(`https://api.telegram.org/bot${tok}/getFile?file_id=${encodeURIComponent(id)}`)).json(); if (!j.ok) throw new Error(j.description || 'getFile'); const r = await fetch(`https://api.telegram.org/file/bot${tok}/${j.result.file_path}`); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); } catch (e) { throw new Error(oculto(e)); } };
      fotosP = require('./fotosPersona').crearFotosPersona({ DM: G.DM, enviar: (m, c) => bot.enviar(m, c), bajar, log: (...a) => anotar(...a),
        carpetaDe: n => { try { return require('../edl/protocoloCarpetas').carpetaDeNombre(n, G.carpetasBiblioteca(), require('../edl/aliasPersonas').cargar().alias); } catch { return null; } } });
      setInterval(() => fotosP.pedirFaltantes().catch(e => anotar('Caras: ' + e.message)), 600e3).unref(); setTimeout(() => fotosP.pedirFaltantes().catch(() => {}), 90e3).unref(); }
    // Vigía de TikTok de chismes (gestor/vigiaTikTok.js): videos nuevos → tarjeta con resumen, «Versionar» e historias de Instagram.
    // VIGIA_TIKTOK=aviso (2026-12-27): ya no pregunta cada 40 min; mira una cuenta solo cuando el celular virtual recibe su notificación
    const porAviso = process.env.VIGIA_TIKTOK === 'aviso';
    if (!process.env.SIN_VIGIA_TIKTOK || porAviso) {
      const { execFile } = require('child_process'), FI = require('../edl/fotoInstagram');
      vigiaTT = require('./vigiaTikTok').crearVigia({ DM: G.DM, enviar: (m, c) => bot.enviar(m, c), log: (...a) => { anotar(...a); console.log(...a); },
        cuentas: (process.env.TIKTOK_VIGIA || 'soyeddynieblas,dayanechrissel').split(',').map(x => x.trim().replace(/^@/, '')).filter(Boolean), ...(porAviso ? { cada: Infinity } : {}),
        lanzar: (args, logF) => { const fd = fs.openSync(logF, 'a'); const h = lanzarOculto(process.execPath, ['-r', 'dotenv/config', path.join(RAIZ, 'scripts', 'tiktok-analizar.js'), ...args], { cwd: RAIZ, salida: fd, env: { ...process.env, COSTO_TRABAJO: '', COSTO_ETIQUETA: 'tiktok' } }); fs.closeSync(fd); return h.pid; },
        vivo: pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } },
        historias: (u, dir) => new Promise(ok => { const py = FI.python(); if (!py) return ok({ ok: false, error: 'no hay Python con gallery-dl' }); execFile(py, [path.join(RAIZ, 'scripts', 'ig-historias.py'), u, dir, '12'], { timeout: 360000, windowsHide: true }, (e, out) => { try { ok(JSON.parse(String(out).trim().split('\n').pop())); } catch { ok({ ok: false, error: e ? String(e.message).slice(0, 150) : 'sin respuesta' }); } }); }),
        buscarCuenta: n => FI.buscarCuentaWeb(n),
        pedirNoticia: (url, msg, indicacion = '') => control.alMensaje({ message_id: msg, text: indicacion ? `${url}\n${indicacion}` : url }),
        // reality conocido → buscar el momento en su directo, de hora en hora hacia atrás (gestor/clipDeChisme.js)
        clipActivo: k => clipTT.activa(k), msgDe: k => (clipTT.estado().busquedas[k] || {}).msg || null,
        // ¿la pista nombra un reality que la superapp conoce? { nombre } o { nombre, sinDirecto } si no hay directo vigilado
        realityDe: texto => { const CD = require('./clipDeChisme'), f = CD.realityDe(texto, require('../envivo/ficha').leerTodas(G.DM)); if (!f) return null; return CD.directoDe(f, agendaEV.estado().canales || []) ? { nombre: f.nombre } : { nombre: f.nombre, sinDirecto: true }; },
        buscarClip: async (t, msg, k) => { let a, info = {}; try { a = JSON.parse(fs.readFileSync(path.join(t.carpeta, 'analisis.json'), 'utf8')); } catch { return null; } if (t.pistas && t.pistas.length) a.pista = t.pistas.map(p => p.texto).join(' / '); try { info = JSON.parse(fs.readFileSync(path.join(t.carpeta, 'video.info.json'), 'utf8')); } catch { /* sin ficha */ }
          const b = clipTT.iniciar({ a, publicado: info.timestamp, url: t.url, msg, clave: k, video: path.join(t.carpeta, 'video.mp4') }); if (b) await clipTT.tick(); return b; },
        cancelarClip: k => clipTT.cancelar(k),
        // Historias de una cuenta → leídas y agrupadas por tema (envivo/grupoHistorias.js); cada grupo guarda lo leído para hacer el video.
        agruparHistorias: async hs => { const GH = require('../envivo/grupoHistorias'), wh = r => require('../edl/tiemposPalabras').ejecutarWhisper(r, { modelo: process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo', dispositivo: process.env.WHISPER_DEVICE || 'auto', vad: true, timeout: 900000 });
          const ls = await GH.leer(hs, { transcribir: wh, log: anotar }), gs = await GH.agrupar(ls); anotar(`Historias: ${ls.length} leída(s), ${gs.length} tema(s)`);
          return gs.map(g => ({ tema: g.tema, historias: g.historias.map(i => ({ ruta: ls[i].ruta, usuario: ls[i].usuario, persona: ls[i].persona, habla: ls[i].habla, dice: ls[i].dice, escrito: ls[i].escrito, resumen: ls[i].resumen })) })); },
        // Un grupo → video. Si alguien habla: sus historias pegadas = «en vivo» con cita y audio original; si no: noticia desde el texto literal.
        // Las historias quedan en la carpeta de la persona en la biblioteca (para futuras ediciones).
        videoDeHistorias: async (g, msg) => { const GH = require('../envivo/grupoHistorias'), FH = require('../envivo/fuenteHistoria'), h0 = g.historias[0], persona = h0.persona || '@' + h0.usuario, p = GH.plan(g.historias, persona);
          try { const HN = require('../envivo/historiasNoticia'), cd = n => { const cs = G.carpetasBiblioteca(), CO = require('../edl/clipsDeOtros'); return CO.buscarCarpeta(n, cs); }; HN.aBiblioteca(g.historias.map(h => ({ ...h, tipo: /\.(mp4|mov|webm)$/i.test(h.ruta) ? 'video' : 'foto', que: h.resumen || g.tema })), { BIB: path.join(G.DM, 'biblioteca'), carpetaDe: cd, log: anotar }); } catch (e) { anotar('Historias: no pude guardarlas en la biblioteca: ' + e.message); }
          if (p.tipo === 'texto') { await control.alMensaje({ message_id: msg, text: `${g.tema}\n\n${p.texto}` }); return { texto: true }; }
          const b = path.basename(p.hablan[0].ruta).replace(/\.[^.]+$/, ''), pegado = GH.pegar(p.hablan, path.join(G.DM, 'tmp', `${b}-g${p.hablan.length}.mp4`));
          const tr = await require('../edl/tiemposPalabras').ejecutarWhisper(pegado, { modelo: process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo', dispositivo: process.env.WHISPER_DEVICE || 'auto', vad: true, timeout: 900000 });
          const nombre = await FH.aEnVivo({ ruta: pegado, usuario: h0.usuario, persona: h0.persona }, { DM: G.DM, pais: process.env.TIKTOK_VIGIA_PAIS || 'mexico', chisme: g.tema, t: tr, texto: p.dice });
          if (pegado !== p.hablan[0].ruta) fs.rmSync(pegado, { force: true });
          if (!nombre) { await control.alMensaje({ message_id: msg, text: `${g.tema}\n\n${p.indicacion}` }); return { texto: true }; }
          const r = await pedirPropio('/api/envivo-noticia', { envivo: nombre, cita: 'cita-01', persona: h0.persona || '', gemelo: true, instruccion: `Tema: ${g.tema}. Versión con la fuente original: ${persona} lo contó en sus historias de Instagram.\n${p.indicacion}`.slice(0, 1800) });
          return { envivo: nombre, trabajo: r.id }; },
        // Fuente original: la historia que muestra el TikTok, con su audio, como cita (envivo/fuenteHistoria.js).
        fuenteDe: async (t, todas) => {
          const FH = require('../envivo/fuenteHistoria'), ms = await FH.buscar(path.join(t.carpeta, 'video.mp4'), todas, { log: anotar }); if (!ms.length) return null;
          const a = leerJ(path.join(t.carpeta, 'analisis.json')) || {}, h = ms[0];
          const tr = await require('../edl/tiemposPalabras').ejecutarWhisper(h.ruta, { modelo: process.env.WHISPER_MODELO_ENVIVO || 'large-v3-turbo', dispositivo: process.env.WHISPER_DEVICE || 'auto', vad: true, timeout: 900000 }).catch(() => ({ palabras: [] }));
          const l = await FH.leer(h, tr, { chisme: a.chisme || '' }); anotar(`Fuente: @${h.usuario} ${l.habla ? 'habla' : 'no habla'}${l.escrito ? '; escrito: ' + l.escrito.slice(0, 80) : ''}`);
          // escrito en pantalla (o nada que oír): se versiona normal con sus palabras textuales; la historia queda para graficar
          if (!l.habla) return { ...h, ...l };
          const nombre = await FH.aEnVivo(h, { DM: G.DM, pais: process.env.TIKTOK_VIGIA_PAIS || 'mexico', chisme: a.chisme || '', t: tr, texto: l.dice });
          if (!nombre) return { ...h, ...l };
          const r = await pedirPropio('/api/envivo-noticia', { envivo: nombre, cita: 'cita-01', persona: h.persona || '', gemelo: true, instruccion: `Versión con la fuente original: ${h.persona || '@' + h.usuario} lo dijo en su propia historia de Instagram. Contexto (de un TikTok): ${a.chisme || ''} ${a.resumen || ''}`.slice(0, 1500) });
          return { ...h, envivo: nombre, trabajo: r.id };
        },
        carpetaDe: nombre => { const cs = G.carpetasBiblioteca(), CO = require('../edl/clipsDeOtros'), AL = require('../edl/aliasPersonas'); const c = CO.buscarCarpeta(nombre, cs); if (c) return c; const a = AL.cargar().alias[CO.norm(nombre)]; return a && cs.includes(a.carpeta || a) ? (a.carpeta || a) : null; },
        indexar: c => { const fd = fs.openSync(path.join(G.DM, 'tiktok', 'indexar.log'), 'a'); lanzarOculto(process.execPath, ['-r', 'dotenv/config', path.join(RAIZ, 'scripts', 'biblioteca-indexar-nuevos.js'), c], { cwd: RAIZ, salida: fd, env: { ...process.env, COSTO_TRABAJO: '', COSTO_ETIQUETA: 'historias' } }); fs.closeSync(fd); } });
      clipTT = require('./clipDeChisme').crearBuscadorClip({ DM: G.DM, agenda: agendaEV, enviar: (m, c) => bot.enviar(m, c), versionarNormal: (url, msg) => control.alMensaje({ message_id: msg, text: url }),
        // Momento hallado: la noticia sale sola con la cita más fuerte del tramo y lo que contó el TikTok.
        hacerNoticia: async (g, b) => { const c = leerJ(path.join(G.DM, 'en-vivos', g.carpeta, 'citas.json')), huella = b.mejor && b.mejor.huella, l = ((c && c.citas) || []).slice().sort((p, q) => huella ? Math.abs(p.t0 - 60) - Math.abs(q.t0 - 60) : (q.puntaje || 0) - (p.puntaje || 0) || Math.abs(p.t0 - 60) - Math.abs(q.t0 - 60)); if (!l.length) return null; const r = await pedirPropio('/api/envivo-noticia', { envivo: g.carpeta, cita: l[0].id, instruccion: b.instruccion, gemelo: true }); return { ...r, cita: l[0] }; }, log: (...a) => { anotar(...a); console.log(...a); } });
      setInterval(() => clipTT.tick().catch(e => anotar('Clip:', e.message)), 60e3).unref();
      const tickTT = () => vigiaTT.tick().catch(e => anotar('Vigía TikTok:', e.message)); setTimeout(tickTT, 30000).unref(); setInterval(tickTT, 60e3).unref();
      if (porAviso) { // una consulta al llegar el aviso y otra a los 5 min (a veces el video tarda en aparecer en su perfil)
        const avisos = require('./avisosAndroid').crearAvisos({ cuentas: (process.env.TIKTOK_VIGIA || 'soyeddynieblas,dayanechrissel').split(',').map(x => x.trim().replace(/^@/, '')).filter(Boolean),
          alAviso: async c => { vigiaTT.aviso(c); setTimeout(() => vigiaTT.aviso(c), 5 * 60e3).unref(); }, log: (...a) => { anotar(...a); console.log(...a); } });
        const tickAv = () => avisos.tick().catch(e => anotar('Avisos:', e.message)); setTimeout(tickAv, 20000).unref(); setInterval(tickAv, 60e3).unref();
        console.log('Vigía TikTok: por aviso del celular virtual (sin consultas cada 40 min)');
      }
    }
    setInterval(() => bot.revisar().catch(e => anotar('Telegram:', e.message)), 5000).unref(); setInterval(() => control.revisar(), 5000).unref(); control.comandos(); bot.bucle(); console.log('Bot de Telegram activo: los guiones por aprobar llegan también al teléfono');
  }
  if (!process.env.SIN_AGENDA) { const tickEV = () => agendaEV.tick().catch(e => anotar('Agenda:', e.message)).then(() => despiertoEV.poner(agendaEV.necesitaDespierta())); setTimeout(tickEV, 15000).unref(); setInterval(tickEV, 60e3).unref(); process.on('exit', () => despiertoEV.poner(false)); }
  if (!process.env.SIN_DISCO) { setTimeout(() => archivoTG.encender().catch(() => {}), 8000).unref(); setInterval(() => archivoTG.encender().catch(() => {}), 120e3).unref(); }
  if (!process.env.SIN_SELECTOR) { setTimeout(() => encenderSelector().catch(() => {}), 5000).unref(); setInterval(() => encenderSelector().catch(() => {}), 30e3).unref(); }
  // Control remoto por Railway (remoto/servidor.js): la PC se conecta hacia el puente; sin REMOTO_URL no hace nada.
  if (process.env.REMOTO_URL) require('./remoto').conectar({ url: process.env.REMOTO_URL, token: process.env.REMOTO_TOKEN, puerto: PUERTO, log: (...a) => anotar(...a) });
  setInterval(() => compartir.limpiar(), 6 * 3600e3).unref();
  const despachoEV = () => { try { const r = despacharEV(); if (r.borradas.length || r.mb) anotar(`Despacho: ${r.borradas.length} en vivos, ${r.mb} MB liberados`); } catch (e) { anotar('Despacho:', e.message); } };
  setTimeout(despachoEV, 120e3).unref(); setInterval(despachoEV, 3600e3).unref();
  setTimeout(() => { for (const t of trabajos) try { previaDeTrabajo(t, 'al abrir el gestor'); } catch { /* opcional */ } }, 20e3).unref();
  const srv = app.listen(PUERTO, '127.0.0.1', () => console.log(`Superapp lista: http://127.0.0.1:${PUERTO}  (Selector en http://127.0.0.1:8765)`));
  srv.on('error', e => { anotar('No pude abrir el puerto', PUERTO, e); console.error(e.code === 'EADDRINUSE' ? `El puerto ${PUERTO} ya está ocupado: ¿hay otro gestor abierto?` : e); process.exit(1); });
  return srv; };
if (require.main === module) iniciar();
module.exports = { app, iniciar, encolar, trabajos };
