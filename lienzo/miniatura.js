// Miniatura 16:9 (1280x720) para YouTube, al estilo de las miniaturas de chisme que más superan el promedio de su canal
// (estudio 2026-11-28: Famosos de Cerca, La Granja VIP, Suelta La Sopa, Flash Farándula):
//   · collage de 2-3 caras a sangre (las personas del día), con la cara en el tercio de arriba para que el texto no la tape
//   · abajo, en dos niveles: entrada chica amarilla ("HOY") + PALABRA GIGANTE negra sobre amarillo + franja azul con los nombres
//   · un sticker con un símbolo que cuenta la historia sin leer (billetes, corazón, mazo, alerta…) y el sello del canal
// Texto corto (≤ 4 palabras grandes): en el celular no se lee más.
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { paletaDe } = require('./portada');

const W = 1280, H = 720;
const MARCAS = path.join(__dirname, '..', 'assets', 'marcas'), FUENTES = path.join(__dirname, '..', 'assets', 'fuentes');
let fuentesListas = false;
function fuentes() {
  if (fuentesListas) return; fuentesListas = true;
  try { GlobalFonts.registerFromPath(path.join(FUENTES, 'BigShoulders-Bold.ttf'), 'Big Shoulders'); } catch { /* opcional */ }
  try { GlobalFonts.registerFromPath(path.join(FUENTES, 'Outfit-Bold.ttf'), 'Outfit'); } catch { /* opcional */ }
}
// Haettenschweiler/Impact vienen con Windows; Big Shoulders es la portátil del repo.
const GRUESA = '"Haettenschweiler", "Impact", "Big Shoulders"', TEXTO = '"Impact", "Outfit", "Big Shoulders"';
const cargar = async x => (Buffer.isBuffer(x) ? loadImage(x) : loadImage(fs.readFileSync(x)));

// Recorte de la foto para un panel de pw x ph con la cara (rostro {cx, cy, r} relativo al ancho) en el tercio de arriba y de buen tamaño.
function encuadre(img, rostro, pw, ph) {
  const iw = img.width, ih = img.height, f = rostro || { cx: 0.5, cy: 0.35, r: 0.18 };
  const caraPx = Math.max(8, f.r * iw * 2); // diámetro de la cara en la foto
  let esc = (ph * 0.42) / caraPx;            // la cara ocupa ~42 % del alto del panel
  esc = Math.max(esc, pw / iw, ph / ih);     // sin bordes vacíos
  const sw = pw / esc, sh = ph / esc;
  const sx = Math.max(0, Math.min(iw - sw, f.cx * iw - sw / 2)), sy = Math.max(0, Math.min(ih - sh, f.cy * ih - sh * 0.33));
  return { sx, sy, sw, sh };
}

// Escribe en una línea achicando la letra hasta que entre en `ancho`.
function ajustar(ctx, texto, { ancho, tam, min, fuente }) {
  let t = tam; do { ctx.font = `${t}px ${fuente}`; if (ctx.measureText(texto).width <= ancho) break; t -= 4; } while (t > min);
  return t;
}

