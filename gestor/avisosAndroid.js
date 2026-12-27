// AVISOS DEL CELULAR VIRTUAL (pedido de ella, 2026-12-27): el vigía de TikTok gastaba el cupo preguntando cada 40 min (salía el 429 en el
// Selector). Ahora el celular virtual de escaneo (C:\Android, cuenta de escaneo con la campanita de Eddy y Dayane) recibe las
// notificaciones de TikTok como cualquier teléfono y la PC solo las LEE por adb, sin tocar TikTok. Cuando una nombra a una cuenta
// vigilada, se le pide al vigía que mire ESA cuenta (una consulta por aviso, no cada 40 min).
const { execFile } = require('child_process');
const crypto = require('crypto');

const PKG = 'com.zhiliaoapp.musically';
const ADB = process.env.ADB_BIN || 'C:\\Android\\sdk\\platform-tools\\adb.exe';
// cómo aparecen en el aviso: el @ o el nombre que muestran
const NOMBRES = { soyeddynieblas: ['soyeddynieblas', 'eddy nieblas', 'eddy'], dayanechrissel: ['dayanechrissel', 'dayane chrissel', 'dayane'] };

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// dumpsys notification --noredact → [{ pkg, titulo, texto, clave }] (solo los de TikTok)
function leerAvisos(salida) {
  const out = [];
  for (const b of String(salida || '').split(/NotificationRecord\(/).slice(1)) {
    const pkg = (b.match(/pkg=(\S+)/) || [])[1]; if (pkg !== PKG) continue;
    const campo = k => { const m = b.match(new RegExp(`android\\.${k}=(?:String|SpannableString|CharSequence)?\\s*\\(([^\\n]*)\\)`)); return m ? m[1].trim() : ''; };
    const titulo = campo('title'), texto = campo('text') || campo('bigText');
    if (!titulo && !texto) continue;
    out.push({ pkg, titulo, texto, clave: crypto.createHash('sha1').update(titulo + '|' + texto).digest('hex').slice(0, 12) });
  }
  return out;
}

// ¿a qué cuenta vigilada se refiere el aviso? (null si a ninguna: likes, mensajes, sugerencias…)
function cuentaDe(aviso, cuentas, nombres = NOMBRES) {
  const t = norm(aviso.titulo + ' ' + aviso.texto);
  for (const c of cuentas) for (const n of [c, ...(nombres[c] || [])]) if (new RegExp(`(^|[^a-z0-9])@?${norm(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t)) return c;
  return null;
}

function crearAvisos({ cuentas, alAviso, log = () => {}, leer = () => new Promise(ok => execFile(ADB, ['shell', 'dumpsys', 'notification', '--noredact'], { timeout: 20000, windowsHide: true, maxBuffer: 32e6 }, (e, so) => ok(e ? null : so))) }) {
  const vistos = new Set(); let primera = true, sinCelular = false;
  async function tick() {
    const s = await leer();
    if (s === null) { if (!sinCelular) log('Avisos: el celular virtual no responde (ábrelo con C:\\Android\\celular-escaneo.bat)'); sinCelular = true; return []; }
    if (sinCelular) log('Avisos: el celular virtual volvió'); sinCelular = false;
    const nuevos = leerAvisos(s).filter(a => !vistos.has(a.clave)); nuevos.forEach(a => vistos.add(a.clave));
    if (primera) { primera = false; if (nuevos.length) log(`Avisos: ${nuevos.length} aviso(s) de TikTok que ya estaban; se toman como vistos`); return []; } // al arrancar no se repite lo viejo
    const hechos = [];
    for (const a of nuevos) {
      const c = cuentaDe(a, cuentas); log(`Avisos: TikTok «${(a.titulo + ' · ' + a.texto).slice(0, 120)}»${c ? ` → @${c}` : ' (no es de una cuenta vigilada)'}`);
      if (c) { hechos.push(c); try { await alAviso(c, a); } catch (e) { log('Avisos: ' + e.message); } }
    }
    return hechos;
  }
  return { tick };
}

module.exports = { crearAvisos, leerAvisos, cuentaDe, NOMBRES };
