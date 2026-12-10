// Encuadre vertical 9:16 de un trozo de podcast o en vivo, todo local y gratis (herramientas/encuadre.py: cortes de plano y rostros).
// Cada plano decide su modo y lo mantiene quieto hasta el siguiente corte:
//   'uno'   → pantalla completa con la persona centrada (o dos que caben juntas)
//   'dos'   → pantalla partida arriba/abajo, cuando hay dos personas separadas
//   'cerca' → una sola persona: toma cerrada que sigue la punta de la nariz (se mueve con la cabeza, suave), sin cortar la cara
//             y sin ampliar más de lo que aguanta la resolución
//   'ancho' → como siempre (a lo ancho sobre su fondo desenfocado): varias personas, sin rostro seguro o rostro que se sale del recorte
// No se adivina quién habla por el movimiento de la boca (medido: es ruido con micrófono y manos delante): con dos personas se ven las dos.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }, pct = (a, q) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];

// Rostros que siguen en el mismo sitio en al menos la mitad de las muestras del plano (una mano o un dibujo que parece cara dura poco).
function personasDePlano(muestras) {
  const g = [];
  muestras.forEach((m, i) => { for (const c of m.caras) { const q = g.find(x => !x.vistos.has(i) && Math.abs(x.u.cx - c.cx) < Math.max(0.06, c.w) && Math.abs(x.u.cy - c.cy) < Math.max(0.1, c.h)); if (q) { q.c.push(c); q.u = c; q.vistos.add(i); } else g.push({ c: [c], u: c, vistos: new Set([i]) }); } });
  return g.filter(x => x.c.length >= Math.max(1, muestras.length * 0.5) && med(x.c.map(c => c.p)) >= 0.7 && med(x.c.map(c => c.h)) >= 0.045)
    .map(x => ({ cx: med(x.c.map(c => c.cx)), cy: med(x.c.map(c => c.cy)), w: med(x.c.map(c => c.w)), h: med(x.c.map(c => c.h)), x0: pct(x.c.map(c => c.cx - c.w / 2), 0.05), x1: pct(x.c.map(c => c.cx + c.w / 2), 0.95) })).sort((a, b) => a.cx - b.cx);
}

const limitar = (x, a, b) => Math.max(a, Math.min(b, x));

// Pista de la nariz de UNA persona en el plano [a, b): [{ f (cuadro desde a), x, y (nariz 0-1), cy, h, w }] o null si casi no se ve.
function pistaDe(d, a, b, p) {
  const out = [];
  for (const m of d.muestras.filter(m => m.f >= a && m.f < b)) {
    const c = m.caras.filter(c => Math.abs(c.cx - p.cx) < Math.max(0.12, p.w * 1.5) && Math.abs(c.cy - p.cy) < Math.max(0.15, p.h * 1.5)).sort((u, v) => Math.hypot(u.cx - p.cx, u.cy - p.cy) - Math.hypot(v.cx - p.cx, v.cy - p.cy))[0];
    if (c) out.push({ f: m.f - a, x: c.nx ?? c.cx, y: c.ny ?? c.cy, cy: c.cy, h: c.h, w: c.w });
  }
  return out.length >= 2 && out.length >= d.muestras.filter(m => m.f >= a && m.f < b).length * 0.5 ? out : null;
}
// Mediana de 3 y promedio de ±3 muestras (~0,5 s): sigue la cabeza sin temblar con cada error del detector.
function suavizar(v) {
  const m = v.map((_, i) => med(v.slice(Math.max(0, i - 1), i + 2)));
  return m.map((_, i) => { const w = m.slice(Math.max(0, i - 3), i + 4); return w.reduce((s, x) => s + x, 0) / w.length; });
}
function cerca(d, a, b, p, W) {
  const pista = pistaDe(d, a, b, p); if (!pista) return null;
  const xs = suavizar(pista.map(k => k.x)), ys = suavizar(pista.map(k => k.y)), tops = suavizar(pista.map(k => k.cy - k.h * 0.8));
  return { a, b, modo: 'cerca', pista: pista.map((k, i) => ({ f: k.f, x: +xs[i].toFixed(4), y: +ys[i].toFixed(4), top: +tops[i].toFixed(4) })), cabeza: { h: Math.max(...pista.map(k => k.h)), w: Math.max(...pista.map(k => k.w)) },
    cajas: [{ x: limitar(p.cx - W / 2, 0, 1 - W), y: 0, w: W, h: 1 }], cara: { x: 0.5, y0: 0.3, y1: 0.62 } };
}

