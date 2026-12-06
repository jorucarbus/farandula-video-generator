// Memoria por persona (memoria/base.js). Gratis: vectores y juicio con Ollama local.
//   node scripts/memoria.js ingerir                      lee en vivos + noticias del disco y agrega lo nuevo
//   node scripts/memoria.js contexto "<persona>" "<tema>" lo que dijo/se dijo antes sobre ese tema
//   node scripts/memoria.js contradicciones [--max 40]   busca entre las entradas de cada persona pares que se contradigan (juicio local)
//   node scripts/memoria.js resumen                      personas con más entradas
const path = require('path');
const fs = require('fs');
const { crearBase, juzgar, bloqueContexto } = require('../memoria/base');
const F = require('../memoria/fuentes');

const DM = path.join(__dirname, '..', 'data-motor');
const [cmd, ...args] = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };

(async () => {
  const base = crearBase();
  if (cmd === 'ingerir') {
    const t0 = Date.now(), lista = [...F.deEnVivos(path.join(DM, 'en-vivos')), ...F.deNoticias(path.join(DM, 'noticias'))];
    const nuevas = await base.agregar(lista);
    const db = base.db();
    console.log(`Leídas ${lista.length}; nuevas ${nuevas.length}; total ${db.entradas.length} entradas de ${Object.keys(db.personas).length} personas (${Math.round((Date.now() - t0) / 1000)} s)`);
  } else if (cmd === 'contexto') {
    const [nombre, tema] = args, r = await base.contexto(nombre, tema, { soloConfirmado: !args.includes('--todo') });
    console.log(r.length ? bloqueContexto(nombre, r) + '\n\n' + r.map(e => `  sim ${e.sim}  ${e.id}`).join('\n') : 'Sin contexto para esa persona/tema.');
  } else if (cmd === 'contradicciones') {
    const max = Number(opt('max', 40)), db = base.db(), salida = [], vistos = new Set();
    let juzgados = 0;
    for (const e of db.entradas.slice().sort((a, b) => (a.fecha < b.fecha ? 1 : -1))) {
      for (const { e: antes, sim } of base.parecidas(e, { minimo: Number(opt('minimo', 0.62)) })) {
        const k = [antes.id, e.id].sort().join('|'); if (vistos.has(k) || antes.texto === e.texto) continue; vistos.add(k);
        if (juzgados++ >= max) break;
        const j = await juzgar(antes, e);
        if (j.contradice) { salida.push({ persona: db.personas[e.persona].nombre, sim: +sim.toFixed(3), antes: { fecha: antes.fecha, texto: antes.texto, fuente: antes.fuente.url || antes.fuente.ref }, despues: { fecha: e.fecha, texto: e.texto, fuente: e.fuente.url || e.fuente.ref }, explicacion: j.explicacion }); console.log(`⚡ ${db.personas[e.persona].nombre}: ${j.explicacion}`); }
      }
      if (juzgados >= max) break;
    }
    const f = path.join(DM, 'memoria', 'contradicciones.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(salida, null, 1));
    console.log(`${juzgados} pares juzgados, ${salida.length} posibles contradicciones → ${f}`);
  } else if (cmd === 'resumen') {
    const db = base.db(), n = {};
    for (const e of db.entradas) n[e.persona] = (n[e.persona] || { dijo: 0, dicen: 0 }), n[e.persona][e.tipo]++;
    for (const [k, v] of Object.entries(n).sort((a, b) => (b[1].dijo + b[1].dicen) - (a[1].dijo + a[1].dicen)).slice(0, 30)) console.log(`  ${db.personas[k].nombres.join(' / ').padEnd(40)} dijo ${v.dijo}  dicen ${v.dicen}`);
  } else console.log('uso: ingerir | contexto "<persona>" "<tema>" [--todo] | contradicciones [--max 40] | resumen');
})().catch(e => { console.error(e.message); process.exit(1); });
