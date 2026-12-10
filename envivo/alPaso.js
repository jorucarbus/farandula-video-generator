// Citas AL PASO de un en vivo (pedido de la dueña, 2026-12-09): mientras se graba, cada `cada` s se transcribe lo nuevo
// (Whisper local; con la GPU, 3 min de audio tardan ~9 s), se acumula y se buscan citas en los últimos `ventanaMin` minutos.
// Una cita fuerte (puntaje ≥ umbral) que ya terminó hace al menos `guarda` s se avisa en ese momento: no hay que esperar a que
// acabe un directo de horas. Las avisadas no se repiten.
//
// Archivos (los mismos que usa todo lo demás, para que la tarjeta, el ajuste y «Hacer noticia» funcionen durante el directo):
//   transcripcion.json → lo acumulado, con { parcial: true, hasta } mientras dura; al final solo se transcribe la cola.
//   citas.json         → las citas avisadas, con { alPaso: true } mientras dura; al final se suman las nuevas sin repetir.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const BYTES_SEG = 16000 * 2; // wav mono 16 kHz 16 bits

function argsTrozo(video, desde, wav) {
  return ['-y', '-v', 'error', '-ss', String(desde), '-i', video, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav];
}

// Suma las palabras de un trozo que empieza en `base` (s del directo). Se descarta la última palabra si toca el final del
// trozo (puede estar cortada): el próximo trozo empieza donde terminó la última palabra completa.
function sumarTrozo(acumuladas, palabrasTrozo, base, duracion) {
  const fin = base + duracion, ult = acumuladas.length ? acumuladas[acumuladas.length - 1].e : -1;
  const nuevas = palabrasTrozo.map(p => ({ ...p, s: +(p.s + base).toFixed(3), e: +(p.e + base).toFixed(3) })).filter(p => p.s >= ult - 0.05 && p.e < fin - 0.6);
  const hasta = nuevas.length ? nuevas[nuevas.length - 1].e : Math.max(base, fin - 2);
  return { palabras: acumuladas.concat(nuevas), hasta: +hasta.toFixed(3) };
}

const solapa = (a, b) => a.t0 < b.t1 && b.t0 < a.t1;
// Citas de la ventana que se avisan ya: fuertes, terminadas hace `guarda` s y que no se pisan con las ya avisadas.
function elegir(citas, avisadas, hasta, { umbral = 8, guarda = 20 } = {}) {
  const out = [];
  for (const c of citas) if (c.puntaje >= umbral && c.t1 < hasta - guarda && !avisadas.concat(out).some(x => solapa(x, c))) out.push(c);
  return out;
}

// Junta las citas avisadas al paso con las del análisis final: las avisadas conservan su id; las nuevas que no se pisan siguen la numeración.
function unirFinal(avisadas, finales, max = 10) {
  const out = avisadas.map(c => ({ ...c, avisada: true }));
  let n = out.reduce((m, c) => Math.max(m, Number(String(c.id).replace(/\D/g, '')) || 0), 0);
  for (const c of finales) { if (out.length >= max + avisadas.length) break; if (!out.some(x => solapa(x, c))) out.push({ ...c, id: `cita-${String(++n).padStart(2, '0')}` }); }
  return out;
}

function crearAlPaso({ carpeta, archivo, transcribir, buscar, avisar = async () => {}, fuente = {}, cada = 180, ventanaMin = 15, umbral = 8, guarda = 20, minTrozo = 45,
  ffmpeg = process.env.FFMPEG_GRABAR || 'ffmpeg', log = () => {} }) {
  const fT = path.join(carpeta, 'transcripcion.json'), fC = path.join(carpeta, 'citas.json'), wav = path.join(carpeta, 'alpaso-trozo.wav');
  const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const escribir = (f, o) => { fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); };
  let tr = leer(fT, null); if (!tr || !tr.parcial) tr = { parcial: true, hasta: 0, palabras: [], fuente };
  let cs = leer(fC, null); if (!cs || !cs.alPaso) cs = { alPaso: true, fuente, citas: [] };
  let ocupado = false, parado = false, reloj = null;

  async function paso() {
    if (ocupado || parado) return; ocupado = true;
    try {
      const v = archivo(); if (!v || !fs.existsSync(v)) return;
      await new Promise((ok, mal) => execFile(ffmpeg, argsTrozo(v, tr.hasta, wav), { timeout: 120000, windowsHide: true }, e => (e ? mal(e) : ok())));
      const dura = Math.max(0, (fs.statSync(wav).size - 44) / BYTES_SEG); if (dura < minTrozo) return;
      const t = await transcribir(wav), r = sumarTrozo(tr.palabras, t.palabras || [], tr.hasta, dura);
      tr = { ...tr, palabras: r.palabras, hasta: r.hasta, duracion: r.hasta }; escribir(fT, tr);
      log(`  al paso: transcrito hasta ${Math.round(r.hasta / 60)} min (${r.palabras.length} palabras)`);
      const ventana = tr.palabras.filter(p => p.s >= tr.hasta - ventanaMin * 60); if (ventana.length < 40) return;
      const x = await buscar({ palabras: ventana, duracion: tr.hasta });
      const nuevas = elegir((x && x.citas) || [], cs.citas, tr.hasta, { umbral, guarda });
      if (!nuevas.length) return;
      let n = cs.citas.length; const ids = [];
      for (const c of nuevas) { const id = `cita-${String(++n).padStart(2, '0')}`; cs.citas.push({ ...c, id, alPaso: new Date().toISOString() }); ids.push(id); }
      escribir(fC, cs); log(`  al paso: ${ids.length} cita(s) fuerte(s): ${nuevas.map(c => `«${c.texto.slice(0, 60)}» (${c.puntaje})`).join(' · ')}`);
      try { await avisar(ids); } catch (e) { log('  al paso: no pude avisar: ' + e.message); }
    } catch (e) { log('  al paso: ' + String(e.message || e).slice(0, 200)); }
    finally { ocupado = false; fs.rmSync(wav, { force: true }); }
  }
  return {
    empezar() { reloj = setInterval(paso, cada * 1000); return this; },
    async parar() { parado = true; clearInterval(reloj); while (ocupado) await new Promise(r => setTimeout(r, 500)); },
    paso, estado: () => ({ tr, cs }),
  };
}

module.exports = { crearAlPaso, sumarTrozo, elegir, unirFinal, argsTrozo };
