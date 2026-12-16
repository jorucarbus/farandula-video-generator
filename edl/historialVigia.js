// Historial del vigía de TikTok para RESUMEN DE TEMA (pedido de la dueña, 2026-12-16).
//
// Por qué: @soyeddynieblas, @dayanechrissel… cuentan el mismo chisme en varios videos durante días. Si se vieron tarde, no
// conviene versionar cada uno: se buscan todos los del tema en un rango de días y se juntan como fuentes de UN video resumen,
// que sigue el flujo de siempre (comentarios de YouTube, tomas de las cuentas oficiales, aprobación del guion).
//
// No llama a ningún modelo: lee lo que el vigía ya bajó, transcribió y entendió (data-motor/tiktok/<cuenta>-<id>/analisis.json).
const fs = require('fs'), path = require('path');

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// "Itatí López y Jay Lexis" → ['itati lopez', 'jay lexis']. Cada término cuenta si aparece entero o si aparece su palabra más larga
// (la transcripción escribe "Tati López", "Jlexis"…).
function terminos(q) {
  return String(q || '').split(/,|\+|\by\b|\be\b|\n/i).map(norm).filter(t => t.length >= 3);
}
function coincide(texto, t) {
  if (texto.includes(t)) return true;
  const larga = t.split(' ').sort((a, b) => b.length - a.length)[0];
  return larga.length >= 5 && texto.includes(larga);
}

function fechaDe(dir, a) {
  const i = leerJ(path.join(dir, 'video.info.json'));
  if (i && i.timestamp) return new Date(i.timestamp * 1000);
  if (i && /^\d{8}$/.test(i.upload_date || '')) return new Date(`${i.upload_date.slice(0, 4)}-${i.upload_date.slice(4, 6)}-${i.upload_date.slice(6)}T12:00:00`);
  return a && a.creado ? new Date(a.creado) : null;
}

// → [{ id, cuenta, url, fecha, vistas, likes, chisme, resumen, personas, aciertos, texto }] del más viejo al más nuevo.
function buscar(DM, { q = '', dias = 7, ahora = Date.now() } = {}) {
  const ts = terminos(q); if (!ts.length) return [];
  const base = path.join(DM, 'tiktok'); let dirs = [];
  try { dirs = fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(base, d.name)); } catch { return []; }
  const desde = ahora - Math.max(1, Number(dias) || 7) * 864e5, out = [];
  for (const dir of dirs) {
    const a = leerJ(path.join(dir, 'analisis.json')); if (!a || !a.texto) continue;
    const f = fechaDe(dir, a); if (!f || f.getTime() < desde || f.getTime() > ahora + 864e5) continue;
    const todo = norm([a.titulo, a.descripcion, a.chisme, a.resumen, (a.personas || []).join(' '), a.texto].join(' '));
    const aciertos = ts.filter(t => coincide(todo, t)).length; if (!aciertos) continue;
    out.push({ id: path.basename(dir), cuenta: a.cuenta, url: a.url, fecha: f.toISOString(), vistas: a.vistas || 0, likes: a.likes || 0,
      chisme: a.chisme || '', resumen: a.resumen || '', personas: a.personas || [], aciertos, texto: a.texto });
  }
  // Primero los que nombran a TODOS los del tema; dentro, por fecha (la historia se cuenta en orden).
  const max = Math.max(0, ...out.map(x => x.aciertos));
  return out.filter(x => x.aciertos === max || max === 1).sort((x, y) => x.fecha.localeCompare(y.fecha));
}

// Seleccionados → fuentes de texto (bloques sin líneas en blanco: el parser de fuentes las usa para separar). Una semana de
// chisme son 40+ videos y el pedido admite 8 fuentes: va UNA cronología con todos (una línea por video) y la transcripción
// completa solo de los más vistos, que son los que traen el detalle.
const diaDe = x => new Date(x.fecha).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function aFuentes(items, { conTranscripcion = 6, maxTexto = 1800 } = {}) {
  if (!items.length) return '';
  const conResumen = items.length <= 15, orden = [...items].sort((x, y) => x.fecha.localeCompare(y.fecha));
  const crono = ['CRONOLOGÍA del tema según videos de creadores de chismes en TikTok (del más viejo al más nuevo):',
    ...orden.map(x => `- ${diaDe(x)} · @${x.cuenta} (${x.vistas} vistas): ${x.chisme}${conResumen && x.resumen && x.resumen !== x.chisme ? ' ' + x.resumen.replace(/\s+/g, ' ') : ''}`)].join('\n');
  const top = [...items].sort((x, y) => y.vistas - x.vistas).slice(0, conTranscripcion).sort((x, y) => x.fecha.localeCompare(y.fecha));
  const trans = top.map(x => [`Video de @${x.cuenta} en TikTok (${diaDe(x)}; ${x.vistas} vistas). Fuente: ${x.url}`,
    `Lo que dice (transcripción automática, puede tener errores en nombres): ${String(x.texto).replace(/\s+/g, ' ').slice(0, maxTexto)}`].join('\n'));
  return [crono.slice(0, 19000), ...trans].join('\n\n');
}

const INSTRUCCION = `RESUMEN DE TEMA: estas fuentes son videos de otros creadores sobre el MISMO tema, de distintos días. Arma UNA sola historia que se entienda sin haberlos visto:
- En orden: qué pasó primero, qué después y en qué va ahora.
- Jerarquiza: lo más fuerte y lo confirmado primero; lo que dice un solo creador va atribuido ("según Eddy Nieblas…").
- Si varios cuentan lo mismo, se dice UNA vez.
- Si alguno de los famosos habló (una cita, una historia, una publicación), eso manda sobre lo que opinan los creadores.
- Los nombres pueden venir mal escritos por la transcripción: usa la grafía correcta.`;

module.exports = { buscar, aFuentes, terminos, INSTRUCCION };
