// Ensamblador: convierte la DIRECCIÓN del director (qué pieza, qué pose, qué ancla) en elementos del lienzo con tiempos ABSOLUTOS
// tomados de las palabras del guion, y los acomoda en diseños fijos por tipo de escena para que nada se pise.
// El muñeco es CONTINUO a través de frases consecutivas (no se vuelve a caer cada vez): actúa lo narrado cambiando de pose,
// emoción y accesorio en la palabra ancla; en cada frase nueva vuelve a reposo si no hay nada que actuar.
const E = require('./elementos');
const P = require('./piezas');
const PL = require('./plantillas');
const { muneco } = require('./recortes');
const { titereRig } = require('./titere-rig');
const { logoAnimado } = require('./logoAnimado');
const { LUGARES, PAISES, nombreDePieza, tokens, resolverPunto } = require('../edl/director');
const { rostroEnVentana, USO_MAX_S } = require('../edl/biblioteca');
const { encuadreParaTarjeta, pistaDeRostro } = require('../edl/rostrosLocales');
const LAT = require('./laterales'); // íconos y fotos al costado de la tarjeta del video: último tercio, por fuera, y se empujan al llegar otra
const MARCAS_AUTO_MAX = 3; // resaltes automáticos por video
// La voz escribe el nombre a su manera («Cukis» por La_Cukiss): una letra de diferencia vale en nombres de 5 letras o más.
function esNombre(w, a) {
  if (!w || !a) return false; if (w === a) return true; if (Math.min(w.length, a.length) < 5 || Math.abs(w.length - a.length) > 1) return false;
  const d = Array.from({ length: w.length + 1 }, (_, i) => [i]); for (let j = 1; j <= a.length; j++) d[0][j] = j;
  for (let i = 1; i <= w.length; i++) for (let j = 1; j <= a.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (w[i - 1] === a[j - 1] ? 0 : 1));
  return d[w.length][a.length] <= 1;
}
// ¿El trazo queda dentro de la ventana del video en todo el tramo? (mismas medidas que trazarMarca en lienzo/elementos.js)
function cabeMarca(m) {
  if (m.tipo === 'flecha') return true; // la flecha se acomoda sola al lado libre
  const k = m.tipo === 'cuadro' ? 0.8 * 1.08 : 0.8, ps = m.pista && m.pista.length ? m.pista.map(p => ({ cx: p.cx, cy: p.cy, rx: p.w * k, ry: p.h * k })) : [{ cx: m.cx, cy: m.cy, rx: m.rx * (m.tipo === 'cuadro' ? 1.08 : 1), ry: m.ry * (m.tipo === 'cuadro' ? 1.08 : 1) }];
  return ps.every(p => p.cx - p.rx >= 0.01 && p.cx + p.rx <= 0.99 && p.cy - p.ry >= 0.01 && p.cy + p.ry <= 0.99);
}
const FORMAS_MARCA = ['circulo', 'cuadro', 'flecha']; // se alternan para que no sea siempre el mismo trazo
// cfg.serieDe(ruta, ss, dur) (opcional) da la detección densa del tramo; sin ella se usan las muestras de la biblioteca
const marcaDeRostro = (info, cara, ss, dur, t, k, forma, serieDe) => ({ tipo: forma === 'flecha' && cara.r > 0.24 ? 'circulo' : forma, /* una cara que ya llena el cuadro no necesita flecha */ cx: cara.cx, cy: cara.cy, rx: cara.r * 1.7, ry: cara.r * 1.7 * (9 / 16), pista: pistaDeRostro((serieDe && serieDe(info.ruta, ss, dur + 0.5)) || info.caras, info.ancho, info.alto, ss, dur, cara), lado: cara.cx < 0.5 ? 'der' : 'izq', t, semilla: 11 + k });

// Posiciones (fracciones del cuadro) de las piezas EXTRA según el principal de la escena.
const SLOTS = {
  muneco: [{ cx: 0.76, cy: 0.40 }, { cx: 0.76, cy: 0.64 }],
  mapa: [{ cx: 0.35, cy: 0.27 }, { cx: 0.65, cy: 0.27 }],
  cifra: [{ cx: 0.30, cy: 0.64 }, { cx: 0.70, cy: 0.64 }],
  lista: [{ cx: 0.30, cy: 0.76 }, { cx: 0.70, cy: 0.76 }],
  escenario: [{ cx: 0.75, cy: 0.30 }, { cx: 0.25, cy: 0.30 }],
  clip: [{ cx: 0.76, cy: 0.40 }, { cx: 0.76, cy: 0.64 }], // a la derecha, como con el muñeco (que entra después del clip)
};
const espejar = (p, der) => (der ? { ...p, cx: 1 - p.cx } : p);
const SLOTS_COMP = [{ cx: 0.84, cy: 0.80 }, { cx: 0.16, cy: 0.80 }]; // con el muñeco acompañante abajo: las insignias van a los lados del muñeco, no sobre el dato
const SLOTS_VIDEO = [{ cx: 0.22, cy: 0.33 }, { cx: 0.80, cy: 0.33 }]; // con el video de fondo: las insignias flotan en las esquinas de arriba del recuadro
// Encuadres del muñeco (fracciones del cuadro): cx, base (pies) y alto (de los pies a la coronilla). medio/primer ponen la cabeza arriba y dejan los pies fuera del cuadro.
const ENC = { cuerpo: { cx: 0.30, base: 0.90, alto: 0.60 }, lado: { cx: 0.26, base: 0.90, alto: 0.56 }, companero: { cx: 0.50, base: 0.99, alto: 0.50 }, medio: { cx: 0.44, base: 1.30, alto: 1.02 }, primer: { cx: 0.46, base: 1.66, alto: 1.45 } };
const PEGATINA = { baston: { dx: 0.34, dy: 0.40, ancho: 0.40, giro: true }, 'guante-pulgar': { dx: -0.36, dy: 0.62, ancho: 0.24 }, 'guante-abierto': { dx: -0.36, dy: 0.62, ancho: 0.28 } };

// cfg: { foto (Buffer|ruta de la cabeza), recorte, anclas?, proporcion = 0.30, voz = null, clips = { id: { ruta, ancho, alto, rostro } } }
// Devuelve { elementos, claves, avisos }. Regla de 3 s: un clip real se muestra como máximo USO_MAX_S seguidos y en total.
// Un círculo sobre el rostro solo tiene sentido si la cara se ve (rostro grande) y la palabra ancla habla de la protagonista; si no, la toma va sin marca.
const ANCLAS_SENTIDO = ['corona', 'coronada', 'reina', 'virreina', 'bastonera', 'campeona', 'ganadora', 'ella'];
function marcaConSentido(info, ancla, alias = []) {
  const t = tokens(String(ancla || ''))[0]; return Boolean(info && info.rostro && info.rostro.r >= 0.17 && t && (alias.includes(t) || ANCLAS_SENTIDO.includes(t)));
}

