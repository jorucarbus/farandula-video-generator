const test = require('node:test'), assert = require('node:assert/strict');
const PC = require('../envivo/partesCita'), NC = require('../envivo/noticiaCita');
// «texto|v» por palabra cada 0,35 s; '/' = pausa de 1 s
const palabras = (t, t0 = 100) => { const o = []; let s = t0, v = 'A'; for (const w of t.split(/\s+/)) { if (w === '/') { s += 1; continue; } const m = /^\[(.)\]$/.exec(w); if (m) { v = m[1]; continue; } o.push({ w, s: +s.toFixed(2), e: +(s + 0.33).toFixed(2), v }); s += 0.35; } return o; };
const rango = (P, t) => { const w = t.split(' '), a = P.findIndex((_, i) => w.every((x, k) => P[i + k] && P[i + k].w === x)); return [P, a, a + w.length - 1]; };
const texto = (P, g) => P.slice(g.a, g.b + 1).map(p => p.w).join(' ');

test('gancho: recupera el «no» y el «dice que» de antes, y descarta lo que luego se desmiente', () => {
  let P = palabras('/ Yo nunca le robé plata a mi hermana menor. / Fin.'), g = PC.revisarGancho(...rango(P, 'le robé plata a mi hermana menor.'));
  assert.match(texto(P, g), /^Yo nunca le robé/);
  P = palabras('/ Ella dice que le robé plata a mi hermana menor. / Fin.'); g = PC.revisarGancho(...rango(P, 'le robé plata a mi hermana menor.'));
  assert.match(texto(P, g), /^Ella dice que/);
  P = palabras('/ Yo le robé plata a mi hermana. Mentira, es broma.'); assert.match(PC.revisarGancho(...rango(P, 'Yo le robé plata a mi hermana.')).no, /broma/);
  P = palabras('/ Yo me voy del país con él si me lo pide llorando.'); assert.match(PC.revisarGancho(...rango(P, 'Yo me voy del país con él')).no, /condición/);
  P = palabras('/ Yo te vestí a ti [B] mentira yo me vestí solo.'); assert.ok(PC.revisarGancho(...rango(P, 'te vestí a ti mentira yo me')).no);
});

test('proponer: tiempos de las palabras, contexto no literal descartado y sin gancho honesto no hay partes', async () => {
  const P = palabras('/ Todo empezó cuando él llegó a mi casa sin un centavo en el bolsillo. / Yo le compré ropa y zapatos. Ahora se hace el famoso y no saluda. / Chao.'), cita = { t0: P[14].s, t1: P[P.length - 2].e };
  const r = await PC.proponer(P, cita, { llamar: async () => ({ remate: 'Yo le compré ropa y zapatos. Ahora se hace el famoso y no saluda.', ganchos: ['Yo le compré ropa y zapatos.'], contexto: 'Todo empezó cuando él llegó a mi casa sin un centavo en el bolsillo.' }) });
  assert.equal(r.ganchos[0].texto, 'Yo le compré ropa y zapatos.'); assert.match(r.contexto.texto, /^Todo empezó/); assert.ok(r.remate.duracion > r.ganchos[0].duracion);
  const n = await PC.proponer(P, cita, { llamar: async () => ({ ganchos: [], contexto: 'algo que nadie dijo jamás en el programa de hoy' }) }); assert.ok(n.avisos.some(a => /no es literal/.test(a)));
});

const partes = { gancho: { texto: 'Yo te vestí', duracion: 3 }, contexto: { texto: 'Hace cinco años', duracion: 8 }, remate: { texto: 'Yo te vestí, malagradecido', duracion: 10 } };
const guion = 'Catrina contó todo. Dice que le dio ropa. Él ahora es famoso. Y ella no se quedó callada:';
test('marcas: ida y vuelta, mover y borrar el contexto', () => {
  const g = { script: guion, cita: { id: 'c', partes } }, m = NC.guionMarcado(g);
  assert.match(m, /^\[GANCHO: «Yo te vestí»\]/); assert.match(m, /ropa\.\s+\[CONTEXTO/); assert.match(m, /\[REMATE: [^\]]+\]$/);
  const r = NC.leerGuionMarcado(m, g.cita); assert.equal(r.script, guion); assert.deepEqual(PC.puntos(guion, r.cita.partes).map(p => p.palabrasAntes), PC.puntos(guion, partes).map(p => p.palabrasAntes));
  assert.equal(NC.guionMarcado({ script: r.script, cita: r.cita }), m, 'aprobar sin tocar nada no cambia nada');
  const sin = NC.leerGuionMarcado(m.replace(/\[CONTEXTO[^\]]*\]/, ''), g.cita); assert.equal(sin.script, guion); assert.equal(sin.cita.partes.contexto, null); assert.ok(sin.cita.partes.gancho);
  const mov = NC.leerGuionMarcado('[GANCHO] Catrina contó todo. [CONTEXTO] Dice que le dio ropa. [REMATE]', g.cita); assert.equal(PC.puntos(mov.script, mov.cita.partes)[1].palabrasAntes, 3);
  assert.equal(NC.leerGuionMarcado('Hola [CITA] chao', { id: 'c' }).cita.caracter, 4);
});

test('eco: se quita la frase que copia la transcripción y no las demás', () => {
  const r = PC.quitarEco('Catrina contó su versión en el podcast. Dile otra vez que Ismael te devuelva la chompa. Ella dice que le regaló ropa hace cinco años. Tres. Cuatro. Fin:', 'ya dile otra vez que Ismael te devuelva la chompa y');
  assert.deepEqual(r.fuera, ['Dile otra vez que Ismael te devuelva la chompa.']); assert.match(r.script, /Ella dice que le regaló ropa/);
});

test('cierre: sin pregunta ni moraleja, termina en dos puntos', () => {
  assert.equal(PC.asegurarCierre('Uno. Dos. Tres. Ella respondió así: ¿Y tú qué opinas?').script, 'Uno. Dos. Tres. Ella respondió así:');
  assert.match(PC.asegurarCierre('Uno. Dos. Tres. Y se enojó. ¿Qué opinas?').script, /se enojó\. Y así lo dijo:$/);
  const n = PC.palabrasNarrador(partes); assert.ok(n >= 90 && n <= 165);
});
