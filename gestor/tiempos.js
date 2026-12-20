// Cronómetro de los trabajos del gestor: cada línea que escribe un trabajo queda con su hora en
// data-motor/gestor/tiempos/trabajo-<id>.log, y los silencios largos (el programa trabajando sin decir nada)
// quedan marcados con su duración. Sirve para saber qué parte del armado de un video es la lenta.
'use strict';
const fs = require('fs'), path = require('path');

const HUECO_MS = 30000; // silencios desde 30 s se marcan

const hora = (ms = Date.now()) => new Date(ms).toLocaleTimeString('es-EC', { hour12: false });
function dur(ms) { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; }

function crear(dir) {
  const estado = new Map(); // id → { ultimo, resto, pasoDesde, paso, pasos: [[titulo, ms]] }
  const de = id => { if (!estado.has(id)) estado.set(id, { ultimo: null, resto: '', pasoDesde: null, paso: null, pasos: [] }); return estado.get(id); };
  const escribir = (id, txt) => { try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(path.join(dir, `trabajo-${id}.log`), txt); } catch { /* opcional: nunca frena un trabajo */ } };
  const ahora = () => Date.now();

  // Texto que sale del programa (puede venir partido a media línea)
  function salida(id, chunk) {
    const e = de(id), t = ahora(); let txt = e.resto + String(chunk); const lineas = txt.split(/\r?\n/); e.resto = lineas.pop();
    let out = '';
    for (const l of lineas) {
      if (!l.trim()) continue;
      if (e.ultimo && t - e.ultimo >= HUECO_MS) out += `${hora(t)} ⏱ ${dur(t - e.ultimo)} sin salida antes de esta línea\n`;
      out += `${hora(t)} ${l}\n`; e.ultimo = t;
    }
    if (out) escribir(id, out);
  }
  function marca(id, texto) { const e = de(id); if (e.resto) { salida(id, '\n'); } escribir(id, `${hora()} ── ${texto}\n`); e.ultimo = ahora(); }
  function pasoEmpieza(id, titulo) { const e = de(id); cierraPaso(id); e.paso = titulo; e.pasoDesde = ahora(); marca(id, `empieza: ${titulo}`); }
  function cierraPaso(id) { const e = de(id); if (!e.paso) return; const ms = ahora() - e.pasoDesde; e.pasos.push([e.paso, ms]); marca(id, `termina (${dur(ms)}): ${e.paso}`); e.paso = null; }
  // Esperas fuera de la máquina: en cola o por aprobar (desde → ahora)
  function espera(id, que, desdeIso) { const d = Date.parse(desdeIso || ''); if (d && ahora() - d > 1000) marca(id, `esperó ${dur(ahora() - d)} ${que}`); }
  function resumen(id) {
    const e = de(id); cierraPaso(id); if (!e.pasos.length) return;
    const total = e.pasos.reduce((s, p) => s + p[1], 0);
    marca(id, `RESUMEN máquina ${dur(total)}: ` + e.pasos.map(([t, ms]) => `${t} ${dur(ms)}`).join(' · '));
    estado.delete(id);
  }
  return { salida, marca, pasoEmpieza, cierraPaso, espera, resumen };
}

module.exports = { crear, dur, hora, HUECO_MS };
