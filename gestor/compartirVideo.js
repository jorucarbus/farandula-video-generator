// Ver un video cuando no se está en la PC: el control remoto no los reproduce, así que la PC lo manda
//  - a Telegram (al chat del bot), o
//  - a una carpeta temporal de Google Drive (la de Drive para escritorio: se sube sola y aparece en la compu del trabajo). Se borra a los 3 días.
// `src` es la misma dirección que usa la página para el video (/video?ruta=…, /api/envivo-recorte?…): se pide a la propia Superapp.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

const MAX_TELEGRAM = 49 * 1048576, DIAS = 3;

function nombreDe(src) {
  const u = new URL(src, 'http://x'), p = u.searchParams;
  const base = p.get('ruta') ? path.basename(p.get('ruta')) : [p.get('nombre'), p.get('d'), p.get('id')].filter(Boolean).join('-') || path.basename(u.pathname) || 'video';
  return base.replace(/\.(mp4|mov|webm|mkv)$/i, '').replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 90) + '.mp4';
}

function crearCompartir({ puerto, carpetaDrive, enviarTelegram, log = () => {}, ahora = () => Date.now() }) {
  async function traer(src, destino) {
    if (!/^\/(?!\/)/.test(String(src || ''))) throw new Error('dirección de video inválida');
    const r = await fetch(`http://127.0.0.1:${puerto}${src}`);
    if (!r.ok || !/^video\//i.test(r.headers.get('content-type') || '')) { r.body && r.body.cancel().catch(() => {}); throw new Error('no encontré ese video'); }
    await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(destino));
    return fs.statSync(destino).size;
  }
  function limpiar() {
    if (!carpetaDrive || !fs.existsSync(carpetaDrive)) return 0; let n = 0;
    for (const f of fs.readdirSync(carpetaDrive)) { const x = path.join(carpetaDrive, f); try { if (fs.statSync(x).isFile() && ahora() - fs.statSync(x).mtimeMs > DIAS * 864e5) { fs.unlinkSync(x); n++; } } catch { /* abierto en otro lado */ } }
    if (n) log(`Drive temporal: borré ${n} video(s) de más de ${DIAS} días`); return n;
  }
  return {
    nombreDe, limpiar,
    async aTelegram(src, titulo = '') {
      if (!enviarTelegram) throw new Error('el bot de Telegram no está configurado');
      const tmp = path.join(os.tmpdir(), `superapp-${process.pid}-${ahora()}.mp4`);
      try {
        const tam = await traer(src, tmp); if (tam > MAX_TELEGRAM) throw new Error(`pesa ${Math.round(tam / 1048576)} MB y Telegram acepta hasta 49 MB: usa «Pasar a Drive»`);
        await enviarTelegram('sendVideo', { caption: String(titulo || nombreDe(src)).slice(0, 1000), supports_streaming: true, _archivo: { campo: 'video', ruta: tmp } });
        return { ok: true };
      } finally { fs.rm(tmp, { force: true }, () => {}); }
    },
    async aDrive(src) {
      if (!carpetaDrive) throw new Error('falta la carpeta de Drive (REMOTO_DRIVE en el .env)');
      if (!fs.existsSync(path.dirname(carpetaDrive))) throw new Error('Google Drive para escritorio no está abierto en la PC (no encuentro ' + path.dirname(carpetaDrive) + ')');
      fs.mkdirSync(carpetaDrive, { recursive: true }); limpiar();
      const n = nombreDe(src), final = path.join(carpetaDrive, n), tmp = final + '.parcial';
      try { await traer(src, tmp); fs.renameSync(tmp, final); } finally { fs.rm(tmp, { force: true }, () => {}); } // Drive no sube el archivo a medias
      return { ok: true, nombre: n, carpeta: path.basename(carpetaDrive) };
    },
  };
}

module.exports = { crearCompartir, nombreDe };