// Medidas de la toma cerrada en píxeles de la fuente (W×H): lado de la ventana 9:16 y su posición por muestra.
// Cuánto se acerca: que la cara ocupe ~30 % del alto, pero sin ampliar más de 2,6× (la ventana nunca baja de ~740 px de alto)
// y con la cara entera dentro (ancho de cara ≤ 55 % de la ventana, cabeza ≤ 45 % del alto).
const AMPLIA_MAX = 2.6;
function ventanaCerca(p, W, H) {
  const minAlto = Math.min(H, 1920 / AMPLIA_MAX), maxAlto = Math.min(H, W * 16 / 9);
  let ch = limitar(Math.max((p.cabeza.h * H) / 0.30, (p.cabeza.h * H) / 0.45, (p.cabeza.w * W) / 0.55 * 16 / 9), minAlto, maxAlto);
  ch = 2 * Math.round(ch / 2); const cw = 2 * Math.round(ch * 9 / 16 / 2);
  const pos = p.pista.map(k => ({ f: k.f, x: limitar(k.x * W - cw / 2, 0, W - cw), y: limitar(Math.min(k.y * H - ch * 0.45, k.top * H - ch * 0.06), 0, H - ch) }));
  // zona muerta (3 % del lado): la ventana solo se mueve cuando la cabeza de verdad se mueve, y arrastra sin saltar
  const zona = (v, m) => { let h = v[0]; return v.map(x => (h = Math.abs(x - h) <= m ? h : x - Math.sign(x - h) * m)); };
  const zx = zona(pos.map(k => k.x), cw * 0.03), zy = zona(pos.map(k => k.y), ch * 0.03);
  pos.forEach((k, i) => { k.x = zx[i]; k.y = zy[i]; });
  return { cw, ch, pos };
}
// Tramos rectos entre muestras como expresión de ffmpeg (sin anidar): v0 + Σ pendiente·clip(n − fi, 0, largo).
function expresionPista(puntos, campo, escala = 1) {
  const P = puntos.filter((k, i) => i === 0 || i === puntos.length - 1 || k.f - puntos[i - 1].f >= 1);
  let e = (P[0][campo] * escala).toFixed(1);
  for (let i = 0; i + 1 < P.length; i++) { const L = P[i + 1].f - P[i].f, dv = (P[i + 1][campo] - P[i][campo]) * escala; if (L > 0 && Math.abs(dv) >= 0.05) e += `+${(dv / L).toFixed(4)}*clip(n-${P[i].f},0,${L})`; }
  return e;
}
// Filtro de la toma cerrada: recorte fijo que abarca todo el recorrido, ampliar a la escala final y recién ahí mover la ventana
// de 1080×1920 (así el movimiento va de píxel en píxel de la salida, sin saltos visibles).
function filtroCerca(p, W, H) {
  const { cw, ch, pos } = ventanaCerca(p, W, H), r2 = x => 2 * Math.round(x / 2);
  const x0 = r2(Math.max(0, Math.min(...pos.map(k => k.x)) - 2)), y0 = r2(Math.max(0, Math.min(...pos.map(k => k.y)) - 2));
  const x1 = Math.min(W, r2(Math.max(...pos.map(k => k.x)) + cw + 2)), y1 = Math.min(H, r2(Math.max(...pos.map(k => k.y)) + ch + 2));
  const s = 1920 / ch, rel = pos.map(k => ({ f: k.f, x: k.x - x0, y: k.y - y0 }));
  const sw = r2((x1 - x0) * s), sh = r2((y1 - y0) * s);
  const ex = expresionPista(rel, 'x', s), ey = expresionPista(rel, 'y', s);
  return `crop=${x1 - x0}:${y1 - y0}:${x0}:${y0},scale=${Math.max(1080, sw)}:${Math.max(1920, sh)}:flags=lanczos,crop=1080:1920:x='clip(${ex},0,iw-1080)':y='clip(${ey},0,ih-1920)'`;
}
// Dónde queda la cara dentro de la toma cerrada (0-1 de la salida), para los acercamientos y los subtítulos.
function caraCerca(p, W, H) {
  const { ch, pos } = ventanaCerca(p, W, H), i = pos.length >> 1, k = p.pista[i];
  const y0 = (k.top * H - pos[i].y) / ch, alto = (p.cabeza.h * H * 1.35) / ch;
  return { x: 0.5, y0: limitar(y0, 0, 1), y1: limitar(y0 + alto, 0, 1) };
}
// datos del detector → [{ a, b (cuadros), modo, cajas: [{x, y, w, h} 0-1], cara: {y0, y1} en la salida 0-1 }]
function planear(d) {
  const R = d.ancho / d.alto, out = [];
  d.cortes.forEach((a, i) => {
    const b = d.cortes[i + 1] ?? d.n, P = personasDePlano(d.muestras.filter(m => m.f >= a && m.f < b)), W = Math.min(1, 9 / 16 / R); let q = { a, b, modo: 'ancho', cajas: [] };
    if (R <= 0.7) q = { a, b, modo: 'ancho', cajas: [] }; // ya es vertical: llena la pantalla sin recortar
    else if (P.length === 1 && P[0].x1 - P[0].x0 <= W * 0.6 && (q = cerca(d, a, b, P[0], W) || q).modo === 'cerca') { /* toma cerrada */ }
    else if (P.length) {
      const x0 = Math.min(...P.map(p => p.x0)), x1 = Math.max(...P.map(p => p.x1));
      if (x1 - x0 <= W * (P.length === 1 ? 0.92 : 0.86) && P.length <= 3) { const x = limitar((P.length === 1 ? P[0].cx : (x0 + x1) / 2) - W / 2, 0, 1 - W), xx = limitar(x, Math.max(0, x1 - W + 0.01), Math.max(0, x0 - 0.01)); q = { a, b, modo: 'uno', cajas: [{ x: limitar(xx, 0, 1 - W), y: 0, w: W, h: 1 }], cara: { x: limitar((x0 + x1) / 2 - limitar(xx, 0, 1 - W), 0, W) / W, y0: Math.min(...P.map(p => p.cy - p.h * 0.8)), y1: Math.max(...P.map(p => p.cy + p.h * 0.55)) } }; }
      else if (P.length === 2) {
        const sep = P[1].cx - P[0].cx, h = Math.min(1, (sep * 0.96) * R * 8 / 9), w = h * 9 / 8 / R; // medias pantallas de 1080x960 que no se pisan
        if (h >= Math.max(...P.map(p => p.h)) * 2.2 && P.every(p => p.x1 - p.x0 <= w * 0.9)) q = { a, b, modo: 'dos', cajas: P.map(p => ({ x: limitar(p.cx - w / 2, 0, 1 - w), y: limitar(p.cy - h * 0.42, 0, 1 - h), w, h })) };
      }
    }
    out.push(q);
  });
  return out;
}

