// Tomas de paso de una persona (edl/tomasDePaso.js): busca en YouTube, TikTok e Instagram, corta los planos limpios donde SE CONFIRMA
// su cara, los guarda en data-motor/tomas/<Carpeta>/, los sube a su carpeta de Drive (la crea si no existe) e indexa.
// Uso: node scripts/tomas-de-paso.js --persona "Nombre Apellido" [--carpeta Nombre_Apellido] [--videos 3] [--sin-subir]
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), os = require('os');
const T = require('../edl/tomasDePaso'), FI = require('../edl/fotoInstagram'), P = require('../edl/personas');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..'), DM = path.join(RAIZ, 'data-motor');
const persona = arg('--persona'); if (!persona) { console.error('uso: tomas-de-paso.js --persona "Nombre"'); process.exit(1); }
const carpeta = require('../edl/subirFamosos').nombreDeCarpeta(arg('--carpeta') || persona), MAXV = Number(arg('--videos', 5));
const log = (...a) => console.log(...a);
// Por defecto lo hace la PC (juez local: OpenCV + OCR de Windows, sin Gemini; pedido de ella 2026-12-27). TOMAS_GEMINI=1 vuelve al juez de Gemini.
const conGemini = process.env.TOMAS_GEMINI === '1', g = conGemini ? require('../gemini') : null, llamar = (p, u) => g.llamarJSON(p, u, g.TAREAS.historias);
// juez de la PC: 3 cuadros por plano; el plano sirve solo si los 3 sirven (letras: la peor de las 3)
const juezPC = async (refRuta, v, ts) => { const PQ = [0.25, 0.5, 0.75], rutas = ts.flatMap((t, i) => PQ.map((q, k) => aJpg(['-ss', String(+(t.a + (t.b - t.a) * q).toFixed(2)), '-i', v.ruta], path.join(path.dirname(v.ruta), `cuadro-${v.fuente}-${v.id}-${i}-${k}.jpg`))));
  const js = await T.juzgarLocal(refRuta, rutas), orden = ['ninguna', 'borde', 'encima'];
  return ts.map((_, i) => { const tres = js.slice(i * PQ.length, (i + 1) * PQ.length); return { ...tres[1], es: tres.every(j => j.es), sola: tres.every(j => j.sola), limpia: tres.every(j => j.limpia), nitida: tres.filter(j => j.nitida).length >= 2, despejada: tres.filter(j => j.despejada).length >= 2, vertical: tres.every(j => j.vertical), letras: orden[Math.max(...tres.map(j => orden.indexOf(j.letras)))] }; }); };
const aJpg = (f, o, ancho = 720) => { require('child_process').execFileSync(T.FFMPEG || 'ffmpeg', ['-y', '-v', 'error', ...f, '-vf', `scale=${ancho}:-2`, '-frames:v', '1', o], { windowsHide: true, timeout: 60000 }); return o; };
const b64 = (f, ancho = 360) => { const o = path.join(os.tmpdir(), `cuadro-${process.pid}-${Math.random().toString(36).slice(2)}.jpg`); try { require('child_process').execFileSync(T.FFMPEG || 'ffmpeg', ['-y', '-v', 'error', ...f, '-vf', `scale=${ancho}:-2`, '-frames:v', '1', o], { windowsHide: true, timeout: 60000 }); return fs.readFileSync(o).toString('base64'); } finally { fs.rmSync(o, { force: true }); } };

