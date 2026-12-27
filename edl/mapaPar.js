// MAPA DEL PAR (pedido de ella, 2026-12-27): los gemelos se parecían porque los dos recibían la MISMA lista de datos con la orden
// «TODOS deben aparecer» (medido en 125 pares: el gemelo contaba el 66 % de los datos del principal). Igual que con las frases repetidas,
// que se arreglaron cuando el guion se miró entero, aquí se mira el PAR entero ANTES de escribir: UNA llamada barata reparte los datos
//   central → lo que es noticia; lo cuentan los dos (1 o 2 datos)
//   A       → solo el video principal (canal que monetiza: necesita más material)
//   B       → solo el gemelo
// y la PC revisa el reparto (sin modelo) para que ningún dato quede en los dos ni se pierda. Cada guion solo VE sus datos: no puede repetir
// lo que no tiene. El contexto de internet y el comentario del narrador también se reparten. Los dos siguen abriendo con la noticia.
const PROMPT = `Dos canales de chisme cuentan la MISMA noticia el mismo día y NO deben parecerse. Te paso los DATOS numerados y el ángulo de cada video.
Reparte los datos:
- "central": 1 o 2 datos, lo que ES la noticia (lo que alguien hizo, dijo o publicó). Los cuentan los dos videos.
- "A": datos SOLO para el video A (los que encajan con su ángulo).
- "B": datos SOLO para el video B (los que encajan con su ángulo).
Los dos videos duran lo mismo (~165 palabras): reparte el resto CASI A LA MITAD (A puede llevar uno más). Un video con pocos datos tiene que rellenar y suena vacío.
Cada dato va en UNA sola lista. Datos que dicen casi lo mismo van al MISMO video. Reparte también el contexto (C1, C2…) y el comentario (K1, K2…) si los hay.
Responde SOLO JSON: {"central": [números], "A": [números o "C1"/"K1"], "B": [números o "C1"/"K1"]}`;

const llamarBarato = (p, t) => { const g = require('../gemini'); return g.llamarJSON(p, t, g.TAREAS.mapaPar); };
const tipo = h => (h.comentario ? 'K' : h.contexto ? 'C' : '');

// Índices en hechos de cada clase.
function clases(hechos) {
  const out = { '': [], C: [], K: [] };
  hechos.forEach((h, i) => out[tipo(h)].push(i));
  return out;
}

// Revisión sin modelo: índices válidos, cada dato en un solo lado, nada perdido, central de 1 o 2. `r` = respuesta del modelo (o null).
const palabras = t => (String(t).match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g) || []).length;

