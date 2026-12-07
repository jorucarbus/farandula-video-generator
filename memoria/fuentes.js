// Junta lo que ya existe en disco para la memoria por persona:
//  - en vivos (data-motor/en-vivos/*/citas.json): citas literales → tipo 'dijo'. Quién habla: el `persona` que se eligió al hacer noticia
//    (usado.json) está confirmado; si no, la primera persona que Gemini anotó en la cita, como NO confirmado.
//  - noticias (data-motor/noticias/*/lectura.json + guion.json): hechos de la lectura → 'dicen' para cada persona nombrada en el hecho;
//    si el hecho trae una frase entre comillas atribuida a esa persona («X declaró: '...'»), 'dijo'.
const fs = require('fs');
const path = require('path');

const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const sinTildes = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function deEnVivos(dirEnVivos) {
  const out = [];
  let ds = []; try { ds = fs.readdirSync(dirEnVivos); } catch { return out; }
  for (const d of ds) {
    const c = leerJ(path.join(dirEnVivos, d, 'citas.json')); if (!c || !c.citas) continue;
    const usado = leerJ(path.join(dirEnVivos, d, 'usado.json')), f = c.fuente || {};
    const fecha = (f.tipo === 'podcast' && f.publicado) || (String(c.creado || '').slice(0, 10)) || d.slice(0, 10);
    for (const x of c.citas) {
      const confirmada = usado && usado.cita === x.id && usado.persona;
      const nombre = confirmada ? usado.persona : (x.personas && x.personas[0]);
      if (!nombre) continue;
      out.push({ nombre, tipo: 'dijo', texto: x.texto, fecha, tema: x.tema, confirmado: Boolean(confirmada),
        fuente: { tipo: 'envivo', ref: `${d}#${x.id}`, url: f.url, t0: x.t0, titulo: f.titulo } });
    }
  }
  return out;
}

function deNoticias(dirNoticias) {
  const out = [];
  let ds = []; try { ds = fs.readdirSync(dirNoticias); } catch { return out; }
  for (const d of ds) {
    const l = leerJ(path.join(dirNoticias, d, 'lectura.json')), g = leerJ(path.join(dirNoticias, d, 'guion.json'));
    if (!l || !Array.isArray(l.hechos)) continue;
    const nombres = [...new Set(((g && g.personas) || []).map(p => p.nombre).filter(Boolean))];
    if (!nombres.length) continue;
    const m = d.match(/(\d{4}-\d{2}-\d{2})/), fecha = m ? m[1] : fs.statSync(path.join(dirNoticias, d, 'lectura.json')).mtime.toISOString().slice(0, 10);
    const u0 = typeof l.fuente === 'string' ? l.fuente : (l.fuente && (l.fuente.url || l.fuente.link)), url = /^https?:\/\//.test(String(u0 || '')) ? u0 : undefined;
    for (const h of l.hechos) {
      const t = String(h.texto || h || ''), tt = sinTildes(t);
      for (const n of nombres) {
        const partes = sinTildes(n).split(/\s+/).filter(p => p.length >= 4);
        if (!partes.some(p => tt.includes(p))) continue;
        const cita = t.match(/(?:declar\w*|dijo|afirm\w*|expres\w*|escribi\w*|inform\w*|coment\w*|asegur\w*)[^:'"«“]*[:,]?\s*['"«“]([^'"»”]{12,})['"»”]/i);
        out.push({ nombre: n, tipo: cita ? 'dijo' : 'dicen', texto: cita ? cita[1] : t, fecha, confirmado: true, fuente: { tipo: 'noticia', ref: d, url } });
      }
    }
  }
  return out;
}

module.exports = { deEnVivos, deNoticias };
