// Genera las animaciones Lottie base del motor (assets/lottie): confeti, destello y corazones. Son hechas por código
// (sin descargar nada); las de LottieFiles se agregan a la misma carpeta y al catálogo.
// Uso: node scripts/lottie-base.js
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'assets', 'lottie'), W = 1080, FR = 30;
let semilla = 7; const r = () => (semilla = (semilla * 9301 + 49297) % 233280) / 233280;
const COL = [[1, 0.17, 0.33, 1], [1, 0.82, 0.25, 1], [0.12, 0.7, 1, 1], [0.35, 0.9, 0.45, 1], [1, 1, 1, 1], [0.75, 0.4, 1, 1]];
const k = (t, s, o = [0.3, 0], i = [0.4, 1]) => ({ t, s, o: { x: [o[0]], y: [o[1]] }, i: { x: [i[0]], y: [i[1]] } });
const capa = (ind, op, ks, shapes) => ({ ty: 4, ind, ip: 0, op, st: 0, ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, s: { a: 0, k: [100, 100] }, a: { a: 0, k: [0, 0] }, ...ks }, shapes });
const doc = (op, layers) => ({ v: '5.7.0', fr: FR, ip: 0, op, w: W, h: W, layers });

// Confeti: dos cañones desde las esquinas de abajo; los papelitos suben, giran, se voltean y caen.
function confeti() {
  const op = 75, L = [];
  for (let i = 0; i < 90; i++) {
    const izq = i % 2 === 0, x0 = izq ? 40 : W - 40, d = Math.floor(r() * 6), xa = izq ? 120 + r() * 560 : W - 120 - r() * 560, ya = 40 + r() * 520, xb = xa + (r() - 0.5) * 220;
    L.push(capa(i + 1, op, {
      p: { a: 1, k: [k(d, [x0, W + 20], [0.05, 0.7], [0.3, 1]), k(d + 16, [xa, ya], [0.45, 0], [0.7, 1]), { t: op, s: [xb, W + 80] }] },
      r: { a: 1, k: [k(d, [r() * 360], [0.4, 0.4], [0.6, 0.6]), { t: op, s: [r() * 900 - 450] }] },
      s: { a: 1, k: [k(0, [100, 100], [0.5, 0.5], [0.5, 0.5]), k(18 + d, [-100, 100], [0.5, 0.5], [0.5, 0.5]), k(36 + d, [100, 100], [0.5, 0.5], [0.5, 0.5]), { t: op, s: [-100, 100] }] },
    }, [{ ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [30 + r() * 22, 16 + r() * 12] }, r: { a: 0, k: 4 } }, { ty: 'fl', c: { a: 0, k: COL[i % COL.length] }, o: { a: 0, k: 100 } }]));
  }
  return doc(op, L);
}

