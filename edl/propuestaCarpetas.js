// PROPUESTA DE CARPETAS para aprobar a mano (como en la app vieja): qué carpeta de clips va con la protagonista y de qué OTRAS personas del guion
// se pueden usar tomas. Sin IA ni internet (cero costo): sale de los nombres de la noticia, los alias aprendidos y el texto del guion.
// Cada carpeta trae `segura`: true si la coincidencia es firme (alias, nombre completo, nombrada en el guion) y false si es una suposición
// (un nombre suelto como "Edwin" que coincide con "Edwin_Mendozza"): esas llegan SIN marcar para que no caigan tomas de otra persona por accidente.
const A = require('./carpetaAuto'), CO = require('./clipsDeOtros');

// guion: { script, personas:[{nombre}] }, lectura: { acta:{personas, hechos}, cronica }, carpetas: [nombres], alias: registro de aliasPersonas
function proponer({ guion, lectura, carpetas, alias = {}, cotejar }) {
  const personas = [...new Set([...((lectura && lectura.acta && lectura.acta.personas) || []), ...((guion && guion.personas) || []).map(p => p.nombre)].filter(Boolean))];
  const base = { ...(lectura || {}), acta: { ...((lectura && lectura.acta) || {}), personas } };
  const opciones = cotejar ? { alias, cotejar } : { alias };
  const r = A.elegir(base, carpetas, opciones), nombresDe = c => personas.filter(p => { const a = alias[CO.norm(p)]; return a && a.carpeta === c; });
  const out = { protagonista: null, otras: [], sinCarpeta: [] }, vistas = new Set();
  if (r) {
    vistas.add(r.carpeta); out.protagonista = { carpeta: r.carpeta, nombres: [...new Set([r.persona, ...nombresDe(r.carpeta)])], motivo: `${r.menciones} mención(es) en la noticia`, segura: !r.parcial };
    for (const o of r.otras) { vistas.add(o.carpeta); out.otras.push({ carpeta: o.carpeta, nombres: [...new Set([o.persona, ...nombresDe(o.carpeta)])], motivo: o.parcial ? 'solo coincide el nombre de pila: ¿es la misma persona?' : 'nombrada en la noticia', segura: !o.parcial }); }
  }
  // personas que el guion nombra y tienen carpeta (aunque la lectura no las haya listado) y alias aprendidos
  const texto = (guion && guion.script) || '', prot = out.protagonista ? [out.protagonista.carpeta] : [];
  for (const x of CO.personasEnTexto(texto, carpetas, { excluir: prot, yaListadas: personas })) if (!vistas.has(x.carpeta)) { vistas.add(x.carpeta); out.otras.push({ carpeta: x.carpeta, nombres: [x.nombre], motivo: 'nombrada en el guion', segura: true }); }
  const T = ' ' + CO.norm(texto) + ' ';
  for (const [a, v] of Object.entries(alias)) if (carpetas.includes(v.carpeta) && !vistas.has(v.carpeta) && T.includes(' ' + a + ' ')) { vistas.add(v.carpeta); out.otras.push({ carpeta: v.carpeta, nombres: [a], motivo: `alias "${a}"`, segura: true }); }
  // La principal es de quien trata el GUION (lo que de verdad cuenta el video), no solo de la lectura: una nota de un en vivo puede listar
  // a una persona que solo se menciona de paso (Cintia Cossio, a quien también le quitaron códigos) mientras el guion cuenta a Cukis y Carlos.
  // Gana la más nombrada en el guion; a igualdad, la que el guion nombra primero. Solo entre carpetas seguras.
  const guionTxt = texto || ((guion && guion.beats) || []).map(b => b.frase).join(' ');
  if (out.protagonista && guionTxt) {
    const T2 = ' ' + CO.norm(guionTxt) + ' ', primera = o => Math.min(...o.nombres.map(nm => { const i = T2.indexOf(' ' + CO.norm(nm) + ' '); return i < 0 ? Infinity : i; }));
    const veces = nm => { const ws = CO.norm(nm).split(' ').filter(Boolean), ok = ws.filter(w => w.length >= (ws.length > 1 ? 3 : 4)); return Math.max(0, ...ok.map(w => (T2.match(new RegExp(` ${w} `, 'g')) || []).length)); }; // por persona, no por palabra: "Carlos Alberto" no cuenta doble
    const TT = ' ' + CO.norm((guion && guion.titulo) || '') + ' ', enTitulo = o => o.nombres.some(nm => CO.norm(nm).split(' ').some(w => w.length >= 3 && TT.includes(' ' + w + ' ')));
    const puntos = o => { const n = Math.max(0, ...o.nombres.map(veces)), t = enTitulo(o); return { o, n, t, s: n + (t ? 2 : 0), p: primera(o) }; }; // el título del guion pesa como dos menciones
    const cands = [out.protagonista, ...out.otras].filter(o => o.segura && o.nombres && o.nombres.length).map(puntos);
    const actual = cands.find(c => c.o === out.protagonista) || { n: 0, s: 0, t: false, p: Infinity };
    const mejor = cands.filter(c => c.n > 0).sort((a, b) => b.s - a.s || a.p - b.p)[0];
    const dePaso = !actual.t && actual.p > T2.length / 2; // la actual recién aparece en la segunda mitad del guion: se la nombra de paso
    if (mejor && mejor.o !== out.protagonista && (mejor.s > actual.s || (mejor.s === actual.s && dePaso && mejor.p < actual.p))) {
      const antes = out.protagonista; out.otras = [{ ...antes, motivo: 'la nombra la noticia, pero el guion trata de otra persona' }, ...out.otras.filter(o => o !== mejor.o)];
      out.protagonista = { ...mejor.o, motivo: mejor.s > actual.s ? `la más nombrada en el guion (${mejor.n}${mejor.t ? ' y en el título' : ''})` : 'el guion la nombra primero; la otra solo de paso' };
    }
  }
  const conCarpeta = new Set([...(out.protagonista ? out.protagonista.nombres : []), ...out.otras.flatMap(o => o.nombres)].map(CO.norm));
  out.sinCarpeta = personas.filter(p => !conCarpeta.has(CO.norm(p)) && !alias[CO.norm(p)] && !CO.buscarCarpeta(p, carpetas));
  return out;
}