// Acercamientos (envivo/enfasis.js) dentro de un plano 'uno': entra rápido, sigue avanzando apenas y vuelve. Expresión de ffmpeg por cuadro (perspective: sin saltos de píxel).
// No se acerca si en ese plano queda menos de 0,5 s de la frase. La cabeza completa y la barbilla siempre quedan dentro.
function zoom(p, acercamientos, fps) {
  const E = (acercamientos || []).map(e => ({ a: Math.max(0, Math.round(e.t0 * fps) - p.a), b: Math.min(p.b - p.a, Math.round(e.t1 * fps) - p.a), z: e.z })).filter(e => e.b - e.a >= fps * 0.5); if (!E.length || !p.cara) return '';
  const tope = limitar(0.62 / Math.max(0.05, p.cara.y1 - p.cara.y0), 1, 1.35), suave = x => `(${x})*(${x})*(3-2*(${x}))`;
  const g = E.map(e => { const s = `clip((in-${e.a})/7,0,1)`, f = e.b >= p.b - p.a - 2 ? '1' : `clip((${e.b}-in)/8,0,1)`; return `${(Math.min(e.z, tope) - 1).toFixed(3)}*${suave(s)}*${suave(f)}*(0.85+0.15*clip((in-${e.a})/${e.b - e.a},0,1))`; }).join('+');
  // ventana de lado 1/z: en x sigue al rostro; en y deja el rostro en el tercio alto sin cortar el pelo
  const q = `(1-1/(1+${g}))`, cy = (p.cara.y0 + p.cara.y1) / 2, fx = limitar((p.cara.x - 0.5) * 2.2 + 0.5, 0, 1).toFixed(3), fy = limitar(Math.min((cy - 0.36 / 1.3) / (1 - 1 / 1.3), (p.cara.y0 - 0.04) / (1 - 1 / 1.3)), 0, 1).toFixed(3);
  const x0 = `W*${fx}*${q}`, x1 = `W*(1-${(1 - fx).toFixed(3)}*${q})`, y0 = `H*${fy}*${q}`, y1 = `H*(1-${(1 - fy).toFixed(3)}*${q})`;
  return `,perspective=x0='${x0}':y0='${y0}':x1='${x1}':y1='${y0}':x2='${x0}':y2='${y1}':x3='${x1}':y3='${y1}':interpolation=cubic:eval=frame`;
}

