// Sesión de YouTube del Firefox de la superapp (2026-12-16).
//
// Por qué: YouTube a veces responde "Sign in to confirm you're not a bot" a yt-dlp, y entonces no salen
// tomas ni comentarios de YouTube. Con una cuenta SECUNDARIA iniciada en el Firefox de la superapp (el
// mismo perfil donde ya están Instagram, TikTok, Facebook y X), yt-dlp usa esa sesión.
//
// Solo se pasan las cookies cuando: la URL es de YouTube y el perfil tiene la sesión iniciada. Así nada
// cambia mientras no se inicie sesión. Las cookies nunca se copian ni se muestran: yt-dlp las lee del perfil.
// YT_SESION=0 lo apaga.
const fs = require('fs'), path = require('path'), os = require('os');

const PERFIL = process.env.SELECTOR_PERFIL_FIREFOX || path.join(__dirname, '..', '..', 'superapp-firefox-perfil');
const COOKIES_SESION = ['LOGIN_INFO', 'SAPISID', '__Secure-3PSID'];
const esYouTube = url => /(^|\/\/|\.)(youtube\.com|youtu\.be)(\/|$)/i.test(String(url || ''));

// { ok, mensaje } leyendo una COPIA de cookies.sqlite (Firefox lo tiene bloqueado mientras está abierto).
function estado({ perfil = PERFIL } = {}) {
  const db = path.join(perfil, 'cookies.sqlite');
  if (!fs.existsSync(db)) return { ok: false, mensaje: 'No encuentro el Firefox de la superapp (ábrelo con INICIAR-SUPERAPP.bat).' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sesion-yt-'));
  try {
    const copia = path.join(tmp, 'c.sqlite');
    fs.copyFileSync(db, copia);
    if (fs.existsSync(db + '-wal')) fs.copyFileSync(db + '-wal', copia + '-wal');
    const { DatabaseSync } = require('node:sqlite');
    const c = new DatabaseSync(copia);
    const nombres = c.prepare(`SELECT DISTINCT name FROM moz_cookies WHERE host LIKE '%youtube.com' AND name IN (${COOKIES_SESION.map(() => '?').join(',')})`).all(...COOKIES_SESION).map(f => f.name);
    const total = c.prepare(`SELECT COUNT(*) AS n FROM moz_cookies WHERE host LIKE '%youtube.com'`).get().n;
    c.close();
    if (nombres.length) return { ok: true, mensaje: `✔ Sesión de YouTube encontrada en el Firefox de la superapp (${total} cookies).` };
    return { ok: false, mensaje: total ? `✖ Hay ${total} cookies de YouTube, pero NO la de sesión iniciada. Entra a youtube.com e inicia sesión (cuenta secundaria).` : '✖ No hay cookies de YouTube. Entra a youtube.com en el Firefox de la superapp e inicia sesión (cuenta secundaria).' };
  } catch (e) {
    return { ok: false, mensaje: 'No pude leer las cookies del Firefox de la superapp: ' + String(e.message).slice(0, 200) };
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }
}

let cache = null;
function iniciada() {
  if (!cache || Date.now() - cache.t > 10 * 60e3) cache = { t: Date.now(), ok: estado().ok };
  return cache.ok;
}

// Argumentos extra de yt-dlp para ESTA url: [] si no es YouTube o no hay sesión.
function args(url) {
  if (process.env.YT_SESION === '0' || process.env.NODE_TEST_CONTEXT || !esYouTube(url)) return [];
  return iniciada() ? ['--cookies-from-browser', 'firefox:' + PERFIL] : [];
}

module.exports = { args, estado, esYouTube, PERFIL, COOKIES_SESION };
