// Subtítulos "A Golpe" (elegidos por ella el 2026-12-12 frente a Marcador y Tarjeta): 1 a 3 palabras grandes
// en mayúsculas (Big Shoulders), centradas en la banda de arriba; cada palabra entra de golpe al decirla
// (escala 0→1 con rebote, giro y subida) y las palabras CLAVE van en rojo. El bloque sale hacia arriba.
// Misma entrada y salida que crearSubtitulos: palabras [{palabra,t0,t1}], claves Set de índices → dibujar(ctx,t).
const { acotar, registrarFuentes } = require('../overlay/animacion');

const MAX_PALABRAS = 3, ENTRA = 0.32, SALE = 0.12;
const CORTA = /^(a|al|de|del|el|la|lo|los|las|en|y|e|o|u|su|sus|un|una|que|con|por|para|se|le|les|mi|tu|ni|ya)$/i;
const termina = p => /[.,;:!?…»)]$/.test(p);
const reboteOut = (x, s = 1.7) => { x = acotar(x) - 1; return 1 + (s + 1) * x * x * x + s * x * x; };
const aDentro = x => x * x;
// giro de entrada fijo por palabra (el mismo en cada render): entre -12° y 12°
const giro = i => (((i * 2654435761) >>> 0) % 25 - 12) * Math.PI / 180;

// 1 a 3 palabras: corta tras puntuación o al llegar a 3
function bloquesGolpe(palabras) {
  const out = []; let actual = [];
  palabras.forEach((p, i) => {
    actual.push(i); if (termina(p.palabra) || actual.length >= MAX_PALABRAS) { out.push(actual); actual = []; }
  });
  if (actual.length) out.push(actual);
  // un conector corto (al, de, su…) no cierra un bloque: pasa a abrir el siguiente ("en Bangkok | al hablar")
  for (let k = 0; k + 1 < out.length; k++) {
    const g = out[k];
    while (g.length > 1 && CORTA.test(palabras[g[g.length - 1]].palabra)) out[k + 1].unshift(g.pop());
  }
  return out;
}

function crearSubtitulosGolpe({ palabras, claves = new Set(), w, h, estilo }) {
  registrarFuentes(estilo);
  const familia = estilo.tipografia.numero, rojo = estilo.colores.rojo || '#E5173F';
  const zx = w * 0.0833, zw = w * 0.8333, zy = h * 0.0625, zh = h * 0.151; // zona 90..990 × 120..410 en 1080×1920
  const base = Math.round(w * 0.122), hueco = Math.round(w * 0.034), maxAlto = zh * 0.93;
  const medidor = require('@napi-rs/canvas').createCanvas(8, 8).getContext('2d');
  const texto = i => String(palabras[i].palabra).toUpperCase();

  // reparte en líneas centradas; achica la letra hasta que el bloque quepa en la zona
  function maquetar(idx) {
    for (let tam = base; ; tam -= 4) {
      medidor.font = `${tam}px ${familia}`;
      const ws = idx.map(i => ({ i, ancho: medidor.measureText(texto(i)).width }));
      const lineas = []; let linea = [], x = 0;
      for (const c of ws) { const add = (linea.length ? hueco : 0) + c.ancho; if (linea.length && x + add > zw) { lineas.push({ cs: linea, ancho: x }); linea = []; x = 0; } linea.push(c); x += (linea.length > 1 ? hueco : 0) + c.ancho; }
      lineas.push({ cs: linea, ancho: x });
      // equilibrio: con 3 palabras en 2+1 prueba 1+2 si deja las líneas más parejas (como text-wrap:balance)
      if (lineas.length === 2 && lineas[0].cs.length === 2 && lineas[1].cs.length === 1) {
        const [a, b] = lineas[0].cs, c = lineas[1].cs[0], otra = b.ancho + hueco + c.ancho;
        if (otra <= zw && Math.max(a.ancho, otra) < Math.max(lineas[0].ancho, c.ancho)) lineas.splice(0, 2, { cs: [a], ancho: a.ancho }, { cs: [b, c], ancho: otra });
      }
      const alto = lineas.length * tam;
      if ((alto <= maxAlto && lineas.every(l => l.ancho <= zw)) || tam <= 40) {
        const y0 = zy + (zh - alto) / 2;
        const pos = [];
        lineas.forEach((l, li) => { let x = zx + (zw - l.ancho) / 2; for (const c of l.cs) { pos.push({ i: c.i, cx: x + c.ancho / 2, cy: y0 + li * tam + tam / 2, ancho: c.ancho }); x += c.ancho + hueco; } });
        return { tam, pos };
      }
    }
  }

  // en rojo: las claves del motor, cifras y nombres propios (mayúscula que no abre oración)
  const rojas = new Set([...claves, ...palabras.map((p, i) => /\d/.test(p.palabra) || (i > 0 && /^\p{Lu}/u.test(p.palabra) && !/[.!?…:]$/.test(palabras[i - 1].palabra)) ? i : -1).filter(i => i >= 0)]);
  const grupos = bloquesGolpe(palabras).map(idx => ({ idx, ...maquetar(idx), aparece: Math.max(0, palabras[idx[0]].t0 - 0.05) }));
  grupos.forEach((g, k) => { g.desaparece = k + 1 < grupos.length ? grupos[k + 1].aparece : palabras[g.idx[g.idx.length - 1]].t1 + 0.5; });

  return {
    grupos,
    dibujar(ctx, t) {
      const g = grupos.find(x => t >= x.aparece && t < x.desaparece);
      if (!g) return;
      const sal = aDentro(acotar((t - (g.desaparece - SALE)) / SALE)); // salida: sube 60 px y se apaga
      ctx.save();
      ctx.font = `${g.tam}px ${familia}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.globalAlpha = 1 - sal;
      for (const p of g.pos) {
        const t0 = Math.max(g.aparece, palabras[p.i].t0 - 0.04);
        if (t < t0) continue;
        const k = (t - t0) / ENTRA, e = reboteOut(k);
        if (e <= 0.001) continue;
        ctx.save();
        ctx.translate(p.cx, p.cy + 40 * (1 - acotar(k * 1.6)) * (k < 1 ? 1 : 0) - 60 * sal);
        ctx.rotate(giro(p.i) * (1 - acotar(e)));
        ctx.scale(e, e);
        ctx.shadowColor = 'rgba(40,30,20,0.28)'; ctx.shadowBlur = g.tam * 0.09; ctx.shadowOffsetY = g.tam * 0.045; // sombra pequeña: la letra se despega del fondo
        // contorno blanco (como el borde de la tarjeta): con el video al 95 % de la pantalla las letras caen sobre la toma, no sobre el fondo crema
        ctx.lineJoin = 'round'; ctx.lineWidth = g.tam * 0.16; ctx.strokeStyle = '#fff'; ctx.strokeText(texto(p.i), 0, g.tam * 0.04);
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = rojas.has(p.i) ? rojo : '#141210';
        ctx.fillText(texto(p.i), 0, g.tam * 0.04);
        ctx.restore();
      }
      ctx.restore();
    },
  };
}

module.exports = { crearSubtitulosGolpe, bloquesGolpe };
