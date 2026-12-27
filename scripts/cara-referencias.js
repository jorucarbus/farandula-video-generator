// Cara de una persona que el motor no conoce, TRIANGULADA desde links que ella pega (pedido de ella 2026-12-13): de cada link
// (foto, video de YouTube/TikTok/Instagram/Facebook, perfil de Instagram) se sacan 2-3 cuadros; Gemini compara caras SIN identificar
// a nadie y elige a la persona que se repite en la mayoría de las FUENTES distintas (en un link pueden salir varias; la que está
// en todos es ella). Esa foto queda como su cara aprobada (data-motor/personas/<slug>.jpg + .rostro.json + .referencias.json)
// y, si no se pide lo contrario, se buscan sus tomas de paso. Con --noticia actualiza el material.json de esa noticia.
// Uso: node scripts/cara-referencias.js --persona "Nombre" --links "url1|url2|url3" [--noticia dir] [--sin-tomas]
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..'), P = require('../edl/personas'), T = require('../edl/tomasDePaso');
const YTDLP = process.env.YTDLP_BIN || 'yt-dlp', FFMPEG = process.env.FFMPEG || 'ffmpeg';
const log = (...a) => console.log(...a);

const esImagen = u => /\.(jpe?g|png|webp)(\?|$)/i.test(u);
const perfilIG = u => { const m = /instagram\.com\/([\w.]+)\/?(?:\?.*)?$/i.exec(u); return m && !['p', 'reel', 'reels', 'stories', 'tv'].includes(m[1]) ? m[1] : null; };
const limpiarLinks = txt => [...new Set(String(txt || '').split(/[\s|,]+/).map(s => s.trim()).filter(s => /^https?:\/\/\S+$/i.test(s)))].slice(0, 8);

