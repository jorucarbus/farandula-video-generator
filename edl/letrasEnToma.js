// TOMAS CON LETRAS ENCIMA (todo local y gratis: herramientas/letras.py, OCR de Windows). Una toma nunca sale con texto ajeno, usuario o logo de otra cuenta.
// Por toma: 1) otro momento del mismo video sin letras  2) encuadre que las deja fuera sin cortar la cara ni pixelar  3) se descarta. No se difumina nada.
// Los letreros de la escena y la ropa (clase «escena») no cuentan. Se mide una vez por clip y queda en <carpeta>.letras.json; a mano: cambio 'usar' | 'descartar'.
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), BIB = path.join(DM, 'biblioteca'), CACHE = path.join(DM, 'protegidas');
const VERSION = 2, LARGO = 3.1, ANCHO_MIN = 416, AIRE = 0.008, CAMBIOS = ['usar', 'descartar']; // 416 px = la tarjeta (665 px) ampliada 1,6×, el tope de calidadClip
const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const archivo = c => path.join(BIB, `${c}.letras.json`), carpetaOk = c => typeof c === 'string' && /^[\p{L}\p{N}_ .-]+$/u.test(c);
const exenta = c => /^_episodio-/.test(c || '') || c === 'insertos'; // el propio programa que se cita (su logo es la fuente) o un link que ella misma eligió para esa palabra
const datos = c => leer(archivo(c), {});
function guardar(c, cambios) { const d = { ...datos(c), ...cambios }; fs.mkdirSync(BIB, { recursive: true }); fs.writeFileSync(archivo(c) + '.tmp', JSON.stringify(d)); fs.renameSync(archivo(c) + '.tmp', archivo(c)); return d; }
const vale = m => Boolean(m && m.v === VERSION);

