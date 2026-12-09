// Adelanto («titulares») al inicio de un podcast: frases sueltas, cortadas, que el episodio repite completas más adelante.
// Se detecta sin modelo: una palabra es «repetida» si sus 5 palabras siguientes vuelven a aparecer al menos 2 min después.
// El adelanto termina donde, dentro de los primeros minutos, deja de haber tramos con muchas repetidas.
const plano = w => String(w).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');

function finAdelanto(palabras, { maxInicio = 600, n = 5, ventana = 20, umbral = 0.35, distancia = 120 } = {}) {
  const ws = palabras.map(p => plano(p.w)).filter((w, i) => (palabras[i].plano = w));
  const P = palabras.filter(p => p.plano), clave = i => P.slice(i, i + n).map(p => p.plano).join(' ');
  if (P.length < 200) return 0;
  const ultima = new Map(); for (let i = 0; i + n <= P.length; i++) ultima.set(clave(i), P[i].s); // última vez que aparece cada grupo de 5
  const marcas = []; for (let i = 0; i + n <= P.length && P[i].s < maxInicio; i++) marcas.push({ s: P[i].s, rep: ultima.get(clave(i)) - P[i].s >= distancia });
  let fin = 0;
  for (let t = 0; t < maxInicio; t += 5) { // ventanas de 20 s cada 5 s
    const v = marcas.filter(m => m.s >= t && m.s < t + ventana); if (v.length < 8) continue;
    if (v.filter(m => m.rep).length / v.length >= umbral) fin = Math.max(fin, ...v.filter(m => m.rep).map(m => m.s));
  }
  for (const p of palabras) delete p.plano;
  // solo cuenta si empieza en el primer minuto: si no, es una frase que se repite, no un adelanto
  return fin && marcas.some(m => m.rep && m.s < 60) ? Math.ceil(fin + 2) : 0;
}

module.exports = { finAdelanto };
