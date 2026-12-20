// LOGO ANIMADO: cuando la voz nombra algo que tiene logo (Miss Grand, Ecuavisa…), su logo entra en una tarjeta blanca
// en el tercio inferior, centrado: rebota al entrar, un brillo lo cruza, flota mientras está y se va encogiendo.
// Reemplaza a los dibujos viejos (casita, cartel). Mismo contrato que los demás elementos.
const fs = require('fs');
const B = require('./base');
const { lerp, acotar, easeOutBack, easeOutCubic } = require('../overlay/animacion');

function logoAnimado({ archivo, cx = 0.5, cy = 0.9, ancho = 0.5, alto = 0.15, t0, t1 }) {
  let img = null;
  return {
    t0, t1, eventos: [{ t: t0, sonido: 'pop' }],
    async preparar() { const { loadImage } = require('@napi-rs/canvas'); img = await loadImage(fs.readFileSync(archivo)); },
    dibujar(ctx, { t, w, h, u }) {
      if (!img) return;
      const dur = t1 - t0, sale = acotar((t - (dur - 0.3)) / 0.3), entra = acotar(t / 0.5);
      const esc = lerp(0.55, 1, easeOutBack(entra, 1.6)) * lerp(1, 0.8, easeOutCubic(sale)), alfa = acotar(t / 0.15) * (1 - sale);
      // la tarjeta se ajusta a la forma del logo (ancho y alto máximos), con margen
      const maxW = w * ancho, maxH = h * alto, pad = u * 0.03, k = Math.min((maxW - 2 * pad) / img.width, (maxH - 2 * pad) / img.height);
      const lw = img.width * k, lh = img.height * k, cw = lw + 2 * pad, ch = lh + 2 * pad;
      const X = w * cx, Y = h * cy + Math.sin(t * 1.6) * u * 0.005 + (1 - easeOutCubic(entra)) * u * 0.06, giro = (1 - easeOutCubic(entra)) * -0.08;
      ctx.save(); ctx.globalAlpha *= alfa; ctx.translate(X, Y); ctx.rotate(giro); ctx.scale(esc, esc);
      B.sombraDeCapa(ctx, u, 0.45, 0.32); ctx.fillStyle = '#FFFFFF'; B.rectRedondo(ctx, -cw / 2, -ch / 2, cw, ch, ch * 0.16); ctx.fill(); B.sinSombra(ctx);
      ctx.save(); B.rectRedondo(ctx, -cw / 2, -ch / 2, cw, ch, ch * 0.16); ctx.clip();
      ctx.drawImage(img, -lw / 2, -lh / 2, lw, lh);
      // brillo diagonal que cruza la tarjeta una vez (0,45 s → 1,15 s)
      const b = acotar((t - 0.45) / 0.7);
      if (b > 0 && b < 1) {
        const bx = lerp(-cw * 0.9, cw * 0.9, easeOutCubic(b)), g = ctx.createLinearGradient(bx - cw * 0.18, 0, bx + cw * 0.18, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save(); ctx.transform(1, 0, -0.35, 1, 0, 0); ctx.fillStyle = g; ctx.fillRect(-cw, -ch / 2, cw * 2, ch); ctx.restore();
      }
      ctx.restore(); ctx.restore();
    },
  };
}

module.exports = { logoAnimado };