function correr(pedido) {
  const f = path.join(os.tmpdir(), `letras-${process.pid}-${Date.now()}.json`); fs.writeFileSync(f, JSON.stringify(pedido));
  try { const { cmd, pre } = require('../herramientas/python').pyRostros(), r = spawnSync(cmd, [...pre, path.join(__dirname, '..', 'herramientas', 'letras.py'), f], { encoding: 'utf8', windowsHide: true, timeout: 600000, maxBuffer: 64 << 20, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); return JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { return {}; } finally { try { fs.unlinkSync(f); } catch { /* ya no estaba */ } }
}
// clips: [{ id, ruta }] → mide lo que falte (de 5 en 5, guardando) y devuelve las medidas de la carpeta
function medir(carpeta, clips, { ejecutar = correr, log = () => {}, rehacer = false } = {}) {
  let d = datos(carpeta); if (exenta(carpeta)) return d;
  const faltan = clips.filter(c => c && c.ruta && (rehacer || !vale(d[c.id])) && fs.existsSync(c.ruta));
  for (let i = 0; i < faltan.length; i += 5) {
    const r = ejecutar(faltan.slice(i, i + 5).map(c => ({ id: c.id, ruta: path.resolve(c.ruta) }))), bien = {};
    for (const c of faltan.slice(i, i + 5)) { if (vale(r[c.id])) bien[c.id] = { ...r[c.id], ...(d[c.id] && d[c.id].cambio ? { cambio: d[c.id].cambio } : {}) }; else log(`no pude medir las letras de ${c.id}${r[c.id] && r[c.id].error ? ': ' + r[c.id].error : ''}`); }
    if (Object.keys(bien).length) d = guardar(carpeta, bien);
  }
  return d;
}
function cambiar(carpeta, id, cambio) {
  if (!carpetaOk(carpeta) || !/^[\w-]+$/.test(id || '')) throw new Error('toma inválida'); if (cambio && !CAMBIOS.includes(cambio)) throw new Error('cambio inválido');
  const x = { ...datos(carpeta)[id] }; if (cambio) x.cambio = cambio; else delete x.cambio; guardar(carpeta, { [id]: x }); return x.cambio || null;
}

const letras = (m, t0, t1) => (m.lineas || []).filter(l => l.clase !== 'escena' && l.t0 < t1 && l.t1 > t0);
const pisa = (l, r, a = 0) => l.x0 - a < r.x + r.w && l.x1 + a > r.x && l.y0 - a < r.y + r.h && l.y1 + a > r.y;
// lo que se ve de un video en la tarjeta 9:16, centrado en cx (0-1 del cuadro)
function visible(m, cx = 0.5) { const r = (m.ancho / m.alto) / (9 / 16); return r >= 1 ? { x: Math.max(0, Math.min(1 - 1 / r, cx - 0.5 / r)), y: 0, w: 1 / r, h: 1 } : { x: 0, y: (1 - r) / 2, w: 1, h: r }; }
// la cabeza entera de quien sale (y de los demás rostros grandes) entre t0 y t1
function cabezas(m, t0, t1) {
  const q = (m.cuadros || []).filter(([t]) => t >= t0 - 0.01 && t <= t1), con = q.filter(([, c]) => c.length), todas = con.flatMap(([, c]) => c), max = Math.max(0, ...todas.map(c => c[3] - c[1])), g = todas.filter(c => c[3] - c[1] >= max * 0.55);
  if (!g.length) return { parte: 0, caja: null };
  const a = g.map(([x0, y0, x1, y1]) => ({ x0: x0 - (x1 - x0) * 0.25, x1: x1 + (x1 - x0) * 0.25, y0: y0 - (y1 - y0) * 0.45, y1: y1 + (y1 - y0) * 0.25 }));
  return { parte: con.length / q.length, caja: { x0: Math.max(0, Math.min(...a.map(b => b.x0))), y0: Math.max(0, Math.min(...a.map(b => b.y0))), x1: Math.min(1, Math.max(...a.map(b => b.x1))), y1: Math.min(1, Math.max(...a.map(b => b.y1))) } };
}
// el recorte 9:16 más grande que contiene la cabeza y ninguna letra → { x, y, w, h } o null
function recorte(m, t0, t1) {
  const c = cabezas(m, t0, t1), L = letras(m, t0, t1); if (!c.caja || c.parte < 0.6) return null;
  const maxW = Math.min(m.ancho, m.alto * 9 / 16), b = c.caja, N = 14;
  for (let w = maxW; w >= ANCHO_MIN; w -= maxW * 0.04) {
    const W = w / m.ancho, H = w * 16 / 9 / m.alto, xa = Math.max(0, b.x1 - W), xb = Math.min(1 - W, b.x0), ya = Math.max(0, b.y1 - H), yb = Math.min(1 - H, b.y0); if (xa > xb + 1e-6 || ya > yb + 1e-6) continue;
    let mejor = null;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const r = { x: xa + (xb - xa) * i / N, y: ya + (yb - ya) * j / N, w: W, h: H }; if (L.some(l => pisa(l, r, AIRE))) continue;
      const p = Math.abs(((b.x0 + b.x1) / 2 - r.x) / W - 0.5) + Math.abs(((b.y0 + b.y1) / 2 - r.y) / H - 0.38); if (!mejor || p < mejor.p) mejor = { p, r };
    }
    if (mejor) return mejor.r;
  }
  return null;
}
// → { estado: normal|tramo|recorte|descartada, ss, crop, donde }
function resolver(m, ss, { centro = 0.5 } = {}) {
  if (m.cambio === 'usar') return { estado: 'normal', ss, motivo: 'a mano: se usa tal cual' }; if (m.cambio === 'descartar') return { estado: 'descartada', ss, motivo: 'a mano: no usar' };
  const limpio = (t, cx) => { const v = visible(m, cx); return !letras(m, t, t + LARGO).some(l => pisa(l, v)); };
  const medido = !(m.total > m.dur + 1) || ss + LARGO <= m.dur; // de un video largo solo se usa lo que se midió
  if (medido && limpio(ss, 0.5) && limpio(ss, centro)) return { estado: 'normal', ss, motivo: 'sin letras' };
  const tope = Math.max(0, m.dur - LARGO - 0.1), ts = []; for (let t = 0; t <= tope + 1e-6; t += 0.5) ts.push(+t.toFixed(2)); ts.sort((a, b) => Math.abs(a - ss) - Math.abs(b - ss));
  const cx = t => { const c = cabezas(m, t, t + LARGO).caja; return c ? (c.x0 + c.x1) / 2 : 0.5; }, donde = (t, r) => { const c = cabezas(m, t, t + LARGO).caja; return c ? [((c.x0 + c.x1) / 2 - r.x) / r.w, ((c.y0 + c.y1) / 2 - r.y) / r.h, Math.min(0.45, (c.x1 - c.x0) / r.w / 2.6)].map(v => +v.toFixed(3)) : null; };
  // solo momentos de la misma escena: en otra escena del mismo video puede salir otra persona
  const en = (t, d = LARGO) => (m.cuadros || []).filter(q => q[0] >= t - 0.26 && q[0] <= t + d && q.length > 2), masCaras = () => { const n = {}; for (const q of en(0, 1e9)) if (q[1].length) n[q[2]] = (n[q[2]] || 0) + 1; return +(Object.keys(n).sort((a, b) => n[b] - n[a])[0] || 0); }, pide = medido && en(ss, 1.5).length ? en(ss, 1.5).map(q => q[2]) : [masCaras()], misma = t => en(t).every(q => pide.includes(q[2]));
  const otro = ts.find(t => misma(t) && cabezas(m, t, t + LARGO).parte >= 0.6 && limpio(t, cx(t))); if (otro !== undefined) { const v = visible(m, cx(otro)); return { estado: 'tramo', ss: otro, crop: v, donde: donde(otro, v), motivo: `${medido ? 'otro momento sin letras' : 'momento ya revisado'} (${otro} s)` }; }
  let mejor = null; for (const t of [ss <= tope ? ss : tope, ...ts]) { if (t !== ss && !misma(t)) continue; const r = recorte(m, t, t + LARGO); if (r && (!mejor || r.w > mejor.r.w * 1.1)) mejor = { t, r }; }
  if (mejor) return { estado: 'recorte', ss: mejor.t, crop: mejor.r, donde: donde(mejor.t, mejor.r), motivo: 'encuadre que deja las letras fuera' };
  const l = letras(m, 0, 1e9).find(x => x.clase !== 'duda'); return { estado: 'descartada', ss, motivo: `letras encima${l ? `: «${l.texto.slice(0, 40)}»` : ''}` };
}

const ffmpeg = a => spawnSync(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-v', 'error', ...a], { windowsHide: true, timeout: 120000 }).status === 0;
function cortar({ carpeta, id, ruta, m, r, cortarCon = ffmpeg }) {
  const c = r.crop, k = path.join(CACHE, carpeta, `${id}-letras${VERSION}-${[r.ss, c.x, c.y, c.w].map(v => Math.round(v * 1000)).join('_')}.mp4`); if (fs.existsSync(k)) { try { const t = new Date(); fs.utimesSync(k, t, t); } catch { /* opcional */ } return k; }
  const par = v => Math.max(0, Math.floor(v / 2) * 2); fs.mkdirSync(path.dirname(k), { recursive: true });
  const ok = cortarCon(['-ss', String(r.ss), '-t', String(LARGO), '-i', ruta, '-an', '-vf', `crop=${par(c.w * m.ancho)}:${par(c.h * m.alto)}:${par(c.x * m.ancho)}:${par(c.y * m.alto)},scale=720:1280:flags=lanczos,setsar=1,fps=30`, '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', k + '.tmp.mp4']);
  if (!ok) return null; fs.renameSync(k + '.tmp.mp4', k); return k;
}

// Un video. proteccion: sesión de edl/proteccion.js (o null); va después, sobre la toma ya sin letras. Mismo contrato que proteccion.toma, pero siempre devuelve algo o null.
function crearSesion({ proteccion = null, log = () => {}, ejecutar = correr, cortarCon = ffmpeg } = {}) {
  const hechas = [];
  return {
    hechas,
    toma(x) {
      let r = null, m = null, ruta = x.ruta;
      if (!exenta(x.carpeta)) {
        m = medir(x.carpeta, [x], { ejecutar, log })[x.id];
        if (vale(m) || (m && m.cambio)) {
          r = resolver(m.ancho ? m : { ...m, dur: 0, ancho: 720, alto: 1280 }, x.ss, { centro: x.centro }); if (r.crop) { ruta = cortar({ ...x, m, r, cortarCon }); if (!ruta) r = { ...r, estado: 'descartada', motivo: 'no se pudo recortar' }; }
          hechas.push({ carpeta: x.carpeta, id: x.id, ss: +r.ss.toFixed(2), estado: r.estado, motivo: r.motivo }); if (r.estado !== 'normal') log(`  toma ${x.id}: ${r.estado} (${r.motivo})`);
          if (r.estado === 'descartada') return null;
        } else hechas.push({ carpeta: x.carpeta, id: x.id, ss: x.ss, estado: 'sin medir', motivo: 'no se pudo medir' });
      }
      const listo = r && r.crop, p = proteccion ? proteccion.toma(listo ? { ...x, ruta, ss: 0, centro: 0.5, clave: path.basename(ruta) } : x) : undefined; if (p === null || (p && p.estado !== 'normal')) return p;
      return listo ? { estado: 'cerca', ruta, donde: r.donde, motivo: r.motivo } : p || { estado: 'normal', motivo: 'sin letras' };
    },
  };
}

// ¿el cuadro del segundo t está sin letras en TODA la imagen? (portada y círculos). Mide el clip si hace falta; si no se puede medir, vale.
function cuadroLimpio(carpeta, id, ruta, t, o = {}) { if (exenta(carpeta)) return true; const m = medir(carpeta, [{ id, ruta }], o)[id]; return !vale(m) || (!(m.total > m.dur + 1 && t > m.dur) && m.cambio !== 'descartar' && !letras(m, t - 0.3, t + 0.3).length); }
// de lo ya medido: { limpia: se puede usar, conLetras: tiene letras en algún momento, texto, cambio } o null
function estadoDe(m) { if (!vale(m)) return m && m.cambio ? { limpia: m.cambio === 'usar', conLetras: false, texto: '', cambio: m.cambio } : null; const l = letras(m, 0, 1e9).filter(x => x.clase !== 'duda'); return { limpia: resolver(m, 0).estado !== 'descartada', conLetras: l.length > 0, texto: [...new Set(l.map(x => x.texto))].slice(0, 3).join(' · '), cambio: m.cambio || null }; }
function resumen(carpeta, ids = null) { const d = datos(carpeta), e = (ids || Object.keys(d)).map(id => estadoDe(d[id])); return { medidas: e.filter(Boolean).length, limpias: e.filter(x => x && x.limpia).length, conLetras: e.filter(x => x && x.conLetras).length, total: e.length }; }
// quita las que ya se sabe que no se pueden usar; primero las que no tienen letras
function ordenar(carpeta, ids) { const d = datos(carpeta), p = id => { const e = estadoDe(d[id]); return !e ? 1 : !e.limpia ? 9 : e.conLetras ? 2 : 0; }; return ids.map((id, i) => ({ id, i, p: p(id) })).filter(x => x.p < 9).sort((a, b) => (a.p === 2) - (b.p === 2) || a.i - b.i).map(x => x.id); }

module.exports = { VERSION, datos, medir, cambiar, resolver, recorte, crearSesion, cuadroLimpio, estadoDe, resumen, ordenar, exenta };
