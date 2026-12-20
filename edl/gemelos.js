// Videos gemelos (mismo hecho, dos canales, mismo día): el segundo guion NO debe parecerse en nada al primero, salvo la cita textual.
// Antes solo se le pasaba el guion hermano con «no te le parezcas» y salían con el mismo esqueleto: mismo dato de apertura, mismo
// orden de datos, la misma pregunta al público, el mismo comentario y la misma frase antes del clip (#70 de Paolita, 2026-12-11).
// Aquí, sin modelo: se lee el esqueleto del guion hermano (qué dato cuenta cada frase) y se le dan al segundo indicaciones
// concretas; después se mide si igual se parece, para UN reintento.
const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const VACIAS = new Set('para pero porque como cuando donde desde hasta sobre entre tras ante contra sin este esta estos estas ese esa esos esas aquel aquella todo toda todos todas muy mas menos tambien ademas luego despues antes ahora aqui alli hace hizo tiene tienen tenia habia fueron sido estaba estan siempre nunca nadie algo alguien cada otro otra otros otras mismo misma ella ellos ellas suya suyo quien cual cuales'.split(' '));
const claves = t => new Set((norm(t).match(/[a-zñ0-9]+/g) || []).filter(w => w.length >= 4 && !VACIAS.has(w)).map(w => w.slice(0, 5)));
const frases = t => (String(t).replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…:]*|[^.!?…]+$/g) || []).map(s => s.trim()).filter(s => s.length > 3);

// Qué dato (índice en `hechos`, contando también los comentarios) cuenta cada frase; -1 si ninguno se parece lo bastante.
function datoDe(frase, hechos) {
  const ks = hechos.map(h => claves(h.texto)), df = new Map(); ks.forEach(k => k.forEach(w => df.set(w, (df.get(w) || 0) + 1)));
  const f = claves(frase), comun = w => hechos.length >= 4 && df.get(w) / hechos.length >= 0.4; // el nombre de la protagonista sale en casi todos: no distingue
  const pts = ks.map(k => { let c = 0; for (const w of k) if (f.has(w) && !comun(w)) c++; return c; }), max = Math.max(0, ...pts), i = pts.indexOf(max);
  return max >= 2 && pts.filter(p => p === max).length === 1 ? i : -1;
}

function esqueleto(script, hechos = []) {
  const fs_ = frases(script), datos = fs_.map(f => datoDe(f, hechos));
  return { frases: fs_, datos, orden: datos.filter((d, i) => d >= 0 && datos.indexOf(d) === i), abre: datos.find(d => d >= 0) ?? -1,
    pregunta: fs_.findIndex(f => f.includes('?')), comentarios: [...new Set(datos.filter(d => d >= 0 && hechos[d] && hechos[d].comentario))], presenta: fs_.length ? fs_[fs_.length - 1] : '' };
}

// Indicaciones para el segundo guion, sacadas del esqueleto del primero.
function nota(evitar, hechos = [], { mismaApertura = false } = {}) {
  if (!evitar) return '';
  const e = esqueleto(evitar, hechos), n = i => i + 1, l = [];
  l.push('=== VIDEO GEMELO: TU GUION NO PUEDE PARECERSE EN NADA AL DEL OTRO CANAL (solo la cita textual es la misma) ===');
  if (mismaApertura) l.push('- Los dos abren con la noticia principal (la idea 1 del esquema: es lo más viral y nuevo), pero tú la cuentas con OTRAS palabras, entrando por otro detalle de esa misma idea; el resto, en otro orden.');
  else if (e.abre >= 0) { const tarde = e.orden.slice(-2).filter(d => !(hechos[d] || {}).comentario), libres = hechos.map((h, i) => i).filter(i => !e.orden.includes(i) && !hechos[i].comentario && !hechos[i].contexto);
    l.push(`- El otro abre con el dato ${n(e.abre)}. PROHIBIDO abrir con ese dato ni con esa idea. Abre con ${libres.length ? `un dato que él no usa (${libres.slice(0, 3).map(n).join(', ')})` : tarde.length ? `el dato ${n(tarde[0])}, que él deja para el final` : 'otro dato'}.`); }
  if (e.orden.length >= 3) l.push(`- El otro cuenta los datos en este orden: ${e.orden.map(n).join(' → ')}. Usa un orden claramente distinto.`);
  if (e.pregunta >= 0) l.push('- El otro le hace una pregunta al público. Tú NO hagas pregunta al público: usa una afirmación fuerte o una revelación.');
  else l.push('- El otro no le pregunta nada al público: puedes cerrar la parte del medio con una pregunta directa.');
  if (e.comentarios.length) { const otros = hechos.map((h, i) => i).filter(i => hechos[i].comentario && !e.comentarios.includes(i)); l.push(`- El otro usa el comentario ${e.comentarios.map(n).join(', ')}. ${otros.length ? `Usa otro (${otros.map(n).join(', ')})` : 'Opina desde otro lado'}, nunca la misma idea con otras palabras.`); }
  if (e.presenta) l.push(`- La frase que presenta el clip del otro es «${e.presenta}». La tuya debe ser distinta en forma y en idea.`);
  l.push('- Prohibido reusar sus adjetivos y expresiones. Mismo largo, mismas reglas de los clips.');
  return l.join('\n');
}

// ¿Igual se parece? Devuelve las razones (vacío = no se parece).
function parecido(a, b, hechos = [], { mismaApertura = false } = {}) {
  const x = esqueleto(a, hechos), y = esqueleto(b, hechos), r = [];
  if (!mismaApertura && x.abre >= 0 && x.abre === y.abre) r.push(`abre con el mismo dato (${x.abre + 1})`);
  const comunes = x.orden.filter(d => y.orden.includes(d));
  if (comunes.length >= 3) { let iguales = 0, pares = 0; for (let i = 0; i < comunes.length; i++) for (let j = i + 1; j < comunes.length; j++) { pares++; if ((y.orden.indexOf(comunes[i]) < y.orden.indexOf(comunes[j]))) iguales++; } if (iguales / pares >= 0.8) r.push(`cuenta los datos en el mismo orden (${comunes.map(d => d + 1).join(' → ')})`); }
  if (x.pregunta >= 0 && y.pregunta >= 0) r.push('los dos le hacen una pregunta al público');
  if (x.comentarios.some(c => y.comentarios.includes(c))) r.push('usa el mismo comentario');
  const tri = t => { const w = (norm(t).match(/[a-zñ0-9]+/g) || []), s = new Set(); for (let i = 0; i + 2 < w.length; i++) s.add(w.slice(i, i + 3).join(' ')); return s; }, ta = tri(a), tb = tri(b); let c = 0; for (const t of ta) if (tb.has(t)) c++;
  if (ta.size && c / ta.size > 0.12) r.push(`repite frases del otro (${Math.round(c / ta.size * 100)} % de tríos de palabras)`);
  return r;
}

module.exports = { esqueleto, nota, parecido, datoDe, frases };
