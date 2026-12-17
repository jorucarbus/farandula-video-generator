// Nombres bien dichos (2026-12-17). La voz lee los apellidos extranjeros como se escriben en español
// ("Strenge" con g de "gente"); en Ecuador se dicen de otra forma. La tabla de famosos (data/famosos.json,
// la misma de la app vieja) guarda en `decir` cómo se pronuncia cada nombre.
//
// A la voz (ElevenLabs o la local) se le manda el guion con esa escritura; las palabras que vuelven con sus
// tiempos se devuelven a la forma ESCRITA, así subtítulos, frases y conteo de palabras no cambian.
const F = require('../famosos');

const piezas = p => { const m = String(p).match(/^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u); return m ? m.slice(1) : ['', p, '']; };

function preparar(script, mapa = F.mapaPronunciacion()) {
  const dicho = mapa && mapa.size ? F.aplicarPronunciacion(script, mapa) : script;
  return { dicho, cambio: dicho !== script, mapa, devolver: palabras => devolver(palabras, mapa) };
}

// palabras: [{ w, s, e }] (lo que alineó la voz). Cada nombre dicho (una o varias palabras) vuelve a ser la palabra escrita.
function devolver(palabras, mapa) {
  if (!mapa || !mapa.size || !Array.isArray(palabras)) return palabras;
  const usos = [...mapa.values()].map(v => ({ escrita: v.escrita, dicha: String(v.dicha).split(/\s+/).map(F.clavePalabra) }))
    .sort((a, b) => b.dicha.length - a.dicha.length);
  const out = [];
  for (let i = 0; i < palabras.length; i++) {
    const u = usos.find(u => u.dicha.every((c, k) => palabras[i + k] && F.clavePalabra(palabras[i + k].w) === c));
    if (!u) { out.push(palabras[i]); continue; }
    const ult = palabras[i + u.dicha.length - 1], [antes] = piezas(palabras[i].w), [, , despues] = piezas(ult.w);
    out.push({ ...palabras[i], w: antes + u.escrita + despues, e: ult.e });
    i += u.dicha.length - 1;
  }
  return out;
}

module.exports = { preparar, devolver };
