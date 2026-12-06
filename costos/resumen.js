// Lee el registro (data-motor/costos/*.jsonl) y suma por proveedor, tarea, modelo, día y trabajo.
const fs = require('fs');
const path = require('path');
const R = require('./registro');

function leer({ desde, hasta = new Date(), dirCostos = R.dir() } = {}) {
  const d0 = desde ? new Date(desde) : new Date(Date.now() - 7 * 864e5), out = [];
  let archivos = []; try { archivos = fs.readdirSync(dirCostos).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)); } catch { return out; }
  for (const f of archivos) {
    if (f.slice(0, 7) < d0.toISOString().slice(0, 7)) continue;
    for (const l of fs.readFileSync(path.join(dirCostos, f), 'utf8').split('\n')) {
      if (!l.trim()) continue; let e; try { e = JSON.parse(l); } catch { continue; }
      const t = new Date(e.t); if (t >= d0 && t <= hasta) out.push(e);
    }
  }
  return out;
}

function sumar(eventos, clave) {
  const m = new Map();
  for (const e of eventos) {
    const k = typeof clave === 'function' ? clave(e) : (e[clave] || '—');
    const a = m.get(k) || { clave: k, usd: 0, llamadas: 0, entrada: 0, salida: 0, caracteres: 0, segundos: 0, usdRunpod: 0, busquedas: 0 };
    a.usd += e.usd || 0; a.llamadas++; a.entrada += e.entrada || 0; a.salida += e.salida || 0; a.caracteres += e.caracteres || 0;
    a.segundos += e.segundos || 0; a.usdRunpod += e.usdRunpod || 0; a.busquedas += e.busquedas || 0;
    m.set(k, a);
  }
  return [...m.values()].map(a => ({ ...a, usd: +a.usd.toFixed(4), usdRunpod: +a.usdRunpod.toFixed(4), segundos: +a.segundos.toFixed(1) })).sort((a, b) => b.usd - a.usd || b.llamadas - a.llamadas);
}

function resumen(opciones = {}) {
  const ev = leer(opciones);
  const total = +ev.reduce((s, e) => s + (e.usd || 0), 0).toFixed(4);
  // búsquedas de Google: 5000 gratis al mes (compartidas); se informa el conteo del mes en curso, no se suma al total
  const mes = new Date().toISOString().slice(0, 7), busquedasMes = leer({ desde: mes + '-01T00:00:00Z' }).reduce((s, e) => s + (e.busquedas || 0), 0);
  const trabajos = sumar(ev.filter(e => e.trabajo || e.etiqueta), e => (e.trabajo ? '#' + e.trabajo : e.etiqueta));
  return {
    desde: (opciones.desde ? new Date(opciones.desde) : new Date(Date.now() - 7 * 864e5)).toISOString(), eventos: ev.length, total,
    supuestos: ev.filter(e => e.supuesto).length,
    porProveedor: sumar(ev, 'proveedor'), porTarea: sumar(ev, e => `${e.proveedor}:${e.tarea || e.script || '—'}`), porModelo: sumar(ev, e => `${e.proveedor}:${e.modelo || '—'}`),
    porDia: sumar(ev, e => e.t.slice(0, 10)).sort((a, b) => (a.clave < b.clave ? 1 : -1)), porTrabajo: trabajos,
    busquedasMes, busquedasGratis: R.precios().busquedaGoogle.gratisAlMes,
  };
}

module.exports = { leer, sumar, resumen };
