// Compara el etiquetado LOCAL (Qwen2.5-VL en Ollama) contra las etiquetas que ya puso Gemini, en clips que están en disco.
// No gasta nada: Gemini no se llama (se usan sus etiquetas guardadas). Uso: node scripts/comparar-etiquetas-local.js [--n 50]
const fs = require('fs');
const path = require('path');
const B = require('../edl/biblioteca');

const DIR = path.join(__dirname, '..', 'data-motor', 'biblioteca');
const i = process.argv.indexOf('--n'), N = i > 0 ? Number(process.argv[i + 1]) : 50;
const pal = t => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-zñ]+/).filter(w => w.length >= 4));
const jaccard = (a, b) => { const A = pal(a), Bb = pal(b); if (!A.size && !Bb.size) return 1; let c = 0; for (const x of A) if (Bb.has(x)) c++; return c / (A.size + Bb.size - c || 1); };

(async () => {
  const pool = [];
  for (const f of fs.readdirSync(DIR).filter(f => f.endsWith('.etiquetas.json'))) {
    const carpeta = f.replace('.etiquetas.json', ''), et = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    for (const e of Object.values(et)) { const ruta = path.join(DIR, carpeta, 'src_' + e.id + '.mp4'); if (e.id && fs.existsSync(ruta)) pool.push({ carpeta, e, ruta }); }
  }
  // reparto entre carpetas (no 50 de la misma)
  const porC = {}; for (const x of pool) (porC[x.carpeta] = porC[x.carpeta] || []).push(x);
  const muestra = []; for (let k = 0; muestra.length < N && k < 200; k++) for (const c of Object.keys(porC)) if (porC[c][k] && muestra.length < N) muestra.push(porC[c][k]);
  console.log(`${pool.length} clips con etiqueta de Gemini en disco; muestra ${muestra.length}`);
  const filas = []; let seg = 0;
  for (const [j, x] of muestra.entries()) {
    const t0 = Date.now(); let r = null, error = null;
    try { r = B.limpiarEtiqueta(await B.llamarLocalCuadros(x.ruta, x.e), x.e); } catch (e) { error = e.message; }
    const s = (Date.now() - t0) / 1000; seg += s;
    const g = x.e;
    filas.push({ carpeta: x.carpeta, name: g.name, segundos: +s.toFixed(1), error, gemini: { tipo: g.tipo, personas: g.personas, rostro: Boolean(g.rostro), descripcion: g.descripcion, lugar: g.lugar, vestuario: g.vestuario, texto: g.texto_en_pantalla },
      local: r && { tipo: r.tipo, personas: r.personas, rostro: Boolean(r.rostro), descripcion: r.descripcion, lugar: r.lugar, vestuario: r.vestuario, texto: r.texto_en_pantalla },
      igual: r && { tipo: r.tipo === g.tipo, personas: r.personas === g.personas, rostro: Boolean(r.rostro) === Boolean(g.rostro), descripcion: +jaccard(r.descripcion, g.descripcion).toFixed(2) } });
    console.log(`${j + 1}/${muestra.length} ${s.toFixed(1)} s ${error ? 'ERROR ' + error.slice(0, 80) : `tipo ${g.tipo}/${r.tipo} personas ${g.personas}/${r.personas}`}`);
  }
  const ok = filas.filter(f => f.igual), pct = k => Math.round(100 * ok.filter(f => f.igual[k]).length / (ok.length || 1));
  const res = { fecha: new Date().toISOString(), n: filas.length, errores: filas.length - ok.length, segundosPorClip: +(seg / filas.length).toFixed(1),
    coincide: { tipo: pct('tipo'), personas: pct('personas'), rostro: pct('rostro') }, descripcionPalabrasComunes: +(ok.reduce((s, f) => s + f.igual.descripcion, 0) / (ok.length || 1)).toFixed(2), filas };
  const f = path.join(__dirname, '..', 'data-motor', 'pruebas-local', `etiquetas-comparacion${process.env.CUADRO_LOCAL_PX ? '-' + process.env.CUADRO_LOCAL_PX : ''}.json`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ ...res, filas: undefined }), '\n→', f);
})().catch(e => { console.error(e); process.exit(1); });
