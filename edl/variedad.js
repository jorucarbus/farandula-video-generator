// Variedad de tomas de un video ya ensamblado (pedido de ella, 2026-12-15): un video de Tony Aguirre salió con la MISMA toma casi
// todo el minuto porque su carpeta tenía un solo clip apto. Esto mide cuánto pesa la toma más repetida; si pasa del límite, el video
// no se sube solo a Drive (scripts/publicar-en-drive.js) y queda para que ella lo revise.
const path = require('path');
const LIMITE = 0.35, MIN_CORTES = 8;

function medir(elementos) {
  const cortes = (elementos || []).flatMap(e => (Array.isArray(e.cortes) ? e.cortes : [])).filter(c => c && c.clip);
  const seg = new Map(), tramos = {}; let total = 0;
  for (const c of cortes) { const d = Math.max(0, (c.t1 || 0) - (c.t0 || 0)), k = path.basename(String(c.clip)).replace(/^(protegida|cubierta)-/, ''); seg.set(k, (seg.get(k) || 0) + d); total += d;
    const s0 = Number.isFinite(c.ssFuente) ? c.ssFuente : Number(c.ss) || 0; (tramos[k] = tramos[k] || []).push([+s0.toFixed(2), +(s0 + d + 0.4).toFixed(2)]); } // qué segundos de cada toma salieron (el gemelo usa otros)
  const [clip, s] = [...seg.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  const peso = total ? s / total : 0;
  // clips: qué tomas salieron (el gemelo las deja para el final y sirve para medir cuánto se repiten entre los dos)
  return { cortes: cortes.length, distintas: seg.size, masRepetida: clip, peso: Math.round(peso * 100) / 100, repetida: cortes.length >= MIN_CORTES && peso > LIMITE, clips: [...seg.keys()], tramos };
}

module.exports = { medir, LIMITE, MIN_CORTES };
