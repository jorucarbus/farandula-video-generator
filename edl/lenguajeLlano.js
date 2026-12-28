// LENGUAJE LLANO (pedido de ella, 2026-12-28: "sigo escuchando palabras como 'trascendió'"): el prompt ya prohíbe el
// lenguaje de periódico, pero el modelo a veces lo usa igual. Este filtro, sin IA, cambia las palabras rebuscadas por cómo
// se dicen hablando, antes de guardar el guion. Es la ÚLTIMA red: lo principal es el prompt (gemini.js, punto 5) y la revisión
// (revisionGuion.js, PRENSA), que hacen que el modelo lo diga hablado con sus propias palabras; si este filtro actúa, el log lo muestra. Solo reemplazos seguros (mismo sentido y misma forma gramatical).
const CAMBIOS = [
  [/(?<![\p{L}\d])trascendi[óo] que(?![\p{L}\d])/giu, 'se supo que'], [/(?<![\p{L}\d])trascendi[óo](?![\p{L}\d])/giu, 'se supo'], [/(?<![\p{L}\d])trascendieron(?![\p{L}\d])/giu, 'se supieron'],
  [/(?<![\p{L}\d])cabe (?:destacar|recalcar|resaltar|mencionar|se[ñn]alar) que\s+/giu, ''], [/(?<![\p{L}\d])es menester(?![\p{L}\d])/giu, 'hace falta'],
  [/(?<![\p{L}\d])(?:sin embargo|no obstante),\s*/giu, 'pero '], [/(?<![\p{L}\d])posteriormente(?![\p{L}\d])/giu, 'después'], [/(?<![\p{L}\d])no obstante(?![\p{L}\d])/giu, 'pero'], [/(?<![\p{L}\d])asimismo(?![\p{L}\d])/giu, 'también'], [/(?<![\p{L}\d])sin embargo(?![\p{L}\d])/giu, 'pero'],
  [/(?<![\p{L}\d])manifest[óo](?![\p{L}\d])/giu, 'dijo'], [/(?<![\p{L}\d])manifestaron(?![\p{L}\d])/giu, 'dijeron'], [/(?<![\p{L}\d])expres[óo] que(?![\p{L}\d])/giu, 'dijo que'], [/(?<![\p{L}\d])asever[óo](?![\p{L}\d])/giu, 'aseguró'],
  [/(?<![\p{L}\d])se[ñn]al[óo] que(?![\p{L}\d])/giu, 'dijo que'], [/(?<![\p{L}\d])puntualiz[óo](?![\p{L}\d])/giu, 'aclaró'], [/(?<![\p{L}\d])enfatiz[óo](?![\p{L}\d])/giu, 'recalcó'],
  [/(?<![\p{L}\d])desembols[óo](?![\p{L}\d])/giu, 'pagó'], [/(?<![\p{L}\d])efectu[óo](?![\p{L}\d])/giu, 'hizo'], [/(?<![\p{L}\d])realiz[óo](?![\p{L}\d])/giu, 'hizo'], [/(?<![\p{L}\d])otorg[óo](?![\p{L}\d])/giu, 'dio'],
  [/(?<![\p{L}\d])en el marco de(?![\p{L}\d])/giu, 'en'], [/(?<![\p{L}\d])debido a(?![\p{L}\d])/giu, 'por'], [/(?<![\p{L}\d])en virtud de(?![\p{L}\d])/giu, 'por'], [/(?<![\p{L}\d])a ra[íi]z de(?![\p{L}\d])/giu, 'por'],
  [/(?<![\p{L}\d])galard[óo]n(?![\p{L}\d])/giu, 'premio'], [/(?<![\p{L}\d])galardones(?![\p{L}\d])/giu, 'premios'], [/(?<![\p{L}\d])contundente(?![\p{L}\d])/giu, 'fuerte'], [/(?<![\p{L}\d])contundentes(?![\p{L}\d])/giu, 'fuertes'],
  [/(?<![\p{L}\d])c[óo]nyuge(?![\p{L}\d])/giu, 'pareja'], [/(?<![\p{L}\d])progenitora(?![\p{L}\d])/giu, 'mamá'], [/(?<![\p{L}\d])progenitor(?![\p{L}\d])/giu, 'papá'], [/(?<![\p{L}\d])progenitores(?![\p{L}\d])/giu, 'papás'],
  [/(?<![\p{L}\d])v[áa]stago(?![\p{L}\d])/giu, 'hijo'], [/(?<![\p{L}\d])acontecimiento(?![\p{L}\d])/giu, 'hecho'], [/(?<![\p{L}\d])misiva(?![\p{L}\d])/giu, 'carta'], [/(?<![\p{L}\d])otrora(?![\p{L}\d])/giu, 'antes'],
];

const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);

// → { script, cambios: ['trascendió → se supo', ...] }
function llano(script) {
  let s = String(script || ''); const cambios = [];
  for (const [re, por] of CAMBIOS) {
    s = s.replace(re, (m, ...a) => {
      const off = a[a.length - 2], antes = s.slice(0, off), inicio = /(^|[.!?¿¡]\s*)$/.test(antes);
      cambios.push(`${m.trim()} → ${por || '(fuera)'}`);
      return por && (inicio || m[0] !== m[0].toLowerCase()) ? mayus(por) : por;
    });
  }
  // tras quitar «Cabe destacar que», la frase siguiente arranca en minúscula
  s = s.replace(/(^|[.!?]\s+)([a-záéíóúñ])/g, (m, p, l) => p + l.toUpperCase());
  return { script: s, cambios };
}

module.exports = { llano, CAMBIOS };