// piso: palabras de datos que necesita cada lado para escribir ~165 palabras SIN relleno. Medido 2026-12-27: el guion honesto mide lo mismo que
// sus datos (lado con 115 palabras de datos → el escritor rellenó hasta 160 y la revisión le quitó el relleno → 113). Si un lado no llega,
// los datos del otro lado pasan a central (los cuentan los dos) desde los últimos de la lectura, hasta que llegue. 0 = sin piso.
function revisar(hechos, r, { minimo = 5, piso = 0 } = {}) {
  const cl = clases(hechos), base = cl[''];
  const aIndice = v => { const s = String(v).trim().toUpperCase(), m = s.match(/^([CK])(\d+)$/); if (m) return cl[m[1]][Number(m[2]) - 1]; const n = Number(s); return Number.isInteger(n) ? base[n - 1] : undefined; };
  const lado = new Map(); // índice → 'central' | 'A' | 'B'
  for (const k of ['central', 'A', 'B']) for (const v of (r && Array.isArray(r[k]) ? r[k] : [])) {
    const i = aIndice(v);
    if (i === undefined || lado.has(i) || (k === 'central' && tipo(hechos[i]))) continue;
    lado.set(i, k);
  }
  let central = base.filter(i => lado.get(i) === 'central');
  if (!central.length && base.length) { central = [base[0]]; lado.set(base[0], 'central'); }
  for (const i of central.slice(2)) lado.set(i, 'A'); central = central.slice(0, 2);
  // lo que el modelo no repartió: 2 de cada 3 al principal (más largo), el resto al gemelo
  for (const grupo of [base, cl.C, cl.K]) {
    let n = 0;
    for (const i of grupo) if (!lado.has(i)) lado.set(i, n++ % 3 === 2 ? 'B' : 'A');
  }
  // parejo: cada lado al menos el 40 % de los datos que no son centrales (el gemelo con 2 de 16 rellenaba, 2026-12-27). Se pasan los
  // últimos datos del lado que sobra (los del final de la lectura suelen ser los secundarios).
  const resto = base.filter(i => lado.get(i) !== 'central'), pisoN = Math.ceil(resto.length * 0.4);
  for (const [chico, grande] of [['B', 'A'], ['A', 'B']]) {
    const deG = resto.filter(i => lado.get(i) === grande);
    for (let falta = pisoN - resto.filter(i => lado.get(i) === chico).length; falta > 0 && deG.length; falta--) lado.set(deG.pop(), chico);
  }
  // largo desde el inicio: compartir antes que rellenar
  let compartidos = 0;
  if (piso > 0) {
    const ve = k => hechos.reduce((n, h, i) => n + (lado.get(i) === 'central' || lado.get(i) === k ? palabras(h.texto) : 0), 0);
    for (const [chico, grande] of [['B', 'A'], ['A', 'B']]) {
      const deG = base.filter(i => lado.get(i) === grande);
      while (ve(chico) < piso && deG.length) { lado.set(deG.pop(), 'central'); compartidos++; }
    }
    central = base.filter(i => lado.get(i) === 'central');
  }
  const de = k => [...lado.entries()].filter(([, v]) => v === k).map(([i]) => i).sort((x, y) => x - y);
  const A = de('A'), B = de('B');
  // con muy pocos datos no hay qué repartir: los dos cuentan todo (como antes) y solo se reparten contexto y comentario
  const suficiente = base.length >= minimo && base.some(i => lado.get(i) === 'B') && base.some(i => lado.get(i) === 'A');
  return { n: hechos.length, central, A: suficiente ? A : [...new Set([...A, ...base.filter(i => lado.get(i) === 'B')])].sort((x, y) => x - y),
    B: suficiente ? B : [...new Set([...B.filter(i => tipo(hechos[i])), ...base.filter(i => lado.get(i) !== 'central')])].sort((x, y) => x - y), suficiente, compartidos,
    palabras: { A: hechos.reduce((n, h, i) => n + (lado.get(i) !== 'B' ? palabras(h.texto) : 0), 0), B: hechos.reduce((n, h, i) => n + (lado.get(i) !== 'A' ? palabras(h.texto) : 0), 0) } };
}

async function armar(hechos, { encuadres = [], llamar = llamarBarato, piso = 0 } = {}) {
  const cl = clases(hechos);
  const angulo = k => { const e = encuadres[k]; return e ? `${e.titulo || e.marco}${e.instruccion ? ' — ' + e.instruccion : ''}` : 'libre'; };
  const texto = `ÁNGULO DEL VIDEO A: ${angulo(0)}\nÁNGULO DEL VIDEO B: ${angulo(1)}\n\nDATOS:\n${cl[''].map((i, k) => `${k + 1}. ${hechos[i].texto}`).join('\n')}`
    + (cl.C.length ? `\n\nCONTEXTO:\n${cl.C.map((i, k) => `C${k + 1}. ${hechos[i].texto}`).join('\n')}` : '')
    + (cl.K.length ? `\n\nCOMENTARIO:\n${cl.K.map((i, k) => `K${k + 1}. ${hechos[i].texto}`).join('\n')}` : '');
  let r = null;
  if (cl[''].length >= 3) try { r = await llamar(PROMPT, texto); } catch { r = null; }
  return { ...revisar(hechos, r, { piso }), modelo: Boolean(r) };
}

// Los datos que VE este lado (copia, en el orden original): central + los suyos.
function paraLado(hechos, mapa, lado) {
  if (!mapa || mapa.n !== hechos.length) return hechos;
  const ver = new Set([...mapa.central, ...(mapa[lado] || [])]);
  return hechos.filter((h, i) => ver.has(i));
}

// Lo que es del otro video, para que no lo saque de la crónica (que sí lo trae todo).
function nota(hechos, mapa, lado) {
  if (!mapa || mapa.n !== hechos.length) return '';
  const otro = (mapa[lado === 'A' ? 'B' : 'A'] || []).filter(i => !mapa[lado].includes(i) && !mapa.central.includes(i)).map(i => hechos[i]).filter(h => !h.comentario);
  return otro.length ? `=== DATOS QUE CUENTA EL OTRO CANAL (NO los menciones, aunque salgan en la crónica) ===\n${otro.map(h => '- ' + h.texto).join('\n')}\n=== FIN ===` : '';
}

module.exports = { armar, revisar, paraLado, nota, PROMPT };