// cuadros de un video: al 20 %, 50 % y 80 % (se baja en baja resolución: solo hace falta ver caras)
function cuadrosDeVideo(url, dir, i) {
  if (/tiktok\.com\/@[\w.-]+\/?(\?.*)?$/i.test(url)) throw new Error('perfil de TikTok: sin un video no se puede leer; uso los links de videos');
  // TikTok: primero sin cookies (con las guardadas a veces responde 403) y, si falla, con ellas
  const v = path.join(dir, `v${i}.mp4`), cookies = [];
  // un link de perfil es una lista: solo el primer video (bajar todo el perfil hace que TikTok responda 403)
  const bajar = () => execFileSync(YTDLP, ['-f', 'b[height<=720]/bv*[height<=720]/b', '--no-playlist', '--playlist-items', '1', '--no-warnings', ...cookies, ...(cookies.length ? [] : require('../edl/sesionYoutube').args(url)), '-o', v, url], { timeout: 300000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const motivo = e => (String(e.stderr || e.message).match(/ERROR:.*$/m) || [String(e.message).slice(0, 120)])[0];
  try { bajar(); } catch (e) { // un 403 suelto pasa si se piden varios seguidos: se espera y se intenta una vez más (en TikTok, con las cookies guardadas)
    if (/tiktok\.com/i.test(url) && fs.existsSync(T.COOKIES_TT)) cookies.push('--cookies', T.COOKIES_TT);
    log(`  ${motivo(e).slice(0, 140)} · reintento en 20 s`); execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},20000)']);
    try { bajar(); } catch (e2) { throw new Error(motivo(e2)); }
  }
  const dura = Number(execFileSync(require('ffprobe-static').path, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', v], { encoding: 'utf8' })) || 10;
  return [0.2, 0.5, 0.8].map((p, k) => { const f = path.join(dir, `f${i}_${k}.jpg`); execFileSync(FFMPEG, ['-y', '-v', 'error', '-ss', String(dura * p), '-i', v, '-frames:v', '1', '-q:v', '3', f]); return f; }).filter(f => fs.existsSync(f));
}
async function fotosDeLink(url, dir, i) {
  if (esImagen(url)) { const f = path.join(dir, `f${i}_0${path.extname(new URL(url).pathname) || '.jpg'}`); const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return [f]; }
  const ig = perfilIG(url); if (ig) { const FI = require('../edl/fotoInstagram'), d = path.join(dir, `ig${i}`); const r = FI.bajarFotos(ig, { salida: d, cuantas: 3 }); if (!r.ok) throw new Error(r.error || 'Instagram no respondió'); return fs.readdirSync(d).filter(x => /\.(jpe?g|png|webp)$/i.test(x)).slice(0, 3).map(x => path.join(d, x)); }
  return cuadrosDeVideo(url, dir, i);
}

const PROMPT = n => `Te paso fotos sacadas de ${n} FUENTES distintas (cada foto dice de qué fuente sale). En una fuente pueden salir varias personas.
Busco a UNA persona: la que aparece en la MAYORÍA de las fuentes distintas (no la más llamativa de una sola foto). No digas quién es: solo compara caras.
Si ninguna cara se repite en al menos 2 fuentes, "seguro": false.
Responde SOLO JSON: {"seguro":true|false,"fuentes_donde_sale":n,"fotos":[{"foto":n,"sale":true|false,"nitida":true|false,"de_frente":true|false,"despejada":true|false,"box_2d":[ymin,xmin,ymax,xmax],"mira":"izquierda"|"derecha"|"frente"}]}
box_2d = rectángulo AJUSTADO a SU rostro (frente a barbilla), en 0-1000, solo en las fotos donde sale.`;

// fotos: [{ ruta, fuente }] → { ruta, an, fuentes } o null
async function triangular(fotos, nFuentes, { llamar = null } = {}) {
  const g = require('../gemini'), partes = [{ text: PROMPT(nFuentes) }];
  for (const [i, f] of fotos.entries()) partes.push({ text: `Foto ${i + 1} (fuente ${f.fuente + 1}):` }, ...(await g.parteMultimodal('imagen', f.ruta)));
  const r = await (llamar ? llamar(partes) : g.llamarJSON(partes[0].text, partes.slice(1), g.TAREAS.historias));
  if (!r || !r.seguro || !Array.isArray(r.fotos)) return null;
  const sale = r.fotos.filter(x => x.sale && fotos[Number(x.foto) - 1]), fuentes = new Set(sale.map(x => fotos[Number(x.foto) - 1].fuente));
  if (fuentes.size < Math.min(2, nFuentes)) return null; // triangular = que se repita en fuentes distintas
  const { loadImage } = require('@napi-rs/canvas'); let mejor = null;
  for (const x of sale) {
    const f = fotos[Number(x.foto) - 1]; if (x.nitida === false || !Array.isArray(x.box_2d) || x.box_2d.length !== 4) continue;
    const img = await loadImage(fs.readFileSync(f.ruta)), [y0, x0, y1, x1] = x.box_2d.map(v => Math.max(0, Math.min(1000, Number(v)))), W = img.width, H = img.height;
    const rostro = { cx: (x0 + x1) / 2000, cy: (y0 + y1) / 2000, r: Math.max((x1 - x0) / 1000 * W, (y1 - y0) / 1000 * H) / 2 / W }, puntos = rostro.r * W * (x.de_frente === false ? 0.5 : 1) * (x.despejada === false ? 0.3 : 1);
    if (!mejor || puntos > mejor.puntos) mejor = { ruta: f.ruta, puntos, an: { rostro, mira: x.mira || 'frente', una_persona: true, nitida: true } };
  }
  return mejor && { ...mejor, fuentes: fuentes.size };
}

async function main() {
  const persona = String(arg('--persona', '')).trim(), links = limpiarLinks(arg('--links', ''));
  if (!persona) throw new Error('falta --persona'); if (links.length < 2) throw new Error('hacen falta al menos 2 links distintos para triangular la cara');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'referencias-')), fotos = [];
  try {
    for (const [i, u] of links.entries()) {
      if (i) await new Promise(r => setTimeout(r, 5000)); // sin prisa entre links: pedir muchos seguidos a la misma red trae 403
      try { const fs_ = await fotosDeLink(u, dir, i); fs_.forEach(r => fotos.push({ ruta: r, fuente: i })); log(`  link ${i + 1}: ${fs_.length} cuadro(s)`); } catch (e) { log(`  link ${i + 1}: no se pudo (${String(e.message).slice(0, 100)})`); }
    }
    const n = new Set(fotos.map(f => f.fuente)).size; if (n < 2) throw new Error('solo pude abrir ' + n + ' link(s): hacen falta 2 o más');
    log(`Triangulando la cara de ${persona} en ${fotos.length} cuadros de ${n} fuentes…`);
    // la PC compara las caras (herramientas/cara_fotos.py, sin Gemini; pedido de ella 2026-12-27). TOMAS_GEMINI=1 vuelve a Gemini.
    const m = process.env.TOMAS_GEMINI === '1' ? await triangular(fotos, n) : (r => (r.ok ? { ruta: r.foto, an: { rostro: r.rostro, mira: r.mira }, fuentes: r.coinciden } : null))(require('../edl/caraLocal').desdeFotos(fotos.map(f => f.ruta), { fuentes: fotos.map(f => f.fuente) })); if (!m) throw new Error('ninguna cara se repite con seguridad entre los links: pasa links donde salga sola o más de cerca');
    fs.mkdirSync(P.DIR, { recursive: true });
    const base = path.join(P.DIR, P.slug(persona)), destino = base + '.jpg';
    execFileSync(FFMPEG, ['-y', '-v', 'error', '-i', m.ruta, '-q:v', '2', destino]);
    fs.writeFileSync(base + '.rostro.json', JSON.stringify({ rostro: m.an.rostro, mira: m.an.mira }));
    require('../edl/caraLocal').quitarFalta(persona);
    fs.writeFileSync(base + '.referencias.json', JSON.stringify({ links, fuentes: m.fuentes, fecha: new Date().toISOString() }, null, 1));
    log(`Cara de ${persona} confirmada en ${m.fuentes} de ${n} fuentes → ${path.relative(RAIZ, destino)} (si no es ella, recházala en Caras)`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  if (process.argv.includes('--sin-tomas')) return;
  // con la cara, las tomas de paso (y el material de la noticia se actualiza)
  const out = execFileSync(process.execPath, [path.join(RAIZ, 'scripts', 'tomas-de-paso.js'), '--persona', persona], { cwd: RAIZ, encoding: 'utf8', timeout: 25 * 60e3, maxBuffer: 64 << 20 });
  process.stdout.write(out);
  const nt = Number((/Tomas guardadas: (\d+)/.exec(out) || [])[1] || 0), drv = /Drive: (?:carpeta NUEVA )?(\S+)/.exec(out);
  const fn = arg('--noticia') && path.join(arg('--noticia'), 'material.json');
  if (fn && fs.existsSync(fn)) { const j = JSON.parse(fs.readFileSync(fn, 'utf8')), o = (j.personas || []).find(x => x.nombre === persona); if (o) { Object.assign(o, { estado: nt ? 'buscadas' : 'sin tomas', tomasNuevas: nt, carpeta: o.carpeta || (drv && drv[1]) || null, nota: nt ? `${nt} toma(s) nuevas (cara por tus links)` : 'cara lista, pero sin planos limpios' }); fs.writeFileSync(fn, JSON.stringify(j, null, 1)); } }
}

if (require.main === module) main().catch(e => { console.error('FALLO', e.message); process.exit(1); });
module.exports = { triangular, limpiarLinks, perfilIG, esImagen };