(async () => {
  // 1) cara de referencia: la aprobada; si no, la de su Instagram (la que se repite en sus fotos)
  let ref = P.fotoAprobada(persona, carpeta), igUsuario = null;
  const regIG = (() => { try { return JSON.parse(fs.readFileSync(path.join(DM, 'instagram-personas.json'), 'utf8'))[FI.norm ? FI.norm(persona) : T.norm(persona)] || {}; } catch { return {}; } })();
  igUsuario = regIG.usuario || T.deReg(persona).instagram || null;
  if (!ref && process.env.TOMAS_GEMINI === '1') { const fi = await FI.fotoDeInstagram({ nombre: persona }, { log }).catch(() => null); if (fi) ref = { ruta: fi.ruta, an: fi.an }; igUsuario = igUsuario || (() => { try { return JSON.parse(fs.readFileSync(path.join(DM, 'instagram-personas.json'), 'utf8'))[T.norm(persona)].usuario; } catch { return null; } })(); }
  if (!ref) { require('../edl/caraLocal').faltaCara(persona, { carpeta, motivo: 'tomas de paso' }); throw new Error(`no tengo la cara de ${persona}: te la pido por Telegram (mándame 2-3 fotos suyas) o apruébala en Caras; sin eso no guardo tomas`); }
  const refB64 = conGemini ? b64(['-i', ref.ruta], 720) : null;
  log(`Cara de referencia: ${path.relative(RAIZ, ref.ruta)}`);

  // 2) candidatos: primero lo ya registrado (su canal, su TikTok), luego búsqueda; Gemini barato elige dónde sale en cámara
  let reg = T.deReg(persona); const ttUsuario = reg.tiktok || igUsuario;
  // TikTok no deja leer un perfil por su nombre: con el link de UN video suyo se saca el código del perfil y queda registrado
  // yt-dlp ya lee el perfil con el @: de ahí sale el código, sin pedirle a ella un link de video
  if (ttUsuario && !T.secDe(ttUsuario, reg)) {
    try { const e = (await T.listar('https://www.tiktok.com/@' + ttUsuario, { cookies: T.COOKIES_TT, fin: 1 }))[0]; const j = e && e.channel_id ? e : null;
      if (j) { reg = T.anotar(persona, x => { x.tiktokSec = j.channel_id; }); log('TikTok: código del perfil leído de @' + ttUsuario + ' y registrado'); } } catch (e) { log('TikTok: no pude leer el perfil @' + ttUsuario + ' (' + String(e.message).slice(0, 80) + ')'); }
  }
  if (ttUsuario && !T.secDe(ttUsuario, reg) && reg.tiktokVideo) {
    try { const j = JSON.parse(await T.correr(T.YTDLP || 'yt-dlp', ['-J', '--no-warnings', ...(fs.existsSync(T.COOKIES_TT) ? ['--cookies', T.COOKIES_TT] : []), reg.tiktokVideo], { timeout: 120000 }));
      if (j.channel_id) { reg = T.anotar(persona, x => { x.tiktokSec = j.channel_id; }); log('TikTok: código del perfil sacado del video y registrado'); } } catch (e) { log('TikTok: no pude leer el video (' + e.message + ')'); }
  }
  const cands = [...await T.deYouTube(persona, reg), ...await T.deTikTok(ttUsuario, reg)];
  log(`Candidatos: ${cands.length} (YouTube${reg.youtube ? ' + su canal ' + reg.youtube.canal : ''}${ttUsuario ? (T.secDe(ttUsuario, reg) ? ', TikTok @' + ttUsuario : `, TikTok @${ttUsuario} sin código de perfil: pega el link de un video suyo en Artistas`) : ''})`);
  const elegidos = conGemini ? await T.elegirVideos(persona, cands, { llamar, max: MAXV, usados: reg.usados || [] }) : T.elegirLocal(persona, cands, { max: MAXV, usados: reg.usados || [] });
  // fuentes que quedan sin probar después de esta vuelta (protocolo de carpetas: si no queda nada y no salió nada, la persona está agotada)
  const libres = Math.max(0, new Set(cands.filter(c => !(reg.usados || []).includes(c.fuente + ':' + c.id)).map(c => c.id)).size - elegidos.length);
  const dirTmp = path.join(DM, 'tmp', 'tomas-' + process.pid), dirSal = path.join(DM, 'tomas', carpeta); fs.mkdirSync(dirTmp, { recursive: true }); fs.mkdirSync(dirSal, { recursive: true });
  const videos = [];
  for (const c of elegidos) {
    const o = path.join(dirTmp, `${c.fuente}-${c.id}.mp4`);
    try { await T.correr(T.YTDLP || 'yt-dlp', ['-f', 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b', '-S', 'res:1080', '--merge-output-format', 'mp4', '--no-playlist', '--no-warnings', ...(c.fuente === 'tiktok' && fs.existsSync(T.COOKIES_TT) ? ['--cookies', T.COOKIES_TT] : require('../edl/sesionYoutube').args(c.url)), '-o', o, c.url], { timeout: 900000 }); videos.push({ ...c, ruta: o }); log(`  bajado: ${c.fuente} «${c.titulo.slice(0, 60)}»`); }
    catch (e) { log(`  no se pudo bajar ${c.url}: ${e.message}`); }
  }
  // Instagram: sus reels (si se conoce la cuenta)
  if (igUsuario && !(reg.usados || []).includes('instagram:reels-' + new Date().toISOString().slice(0, 10))) {
    const py = FI.python && FI.python();
    if (py) { try { const out = await T.correr(py, [path.join(RAIZ, 'scripts', 'ig-reels.py'), igUsuario, path.join(dirTmp, 'ig'), '4'], { timeout: 700000 }); const j = JSON.parse(out.trim().split('\n').pop()); (j.videos || []).filter(v => !(reg.usados || []).includes('instagram:' + path.basename(v, '.mp4'))).forEach(v => videos.push({ fuente: 'instagram', id: path.basename(v, '.mp4'), url: `https://www.instagram.com/${igUsuario}/`, titulo: 'reel', canal: '@' + igUsuario, ruta: v })); log(`  Instagram @${igUsuario}: ${(j.videos || []).length} reel(s)${j.ok ? '' : ' · ' + j.error}`); } catch (e) { log('  Instagram: ' + e.message); } }
  }
  // X: los videos de su pestaña Multimedia (si se conoce la cuenta), una vez al día como Instagram
  const hoyD = new Date().toISOString().slice(0, 10), xUsuario = reg.x;
  if (xUsuario && !(reg.usados || []).includes('x:media-' + hoyD)) {
    const py = FI.python && FI.python();
    if (py) { try { const out = await T.correr(py, [path.join(RAIZ, 'scripts', 'x-videos.py'), xUsuario, path.join(dirTmp, 'x'), '4'], { timeout: 700000 }); const j = JSON.parse(out.trim().split('\n').pop()); (j.videos || []).filter(v => !(reg.usados || []).includes('x:' + path.basename(v, '.mp4'))).forEach(v => videos.push({ fuente: 'x', id: path.basename(v, '.mp4'), url: `https://x.com/${xUsuario}`, titulo: 'video de X', canal: '@' + xUsuario, ruta: v })); log(`  X @${xUsuario}: ${(j.videos || []).length} video(s)${j.ok ? '' : ' · ' + j.error}`); } catch (e) { log('  X: ' + e.message); } }
  }
  // Facebook: no deja listar un perfil; se bajan los links de videos que se pegaron en Artistas (cada uno una sola vez)
  for (const u of (reg.facebookVideos || []).filter(u => !(reg.usados || []).includes('facebook:' + T.idFb(u))).slice(0, 4)) {
    const id = T.idFb(u), o = path.join(dirTmp, `facebook-${id}.mp4`), ck = path.join(path.dirname(T.COOKIES_TT), 'cookies_fb.txt');
    try { await T.correr(T.YTDLP || 'yt-dlp', ['-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--merge-output-format', 'mp4', '--no-playlist', '--no-warnings', ...(fs.existsSync(ck) ? ['--cookies', ck] : []), '-o', o, u], { timeout: 600000 }); if (fs.existsSync(o)) videos.push({ fuente: 'facebook', id, url: u, titulo: 'video de Facebook', canal: reg.facebook || 'Facebook', ruta: o }); }
    catch (e) { log(`  Facebook: no se pudo bajar ${u}: ${String(e.message).slice(0, 120)}`); }
  }
  // una sola visita al día a cada perfil (antes la marca de Instagram se consultaba pero nunca se escribía)
  const visitas = [igUsuario && 'instagram:reels-' + hoyD, xUsuario && 'x:media-' + hoyD].filter(Boolean);
  if (visitas.length) T.anotar(persona, x => { x.usados = [...new Set([...(x.usados || []), ...visitas])].slice(-300); });
  if (reg.facebook && !(reg.facebookVideos || []).length) log(`  Facebook ${reg.facebook}: Facebook no deja listar sus videos; pega links de videos suyos en Artistas`);

  // 3) planos limpios con su cara confirmada
  const guardadas = [];
  for (const v of videos) {
    try {
      const dim = require('../edl/biblioteca').dimensiones(v.ruta), amp = T.ampliacion(dim.ancho, dim.alto);
      if (amp > T.AMPLIACION_MAX) { log(`  ${v.fuente} «${v.titulo.slice(0, 50)}»: resolución baja (${dim.ancho}x${dim.alto}, se ampliaría ${amp}×): no se usa`); continue; }
      const { dura, cortes } = await T.cortesDe(v.ruta), ts = T.tramos(cortes, dura); if (!ts.length) { log(`  ${v.fuente} ${v.id}: sin planos de 4 s o más`); continue; }
      const js = conGemini ? await T.juzgar(persona, refB64, ts.map(t => b64(['-ss', String((t.a + t.b) / 2), '-i', v.ruta])), { llamar })
        : await juezPC(ref.ruta, v, ts), // la PC mira 3 cuadros por plano (25, 50 y 75 %): un plano con un corte o con otra persona que entra se bota
         buenos = ts.filter((t, i) => T.sirve(js[i]));
      log(`  ${v.fuente} «${v.titulo.slice(0, 50)}»: ${ts.length} planos, ${js.filter(j => j.es).length} con su cara, ${buenos.length} sirven${buenos.some((t, i) => js[ts.indexOf(t)].letras === "borde") ? ` (${buenos.filter(t => js[ts.indexOf(t)].letras === "borde").length} con letras en el borde: al editar se recortan)` : ""}, ${js.filter(j => j.es && j.letras === "encima").length} botadas por letras encima`);
      for (const t of buenos.slice(0, 6)) {
        const f = path.join(dirSal, `toma-${v.fuente}-${v.id}-${Math.round(t.a)}.mp4`);
        if (!fs.existsSync(f)) await T.correr('ffmpeg', ['-y', '-v', 'error', '-ss', String(t.a), '-t', String(+(t.b - t.a).toFixed(2)), '-i', v.ruta, '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', f], { timeout: 300000 });
        guardadas.push(f);
      }
      // registro: la fuente queda anotada solo si su cara se confirmó en ese video
      T.anotar(persona, x => {
        x.usados = [...new Set([...(x.usados || []), v.fuente + ':' + v.id])].slice(-300);
        if (js.some(j => j.es)) {
          if (v.fuente === 'youtube' && v.canalUrl && T.esSuyo(v.canal, persona)) x.youtube = { canal: v.canal, url: v.canalUrl };
          if (v.fuente === 'youtube' && v.canalUrl && !T.esSuyo(v.canal, persona)) x.dondeSale = [...new Map([...(x.dondeSale || []), { canal: v.canal, url: v.canalUrl }].map(c => [c.url, c])).values()].slice(-10);
          if (v.fuente === 'tiktok') x.tiktok = v.canal.replace('@', '');
          if (v.fuente === 'instagram') x.instagram = v.canal.replace('@', '');
        }
      });
    } catch (e) { log(`  ${v.fuente} ${v.id}: ${e.message}`); }
  }
  fs.rmSync(dirTmp, { recursive: true, force: true });
  log(`\nTomas guardadas: ${guardadas.length} en ${path.relative(RAIZ, dirSal)}`);
  T.anotar(persona, x => require('../edl/protocoloCarpetas').anotarVuelta(x, { guardadas: guardadas.length, libres }));
  if (!guardadas.length) { log('Ninguna toma limpia con su cara confirmada.'); return; }
  if (process.argv.includes('--sin-subir')) return;

  // 4) a su carpeta de Drive (se crea si no existe) y al índice de la biblioteca
  const drive = require('../drive'); const r = await require('../edl/subirFamosos').subirAFamosos({ carpeta, rutas: guardadas, drive, log });
  log(`Drive: ${r.nueva ? 'carpeta NUEVA ' : ''}${r.carpeta} · ${r.subidos.length} subidas, ${r.saltados.length} ya estaban, ${r.fallos.length} fallaron`);
  await T.correr(process.execPath, ['-r', 'dotenv/config', path.join(RAIZ, 'scripts', 'biblioteca-indexar-nuevos.js'), r.carpeta], { timeout: 3600000 }).then(() => log('Indexado: listas para usarse en los videos')).catch(e => log('Indexar: ' + e.message + ' (se indexa la próxima vez que se use la carpeta)'));
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
