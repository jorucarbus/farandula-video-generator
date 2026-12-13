// Piezas laterales sobre la tarjeta del video en vertical (pedido de ella 2026-12-12):
// - todo lo que se monta sobre la tarjeta entra en su ÚLTIMO TERCIO (sin límite hacia abajo, como el mapa);
// - íconos (insignias) con 2/3 FUERA de la tarjeta; fotos en círculo con solo 1/3 encima de la tarjeta;
// - si sale una pieza en el mismo lado mientras otra sigue en pantalla, la nueva entra en su lugar y EMPUJA
//   a la anterior hacia abajo con un golpe de rebote corto (se sienten sólidas, no se montan).
// La tarjeta es la del montaje (E.montaje: cy 0.54, ancho 0.616 del ancho, 16:9 vertical).
const TARJETA = { cy: 0.54, ancho: 0.616 };

function tarjeta(w, h, cy = TARJETA.cy) { // cy: 0.54 el montaje, 0.64 la ventana de un clip
  const WW = w * TARJETA.ancho, HH = WW * 16 / 9, y0 = h * cy - HH / 2;
  return { x0: (w - WW) / 2, x1: (w + WW) / 2, y0, y1: y0 + HH, tercio: y0 + HH * 2 / 3 };
}

// centro x (fracción del ancho) para que `dentro` (fracción del diámetro) del círculo quede sobre la tarjeta
function cxLateral(lado, R, dentro, w = 1080, h = 1920) {
  const t = tarjeta(w, h), d = 2 * R * dentro;
  return (lado === 'der' ? t.x1 - d + R : t.x0 + d - R) / w;
}
// centro y de un ícono arriba, al costado de la tarjeta (pedido de ella: íconos en la parte alta, fotos en el tercio inferior)
function cyArriba(R, cyTarjeta = TARJETA.cy, w = 1080, h = 1920) { return (tarjeta(w, h, cyTarjeta).y0 + R * 1.15 + Math.min(w, h) * 0.02) / h; }
// centro y (fracción del alto) de una pieza de radio R cuyo borde de arriba toca el último tercio de la tarjeta
function cyLateral(R, cyTarjeta = TARJETA.cy, w = 1080, h = 1920) { return (tarjeta(w, h, cyTarjeta).tercio + R * 1.12 + Math.min(w, h) * 0.012) / h; }

// rebote corto: llega, se pasa un poco y se asienta (sensación de golpe entre sólidos)
const golpe = x => { x = Math.max(0, Math.min(1, x)) - 1; const s = 1.9; return 1 + (s + 1) * x * x * x + s * x * x; };
const DUR_EMPUJE = 0.32;

// items: [{ el, lado: 'izq'|'der', alto (px) }] — envuelve el.dibujar para que baje cuando llega otra pieza a su lado.
function apilar(items, { u = 1080, h = 1920, hueco = 0.022, tarjetas = [] } = {}) {
  // la pieza se creó contra el montaje (cy 0.54); si al entrar lo que se ve es una ventana de clip (cy 0.64), baja lo mismo que la tarjeta
  for (const it of items) {
    const tj = tarjetas.filter(c => it.el.t0 >= c.t0 && it.el.t0 < c.t1).sort((a, b) => b.cy - a.cy)[0];
    it.base = tj ? (tj.cy - TARJETA.cy) * h : 0;
  }
  // se empujan solo las piezas del mismo lado y la misma zona (íconos arriba, fotos en el tercio de abajo)
  for (const grupo of new Set(items.map(i => i.lado + '|' + (i.zona || '')))) {
    const xs = items.filter(i => i.lado + '|' + (i.zona || '') === grupo).sort((a, b) => a.el.t0 - b.el.t0);
    xs.forEach((it, k) => {
      // cada pieza que entra después en el mismo lado, mientras esta sigue, la baja lo que mide la nueva
      const empujes = xs.slice(k + 1).filter(o => o.el.t0 < it.el.t1).map(o => ({ t: o.el.t0, d: o.alto + u * hueco }));
      if (!empujes.length && !it.base) return;
      const orig = it.el.dibujar.bind(it.el);
      it.empujes = empujes;
      it.el.dibujar = (ctx, a) => {
        const dy = it.base + empujes.reduce((s, e) => s + e.d * golpe((a.tAbs - e.t) / DUR_EMPUJE), 0);
        if (!dy) return orig(ctx, a);
        ctx.save(); ctx.translate(0, dy);
        const r = orig(ctx, a);
        if (r && typeof r.then === 'function') return r.then(v => { ctx.restore(); return v; });
        ctx.restore(); return r;
      };
    });
  }
  return items;
}

module.exports = { tarjeta, cxLateral, cyLateral, cyArriba, apilar, golpe, TARJETA };
