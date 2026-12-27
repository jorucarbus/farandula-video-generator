// Saca de ElevenLabs (v4, la voz de ELEVENLABS_VOICE_ID) las muestras del mapa de emociones para Qwen.
// Uso: node scripts/voz-mapa-muestras.js [--solo sorpresa,susurro] [--rehacer]
// Por cada texto de voz-mapa/emociones.json saca 2 tomas (estabilidad 0,3 y 0,5) en data-motor/voz-local/mapa/
// como WAV 24 kHz mono sin silencios en las puntas, y escribe mapa.json con el texto limpio (sin marcas) de cada una.
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const axios = require('axios');

const RAIZ = path.join(__dirname, '..');
const SALIDA = path.join(process.env.DATA_MOTOR_DIR || path.join(RAIZ, 'data-motor'), 'voz-local', 'mapa');
const sinMarcas = t => t.replace(/\[[^\]\n]{1,40}\]/g, ' ').replace(/\s+([,.;:?!])/g, '$1').replace(/\s+/g, ' ').trim();
const ESTABILIDADES = [0.3, 0.5];

async function main() {
  const arg = process.argv.slice(2), soloI = arg.indexOf('--solo');
  const solo = soloI >= 0 ? arg[soloI + 1].split(',') : null, rehacer = arg.includes('--rehacer');
  const { emociones } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'voz-mapa', 'emociones.json'), 'utf8'));
  const key = process.env.ELEVENLABS_API_KEY, voz = process.env.ELEVENLABS_VOICE_ID;
  if (!key || !voz) throw new Error('Falta ELEVENLABS_API_KEY o ELEVENLABS_VOICE_ID en .env');
  fs.mkdirSync(SALIDA, { recursive: true });
  const mapaRuta = path.join(SALIDA, 'mapa.json');
  const mapa = fs.existsSync(mapaRuta) ? JSON.parse(fs.readFileSync(mapaRuta, 'utf8')) : {};
  let letras = 0;
  for (const [emo, e] of Object.entries(emociones)) {
    if (solo && !solo.includes(emo)) continue;
    mapa[emo] = mapa[emo] || [];
    for (const [i, texto] of e.textos.entries()) for (const s of ESTABILIDADES) {
      const nombre = `${emo}-${i + 1}-s${Math.round(s * 10)}`, wav = path.join(SALIDA, nombre + '.wav');
      if (fs.existsSync(wav) && !rehacer) continue;
      let r;
      try {
        r = await axios.post(`https://api.elevenlabs.io/v1/text-to-speech/${voz}?output_format=mp3_44100_128`,
          { text: texto, model_id: 'eleven_v4', voice_settings: { stability: s, similarity_boost: 0.75 } },
          { headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, responseType: 'arraybuffer', timeout: 120000 });
      } catch (err) {
        const cuerpo = err.response && Buffer.from(err.response.data || '').toString().slice(0, 200);
        throw new Error(`${nombre}: ElevenLabs ${err.response ? err.response.status : ''} ${cuerpo || err.message}`);
      }
      letras += texto.length;
      const mp3 = path.join(SALIDA, nombre + '.mp3');
      fs.writeFileSync(mp3, r.data);
      // 24 kHz mono (lo que come Qwen) y fuera el silencio de las puntas, que Qwen copiaría como pausa
      const f = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', mp3, '-ac', '1', '-ar', '24000', '-af',
        'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', wav]);
      if (f.status !== 0) throw new Error(`${nombre}: ffmpeg ${f.stderr}`);
      const dur = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav]).stdout.toString());
      mapa[emo] = mapa[emo].filter(m => m.archivo !== nombre + '.wav');
      mapa[emo].push({ archivo: nombre + '.wav', texto: sinMarcas(texto), estabilidad: s, duracion: Math.round(dur * 10) / 10 });
      fs.writeFileSync(mapaRuta, JSON.stringify(mapa, null, 2));
      console.log(`${nombre}  ${dur.toFixed(1)} s`);
    }
  }
  console.log(`listo: ${letras} caracteres de ElevenLabs. Mapa en ${mapaRuta}`);
}
main().catch(e => { console.error(e.message); process.exit(1); });
