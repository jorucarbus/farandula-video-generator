// Genera la voz (ElevenLabs con tiempos por carácter; las CITAS y los canales que no monetizan usan la voz local gratis, vozLocal.js) de un guion y deja los tiempos por palabra en el formato de Whisper.
// Uso: node scripts/noticia-voz.js --guion data-motor/noticias/dalia/guion.json --audio "data-motor/audios/2026-11-24 Dalia.mp3" --palabras data-motor/noticias/dalia/palabras.json
require('dotenv').config();
const fs = require('fs'), path = require('path');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const g = JSON.parse(fs.readFileSync(arg('--guion'), 'utf8')), AUDIO = arg('--audio'), PAL = arg('--palabras');
// horas dichas como se hablan ("a las 07:00" → "a las siete de la mañana"); se guarda para que frases y subtítulos coincidan con la voz
if (require('../edl/horas').horasEnGuion(g)) { fs.writeFileSync(arg('--guion'), JSON.stringify(g, null, 2)); console.log('horas pasadas a palabras en el guion'); }
(async () => {
  const VL = require('../vozLocal');
  // nombres como se dicen en Ecuador (data/famosos.json → decir); los subtítulos quedan con la forma escrita
  const PR = require('../edl/pronunciacion').preparar(g.script), DICHO = PR.dicho;
  if (PR.cambio) console.log('pronunciación de nombres aplicada a la voz');
  if (VL.toca(g, arg('--canal'))) {
    console.log('voz local (gratis):', g.script.length, 'caracteres');
    const r = await VL.narrar(DICHO, AUDIO); r.palabras = PR.devolver(r.palabras); fs.writeFileSync(PAL, JSON.stringify(r, null, 1)); console.log('audio', AUDIO, r.duracion.toFixed(1) + ' s,', r.palabras.length, 'palabras'); return;
  }
  if (process.env.SOLO_VOZ_GRATIS === '1') throw new Error('voz previa: solo se permite la voz gratis (no se gasta ElevenLabs sin aprobar)');
  const el = require('../elevenlabs'), modelo = require('../ajustes').obtener().modeloVoz;
  console.log('voz:', g.script.length, 'caracteres, modelo', modelo);
  const { pago: a, local } = await VL.conRespaldo(() => el.generarAudioConTiempos(DICHO, modelo), DICHO, AUDIO);
  if (local) { local.palabras = PR.devolver(local.palabras); fs.writeFileSync(PAL, JSON.stringify(local, null, 1)); console.log('audio', AUDIO, local.duracion.toFixed(1) + ' s,', local.palabras.length, 'palabras'); return; }
  fs.mkdirSync(path.dirname(AUDIO), { recursive: true }); fs.copyFileSync(a.audioPath, AUDIO);
  const ch = a.caracteres, st = a.inicios, fi = a.fines || st.slice(1).concat([st[st.length - 1] + 0.3]), pal = []; let ini = -1;
  for (let i = 0; i <= ch.length; i++) { const esp = i === ch.length || /\s/.test(ch[i]); if (!esp && ini < 0) ini = i; if (esp && ini >= 0) { pal.push({ w: ch.slice(ini, i).join(''), s: +st[ini].toFixed(3), e: +fi[i - 1].toFixed(3) }); ini = -1; } }
  
  const video = require('../video'); const duracion = await video.obtenerDuracion(AUDIO);
  fs.writeFileSync(PAL, JSON.stringify({ duracion, modelo: a.modelo, palabras: PR.devolver(pal) }, null, 1)); console.log('audio', AUDIO, duracion.toFixed(1) + ' s,', pal.length, 'palabras');
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
