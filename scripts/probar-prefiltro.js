// Mide el prefiltro local (envivo/prefiltro.js) sobre transcripciones en disco. No gasta nada.
// Uso: node scripts/probar-prefiltro.js <transcripcion.json> [más...] [--umbral 5]
// Si junto a la transcripción hay un citas.json (de Gemini), informa cuántas de esas citas sobreviven al filtro.
const fs = require('fs');
const path = require('path');
const P = require('../envivo/prefiltro');

const args = process.argv.slice(2), iu = args.indexOf('--umbral'), umbral = iu >= 0 ? Number(args[iu + 1]) : 5;
const archivos = args.filter((a, i) => !a.startsWith('--') && !(iu >= 0 && i === iu + 1));
(async () => {
  const informe = [];
  for (const f of archivos) {
    const tr = JSON.parse(fs.readFileSync(f, 'utf8')), t0 = Date.now();
    const bs = P.bloques(tr.palabras), pts = await P.puntuar(bs, { alAvanzar: (i, n) => process.stdout.write(`\r${path.basename(f)} ${i}/${n}   `) });
    const seg = (Date.now() - t0) / 1000, el = P.elegir(pts, { umbral });
    const citasF = path.join(path.dirname(f), 'citas.json'), citas = fs.existsSync(citasF) && path.basename(f) === 'transcripcion.json' ? (JSON.parse(fs.readFileSync(citasF, 'utf8')).citas || []) : [];
    const sobreviven = citas.filter(c => el.tramos.some(t => c.t0 >= t.t0 - 1 && c.t1 <= t.t1 + 1));
    const r = { archivo: f, duracion: Math.round(tr.duracion), bloques: pts.length, segundos: Math.round(seg), sinPuntaje: pts.filter(b => b.puntaje == null).length,
      queda: el.fraccionQueda, citasGemini: citas.length, citasSobreviven: sobreviven.length, histograma: Array.from({ length: 11 }, (_, k) => pts.filter(b => b.puntaje === k).length), bloquesPuntuados: pts };
    informe.push(r);
    console.log(`\n${path.basename(path.dirname(f))}/${path.basename(f)}: ${r.duracion} s, ${r.bloques} bloques en ${r.segundos} s; queda ${Math.round(r.queda * 100)} % con umbral ${umbral}${citas.length ? `; citas de Gemini que sobreviven ${sobreviven.length}/${citas.length}` : ''}`);
  }
  const out = path.join(__dirname, '..', 'data-motor', 'pruebas-local', 'prefiltro-resultado.json'); fs.writeFileSync(out, JSON.stringify({ umbral, informe }, null, 1)); console.log('→', out);
})().catch(e => { console.error(e); process.exit(1); });
