// Galería de plantillas: graba un video corto de cada plantilla (con su ejemplo) sobre una tarjeta de video de muestra,
// para que ella las vea en la superapp y las apruebe o rechace. Solo las que no tienen muestra o cambiaron (--todas = todas).
// Uso: node scripts/muestras-plantillas.js [--todas] [--id <plantilla>]
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');
const RAIZ = path.join(__dirname, '..'), PL = require('../lienzo/plantillas'), LAT = require('../lienzo/laterales'), B = require('../lienzo/base');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const FFMPEG = process.env.FFMPEG_BIN || require('ffmpeg-static');
const SALIDA = path.join(RAIZ, 'data-motor', 'plantillas-muestras');
const W = 540, H = 960, FPS = 30, T0 = 0.3; let DUR = 3.2;

function fondoDeMuestra() { // un cuadro de una toma real cualquiera (solo para ver la plantilla en contexto)
  const f = path.join(SALIDA, '_fondo.jpg'); if (fs.existsSync(f)) return f;
  const dir = path.join(RAIZ, 'data-motor', 'tomas'); fs.mkdirSync(SALIDA, { recursive: true });
  for (const p of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const v = (fs.readdirSync(path.join(dir, p)).find(x => /\.mp4$/i.test(x))); if (!v) continue;
    try { execFileSync(FFMPEG, ['-y', '-v', 'error', '-ss', '1', '-i', path.join(dir, p, v), '-frames:v', '1', '-q:v', '3', f]); return f; } catch { /* la siguiente */ }
  }
  return null;
}

// dónde va cada tipo en el video vertical (igual que el ensamblador)
function lugar(f) {
  if (f.tipo === 'insignia') return { cx: LAT.cxLateral('izq', 0.07 * 1080, 1 / 3), cy: LAT.cyArriba(0.07 * 1080) };
  if (f.tipo === 'cifra') return { cx: 0.5, cy: 0.86 };
  if (f.tipo === 'cita' || f.tipo === 'vs') return { cx: 0.5, cy: 0.80 };
  if (f.tipo === 'lista') return { cx: 0.5, cy: 0.83 };
  if (f.tipo === 'mapa') return { cx: 0.5, cy: 0.83 };
  if (f.tipo === 'retrato') { const R = 0.13 * 1080 * 1.09; return { cx: LAT.cxLateral('izq', R, 1 / 3), cy: LAT.cyLateral(R) }; }
  if (f.tipo === 'marco') return { cx: 0.5, cy: 0.64 };
  if (['sello', 'urgente', 'historia', 'polemica', 'letras', 'escena', 'recorrido'].includes(f.tipo)) return { cx: 0.5, cy: 0.78 };
  if (f.tipo === 'lupa') return { cx: LAT.cxLateral('izq', 0.07 * 1080, 1 / 3), cy: LAT.cyArriba(0.07 * 1080) };
  if (['tiempo', 'antes', 'contador'].includes(f.tipo)) return { cx: 0.5, cy: 0.83 };
  return { cx: 0.5, cy: 0.5 };
}

async function muestra(f, fondo) {
  const sal = path.join(SALIDA, `${f.id}.mp4`), datos = { ...(f.ejemplo || {}) };
  if (f.tipo === 'mapa') datos.caja = ({ w, h, escala }) => ({ ancho: Math.round(w * 0.86 / escala) + 60, alto: Math.round(h * 0.30 / escala) + 60 });
  if (f.tipo === 'marco') { const m = f.margen || 30; datos.caja = ({ w, escala }) => { const WW = Math.round(w * 0.616), HH = Math.round(WW * 16 / 9); return { ancho: Math.round(WW / escala) + 2 * m, alto: Math.round(HH / escala) + 2 * m }; }; }
  DUR = f.tipo === 'mapa' ? 4.2 : 3.2;
  const p = PL.pieza({ id: f.id, datos, ...lugar(f), t0: T0, t1: DUR }); await p.preparar({ w: W, h: H, fps: FPS });
  const img = fondo ? await loadImage(fs.readFileSync(fondo)) : null, c = createCanvas(W, H), ctx = c.getContext('2d'), u = Math.min(W, H);
  const ff = spawn(FFMPEG, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', sal]);
  const fin = new Promise((ok, ko) => ff.on('close', k => (k ? ko(new Error('ffmpeg ' + k)) : ok())));
  const CW = Math.round(W * 0.616), CH = Math.round(CW * 16 / 9), CX = (W - CW) / 2, CY = H * (f.tipo === 'marco' ? 0.64 : 0.54) - CH / 2; // marco: clip suelto (0,64); lo demás va sobre el montaje (0,54)
  for (let i = 0; i < Math.ceil(DUR * FPS); i++) {
    const t = i / FPS; ctx.fillStyle = '#F3F1ED'; ctx.fillRect(0, 0, W, H);
    B.sombraDeCapa(ctx, u, 0.85, 0.36); ctx.fillStyle = '#fff'; B.rectRedondo(ctx, CX - 5, CY - 5, CW + 10, CH + 10, u * 0.06); ctx.fill(); B.sinSombra(ctx);
    ctx.save(); B.rectRedondo(ctx, CX, CY, CW, CH, u * 0.05); ctx.clip();
    if (img) { const k = Math.max(CW / img.width, CH / img.height); ctx.drawImage(img, CX + (CW - img.width * k) / 2, CY + (CH - img.height * k) / 2, img.width * k, img.height * k); } else { ctx.fillStyle = '#556'; ctx.fillRect(CX, CY, CW, CH); }
    ctx.restore();
    if (t >= T0) { ctx.save(); p.dibujar(ctx, { t: t - T0, tAbs: t, w: W, h: H, u }); ctx.restore(); }
    const ok = ff.stdin.write(Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer)); if (!ok) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await fin; p.limpiar(); return sal;
}

async function main() {
  const todas = process.argv.includes('--todas'), soloId = (process.argv.indexOf('--id') >= 0 && process.argv[process.argv.indexOf('--id') + 1]) || null;
  fs.mkdirSync(SALIDA, { recursive: true }); const fondo = fondoDeMuestra();
  for (const f of PL.catalogo()) {
    if (soloId && f.id !== soloId) continue;
    const sal = path.join(SALIDA, `${f.id}.mp4`), cambio = Math.max(...['plantilla.html', 'ficha.json'].map(x => fs.statSync(path.join(f.dir, x)).mtimeMs));
    if (!todas && !soloId && fs.existsSync(sal) && fs.statSync(sal).mtimeMs > cambio) { console.log(`${f.id}: muestra al día`); continue; }
    const t = Date.now(); await muestra(f, fondo); console.log(`${f.id}: muestra lista (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  }
  await PL.cerrarNavegador();
}
if (require.main === module) main().catch(async e => { console.error('FALLO', e.message); await PL.cerrarNavegador(); process.exit(1); });
module.exports = { SALIDA };