function ensamblar(escenas, beats, V, palabras, cfg) {
  const fin = k => V[k].t1 + 0.4;
  const idxEn = (k, ancla) => { const n = tokens(String(ancla))[0]; for (let i = V[k].desde; i < V[k].hasta; i++) if (tokens(palabras[i].palabra)[0] === n) return i; return V[k].desde; };
  const tPal = (k, ancla) => (ancla ? palabras[idxEn(k, ancla)].t0 : V[k].t0);
  const elementos = [], claves = new Set(), avisos = [], uso = new Map(), finClip = new Map(); // finClip: beat → segundo en que termina su clip real
  let nMarca = 0, marcasAuto = 0, ultMarca = -99; const rutasUsadas = new Set(); // archivos de clip que de verdad salieron en el montaje (para la rotación entre videos)
  const marca = (k, ancla) => { if (ancla) claves.add(idxEn(k, ancla)); };
  const cubre = [], tarjetas = [], pedidos = [], zoomsT = []; // zoomsT: segundos de las palabras clave (anclas de insignias, mapas y gráficos): ahí se da un golpe de zoom a la toma; // cubre: intervalos con una pieza PRINCIPAL en pantalla; tarjetas: solo las que van sobre el montaje; pedidos: clips que el director pidió para una frase
  const card = iv => { cubre.push(iv); tarjetas.push(iv); };
  const M = cfg.montaje && cfg.montaje.ids && cfg.montaje.ids.length ? cfg.montaje : null; // con montaje, el video es el fondo de todo el tiempo
  // PLANTILLAS aprobadas en la galería (lienzo/plantillas.js): cada pieza toma una piel distinta del catálogo; sin aprobadas, la pieza de siempre
  const pieles = new Map(), semilla = cfg.semilla || (beats[0] && beats[0].frase) || '', piel = tipo => (cfg.plantillas === false ? null : PL.elegir(tipo, pieles, semilla));
  const insignia = o => { const id = piel('insignia'); return id ? PL.pieza({ id, datos: { icono: o.icono, etiqueta: o.etiqueta || '', color: o.color }, cx: o.cx, cy: o.cy, t0: o.t0, t1: o.t1 }) : P.insignia(o); };
  const sello = o => { const id = piel('sello'); return id ? PL.pieza({ id, datos: { texto: 'Rumor sin confirmar' }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1 }) : P.sello(o); };
  const RED_CIFRA = [[/seguidor|suscriptor|fans/, 'users'], [/like|me gusta|corazon/, 'heart'], [/vista|visualizacion|reproduccion/, 'eye'], [/comentario/, 'message-circle']];
  const cifra = o => { const suf = String(o.sufijo || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), red = RED_CIFRA.find(([re]) => re.test(suf)), idC = red ? piel('contador') : null, viejo0 = E.cifra(o); // cifra de redes (seguidores, likes, vistas): contador con su ícono
    if (idC) return PL.pieza({ id: idC, datos: { valor: o.valor, sufijo: o.sufijo || '', prefijo: o.prefijo || '', agrupar: o.agrupar, icono: red[1] }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo0.eventos });
    const id = piel('cifra'), viejo = viejo0; return id ? PL.pieza({ id, datos: { valor: o.valor, sufijo: o.sufijo || '', prefijo: o.prefijo || '', agrupar: o.agrupar, conteo: o.conteo }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo.eventos }) : viejo; };
  const rel = (t, t0) => (Number.isFinite(t) ? Math.round((t - t0) * 1000) / 1000 : null);
  const cita = o => { const id = piel('cita'), viejo = E.cita(o); return id ? PL.pieza({ id, datos: { texto: o.texto, autor: o.autor || '', tiempos: o.texto.split(/\s+/).map((_, i) => rel(o.palabras[i] && o.palabras[i].t, o.t0)) }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo.eventos }) : viejo; };
  const lista = o => { const idE = o.estilo ? piel(o.estilo) : null, viejo0 = E.listaNumerada(o); // estilo: línea de tiempo o antes/ahora
    if (idE) return PL.pieza({ id: idE, datos: { titulo: o.titulo || '', items: o.items.map(i => ({ texto: i.texto, t: rel(i.t, o.t0) })) }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo0.eventos });
    const id = piel('lista'), viejo = viejo0; return id ? PL.pieza({ id, datos: { titulo: o.titulo || '', items: o.items.map(i => ({ texto: i.texto, t: rel(i.t, o.t0) })) }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo.eventos }) : viejo; };
  const retrato = o => { const id = piel('retrato'), viejo = E.retrato(o); return id ? PL.pieza({ id, datos: { foto: o.foto, nombre: o.nombre || '', radio: Math.round(o.r * 1080), espejo: Boolean(o.espejo) }, cx: o.cx, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo.eventos }) : viejo; };
  const vs = o => { const id = o.tarjeta ? piel('vs') : null, viejo = E.vs(o); return id ? PL.pieza({ id, datos: { fotoA: o.a.foto, nombreA: o.a.nombre || '', fotoB: o.b.foto, nombreB: o.b.nombre || '' }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo.eventos }) : viejo; };
  const mapa = o => { const id = piel('mapa'), viejo = E.mapa(o); if (!id) return viejo; const pt = p => p && (p.lon != null ? { lon: p.lon, lat: p.lat, nombre: p.nombre || '' } : { pais: p.pais, nombre: p.nombre || '' });
    return PL.pieza({ id, datos: { pais: o.pais || null, nombrePais: o.nombrePais || '', lugar: o.lugar || null, desde: pt(o.desde), hasta: pt(o.hasta), tPin: rel(o.tPin, o.t0), caja: ({ w, h, escala }) => ({ ancho: Math.round(w * 0.86 / escala) + 60, alto: Math.round(h * o.alto / escala) + 60 }) }, cx: 0.5, cy: o.cy, t0: o.t0, t1: o.t1, eventos: viejo.eventos }); };
  const marco = (cy, t0, t1) => { const id = piel('marco'); if (!id) return; const f = PL.ficha(id), m = f.margen || 30; // misma geometría que ventanaClip: la tarjeta al 95 % de la pantalla, centrada
    elementos.push(PL.pieza({ id, datos: { caja: ({ w, h, escala }) => { const { WW, HH } = E.cajaTarjeta(w, h); return { ancho: Math.round(WW / escala) + 2 * m, alto: Math.round(HH / escala) + 2 * m }; } }, cx: 0.5, cy: 0.5, t0, t1 })); };

  // 1) piezas principales y extras, frase por frase
  const porBeat = new Map(escenas.map(e => [e.beat - 1, e]));
  for (let k = 0; k < beats.length; k++) {
    const e = porBeat.get(k); if (!e) continue;
    const t0 = V[k].t0, t1 = fin(k);
    if (e.principal === 'clip' && M) { pedidos.push({ k, id: e.clip.id, ss: e.clip.ss, marca: e.clip.marca }); const M1 = USO_MAX_S - E.TRANS - 0.1, L1 = fin(k) - t0; finClip.set(k, t0 + Math.min(L1, e.muneco ? Math.min(M1, Math.max(1.2, L1)) : Math.max(1.2, L1 / Math.max(1, Math.ceil(L1 / M1 - 1e-9))))); continue; } // el clip pedido será una toma del montaje
    if (e.principal === 'clip') {
      const info = (cfg.clips || {})[e.clip.id];
      if (!info) { avisos.push('frase ' + (k + 1) + ': el clip ' + e.clip.id + ' no está disponible; se omite'); continue; }
      const gastado = uso.get(e.clip.id) || 0, dur = Math.min(USO_MAX_S - gastado, fin(k) - t0, USO_MAX_S);
      if (dur < 0.5) { avisos.push('frase ' + (k + 1) + ': el clip ' + e.clip.id + ' ya agotó sus ' + USO_MAX_S + ' s de uso; se omite'); continue; }
      const pr = cfg.proteger ? cfg.proteger(info, e.clip.ss) : undefined; if (pr === null || (pr && pr.estado === 'otra')) { avisos.push('frase ' + (k + 1) + ': la toma no se pudo proteger; se omite'); continue; }
      uso.set(e.clip.id, gastado + dur); finClip.set(k, t0 + dur); const listo = pr && pr.estado !== 'normal';
      const marcas = [], m = !(pr && pr.estado === 'cerca') && e.clip.marca && marcaConSentido(info, e.clip.marca.ancla, cfg.alias) ? e.clip.marca : null, cara = m && info.rostro ? rostroEnVentana(info.rostro, info.ancho, info.alto) : null;
      if (m && cara) { // círculo rojo a mano sobre el rostro, en la palabra ancla (dentro de la ventana del clip)
        const tm = Math.min(t0 + dur - 0.6, Math.max(t0 + 0.3, tPal(k, m.ancla)));
        marcas.push(marcaDeRostro(info, cara, e.clip.ss, dur, tm, k, FORMAS_MARCA[nMarca++ % FORMAS_MARCA.length], cfg.serieDe)); marca(k, m.ancla);
      } else if (e.clip.marca) avisos.push('frase ' + (k + 1) + (!info.rostro ? ': sin coordenadas del rostro; el clip va sin círculo' : ': el círculo no tiene sentido (rostro pequeño o la palabra no habla de ella); el clip va sin marca'));
      elementos.push(E.ventanaClip({ clip: listo ? pr.ruta : info.ruta, ss: listo ? 0 : e.clip.ss, cy: 0.64, t0, t1: t0 + dur, marcas })); marco(0.64, t0, t0 + dur); cubre.push([t0, t0 + dur]);
    }
    if (e.principal === 'video') { cubre.push([t0, t1]); } // solo montaje de tomas (lo arma el paso 4b): el muñeco no aporta aquí
    if (e.principal === 'escenario') { cubre.push([t0, t1]); avisos.push('frase ' + (k + 1) + ': los dibujos de escenario (casita, cartel) ya no se usan; va con tomas de fondo'); } // pedido de ella: eran feísimos
    if (e.principal === 'mapa') { // sin muñeco y con tomas de fondo, el mapa se suma en la parte baja de la tarjeta del video (el video sigue debajo)
      const rt = e.mapa.ruta ? { desde: resolverPunto(e.mapa.ruta.desde), hasta: resolverPunto(e.mapa.ruta.hasta) } : null; // ruta de avión entre dos lugares cualesquiera
      if (rt && (!rt.desde || !rt.hasta)) throw new Error(`mapa: ruta fuera del catálogo (${e.mapa.ruta.desde} → ${e.mapa.ruta.hasta})`);
      const l = e.mapa.lugar ? LUGARES[e.mapa.lugar] : null; if (!rt && (e.mapa.lugar ? !l : !PAISES[e.mapa.pais])) throw new Error(`mapa: lugar o país fuera del catálogo (${e.mapa.lugar || e.mapa.pais})`);
      const tA = tPal(k, e.mapa.ancla), t0m = Math.max(t0, tA - 1.2), t1m = Math.max(t0m + 3, Math.min(t1, tA + 4.5)); // el mapa aparece ~1 s antes de nombrar el lugar y no se queda hasta el final de una frase larga
      const base = { cy: e.muneco ? 0.375 : M ? 0.83 : 0.56, alto: e.muneco ? 0.32 : M ? 0.30 : 0.40, tPin: tA, t0: t0m, t1: t1m };
      elementos.push(rt ? mapa({ pais: null, ...rt, ...base }) : l ? mapa({ pais: 'Ecuador', lugar: { lon: l.lon, lat: l.lat, nombre: e.mapa.lugar }, ...base }) : mapa({ pais: PAISES[e.mapa.pais], nombrePais: e.mapa.pais, ...base })); card([t0m, t1m]); marca(k, e.mapa.ancla); zoomsT.push(tPal(k, e.mapa.ancla)); }
    if (e.principal === 'cifra') { const ta = Math.max(0, tPal(k, e.cifra.ancla) - 0.1); elementos.push(cifra({ valor: e.cifra.valor, sufijo: e.cifra.sufijo, prefijo: e.cifra.prefijo, conteo: e.cifra.conteo, agrupar: e.cifra.agrupar, cy: e.muneco ? 0.34 : M ? 0.86 : 0.42, t0: ta, t1: Math.min(t1, ta + 4) })); card([ta, Math.min(t1, ta + 4)]); marca(k, e.cifra.ancla); }
    if (e.principal === 'grafico') { // barras que crecen, abajo sobre la tarjeta del video (o arriba con muñeco)
      const its = e.grafico.items.map(b => ({ etiqueta: b.etiqueta, valor: b.valor, t: tPal(k, b.ancla) })), ta = Math.max(0, Math.min(...its.map(b => b.t)) - 0.3);
      elementos.push(E.grafico({ titulo: e.grafico.titulo, items: its, cy: e.muneco ? 0.36 : M ? 0.83 : 0.42, alto: 0.30, t0: ta, t1 })); card([ta, t1]); e.grafico.items.forEach(b => { marca(k, b.ancla); zoomsT.push(tPal(k, b.ancla)); });
    }
    if (e.principal === 'cita') { // lo citado, palabra por palabra, en una tarjeta abajo del video
      const c = e.cita, ws = c.texto.trim().split(/\s+/); let j = Math.max(0, idxEn(k, c.ancla)); const tp = [];
      for (let n = 0; n < ws.length; n++) { const tw = tokens(ws[n])[0]; let m = j; while (m < V[k].hasta && tokens(palabras[m].palabra)[0] !== tw) m++; if (m < V[k].hasta) { tp.push({ t: palabras[m].t0 }); j = m + 1; } else tp.push({}); } // el momento en que la voz dice cada palabra
      const ta = Math.max(0, tPal(k, c.ancla) - 0.3); elementos.push(cita({ texto: c.texto.trim(), autor: c.autor || '', palabras: tp, cy: M ? 0.80 : 0.5, t0: ta, t1 })); card([ta, t1]); marca(k, c.ancla); zoomsT.push(tPal(k, c.ancla));
    }
    if (e.principal === 'lista') { // la tarjeta aparece cuando se dice el primer elemento: una tarjeta vacía no cuenta como pieza
      const items = e.lista.items.map(it => ({ texto: it.texto, t: tPal(k, it.ancla) })), ta = Math.max(t0 + 0.2, items[0].t - 0.3); // aparece justo antes del primer elemento (antes salía hasta 1.2 s tras el inicio de la frase y quedaba vacía varios segundos)
      elementos.push(lista({ titulo: e.lista.titulo, estilo: e.lista.estilo, cy: e.muneco ? 0.36 : M ? 0.83 : 0.40, t0: Math.min(ta, items[0].t - 0.1), t1, items })); card([Math.min(ta, items[0].t - 0.1), t1]);
      marca(k, e.lista.items[0].ancla);
    }
  }

  // 2) el muñeco: un elemento por tramo de frases consecutivas con muñeco
  const conMuneco = [...porBeat.values()].filter(e => e.muneco).map(e => e.beat - 1).sort((a, b) => a - b);
  const tramos = []; for (const k of conMuneco) { const u = tramos[tramos.length - 1]; const ld = kk => porBeat.get(kk).muneco.lado, ultimoLado = u && [...u].reverse().map(ld).find(Boolean); if (u && u[u.length - 1] === k - 1 && porBeat.get(k).principal !== 'clip' && !(ld(k) && ultimoLado && ld(k) !== ultimoLado)) u.push(k); else tramos.push([k]); } // un clip empieza tramo nuevo: el muñeco entra cuando el clip termina
  let primeraEntrada = true; // el muñeco cae solo la primera vez; después entra con un fundido (si no, caería en cada frase)
  for (const tr of tramos) {
    const ladoDer = tr.some(kk => porBeat.get(kk).muneco && porBeat.get(kk).muneco.lado === 'der'), encuadres = [], primero = porBeat.get(tr[0]), m0 = primero.muneco, poses = [], emociones = [], accesorios = [], pegatinas = [], saltos = [], gestos = [], usados = new Set();
    for (const k of tr) {
      const m = porBeat.get(k).muneco, ini = V[k].t0;
      if (k !== tr[0]) { poses.push({ t: ini, pieza: nombreDePieza(m.traje, 'reposo') }); emociones.push({ t: ini, e: 'normal' }); }
      if (m.pose !== 'reposo') { const t = tPal(k, m.ancla_pose); poses.push({ t, pieza: nombreDePieza(m.traje, m.pose) }); saltos.push(t); marca(k, m.ancla_pose); }
      if (m.emocion !== 'normal') emociones.push({ t: tPal(k, m.ancla_emocion || m.ancla_pose), e: m.emocion });
      if (m.accesorio && !usados.has(m.accesorio)) { usados.add(m.accesorio); accesorios.push({ id: m.accesorio, t: tPal(k, m.ancla_accesorio || m.ancla_pose) }); marca(k, m.ancla_accesorio); }
      for (const a of m.saltos || []) saltos.push(tPal(k, a));
      for (const g of [m.gesto, ...(m.gestos || [])].filter(Boolean)) { gestos.push({ id: g.id, t: tPal(k, g.ancla) }); marca(k, g.ancla); } // los gestos del storyboard (varios por frase) además del gesto del director
      { const pl = espejar(ENC[m.encuadre || (porBeat.get(k).principal === 'escenario' ? 'lado' : 'cuerpo')], ladoDer && m.encuadre !== 'companero'); encuadres.push({ t: Math.max(ini, k === tr[0] ? ini : ini - 0.05), ...pl });
        if (m.plano === 'primer') { const tp = Math.max(ini + 0.1, tPal(k, m.ancla_plano) - 0.25); encuadres.push({ t: tp, ...espejar(ENC.primer, ladoDer) }); encuadres.push({ t: Math.min(fin(k) - 0.2, tp + 2.6), ...pl }); } }
      if (m.pegatina) { // la pegatina (p. ej. el bastón) se va cuando el muñeco cambia de pose en esta misma frase
        const ini = tPal(k, m.pegatina.ancla), cambio = m.pose !== 'reposo' ? tPal(k, m.ancla_pose) : null;
        pegatinas.push({ id: m.pegatina.id, t0: ini, t1: cambio !== null && cambio > ini + 0.3 ? cambio - 0.05 : fin(k), ...PEGATINA[m.pegatina.id], ...(ladoDer ? { dx: -PEGATINA[m.pegatina.id].dx } : {}) }); marca(k, m.pegatina.ancla);
      }
    }
    const lado = primero.principal === 'escenario', sig = tr[tr.length - 1] + 1, t1m = porBeat.has(sig) && porBeat.get(sig).principal === 'clip' ? V[sig].t0 : fin(tr[tr.length - 1]); // antes de un clip el muñeco sale justo cuando empieza el video
    cubre.push([finClip.has(tr[0]) ? finClip.get(tr[0]) + 0.1 : V[tr[0]].t0 + 0.1, t1m]);
    const ini0 = encuadres.length ? encuadres[0] : { cx: lado ? 0.26 : 0.30, base: 0.90, alto: lado ? 0.56 : 0.60 }, comun = { espejo: ladoDer, entrada: primeraEntrada ? 'caida' : 'fundido', cx: ini0.cx, base: ini0.base, alto: ini0.alto, encuadres: encuadres.sort((a, b) => a.t - b.t), t0: finClip.has(tr[0]) ? finClip.get(tr[0]) + 0.1 : V[tr[0]].t0 + 0.1, t1: t1m, voz: cfg.voz || null,
      poses: poses.sort((a, b) => a.t - b.t), emociones: emociones.sort((a, b) => a.t - b.t), accesorios, pegatinas, saltos };
    // kit de plastilina: muñeco ARTICULADO de piezas (titere-rig); kit de fotos: el de recortes de antes
    primeraEntrada = false;
    elementos.push(cfg.kit === 'plastilina' ? titereRig({ ...comun, gestos, traje: m0.traje })
      : cfg.kit === 'rig-foto' ? titereRig({ ...comun, gestos, traje: cfg.trajeFoto || 'bastonera-foto' }) // rig articulado con piezas de foto (solo hay un traje: la bastonera)
      : muneco({ ...comun, cuerpo: nombreDePieza(m0.traje, 'reposo'), cabeza: cfg.foto, recorte: cfg.recorte, anclas: cfg.anclas, proporcion: cfg.proporcion ?? 0.30, kit: cfg.kit || 'fotos' }));
  }

  // 3) extras (insignias, sello) en sus posiciones
  const laterales = []; let nLat = 0;
  for (let k = 0; k < beats.length; k++) {
    const e = porBeat.get(k); if (!e) continue;
    const der = Boolean(e.muneco && e.muneco.lado === 'der'), slots = (e.muneco && ['mapa', 'cifra', 'lista'].includes(e.principal) ? SLOTS_COMP : (M && ['cifra', 'lista', 'mapa', 'grafico', 'cita'].includes(e.principal)) || e.principal === 'video' ? SLOTS_VIDEO : (SLOTS[e.principal] || SLOTS.muneco).map(p => espejar(p, der))); let s = 0;
    const cyTercio = alto => { const a = alto / 1920; return Math.max(0.675 + a / 2, 0.982 - a / 2); }; // pedido de ella: las tarjetas de animación van en el tercio inferior de la PANTALLA (borde de arriba ≥ 2/3) y MONTADAS sobre el borde de abajo de la tarjeta del video (0,95): lo tapan y lo cruzan, no quedan flotando adentro
    let nBaja = 0; const cyBaja = () => (e.muneco && !M ? 0.5 : ['cifra', 'lista', 'mapa', 'grafico', 'cita'].includes(e.principal) ? 0.70 : 0.78) - 0.12 * nBaja++; // piezas del último tercio de la frase: la segunda sube un poco
    for (const x of e.extras || []) {
      if (x.tipo === 'insignia' && M && !e.muneco) { // al costado de la tarjeta: 2/3 del ícono por fuera, en el último tercio; se alternan los lados
        zoomsT.push(tPal(k, x.ancla)); const lado = (nLat++ % 2) ? 'der' : 'izq', R = 0.07 * 1080;
        const el = insignia({ icono: x.icono, color: x.color || 'negro', etiqueta: x.etiqueta, cx: LAT.cxLateral(lado, R, 1 / 3), cy: LAT.cyArriba(R), r: 0.07, t0: tPal(k, x.ancla), t1: fin(k) });
        elementos.push(el); laterales.push({ el, lado, zona: 'arriba', alto: 2 * R + (x.etiqueta ? 1080 * 0.085 : 0) }); marca(k, x.ancla);
      } else if (x.tipo === 'insignia') { zoomsT.push(tPal(k, x.ancla)); const p = slots[Math.min(s++, slots.length - 1)]; elementos.push(insignia({ icono: x.icono, color: x.color || 'negro', etiqueta: x.etiqueta, cx: p.cx, cy: p.cy, r: 0.07, t0: tPal(k, x.ancla), t1: fin(k) })); marca(k, x.ancla); }
      if (x.tipo === 'sello') { // pedido de ella: el rumor va en el último tercio de la tarjeta, para no tapar caras; si la frase ya tiene una tarjeta abajo (cifra, lista…), justo encima de ella
        elementos.push(sello({ cy: cyBaja(), t0: tPal(k, x.ancla), t1: fin(k) })); marca(k, x.ancla); }
      if (['urgente', 'historia', 'polemica'].includes(x.tipo)) { // LOTE 3: también en el último tercio (nunca sobre las caras); sin plantilla aprobada no salen
        const id = piel(x.tipo); if (id) { const datos = x.tipo === 'urgente' ? { texto: x.texto } : x.tipo === 'historia' ? { red: x.red || null, etiqueta: x.etiqueta || '', icono: x.red ? 'brand-' + x.red : 'device-mobile' } : { texto: 'Polémica' };
          if (x.red === 'facebook') datos.icono = 'device-mobile'; elementos.push(PL.pieza({ id, datos, cx: 0.5, cy: cyBaja(), t0: tPal(k, x.ancla), t1: fin(k) })); marca(k, x.ancla); zoomsT.push(tPal(k, x.ancla)); } }
      if (x.tipo === 'letras') { // GUION VISUAL: letras animadas del momento; el estilo elegido si está aprobado, si no otro aprobado del mismo tipo
        const ok = PL.aprobadas('letras').map(f => f.id), id = ok.includes(x.plantilla) ? x.plantilla : piel('letras');
        if (id) { const datos = { texto: x.texto, ...(x.cambio ? { cambio: x.cambio } : {}), ...(x.etiqueta ? { etiqueta: x.etiqueta } : {}), ...(x.color ? { color: x.color } : {}), ...(x.ambiente ? { ambiente: x.ambiente } : {}) };
          const t0l = tPal(k, x.ancla), t1l = Math.min(fin(k), t0l + 3.2); // un golpe de ~3 s, no la frase entera
          tarjetas.push([t0l, t1l]); // cuenta como tarjeta: las fotos de personas suben y la toma protege las caras
          const altoL = (PL.ficha(id) || {}).alto || 380; elementos.push(PL.pieza({ id, datos: { ...datos, caja: { ancho: 820, alto: altoL } }, cx: 0.5, cy: cyTercio(altoL), t0: t0l, t1: t1l })); marca(k, x.ancla); zoomsT.push(t0l); } }
      if (x.tipo === 'escena' || x.tipo === 'recorrido') { // GUION VISUAL: tarjeta de ambiente con emojis animados, o el viaje de un lugar a otro
        const id = piel(x.tipo); if (id) { const datos = x.tipo === 'escena' ? { elementos: x.elementos, etiqueta: x.etiqueta || '', ambiente: x.ambiente } : { desde: x.desde, hasta: x.hasta, medio: x.medio, ambiente: x.ambiente };
          const t0l = tPal(k, x.ancla), t1l = Math.min(fin(k) + 0.4, t0l + 4); tarjetas.push([t0l, t1l]);
          elementos.push(PL.pieza({ id, datos, cx: 0.5, cy: cyTercio((PL.ficha(id) || {}).alto || 420), t0: t0l, t1: t1l })); marca(k, x.ancla); } }
      if (x.tipo === 'lupa') { const id = piel('lupa'); if (id) { zoomsT.push(tPal(k, x.ancla)); // como una insignia: al costado de la tarjeta, arriba (donde no hay caras)
        if (M && !e.muneco) { const lado = (nLat++ % 2) ? 'der' : 'izq', R = 0.07 * 1080; const el = PL.pieza({ id, datos: { etiqueta: x.etiqueta }, cx: LAT.cxLateral(lado, R, 1 / 3), cy: LAT.cyArriba(R), t0: tPal(k, x.ancla), t1: fin(k) }); elementos.push(el); laterales.push({ el, lado, zona: 'arriba', alto: 2 * R + 1080 * 0.085 }); }
        else { const p = slots[Math.min(s++, slots.length - 1)]; elementos.push(PL.pieza({ id, datos: { etiqueta: x.etiqueta }, cx: p.cx, cy: p.cy, t0: tPal(k, x.ancla), t1: fin(k) })); }
        marca(k, x.ancla); } }
    }
  }
  // 3b) círculos flotantes con la foto de las OTRAS personas cuando se las nombra (el lado ya se eligió para que miren hacia adentro del video)
  for (let k = 0; k < beats.length; k++) {
    const e = porBeat.get(k); if (!e || !e.personas) continue;
    e.personas.forEach((pr) => {
      const ta = Math.max(0, tPal(k, pr.ancla) - 0.15), t1p = Math.min(fin(k) + 0.6, ta + 3.4);
      if (M && !e.muneco) { const lado = 'izq'; // siempre a la izquierda: a la derecha la tapan los botones de TikTok; si la foto estaba pensada para la derecha, se voltea // con el video de fondo: círculo grande al costado, solo 1/3 encima de la tarjeta, en su último tercio
        const r = 0.13, R = r * 1080 * 1.09; // 1.09: el aro blanco
        const choca = tarjetas.some(([a, b]) => a < t1p && b > ta), zona = choca ? 'arriba' : 'abajo'; // si abajo hay una tarjeta (mapa, lista, cita…), la foto sube a la parte alta para no taparla
        const el = retrato({ foto: pr.foto, nombre: pr.nombre, cx: LAT.cxLateral(lado, R, 1 / 3), cy: choca ? LAT.cyArriba(R) : LAT.cyLateral(R), r, espejo: pr.lado === 'der', t0: ta, t1: t1p });
        elementos.push(el); laterales.push({ el, lado, zona, alto: 2 * R + 1080 * 0.1 });
      } else elementos.push(E.retrato({ foto: pr.foto, nombre: pr.nombre, cx: pr.lado === 'der' ? 0.84 : 0.16, cy: 0.33, r: 0.115, t0: ta, t1: t1p }));
    });
  }
  // 3d) LOGOS (edl/logos.js): lo que se nombra seguido sale con su logo animado, centrado en el tercio inferior de la pantalla
  for (const lg of cfg.logos || []) {
    const k = lg.beat; if (!V[k]) continue; let ta; try { ta = Math.max(0, tPal(k, lg.ancla) - 0.15); } catch { ta = V[k].t0; }
    const t1l = Math.min(fin(k), ta + 3.2); if (t1l - ta < 1) continue; const altoPx = 0.2 * 1920, a = altoPx / 1920;
    elementos.push(logoAnimado({ archivo: lg.archivo, cx: 0.5, cy: Math.max(0.675 + a / 2, 0.982 - a / 2), alto: 0.2, ancho: 0.6, t0: ta, t1: t1l })); card([ta, t1l]); try { marca(k, lg.ancla); } catch { /* sin subrayado */ }
    avisos.push('frase ' + (k + 1) + ': logo de «' + lg.nombre + '»');
  }
  // 3c) VS y apoyo (ver edl/graficosSociales.js): esquinas de arriba del recuadro; la escena ya trae `social` solo si la frase lo pide
  for (let k = 0; k < beats.length; k++) {
    const e = porBeat.get(k); if (!e || !e.social) continue; const so = e.social, ta = Math.max(0, tPal(k, so.ancla) - 0.2), tf = Math.min(fin(k) + 0.4, ta + 3.2);
    const abajo = Boolean(M) && !e.muneco, pos = abajo ? { tarjeta: true, cy: 0.80, r: 0.075 } : {}; // con el video de fondo, VS y apoyo van en una tarjeta blanca abajo (como el mapa); con muñeco, en las esquinas de arriba
    elementos.push(so.tipo === 'vs' ? vs({ a: so.a, b: so.b, ...pos, t0: ta, t1: tf }) : E.apoyo({ fotos: so.fotos, icono: so.icono, ...pos, t0: ta, t1: tf })); if (abajo) card([ta, tf]); marca(k, so.ancla);
  }
  // 4) sin huecos: todo tramo de más de 0.5 s sin pieza principal se llena con clips reales de la protagonista (cada uno ≤ 3 s en total).
  // cfg.relleno = { ids: [ids de clips candidatos], info: id → { ruta, ancho, alto, rostro, duracion } }
  if (M) {
    // 4b) MONTAJE de fondo, SOLO donde el dato es chico (cifra, lista) o donde el director pidió un clip: con el muñeco, el mapa o el escenario el
    // centro es la pieza, sin video. Dentro de cada tramo: tomas de ~2 s cortadas en una palabra, cada una de un clip distinto (nunca se repite).
    // Cada toma ≤ USO_MAX_S − TRANS − 0.1 porque la transición la deja correr TRANS s más: así ningún clip pasa de 3 s en pantalla.
    let ciclo = 0; const MAXC = USO_MAX_S - E.TRANS - 0.1, usados = new Set(pedidos.map(p => p.id)), pool = M.ids.filter(id => !usados.has(id)), tramos4 = [];
    // De qué carpeta salen las tomas de cada frase (cfg.montaje.porBeat; sin dato, la de la protagonista) y cuánto tiempo REAL le toca a cada tramo de una misma carpeta.
    const beatEn = t => { let kk = 0; for (let j = 0; j < beats.length; j++) if (V[j].t0 <= t + 0.05) kk = j; return kk; };
    const claveBeat = kk => (M.porBeat && M.porBeat.get(kk) ? M.porBeat.get(kk).clave : 'protagonista');
    const finSeg = (kb, clv, tb) => { let ee = fin(kb); for (let j = kb + 1; j < beats.length && V[j].t0 < tb - 0.01 && claveBeat(j) === clv; j++) ee = fin(j); if (kb === beats.length - 1 && tb > ee) ee = tb; return Math.min(ee, tb); };
    const colas = new Map(), colaDe = clv => {
      if (colas.has(clv)) return colas.get(clv);
      const propios = clv === 'protagonista' ? M.ids : (([...(M.porBeat ? M.porBeat.values() : [])].find(x => x.clave === clv)) || { ids: [] }).ids;
      const c = { ids: propios.length ? propios : M.ids, pool: clv === 'protagonista' || !propios.length ? pool : propios.filter(id => !usados.has(id)), ciclo: 0 }; colas.set(clv, c); return c;
    };
    const alPalabra = (t, lo, hi) => { let mejor = null; for (const p of palabras) if (p.t0 >= lo && p.t0 <= hi && (mejor === null || Math.abs(p.t0 - t) < Math.abs(mejor - t))) mejor = p.t0; return mejor === null ? Math.min(hi, Math.max(lo, t)) : mejor; };
    for (let k = 0; k < beats.length; k++) {
      const e = porBeat.get(k);
      const ivs = []; // [inicio, fin, esDato]
      // Sin muñeco no hay pieza central: TODA frase que no sea un clip pedido lleva montaje de fondo (antes, las de escenario/muñeco/sin escena quedaban solo con subtítulos). Con muñeco, el centro es el muñeco y no hay video.
      if (!e) ivs.push([V[k].t0, fin(k), true]);
      else if (e.principal !== 'clip' && !e.muneco) ivs.push([V[k].t0, fin(k), true]);
      else if (e.principal === 'clip' && finClip.has(k)) { ivs.push([V[k].t0, finClip.get(k), false]); if (!e.muneco && fin(k) - finClip.get(k) > 0.5) ivs.push([finClip.get(k), fin(k), true]); } // sin muñeco, lo que queda de la frase tras el clip (≤ 3 s) se llena con otras tomas
      for (const [ia, ib, dato] of ivs) {
        const u = tramos4[tramos4.length - 1];
        if (u && u.dato && dato && ia <= u.b + 0.2) u.b = Math.max(u.b, ib); else tramos4.push({ a: ia, b: ib, dato }); // solo se juntan datos seguidos; el tramo de un clip pedido termina cuando entra el muñeco
      }
    }
    // COLA tras la voz (mínimo de 60 s): solo tomas de video, sin repetir el dato de la última frase
    if (cfg.cola && cfg.cola.t1 - cfg.cola.t0 > 0.5) { const u = tramos4[tramos4.length - 1]; if (u && u.dato && cfg.cola.t0 <= u.b + 0.2) u.b = Math.max(u.b, cfg.cola.t1); else tramos4.push({ a: cfg.cola.t0, b: cfg.cola.t1, dato: true }); }
    const pendientes = [...pedidos].sort((p, q) => V[p.k].t0 - V[q.k].t0); let ri = 0, nProt = 0; const protegidas = [];
    // TRAMOS (pedido de ella, 2026-12-27): con poco material, una toma puede volver, pero SIEMPRE otro pedazo suyo (sin tocar ni un segundo ya
    // usado) y en otro orden, nunca a menos de 4 cortes de su última salida. M.previos: los tramos que usó el video principal (el gemelo los evita).
    const tramosDe = new Map(Object.entries(M.previos || {}).map(([k, v]) => [k, v.map(x => [...x])])), recientes = [], agotadas = new Set();
    for (const r of pedidos) if (Number.isFinite(r.ss)) { if (!tramosDe.has(r.id)) tramosDe.set(r.id, []); tramosDe.get(r.id).push([r.ss, r.ss + USO_MAX_S + E.TRANS]); } // los pedazos que el director pidió quedan reservados desde el inicio
    const pedazo = (id, info, dur, base) => {
      const L = dur + E.TRANS, maxS = Math.max(0, (info.duracion || USO_MAX_S) - L), us = tramosDe.get(id) || [];
      if (!us.length) return base;
      let mejor = null; for (let s0 = 0; s0 <= maxS + 1e-6; s0 += 0.25) if (us.every(([a, b]) => s0 + L <= a - 0.2 || s0 >= b + 0.2) && (mejor === null || Math.abs(s0 - base) < Math.abs(mejor - base))) mejor = s0;
      return mejor;
    };
    // la siguiente de la fila que no haya salido en los últimos 4 cortes (con pocas tomas, en los últimos n−1)
    const tomar = cq => { const v = Math.min(4, Math.max(0, new Set(cq.ids.filter(x => !agotadas.has(x))).size - 1)), ult = recientes.slice(recientes.length - v); const j = cq.pool.findIndex(x => !ult.includes(x)); return cq.pool.splice(j >= 0 ? j : 0, 1)[0]; };
    const reordenar = (ids, n) => { const o = n % 2 ? [...ids].reverse() : [...ids.slice(Math.ceil(ids.length / 2)), ...ids.slice(0, Math.ceil(ids.length / 2))]; return o.filter(x => !agotadas.has(x)); };
    for (const tr of tramos4) {
      const cortes = []; let cur = tr.a;
      while (tr.b - cur > 0.5) {
        const r = pendientes[ri]; let id, dur, pedido = null;
        if (r && V[r.k].t0 >= tr.a - 0.01 && V[r.k].t0 < tr.b && V[r.k].t0 - cur < 1.0) { pedido = r; ri++; id = r.id; dur = Math.min(MAXC, Math.max(1.2, Math.min(tr.b, fin(r.k)) - cur)); }
        else {
          // tomas PAREJAS: el tiempo que le toca a esta carpeta en el tramo se divide en n tomas iguales (n = lo mínimo para que ninguna pase de MAXC); se corta en la palabra más cercana
          const kb = beatEn(cur), clv = claveBeat(kb), segB = finSeg(kb, clv, tr.b), tope = Math.min(r && V[r.k].t0 < tr.b ? V[r.k].t0 : tr.b, Math.max(segB, Math.min(tr.b, cur + 0.6)));
          const resto = Math.max(0.6, segB - cur), obj = resto / Math.max(1, Math.ceil(resto / MAXC - 1e-9));
          dur = alPalabra(cur + obj, Math.max(cur + 1.0, cur + obj - 0.35), Math.min(cur + MAXC, tope, cur + obj + 0.35)) - cur;
          if (!(dur >= 1.0)) dur = Math.min(MAXC, Math.max(obj, 1.0), tope - cur);
          const cq = colaDe(clv); id = tomar(cq);
          if (!id && M.pocas && M.pocas(clv)) { const o = [...new Set(['protagonista', ...(M.porBeat ? [...M.porBeat.values()].map(x => x.clave) : [])])].filter(x => x !== clv).map(colaDe).find(x => x.pool.length); if (o) id = o.pool.shift(); } // carpeta con pocas tomas sin letras: se completa con quien más sale en el video, no se repite
          if (!id) { if (!cq.ids.length && clv !== 'protagonista') cq.ids = colaDe('protagonista').ids; if (!cq.ids.length && protegidas.length) { const c = protegidas[nProt++ % protegidas.length]; cortes.push({ ...c, t0: cur, t1: cur + dur, marcas: [], enc: null }); if (nProt === 1) avisos.push('PROTECCIÓN: no quedan tomas que se puedan proteger; se repiten las ya listas'); cur += dur; continue; } if (!cq.ids.length) { avisos.push('el montaje no tiene clips'); break; } cq.ciclo++; cq.pool.push(...(reordenar(cq.ids, cq.ciclo).length ? reordenar(cq.ids, cq.ciclo) : cq.ids)); id = tomar(cq); if (cq.ciclo === 1) avisos.push('el montaje reutiliza tomas (otro tramo del mismo clip) a los ' + cur.toFixed(1) + ' s'); }
          ciclo = cq.ciclo;
        }
        const info = (cfg.clips || {})[id] || M.info(id); if (!info) { avisos.push('clip ' + id + ' no disponible; se omite'); continue; }
        // Protección del pecho (edl/proteccion.js): la toma se cambia por su versión encuadrada o cubierta; si no se puede proteger, se usa otra
        const ss0 = Math.max(0, Math.min((info.rostro && info.rostro.t) || 0, Math.max(0, (info.duracion || USO_MAX_S) - dur - E.TRANS)));
        let ss = pedido ? pedido.ss : pedazo(id, info, dur, ss0); const marcas = []; // al reutilizar un clip se toma OTRO pedazo suyo, sin solaparse
        if (ss === null) { agotadas.add(id); if (colaDe(claveBeat(beatEn(cur))).ids.some(x => !agotadas.has(x))) continue; ss = ss0; } // ya no le queda pedazo libre: sale de la fila (si no queda ninguna, se acepta repetir)
        const ssF = cfg.ajustarSs ? Math.min(cfg.ajustarSs(info.ruta, ss), Math.max(ss, (info.duracion || USO_MAX_S) - dur - E.TRANS)) : ss;
        const pr = cfg.proteger ? cfg.proteger(info, ssF, tarjetas.some(([a, b]) => a < cur + dur + E.TRANS && b > cur)) : undefined;
        if (pr === null || (pr && pr.estado === 'otra')) { if (pr === null) for (const c of colas.values()) { c.ids = c.ids.filter(x => x !== id); for (let j; (j = c.pool.indexOf(id)) >= 0;) c.pool.splice(j, 1); } else colaDe(claveBeat(beatEn(cur))).pool.push(id); continue; }
        const cerca = pr && pr.estado === 'cerca';
        if (!cerca && pedido && pedido.marca && (pedido.marca.segura || marcaConSentido(info, pedido.marca.ancla, cfg.alias))) {
          const ob = pedido.marca.objeto && info.ancho ? rostroEnVentana({ cx: pedido.marca.objeto.cx, cy: pedido.marca.objeto.cy, r: Math.max(pedido.marca.objeto.w, pedido.marca.objeto.h * info.alto / info.ancho) / 2 }, info.ancho, info.alto) : null;
          if (ob) { // un OBJETO (edl/objetoEnClip.js): trazo fijo, ajustado a su tamaño; si no cabe en el video, sin marca
            const tm = Math.min(cur + dur - 0.6, Math.max(cur + 0.3, tPal(pedido.k, pedido.marca.ancla))), rx = Math.max(0.07, ob.r * 1.25), mk = [nMarca % 2 ? 'cuadro' : 'circulo', 'circulo'].map(f => ({ tipo: f, cx: ob.cx, cy: ob.cy, rx, ry: rx * (9 / 16) * Math.max(0.8, Math.min(1.8, pedido.marca.objeto.h * info.alto / (pedido.marca.objeto.w * info.ancho))), lado: ob.cx < 0.5 ? 'der' : 'izq', t: tm, semilla: 23 + pedido.k })).find(cabeMarca);
            if (mk) { nMarca++; marcas.push(mk); marca(pedido.k, pedido.marca.ancla); avisos.push(`resalte del objeto «${pedido.marca.ancla}» (${tm.toFixed(1)} s)`); }
          } else { const cara = info.rostro && info.ancho ? rostroEnVentana(info.rostro, info.ancho, info.alto) : null;
          if (cara) { const tm = Math.min(cur + dur - 0.6, Math.max(cur + 0.3, tPal(pedido.k, pedido.marca.ancla))); marcas.push(marcaDeRostro(info, cara, ss, dur, tm, pedido.k, FORMAS_MARCA[nMarca++ % FORMAS_MARCA.length], cfg.serieDe)); marca(pedido.k, pedido.marca.ancla); }
          else avisos.push('frase ' + (pedido.k + 1) + ': sin coordenadas del rostro; la toma va sin círculo'); }
        } else if (!cerca && !pedido && cfg.alias && cfg.alias.length && claveBeat(beatEn(cur)) === 'protagonista' && info.rostro && info.rostro.r >= 0.17 && info.ancho && marcasAuto < MARCAS_AUTO_MAX && cur - ultMarca >= 8) {
          // RESALTE AUTOMÁTICO (pedido 2026-11-25): la toma es suya, su cara se ve grande y la voz la NOMBRA mientras sale: se marca su cara
          // en esa palabra (círculo, cuadro o flecha, que siguen la cara). Pocas por video y separadas, para que no sea plantilla.
          const kb = beatEn(cur); let ia = -1;
          for (let i = V[kb].desde; i < V[kb].hasta; i++) { const p = palabras[i]; if (p.t0 >= cur + 0.3 && p.t0 <= cur + dur - 0.6 && cfg.alias.some(a => esNombre(tokens(p.palabra)[0], a))) { ia = i; break; } }
          const cara = ia >= 0 ? rostroEnVentana(info.rostro, info.ancho, info.alto) : null;
          const mk = cara ? [FORMAS_MARCA[nMarca % FORMAS_MARCA.length], 'circulo'].map(f => marcaDeRostro(info, cara, ssF, dur, palabras[ia].t0, kb, f, cfg.serieDe)).find(cabeMarca) : null; // una cara grande pegada al borde: el trazo se salía del video (#74); si no cabe, sin marca
          if (mk) { nMarca++; marcas.push(mk); claves.add(ia); marcasAuto++; ultMarca = cur; avisos.push(`resalte de su cara en «${palabras[ia].palabra}» (${palabras[ia].t0.toFixed(1)} s)`); }
        }
        // Reencuadre: si una tarjeta tapa la parte baja del video mientras sale este tramo y la cara queda debajo, la toma se sube dentro de su tarjeta (sin círculo de por medio: las marcas van en coordenadas fijas)
        let enc = null; if (!marcas.length && (cerca ? pr.donde : info.caras) && tarjetas.some(([a, b]) => a < cur + dur + E.TRANS && b > cur)) { enc = cerca ? encuadreParaTarjeta([{ t: 0, caras: [{ cx: pr.donde[0], cy: pr.donde[1], w: pr.donde[2] * 2, h: pr.donde[2] * 2 * 9 / 16, p: 1 }] }], 720, 1280, 0, 1) : encuadreParaTarjeta(info.caras, info.ancho, info.alto, ssF, dur + E.TRANS); if (enc) avisos.push('reencuadre de la toma a los ' + cur.toFixed(1) + ' s (una tarjeta tapaba la cara)'); }
        const listo = pr && pr.estado !== 'normal'; if (pr) protegidas.push({ clip: listo ? pr.ruta : info.ruta, ss: listo ? 0 : ssF }); cortes.push({ clip: listo ? pr.ruta : info.ruta, ss: listo ? 0 : ssF, ssFuente: +ssF.toFixed(2), t0: cur, t1: cur + dur, marcas, enc }); rutasUsadas.add(info.ruta); cur += dur;
        if (!pedido) { if (!tramosDe.has(id)) tramosDe.set(id, []); tramosDe.get(id).push([ssF, ssF + dur + E.TRANS]); } recientes.push(id);
      }
      if (cortes.length) { // un resto mínimo se absorbe en la última toma; el montaje de este tramo termina donde termina el dato
        const ult = cortes[cortes.length - 1]; if (tr.b - ult.t1 > 0 && tr.b - ult.t1 < 0.5) ult.t1 = Math.min(tr.b, ult.t0 + MAXC);
        const merge = []; for (const [a, b] of [...tarjetas].sort((p, q) => p[0] - q[0])) { const u = merge[merge.length - 1]; if (u && a <= u.t1 + 0.2) u.t1 = Math.max(u.t1, b); else merge.push({ t0: a, t1: b }); }
        const zs = []; for (const z of [...zoomsT].sort((p, q) => p - q)) if (z > tr.a + 0.4 && z < ult.t1 - 0.5 && (!zs.length || z - zs[zs.length - 1] >= 2.2)) zs.push(z); // un golpe de zoom por palabra clave, separados ≥ 2,2 s
        elementos.unshift(E.montaje({ cortes, t0: tr.a, t1: ult.t1, atenuar: merge, zooms: zs })); if (zs.length) avisos.push('zoom digital en ' + zs.map(z => z.toFixed(1) + ' s').join(', ')); // primero: queda DEBAJO de todo lo demás
      }
    }
  } else if (cfg.relleno && cfg.relleno.ids && cfg.relleno.ids.length) {
    const fa = fin(beats.length - 1), ord = cubre.filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]), huecos = []; let cur = V[0].t0;
    for (const [a, b] of ord) { if (a - cur > 0.5) huecos.push([cur, a]); cur = Math.max(cur, b); }
    if (fa - cur > 0.5) huecos.push([cur, fa]);
    const pool = [...cfg.relleno.ids];
    for (const [ha, hb] of huecos) {
      let a = ha;
      while (hb - a > 0.5) {
        const id = pool.find(i => USO_MAX_S - (uso.get(i) || 0) >= 0.5);
        if (!id) { avisos.push('hueco de ' + ha.toFixed(1) + ' a ' + hb.toFixed(1) + ' s sin clips de relleno disponibles'); break; }
        const info = cfg.relleno.info(id), dur = Math.min(USO_MAX_S - (uso.get(id) || 0), hb - a, USO_MAX_S);
        const ss = Math.max(0, Math.min((info.rostro && info.rostro.t) || 0, Math.max(0, (info.duracion || USO_MAX_S) - dur)));
        const pr = cfg.proteger ? cfg.proteger(info, ss) : undefined, listo = pr && pr.estado !== 'normal'; if (pr === null || (pr && pr.estado === 'otra')) { uso.set(id, USO_MAX_S); continue; }
        uso.set(id, (uso.get(id) || 0) + dur);
        elementos.push(E.ventanaClip({ clip: listo ? pr.ruta : info.ruta, ss: listo ? 0 : ss, cy: 0.64, t0: a, t1: a + dur, marcas: [] })); marco(0.64, a, a + dur);
        a += dur;
      }
    }
  }
  // 5) Lottie: la voz dispara confeti, destello o corazones (assets/lottie/catalogo.json), encima de todo. LOTTIE=0 lo apaga.
  // piezas laterales: se ubican contra la tarjeta que de verdad está en pantalla al entrar (montaje o ventana de clip) y se empujan entre ellas
  LAT.apilar(laterales, { u: 1080, tarjetas: elementos.filter(x => x.tarjetaCy).map(x => ({ t0: x.t0, t1: x.t1, cy: x.tarjetaCy })) }); if (process.env.LAT_DEBUG) console.log('LATERALES', JSON.stringify(laterales.map(l => ({ lado: l.lado, t0: +l.el.t0.toFixed(2), t1: +l.el.t1.toFixed(2), alto: Math.round(l.alto), empujes: l.empujes })))); // si llega otra pieza al mismo lado, la anterior baja con un golpe (no se montan)
  if (cfg.lottie === true && process.env.LOTTIE !== '0') {
    const { lottie, lottiesDeVoz } = require('./lottie');
    for (const x of lottiesDeVoz(palabras)) { elementos.push(lottie(x)); avisos.push(`lottie ${x.archivo} en «${x.palabra}» (${x.t0.toFixed(1)} s)`); }
  }
  // TUS LINKS (pausa del guion): cada uno entra en su segundo exacto, con el tramo, la duración y la posición que elegiste.
  // En la tarjeta: justo encima del video de fondo (debajo de las demás piezas); pantalla completa o recuadro: encima de todo.
  // cfg.insertos = [{ ruta, ss, t0, t1, pos }]
  for (const x of cfg.insertos || []) {
    if (!(x.t1 - x.t0 >= 0.3)) continue;
    const comun = { clip: x.ruta, ss: x.ss, t0: x.t0, t1: x.t1, marcas: [], salida: true };
    const el = x.pos === 'completa' ? E.ventanaClip({ ...comun, completa: true })
      : x.pos === 'arriba-izq' || x.pos === 'arriba-der' ? E.ventanaClip({ ...comun, cx: x.pos === 'arriba-izq' ? 0.26 : 0.74, cy: 0.34, ancho: 0.30 })
      : E.ventanaClip({ ...comun, tarjeta: true });
    if (x.pos === 'tarjeta' || !x.pos) { let i = -1; elementos.forEach((e, k) => { if (e.tarjetaCy !== undefined && e.t0 < x.t1 && e.t1 > x.t0) i = k; }); delete el.tarjetaCy; elementos.splice(i + 1, 0, el); }
    else { delete el.tarjetaCy; elementos.push(el); }
    avisos.push(`tu link (${x.pos || 'tarjeta'}) en ${x.t0.toFixed(1)}–${x.t1.toFixed(1)} s`);
  }
  return { elementos, claves, avisos, rutasUsadas };
}

module.exports = { ensamblar, SLOTS };