const r2 = x => 2 * Math.round(x / 2);
// Filtros de ffmpeg: de la entrada [k:v] al cuadro vertical [b<k>]. ancho/alto = medidas del video ya recortado de bordes.
function filtros(c, k, { fps = 30 } = {}) {
  const { planos, dim: [W, H] } = c, f = [], n = planos.length, crop = q => `crop=${r2(q.w * W)}:${r2(q.h * H)}:${r2(q.x * W)}:${r2(q.y * H)}`;
  f.push(`[${k + 1}:v]setpts=PTS-STARTPTS${c.recorte ? ',' + c.recorte : ''},fps=${fps},setsar=1${n > 1 ? `,split=${n}` : ''}${planos.map((_, i) => `[s${k}_${i}]`).join('')}`);
  planos.forEach((p, i) => {
    const e = `[s${k}_${i}]trim=start_frame=${p.a}${i < n - 1 ? `:end_frame=${p.b}` : ''},setpts=PTS-STARTPTS`, o = `[t${k}_${i}]`, id = `${k}_${i}`, listo = 'setsar=1,format=yuv420p';
    if (p.modo === 'cerca') { const pc = { ...p, cara: caraCerca(p, W, H) }; f.push(`${e},${filtroCerca(p, W, H)}${zoom(pc, c.acercamientos, fps)},${listo}${o}`); }
    else if (p.modo === 'uno') f.push(`${e},${crop(p.cajas[0])},scale=1080:1920:flags=lanczos${zoom(p, c.acercamientos, fps)},${listo}${o}`);
    else if (p.modo === 'dos') f.push(`${e},split[u${id}][w${id}]`, `[u${id}]${crop(p.cajas[0])},scale=1080:960:flags=lanczos[x${id}]`, `[w${id}]${crop(p.cajas[1])},scale=1080:960:flags=lanczos[y${id}]`, `[x${id}][y${id}]vstack,drawbox=0:956:1080:8:white:fill,${listo}${o}`);
    else f.push(`${e}${p.foco ? ',' + crop(p.foco) : ''},split[u${id}][w${id}]`, `[u${id}]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=28:4,eq=brightness=-0.14[x${id}]`, `[w${id}]scale=1080:1920:force_original_aspect_ratio=decrease[y${id}]`, `[x${id}][y${id}]overlay=(W-w)/2:max(0\\,(H-h)/2-140),${listo}${o}`);
  });
  f.push(n > 1 ? `${planos.map((_, i) => `[t${k}_${i}]`).join('')}concat=n=${n}:v=1:a=0[b${k}]` : `[t${k}_0]null[b${k}]`);
  return f;
}