async function dibujarMiniatura({ caras = [], entrada = 'HOY', gancho = '', nombres = '', simbolo = null, canal = '', w = W, h = H }) {
  fuentes();
  const c = createCanvas(w, h), x = c.getContext('2d'), pal = paletaDe(canal);
  x.fillStyle = '#111'; x.fillRect(0, 0, w, h);
  // 1) collage: paneles verticales con separadores blancos (la primera cara, la principal, un poco más ancha)
  const lista = caras.filter(Boolean).slice(0, 3), n = Math.max(1, lista.length), sep = 6;
  const anchos = n === 1 ? [w] : n === 2 ? [w * 0.52, w * 0.48] : [w * 0.38, w * 0.31, w * 0.31];
  let x0 = 0;
  for (let i = 0; i < n; i++) {
    const pw = Math.round(anchos[i]), cara = lista[i];
    if (cara) {
      try { const img = await cargar(cara.foto), e = encuadre(img, cara.rostro, pw, h); x.save(); x.beginPath(); x.rect(x0, 0, pw, h); x.clip(); if (cara.espejar) { x.translate(x0 * 2 + pw, 0); x.scale(-1, 1); } x.drawImage(img, e.sx, e.sy, e.sw, e.sh, x0, 0, pw, h); x.restore(); } catch { /* panel vacío */ }
    }
    if (i < n - 1) { x.fillStyle = '#fff'; x.fillRect(x0 + pw - sep / 2, 0, sep, h); }
    x0 += pw;
  }
  // 2) oscurecer abajo para que el texto se lea sobre cualquier foto
  const gr = x.createLinearGradient(0, h * 0.45, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.78)'); x.fillStyle = gr; x.fillRect(0, h * 0.45, w, h * 0.55);
  // 3) texto en dos niveles, centrado un poco a la derecha (el sello del canal va abajo a la izquierda)
  const cx = w * 0.56, ancho = w * 0.74;
  const G = String(gancho || '').toUpperCase(), E = String(entrada || '').toUpperCase(), N = String(nombres || '').toUpperCase();
  // palabra gigante: negra sobre caja amarilla, un poco inclinada
  const tg = ajustar(x, G, { ancho: ancho - 40, tam: 170, min: 80, fuente: GRUESA }), altoG = tg * 0.92, yG = h - 130 - altoG;
  x.font = `${tg}px ${GRUESA}`; const anchoG = x.measureText(G).width + 48;
  x.save(); x.translate(cx, yG + altoG / 2); x.rotate(-0.025);
  x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(-anchoG / 2 + 8, -altoG / 2 + 10, anchoG, altoG); // sombra dura
  x.fillStyle = pal.resalte || '#FFD21F'; x.fillRect(-anchoG / 2, -altoG / 2, anchoG, altoG);
  x.fillStyle = '#0B0B0B'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(G, 0, altoG * 0.04);
  x.restore();
  // entrada chica arriba de la palabra gigante: amarilla con contorno negro
  if (E) {
    const te = ajustar(x, E, { ancho: ancho * 0.7, tam: 64, min: 36, fuente: TEXTO }); x.font = `${te}px ${TEXTO}`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.lineJoin = 'round'; x.lineWidth = 10; x.strokeStyle = '#000'; x.strokeText(E, cx, yG - 14); x.fillStyle = pal.resalte || '#FFD21F'; x.fillText(E, cx, yG - 14);
  }
  // franja con los nombres
  if (N) {
    const tn = ajustar(x, N, { ancho: ancho - 60, tam: 58, min: 30, fuente: TEXTO }); x.font = `${tn}px ${TEXTO}`; const an = x.measureText(N).width + 60, yN = h - 112;
    x.save(); x.translate(cx, yN + 34); x.rotate(-0.012); x.fillStyle = '#1D47D6'; x.fillRect(-an / 2, -34, an, 68); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(N, 0, 3); x.restore();
  }
  // 4) sello del canal (abajo a la izquierda): círculo con su logo
  const R = 78, sxC = 22 + R, syC = h - 22 - R;
  x.save(); x.beginPath(); x.arc(sxC, syC, R, 0, Math.PI * 2); x.fillStyle = pal.fondoLogo || '#fff'; x.fill(); x.lineWidth = 6; x.strokeStyle = '#fff'; x.stroke(); x.clip();
  if (pal.logo && fs.existsSync(path.join(MARCAS, pal.logo))) { try { const lg = await cargar(path.join(MARCAS, pal.logo)), k = Math.min((R * 1.6) / lg.width, (R * 1.6) / lg.height); x.drawImage(lg, sxC - (lg.width * k) / 2, syC - (lg.height * k) / 2, lg.width * k, lg.height * k); } catch { /* sin logo */ } }
  x.restore();
  // 5) sticker con el símbolo, arriba a la derecha (nunca sobre la cara principal, que está a la izquierda)
  if (simbolo) {
    try {
      const I = require('./iconos');
      if (I.existe(simbolo)) { const RS = 70, sx = w - 30 - RS, sy = 30 + RS; x.beginPath(); x.arc(sx, sy, RS, 0, Math.PI * 2); x.fillStyle = pal.acento || '#E5173F'; x.fill(); x.lineWidth = 7; x.strokeStyle = '#fff'; x.stroke(); const ic = await I.cargarIcono(simbolo, { color: '#FFFFFF', px: 92, grosor: 2.4 }); x.drawImage(ic, sx - 46, sy - 46, 92, 92); }
    } catch { /* sin símbolo */ }
  }
  return c.toBuffer('image/jpeg', 92);
}

module.exports = { dibujarMiniatura, encuadre, W, H };
