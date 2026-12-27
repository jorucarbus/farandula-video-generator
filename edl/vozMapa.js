// Mapa de emociones para la voz gratis (Qwen). Cada frase del guion copia una muestra de SU voz de ElevenLabs
// leída con esa emoción (data-motor/voz-local/mapa/, sale de scripts/voz-mapa-muestras.js). Elegido por ella a
// ciegas el 2026-12-27: más variedad que una sola muestra; con el suavizado de qwen_voz.py, sin "ancla".
// La emoción de cada frase sale de la marca de ElevenLabs que ya trae el guion, o de reglas de palabras: sin LLM.
const fs = require('fs'), path = require('path');

const DIR = () => path.join(process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor'), 'voz-local', 'mapa');

// Marca de ElevenLabs (las 4 que pone gemini.js) → emoción del mapa
const DE_MARCA = { excited: 'escandalo', sarcastic: 'ironia', surprised: 'sorpresa', laughing: 'ironia' };

// Reglas por palabras, en orden: la primera que calza gana.
const REGLAS = [
  ['compasion', /\b(muri[óo]|falleci|fallecimiento|enfermedad|hospital|c[áa]ncer|luto|despedida|despidi[óo]|perdi[óo] a|l[áa]grimas|llor[óo]|dolor|duelo|tristeza|depresi[óo]n)/i],
  ['alegria', /\b(boda|se cas[óo]|se casaron|beb[ée]|naci[óo]|embarazada|gan[óo]|premio|felic|celebr|reconcilia|compromiso)/i],
  ['susurro', /\b(dicen que|se rumora|rumor|me contaron|al parecer|seg[úu]n fuentes|entre nosotros|en secreto|a escondidas)/i],
  ['indignacion', /\b(minti[óo]|enga[ñn]|traici|abandon|verg[üu]enza|agre|golpe[óo]|denunci|humill|insult|no tiene nombre|descaro)/i],
  ['escandalo', /\b([úu]ltima hora|bombazo|esc[áa]ndalo|se filtr|explot|pol[ée]mica|arde)/i],
  ['suspenso', /\b(pero lo que|nadie sab[íi]a|hasta que|lo peor|sin embargo|misterio|nadie se esperaba|lo que pas[óo])/i],
];

function emocionDe(frase, { marca, ultima = false } = {}) {
  if (marca && DE_MARCA[marca]) return DE_MARCA[marca];
  const t = String(frase);
  if (ultima && /\?\s*["»”)]*\s*$/.test(t)) return 'pregunta';
  for (const [emo, re] of REGLAS) if (re.test(t)) return emo;
  if (/^\s*¡.*!\s*$/.test(t) || /\bno puede ser\b|incre[íi]ble/i.test(t)) return 'sorpresa';
  return 'narra';
}

// La mejor toma de cada emoción: Whisper la oyó igual al texto; entre esas, la de estabilidad 0,3 (la de la prueba).
function cargar(dir = DIR()) {
  const ruta = path.join(dir, 'mapa.json');
  if (!fs.existsSync(ruta)) return null;
  const crudo = JSON.parse(fs.readFileSync(ruta, 'utf8')), mapa = {};
  for (const [emo, tomas] of Object.entries(crudo)) {
    const limpias = tomas.filter(m => m.whisper && m.whisper.exactas === m.whisper.de && fs.existsSync(path.join(dir, m.archivo)));
    const m = limpias.find(x => x.estabilidad === 0.3) || limpias[0];
    if (m) mapa[emo] = { muestra: path.join(dir, m.archivo), muestraTexto: m.texto };
  }
  return mapa.narra ? mapa : null;
}

// Guion CON marcas → [{ texto, emocion, muestra, muestraTexto }]. Frases seguidas con la misma emoción van juntas
// (hasta `max` letras): cambiar de muestra en cada frase es lo que se oía a saltos. `paraDecir` limpia cada frase.
function trozos(script, mapa, { paraDecir = t => t, max = 400 } = {}) {
  const frases = [];
  let marca = null;
  for (const pedazo of String(script).split(/(\[[^\]\n]{1,40}\])/)) {
    const m = pedazo.match(/^\[([^\]]+)\]$/);
    if (m) { marca = m[1].trim().toLowerCase(); continue; }
    for (const f of pedazo.match(/[^.?!…]+(?:[.?!…]+["»”)]*|$)/g) || []) {
      const texto = String(paraDecir(f)).trim();
      if (!/[\p{L}\p{N}]/u.test(texto)) continue;
      frases.push({ texto, marca, sigue: !marca && frases.length && frases[frases.length - 1].marca ? frases[frases.length - 1].marca : null }); marca = null;
    }
  }
  const out = [];
  frases.forEach((f, i) => {
    let emo = emocionDe(f.texto, { marca: f.marca, ultima: i === frases.length - 1 });
    // ElevenLabs sigue actuando la marca en la frase que viene: si esa no tiene emoción propia y es corta, la hereda
    if (emo === 'narra' && f.sigue && f.texto.length <= 60) emo = emocionDe('', { marca: f.sigue });
    if (!mapa[emo]) emo = 'narra';
    const prev = out[out.length - 1];
    if (prev && prev.emocion === emo && (prev.texto + ' ' + f.texto).length <= max) prev.texto += ' ' + f.texto;
    else out.push({ texto: f.texto, emocion: emo, ...mapa[emo] });
  });
  return out;
}

module.exports = { cargar, trozos, emocionDe, DE_MARCA };