// Subtítulos: un solo lugar para todo el clip, debajo del rostro más bajo; en pantalla partida, sobre la línea del medio.
function margen(planos, siAncho) {
  const uno = planos.filter(p => p.modo === 'uno' || p.modo === 'cerca'); if (!uno.length && !planos.some(p => p.modo === 'dos')) return siAncho;
  const bajo = Math.max(0, ...uno.map(p => p.cara.y1)) * 1920;
  return Math.round(limitar(1920 - bajo - 260, 380, 480)); // igual en los tres clips salvo rostro muy abajo
}

// Mira el trozo (con caché: no repite trabajo). null si no se pudo: el clip va a lo ancho como siempre.
function mirar(video, desde, dura, { recorte = '', cada = 5, cache = path.join(__dirname, '..', 'data-motor', 'encuadres') } = {}) {
  try {
    const st = fs.statSync(video), f = path.join(cache, crypto.createHash('sha1').update([path.resolve(video), st.size, desde, dura, recorte, cada, 3].join('|')).digest('hex').slice(0, 16) + '.json');
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
    const { cmd, pre } = require('../herramientas/python').pyRostros(), r = spawnSync(cmd, [...pre, path.join(__dirname, '..', 'herramientas', 'encuadre.py'), video, String(desde), String(dura), recorte || ''], { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true, timeout: 600000, env: { ...process.env, ENCUADRE_CADA: String(cada) } });
    const d = JSON.parse(r.stdout); if (!d.n) return null;
    fs.mkdirSync(cache, { recursive: true }); fs.writeFileSync(f, JSON.stringify(d)); return d;
  } catch { return null; }
}

// Colores del plano en una cuadrícula chica: dos planos de la misma cámara salen casi iguales.
const firmaDe = (d, p) => { const m = d.muestras.filter(x => x.f >= p.a && x.f < p.b && x.firma).map(x => x.firma); return m.length ? m[0].map((_, i) => med(m.map(f => f[i]))) : null; };

// Capturas clave: los mejores trozos de hasta `max` s (dentro de un solo plano) para usar como toma, con su cuadro más nítido.
// Se descartan los oscuros, borrosos frente al resto, sin rostro seguro (salvo sinRostro) y los pegados a un corte o transición.
// No mide ojos cerrados: el detector local no lo distingue.
function trozos(d, { max = 2.9, min = 1.2, sinRostro = false } = {}) {
  const nit = med(d.muestras.map(m => m.nitidez)), fps = d.fps || 30, out = [], G = 4;
  for (const p of planear(d)) {
    const L = Math.round(max * fps); if (p.modo === 'ancho' && !sinRostro) continue;
    for (let a = p.a + G; a + min * fps <= p.b - G; a += L) {
      const b = Math.min(a + L, p.b - G), m = d.muestras.filter(x => x.f >= a && x.f < b && x.luz > 28 && x.luz < 235 && x.nitidez > Math.max(12, nit * 0.3) && (sinRostro || x.caras.some(c => c.p >= 0.8)));
      if (m.length < 2 || m.length < d.muestras.filter(x => x.f >= a && x.f < b).length * 0.7) continue;
      const cara = x => Math.max(0, ...x.caras.filter(c => c.p >= 0.8).map(c => c.h * c.p)), mejor = m.reduce((q, x) => (cara(x) * 3 + x.nitidez / (nit * 4 || 1) > cara(q) * 3 + q.nitidez / (nit * 4 || 1) ? x : q));
      out.push({ desde: +(a / fps).toFixed(2), dura: +((b - a) / fps).toFixed(2), cuadro: +(mejor.f / fps).toFixed(2), modo: p.modo, plano: { ...p, a: 0, b: b - a, ...(p.pista ? { pista: p.pista.map(k => ({ ...k, f: k.f - (a - p.a) })) } : {}) }, puntos: +(cara(mejor) * 3 + (b - a) / L).toFixed(2) });
    }
  }
  return out;
}

module.exports = { firmaDe, trozos, mirar, planear, filtros, zoom, margen, personasDePlano, ventanaCerca, expresionPista, filtroCerca, AMPLIA_MAX };