// Noticia con una cita de podcast o en vivo. Orden de las tomas bajo el narrador: de quien se habla en la frase → de quien dice la cita → del propio episodio.
// La principal es la carpeta de quien dice la cita, solo si es segura; si no tiene, el episodio. Lo dudoso queda sin marcar.
function conCita(p, { persona, episodio, principal: puede = true, rotulo = 'Del episodio', carpetas, alias = {} }) {
  const todas = [p.protagonista, ...p.otras].filter(Boolean), n = CO.norm(persona || ''), al = alias[n];
  const suya = persona && (todas.find(o => o.segura && (o.nombres || []).some(x => CO.norm(x) === n)) || (al && carpetas.includes(al.carpeta) && { carpeta: al.carpeta, nombres: [persona], segura: true }));
  const ep = episodio && { carpeta: episodio, nombres: [rotulo], motivo: 'trozos del mismo video, sin costo', segura: true };
  if (!suya && !ep) return p;
  if (!suya && !puede) return { ...p, otras: [...p.otras, ep] }; // solo escenas sueltas: no alcanza para ser la principal
  const principal = suya ? { ...suya, motivo: 'dice la cita' } : { ...ep, motivo: 'quien dice la cita no tiene carpeta segura' };
  return { ...p, protagonista: principal, otras: [...todas.filter(o => o.carpeta !== principal.carpeta), ...(suya && ep ? [ep] : [])] };
}

module.exports = { proponer, conCita };
