// Actualiza las fichas de los realitys activos con titulares gratis y el modelo local. node -r dotenv/config scripts/ficha-reality.js [id]
const F = require('../envivo/ficha'), O = require('../memoria/ollama');
(async () => {
  if (!await O.disponible()) throw new Error('Ollama no responde: se intenta más tarde');
  for (const f of F.leerTodas().filter(x => (process.argv[2] ? x.id === process.argv[2] : F.activa(x)))) {
    const t0 = Date.now(), l = await F.titulares(f), n = await F.incorporar(f, l), ya = F.leerTodas().find(x => x.id === f.id);
    for (const h of f.hechos) { const a = ya && (ya.hechos || []).find(x => x.id === h.id); if (a && a.fijo) Object.assign(h, { fijo: true, estado: a.estado }); } // lo que la dueña marcó mientras corría
    F.evaluar(f); F.guardar(f); console.log(`${f.nombre}: ${l.length} titulares, ${n} hechos nuevos, ${f.hechos.filter(h => h.estado === 'confirmado').length} confirmados, ${Math.round((Date.now() - t0) / 1000)} s`);
  }
})().catch(e => { console.error('ERROR:', e.message); process.exitCode = 1; });