// Destello: anillo que se expande + rayos que salen + estrellitas de 4 puntas que titilan.
function destello() {
  const op = 36, L = [], C = [W / 2, W / 2], am = [1, 0.84, 0.3, 1];
  L.push(capa(1, op, { p: { a: 0, k: C }, o: { a: 1, k: [k(0, [100]), { t: 18, s: [0] }] } }, [{ ty: 'gr', it: [
    { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 1, k: [k(0, [40, 40], [0.1, 0.8], [0.3, 1]), { t: 18, s: [760, 760] }] } },
    { ty: 'st', c: { a: 0, k: am }, o: { a: 0, k: 100 }, w: { a: 1, k: [k(0, [26]), { t: 18, s: [2] }] }, lc: 2, lj: 2 },
    { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } }] }]));
  for (let j = 0; j < 12; j++) {
    const ang = (j / 12) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
    L.push(capa(2 + j, op, { p: { a: 0, k: C } }, [{ ty: 'gr', it: [
      { ty: 'sh', ks: { a: 0, k: { c: false, v: [[c * 120, s * 120], [c * 420, s * 420]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]] } } },
      { ty: 'tm', s: { a: 1, k: [k(4, [0], [0.3, 0], [0.5, 1]), { t: 22, s: [100] }] }, e: { a: 1, k: [k(0, [0], [0.1, 0.8], [0.3, 1]), { t: 14, s: [100] }] }, o: { a: 0, k: 0 }, m: 1 },
      { ty: 'st', c: { a: 0, k: j % 2 ? am : [1, 1, 1, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 14 }, lc: 2, lj: 2 },
      { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } }] }]));
  }
  const estrella = R => { const v = [], q = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? R * 0.22 : R; v.push([Math.cos(a) * rr, Math.sin(a) * rr]); q.push([0, 0]); } return { c: true, v, i: q, o: q }; };
  for (let j = 0; j < 9; j++) {
    const a = r() * Math.PI * 2, d = 200 + r() * 260, t0 = 3 + Math.floor(r() * 10), R = 26 + r() * 30;
    L.push(capa(20 + j, op, { p: { a: 0, k: [W / 2 + Math.cos(a) * d, W / 2 + Math.sin(a) * d] }, r: { a: 1, k: [k(t0, [0]), { t: op, s: [90] }] }, s: { a: 1, k: [k(t0, [0, 0], [0.2, 0.9], [0.4, 1.4]), k(t0 + 7, [120, 120]), k(t0 + 14, [70, 70]), { t: Math.min(op - 1, t0 + 22), s: [0, 0] }] } },
      [{ ty: 'sh', ks: { a: 0, k: estrella(R) } }, { ty: 'fl', c: { a: 0, k: j % 3 ? [1, 1, 1, 1] : am }, o: { a: 0, k: 100 } }]));
  }
  return doc(op, L);
}

// Corazones: suben desde abajo meciéndose, crecen y se desvanecen.
function corazones() {
  const op = 75, L = [];
  // corazón con dos curvas: del hundido de arriba a la punta de abajo por la izquierda, y de vuelta por la derecha
  const forma = R => ({ c: true, v: [[0, -R * 0.3], [0, R * 0.9]], o: [[-R * 0.5, -R * 0.7], [R * 1.4, -R * 1.3]], i: [[R * 0.5, -R * 0.7], [-R * 1.4, -R * 1.3]] });
  for (let i = 0; i < 16; i++) {
    const x = 80 + r() * (W - 160), d = Math.floor(r() * 25), R = 30 + r() * 45, col = [[1, 0.17, 0.33, 1], [1, 0.4, 0.55, 1], [0.95, 0.1, 0.2, 1]][i % 3];
    L.push(capa(i + 1, op, {
      p: { a: 1, k: [k(d, [x, W + 60], [0.3, 0.3], [0.6, 0.8]), { t: Math.min(op, d + 50), s: [x + (r() - 0.5) * 160, 120 + r() * 200] }] },
      r: { a: 1, k: [k(d, [-14], [0.5, 0.5], [0.5, 0.5]), k(d + 15, [14], [0.5, 0.5], [0.5, 0.5]), k(d + 30, [-14], [0.5, 0.5], [0.5, 0.5]), { t: d + 45, s: [10] }] },
      s: { a: 1, k: [k(d, [20, 20], [0.2, 0.9], [0.4, 1.3]), { t: d + 12, s: [100, 100] }] },
      o: { a: 1, k: [k(d + 30, [100]), { t: Math.min(op, d + 50), s: [0] }] },
    }, [{ ty: 'sh', ks: { a: 0, k: forma(R) } }, { ty: 'fl', c: { a: 0, k: col }, o: { a: 0, k: 100 } }]));
  }
  return doc(op, L);
}

fs.mkdirSync(DIR, { recursive: true });
for (const [n, f] of Object.entries({ confeti, destello, corazones })) { fs.writeFileSync(path.join(DIR, n + '.json'), JSON.stringify(f())); console.log('✔', n + '.json'); }
