// CARAS APROBADAS: la cara de cada persona se aprueba UNA vez a mano (en el gestor) y se reutiliza en círculos, protagonista y miniaturas.
// Por qué: las carpetas mezclan a otras personas (en Paolo_Ladino la "mejor cara" era otro hombre, y entre las candidatas había una niña);
// sin identificar a nadie por su rostro, la única forma segura es que la dueña elija.
//   data-motor/personas/<slug>.jpg + <slug>.rostro.json   → aprobada (personas.fotoAprobada la usa antes que todo)
//   data-motor/personas/<slug>.ninguna.json               → "ninguna es": esa persona no lleva foto de su carpeta
//   data-motor/personas/candidatas/<slug>/                → cuadros candidatos (se rehacen al pedirlos)
// <slug> sale del nombre de la carpeta (Paolo_Ladino → paolo-ladino).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), DIR = path.join(DM, 'personas');
const slugCarpeta = c => require('./personas').slug(String(c || '').replace(/_/g, ' '));
const valida = c => typeof c === 'string' && /^[\w .-]{1,80}$/.test(c) && !c.includes('..');

function estado(carpeta) {
  const s = slugCarpeta(carpeta), f = path.join(DIR, `${s}.jpg`);
  if (fs.existsSync(f) && fs.existsSync(path.join(DIR, `${s}.rostro.json`))) return { estado: 'aprobada', foto: f };
  if (fs.existsSync(path.join(DIR, `${s}.ninguna.json`))) return { estado: 'ninguna' };
  return { estado: 'pendiente' };
}
const ninguna = carpeta => { const s = slugCarpeta(carpeta); try { return fs.existsSync(path.join(DIR, `${s}.ninguna.json`)); } catch { return false; } };

// Cuadros candidatos de la carpeta (los más claros con UNA cara), con su vista previa en círculo. → [{ i, circulo, origen }]
async function candidatas(carpeta, { max = 8, ffmpeg = process.env.FFMPEG_BIN || require('ffmpeg-static') } = {}) {
  if (!valida(carpeta)) throw new Error('carpeta inválida');
  const R = require('./rostroDeCarpeta'), P = require('./personas'), s = slugCarpeta(carpeta), dir = path.join(DIR, 'candidatas', s);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const out = [], meta = [];
  for (const c of R.candidatos(carpeta)) {
    if (out.length >= max) break;
    const i = out.length, cuadro = path.join(dir, `c${i}.jpg`), rostro = { cx: c.rostro.cx, cy: c.rostro.cy, r: c.rostro.r * 1.35 };
    try {
      execFileSync(ffmpeg, ['-y', '-v', 'error', '-ss', String(c.rostro.t), '-i', c.ruta, '-frames:v', '1', '-q:v', '2', cuadro]);
      await P.prepararCirculo(cuadro, { rostro, mira: 'frente' }, { lado: 'izq', salida: path.join(dir, `k${i}.jpg`) });
      out.push({ i, circulo: path.join(dir, `k${i}.jpg`), origen: `clip ${c.id} en ${c.rostro.t}s` }); meta.push({ i, rostro, origen: `${carpeta} clip ${c.id} en ${c.rostro.t}s` });
    } catch { /* se salta ese clip */ }
  }
  // la foto de Instagram ya guardada (si la hay) también es candidata
  try {
    const reg = JSON.parse(fs.readFileSync(require('./fotoInstagram').ARCHIVO, 'utf8')), k = require('./personas').normalizar(carpeta.replace(/_/g, ' ')), e = reg[k];
    if (e && e.foto && fs.existsSync(e.foto) && e.an && e.an.rostro) { const i = out.length, cuadro = path.join(dir, `c${i}.jpg`); fs.copyFileSync(e.foto, cuadro); await P.prepararCirculo(cuadro, { rostro: e.an.rostro, mira: 'frente' }, { lado: 'izq', salida: path.join(dir, `k${i}.jpg`) }); out.push({ i, circulo: path.join(dir, `k${i}.jpg`), origen: `instagram @${e.usuario}` }); meta.push({ i, rostro: e.an.rostro, origen: `instagram @${e.usuario}` }); }
  } catch { /* sin Instagram guardado */ }
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  return out;
}

function aprobar(carpeta, i) {
  if (!valida(carpeta)) throw new Error('carpeta inválida');
  const s = slugCarpeta(carpeta), dir = path.join(DIR, 'candidatas', s), meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).find(m => m.i === Number(i));
  if (!meta || !fs.existsSync(path.join(dir, `c${meta.i}.jpg`))) throw new Error('esa candidata ya no existe; vuelve a abrir las caras');
  fs.copyFileSync(path.join(dir, `c${meta.i}.jpg`), path.join(DIR, `${s}.jpg`));
  fs.writeFileSync(path.join(DIR, `${s}.rostro.json`), JSON.stringify({ rostro: meta.rostro, mira: 'frente', aprobada: new Date().toISOString().slice(0, 10), origen: meta.origen }, null, 1));
  for (const f of [`${s}.ninguna.json`, `${s}.fuente.json`, `${s}_circulo.jpg`, `${s}_protagonista.jpg`]) fs.rmSync(path.join(DIR, f), { force: true }); // lo viejo (Wikipedia, círculos hechos con otra cara) deja de valer
  return estado(carpeta);
}
function marcarNinguna(carpeta) {
  if (!valida(carpeta)) throw new Error('carpeta inválida');
  const s = slugCarpeta(carpeta); fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${s}.ninguna.json`), JSON.stringify({ fecha: new Date().toISOString().slice(0, 10) }));
  for (const f of [`${s}.jpg`, `${s}.rostro.json`]) fs.rmSync(path.join(DIR, f), { force: true });
  return estado(carpeta);
}

module.exports = { estado, candidatas, aprobar, marcarNinguna, ninguna, slugCarpeta, DIR };
