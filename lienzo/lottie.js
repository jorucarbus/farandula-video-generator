// Animaciones Lottie (.json o .lottie) como pieza del motor: dotLottie (WASM, ThorVG) dibuja en un canvas de
// @napi-rs/canvas, sin navegador, con fondo transparente; aquí se copia ese canvas sobre el cuadro del video.
// Catálogo: assets/lottie/catalogo.json — qué palabra de la voz dispara cada animación y dónde va.
// Solo motion graphics (confeti, chispas, flechas, corazones, marcos): nada de personajes (CLAUDE.md, regla 5).
const fs = require('fs'), path = require('path');
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const { tokens } = require('../edl/director');

const DIR = path.join(__dirname, '..', 'assets', 'lottie');
let cargado = null;
function dotLottie() { // el reproductor pide su .wasm por fetch: se le entrega del disco
  if (cargado) return cargado;
  if (!globalThis.ImageData) globalThis.ImageData = ImageData;
  const pkg = require.resolve('@lottiefiles/dotlottie-web'), wasm = fs.readFileSync(path.join(path.dirname(pkg), 'dotlottie-player.wasm'));
  const f0 = globalThis.fetch, URL_WASM = 'file:///motor-dotlottie-player.wasm';
  globalThis.fetch = (u, o) => (String(u) === URL_WASM ? Promise.resolve(new Response(wasm, { headers: { 'content-type': 'application/wasm' } })) : f0(u, o));
  const { DotLottie } = require('@lottiefiles/dotlottie-web'); DotLottie.setWasmUrl(URL_WASM);
  return (cargado = DotLottie);
}

function catalogo() { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'catalogo.json'), 'utf8')); } catch { return []; } }

// Una animación: archivo, centro (cx, cy) y ancho en fracción de la pantalla, desde t0 hasta t1 (se repite si bucle).
function lottie({ archivo, cx = 0.5, cy = 0.5, ancho = 1, t0, t1, bucle = false, velocidad = 1 }) {
  let dl = null, cv = null, lado = 0;
  const ruta = path.isAbsolute(archivo) ? archivo : path.join(DIR, archivo);
  return {
    t0, t1, flota: false,
    async preparar({ w }) {
      const DotLottie = dotLottie(); lado = Math.round(w * ancho); cv = createCanvas(lado, lado);
      const datos = /\.lottie$/i.test(ruta) ? fs.readFileSync(ruta).buffer : fs.readFileSync(ruta, 'utf8');
      dl = new DotLottie({ canvas: cv, data: datos, autoplay: false, renderConfig: { autoResize: false, devicePixelRatio: 1 } });
      await new Promise((ok, ko) => { dl.addEventListener('load', ok); dl.addEventListener('loadError', e => ko(new Error('lottie ' + path.basename(ruta) + ': ' + (e && e.error ? e.error.message : 'no carga')))); setTimeout(() => ko(new Error('lottie: tardó demasiado en cargar')), 20000); });
    },
    dibujar(ctx, { t, w, h }) {
      if (!dl) return; const n = dl.totalFrames, fps = n / Math.max(0.01, dl.duration);
      let f = t * fps * velocidad; if (f >= n - 1) { if (!bucle) return; f %= n - 1; }
      dl.setFrame(f); ctx.drawImage(cv, w * cx - lado / 2, h * cy - lado / 2, lado, lado);
    },
    limpiar() { if (dl) try { dl.destroy(); } catch { /* ya cerrada */ } dl = null; },
  };
}

// Qué animaciones del catálogo dispara la voz: la primera palabra que coincide con una raíz, como máximo `max` por
// video y separadas al menos `separacion` s (una animación por momento; si se repite, cansa).
function lottiesDeVoz(palabras, { max = 3, separacion = 8, cat = catalogo() } = {}) {
  const out = []; let ult = -99;
  for (const p of palabras) {
    if (out.length >= max || p.t0 - ult < separacion) continue;
    const tk = tokens(p.palabra)[0]; if (!tk) continue;
    const a = cat.find(x => (x.raices || []).some(r => tk.startsWith(r)) && fs.existsSync(path.join(DIR, x.archivo)) && !out.some(o => o.archivo === x.archivo && p.t0 - o.t0 < 20));
    if (!a) continue;
    out.push({ archivo: a.archivo, cx: a.cx ?? 0.5, cy: a.cy ?? 0.5, ancho: a.ancho ?? 1, t0: Math.max(0, p.t0 - (a.antes ?? 0.1)), t1: p.t0 + (a.dura ?? 2.5), palabra: p.palabra });
    ult = p.t0;
  }
  return out;
}

module.exports = { lottie, lottiesDeVoz, catalogo, DIR };
