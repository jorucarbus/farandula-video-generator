// Caras SIN adivinar (pedido de ella 2026-12-27): el motor ya no busca la cara en Instagram ni en Wikipedia ni se la pregunta a Gemini.
// Si falta, la anota en data-motor/personas/faltan-caras.json y el gestor se la pide a ella por Telegram; ella manda 2-3 fotos y la PC
// (herramientas/cara_fotos.py: OpenCV, local y gratis) elige la cara que se repite y la deja APROBADA (mismo formato que edl/carasAprobadas.js).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), DIR = path.join(DM, 'personas');
// el registro de faltantes se lee en cada llamada (las pruebas fijan DATA_MOTOR_DIR); durante `node --test` sin esa variable no se escribe nada
const dirFaltan = () => path.join(process.env.DATA_MOTOR_DIR || DM, 'personas'), fFaltan = () => path.join(dirFaltan(), 'faltan-caras.json');
const apagado = () => Boolean(process.env.NODE_TEST_CONTEXT && !process.env.DATA_MOTOR_DIR);
const leerJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

// fotos: rutas → { ok, foto, rostro, mira, fotos, coinciden } | { ok: false, error }
// fuentes (opcional): de qué link sale cada foto; la cara tiene que repetirse en fuentes DISTINTAS
function desdeFotos(fotos, { correr = null, fuentes = null } = {}) {
  const pedido = path.join(require('os').tmpdir(), `cara-fotos-${process.pid}-${Date.now()}.json`); fs.writeFileSync(pedido, JSON.stringify({ fotos, ...(fuentes ? { fuentes } : {}) }));
  try {
    const py = require('../herramientas/python').pyRostros();
    const out = correr ? correr(pedido) : execFileSync(py.cmd, [...py.pre, path.join(__dirname, '..', 'herramientas', 'cara_fotos.py'), pedido], { encoding: 'utf8', timeout: 180000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(String(out).trim().split('\n').pop());
  } catch (e) { return { ok: false, error: 'no pude revisar las fotos: ' + String(e.message).slice(0, 120) }; } finally { fs.rmSync(pedido, { force: true }); }
}

// La deja aprobada: data-motor/personas/<slug>.jpg + <slug>.rostro.json (slug de la carpeta si la tiene; si no, del nombre).
function aprobar(nombre, carpeta, r) {
  const P = require('./personas'), s = P.slug(carpeta ? String(carpeta).replace(/_/g, ' ') : nombre); fs.mkdirSync(DIR, { recursive: true });
  const ext = path.extname(r.foto).toLowerCase() === '.png' ? '.png' : '.jpg', dest = path.join(DIR, s + '.jpg');
  if (ext === '.png') execFileSync(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-v', 'error', '-i', r.foto, '-q:v', '2', dest], { windowsHide: true }); else fs.copyFileSync(r.foto, dest);
  fs.writeFileSync(path.join(DIR, s + '.rostro.json'), JSON.stringify({ rostro: r.rostro, mira: r.mira || 'frente', aprobada: new Date().toISOString().slice(0, 10), origen: `fotos de ella (${r.coinciden}/${r.fotos} coinciden)` }, null, 1));
  for (const f of [`${s}.ninguna.json`, `${s}.fuente.json`, `${s}_circulo.jpg`, `${s}_protagonista.jpg`]) fs.rmSync(path.join(DIR, f), { force: true });
  if (s !== P.slug(nombre)) for (const f of [`${P.slug(nombre)}.fuente.json`, `${P.slug(nombre)}_circulo.jpg`]) fs.rmSync(path.join(DIR, f), { force: true });
  quitarFalta(nombre);
  return { foto: dest, slug: s };
}

// Registro de caras que faltan (lo leen los scripts hijos y el gestor): { norm(nombre): { nombre, carpeta, motivo, desde, pedida } }
const clave = n => require('./personas').normalizar(n);
function faltaCara(nombre, { carpeta = null, motivo = '' } = {}) {
  try {
    if (apagado()) return; const r = leerJ(fFaltan(), {}), k = clave(nombre); if (!k) return;
    r[k] = { ...(r[k] || { desde: new Date().toISOString() }), nombre, carpeta: carpeta || (r[k] && r[k].carpeta) || null, motivo: motivo || (r[k] && r[k].motivo) || '' };
    fs.mkdirSync(dirFaltan(), { recursive: true }); fs.writeFileSync(fFaltan(), JSON.stringify(r, null, 1));
  } catch { /* nunca frena un video */ }
}
function quitarFalta(nombre) { try { if (apagado()) return; const r = leerJ(fFaltan(), {}), k = clave(nombre); if (r[k]) { delete r[k]; fs.writeFileSync(fFaltan(), JSON.stringify(r, null, 1)); } } catch { /* opcional */ } }
const faltan = () => leerJ(fFaltan(), {});
function marcarPedida(nombre, msg) { if (apagado()) return; const r = leerJ(fFaltan(), {}), k = clave(nombre); if (!r[k]) return; r[k].pedida = new Date().toISOString(); r[k].msg = msg; fs.writeFileSync(fFaltan(), JSON.stringify(r, null, 1)); }

module.exports = { desdeFotos, aprobar, faltaCara, quitarFalta, faltan, marcarPedida, fFaltan };
