// VIDEO NARRATIVO AUTOMÁTICO de punta a punta: guion (beats + hechos) + voz → tiempos por palabra (Whisper) → clips reales
// de la biblioteca que calzan con cada frase → director (modelo con respaldo por reglas) → ensamblador → render.
// Nadie coloca nada a mano. Uso: node scripts/video-narrativo.js [--sin-llm] [--sin-clips] [--carpeta Leidy_Alvarez] [--hasta 74] [--salida ruta.mp4]
// Requiere data-motor/guion-reina.json, la voz en data-motor/audios y data-motor/narrativo-voz/palabras-whisper.json.
// Para usar clips reales primero: node scripts/biblioteca-etiquetar.js <Carpeta>   (descarga y etiqueta una sola vez).
require('dotenv').config();
const fs = require('fs'), path = require('path');
const estilo = require('../estilos/capitol');
const { alinearPalabras, ventanasDeFrases } = require('../edl/tiemposPalabras');
const { dirigir, directorPorReglas, validarDireccion, EMOCIONES, GESTOS } = require('../edl/director');
const { elegirClips, dimensiones, candidatosRelleno, RAIZ } = require('../edl/biblioteca');
const { crearSubtitulos } = require('../lienzo/subtitulos');
const { ensamblar } = require('../lienzo/ensamblador');
const { renderizar } = require('../lienzo/render');
const { envolventeDeVoz } = require('../lienzo/voz');
const { visemasDesdePalabras } = require('../lienzo/titere-rig');
const { ventanasDeCitas, vozSoloEnCitas } = require('../lienzo/citas');
const { planificar, storyboardMarkdown } = require('../edl/storyboard');

const DM = path.join(__dirname, '..', 'data-motor'), KIT = path.join(__dirname, '..', 'assets', 'kit');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const g = JSON.parse(fs.readFileSync(arg('--guion', path.join(DM, 'guion-reina.json')), 'utf8'));
const w = JSON.parse(fs.readFileSync(arg('--palabras', path.join(DM, 'narrativo-voz', 'palabras-whisper.json')), 'utf8'));
const AUDIO = arg('--audio', path.join(DM, 'audios', '2026-11-23 Narrativo con voz.mp3'));
// MÍNIMO 60 s (los programas que pagan por vistas exigen más de un minuto): si la voz es más corta se completa con SILENCIO hasta 62,4 s y ahí sigue la música de fondo y las tomas (la voz queda intacta, sin reescalar tiempos).
const OBJETIVO_MIN = Number(arg('--minimo', 62.4)), durVideo = Math.max(w.duracion, OBJETIVO_MIN), hasta = Number(arg('--hasta', Math.max(Math.min(durVideo, 74), w.duracion + 0.8))); // el tope de 74 s NUNCA corta la voz: la narración termina completa y queda 0,8 s de aire al final
if (w.duracion + 0.8 > 74.05) console.log(`AVISO: la narración dura ${w.duracion.toFixed(1)} s (más de 74 s); el video la respeta completa. Conviene un guion más corto.`);
let AUDIO_VIDEO = AUDIO;
if (w.duracion < OBJETIVO_MIN) { const tmp = path.join(require('os').tmpdir(), `voz_${process.pid}.mp3`); require('child_process').execFileSync(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-loglevel', 'error', '-i', AUDIO, '-af', `apad=whole_dur=${OBJETIVO_MIN}`, '-c:a', 'libmp3lame', '-q:a', '2', tmp]); AUDIO_VIDEO = tmp; console.log(`MÍNIMO ${OBJETIVO_MIN} s: la voz dura ${w.duracion.toFixed(1)} s; se completa con ${(OBJETIVO_MIN - w.duracion).toFixed(1)} s de música/tomas`); }
const carpeta = arg('--carpeta', 'Leidy_Alvarez');
const HT = require('../edl/historialTomas'), rutaAClip = new Map(); // rotación de tomas entre videos: archivo → { carpeta, id }

// Si el clip empieza en negro (fundido de entrada), se corre el inicio de la toma hasta el primer cuadro con imagen.
function sinNegro(ruta, ss) {
  const FFM = process.env.FFMPEG_BIN || require('ffmpeg-static');
  for (let i = 0; i < 8; i++) { try { const b = require('child_process').execFileSync(FFM, ['-v', 'error', '-ss', String(ss), '-i', ruta, '-frames:v', '1', '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 20 }); if (!b.length || b.reduce((s, x) => s + x, 0) / b.length > 18) return ss; } catch { return ss; } ss += 0.4; }
  return ss;
}

(async () => {
  const palabras = alinearPalabras(g.script, w.palabras, { duracion: w.duracion });
  const V = ventanasDeFrases(g.beats, palabras);

  // clips reales: qué clip de la biblioteca calza con cada frase (o ninguno)
  // Lo que más comenta la gente (YouTube, guardado en lectura.json): si nombran un momento («cuando lloró en el reality») y hay un clip de eso, va en la frase que lo cuenta.
  const pistaComentarios = () => { try { const l = JSON.parse(fs.readFileSync(path.join(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))), 'lectura.json'), 'utf8')), c = [...(l.comentarios || []), ...(Array.isArray(l.comentariosTema) ? l.comentariosTema : [])].filter(x => x && x.texto).sort((a, b) => (b.likes || 0) - (a.likes || 0)).slice(0, 6);
    return c.length ? 'LO QUE MÁS COMENTA LA GENTE (comentarios con más likes; no son hechos):\n' + c.map((x, i) => `${i + 1}) «${String(x.texto).slice(0, 160)}» (${x.likes || 0} likes)`).join('\n') + '\nSi un clip del catálogo muestra un momento, persona o lugar que estos comentarios nombran, úsalo en la frase del guion que habla de eso: es lo que la gente quiere ver. Nunca fuerces un clip que no corresponda a la frase.' : ''; } catch { return ''; } };
  let elecciones = new Map(), etiquetas = null, rutaDe = {}; const cfgClips = {};
  // Índice del artista al día: la primera vez que se usa un artista (o si aparecen videos nuevos en su carpeta de Drive) se etiquetan SOLO los clips sin etiqueta,
  // una vez, y queda guardado y respaldado. Lo ya etiquetado no gasta IA. --sin-indice-auto lo salta.
  if (!process.argv.includes('--sin-indice-auto') && !process.argv.includes('--sin-clips')) require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'biblioteca-indexar-nuevos.js'), carpeta], { stdio: 'inherit' });
  const canalPortada = arg('--canal', ''); let fotosPersonas = []; // fotos de las otras personas (círculos de la portada)
  let carpetasDePersonas = []; // [{carpeta, alias}] de las otras personas: su círculo sale de su propia carpeta (edl/rostroDeCarpeta.js)
  const rEtiq = path.join(RAIZ, `${carpeta}.etiquetas.json`), rClips = path.join(RAIZ, `${carpeta}.clips.json`);
  const protagonista = arg('--protagonista', carpeta.replace(/_/g, ' '));
  // Palabras que nombran a la protagonista de ESTE video (para marcar su cara cuando se la nombra): su NOMBRE DE PILA y sus alias
  // aprendidos de una palabra («Cookies» → La_Cukiss). Nunca el apellido suelto: «Cintia Cossio» es la hermana de Yeferson Cossio (#74).
  // Antes iban los alias de la plantilla del muñeco (Leidy), que no servían para ningún otro video.
  function aliasProtagonista(nombre, carp, otros = []) {
    const n = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9ñ]+/).filter(w => w.length >= 4 && !['oficial', 'real'].includes(w));
    let extra = []; try { const reg = require('../edl/aliasPersonas').cargar(); extra = Object.entries(reg.alias || reg).filter(([k, v]) => (v && (v.carpeta || v)) === carp && n(k).length === 1).map(([k]) => k); } catch { /* sin alias aprendidos */ }
    const deOtros = new Set(otros.flatMap(n)), apellidos = new Set([...n(nombre).slice(1), ...n(String(carp).replace(/_/g, ' ')).slice(1)]);
    return [...new Set([n(nombre)[0], n(String(carp).replace(/_/g, ' '))[0], ...extra.flatMap(n)])].filter(w => w && !apellidos.has(w) && !deOtros.has(w));
  }
  // Los videos viven en Drive: solo se bajan los que este video va a usar (y se borran solos a las 48 h, salvo las carpetas recurrentes).
  const hidratar = async ids => {
    const faltan = [...new Set(ids)].filter(id => rutaDe[id] && !fs.existsSync(rutaDe[id])); if (!faltan.length) return;
    try { const h = await require('../edl/clipsDrive').asegurar(carpeta, faltan, { log: m => console.log('  ' + m) }); console.log(`DRIVE: ${h.bajados} clip(s) bajados para editar${h.fallos.length ? ', fallaron ' + h.fallos.length + ' (' + h.fallos[0].error + ')' : ''}`); }
    catch (e) { console.log('no pude bajar clips de Drive:', String(e.message).slice(0, 120)); }
  };
  let rostrosSerie = {}; // detección local por cuadro (para reencuadrar cuando una tarjeta tapa la cara)
  const infoClip = id => { const t = etiquetas[id]; return { ruta: rutaDe[id], ...dimensiones(rutaDe[id]), rostro: t.rostro, duracion: t.duracion, caras: rostrosSerie[id] ? rostrosSerie[id].cuadros : null }; };
  if (!process.argv.includes('--sin-clips') && fs.existsSync(rEtiq) && fs.existsSync(rClips)) {
    etiquetas = JSON.parse(fs.readFileSync(rEtiq, 'utf8'));
    const nac = arg('--nacimiento', null); // YYYY-MM-DD: solo clips de cuando ya era mayor de edad (no se muestra a la persona siendo menor)
    if (nac) { const mayor = String(Number(nac.slice(0, 4)) + 18) + nac.slice(4), antes = Object.keys(etiquetas).length; etiquetas = Object.fromEntries(Object.entries(etiquetas).filter(([, t]) => t.fecha >= mayor)); console.log('MAYOR DE EDAD desde ' + mayor + ': ' + Object.keys(etiquetas).length + ' de ' + antes + ' clips'); } rutaDe = Object.fromEntries(JSON.parse(fs.readFileSync(rClips, 'utf8')).map(c => [c.id, c.ruta]));
    // Puerta de calidad: los clips que no se ven bien a pantalla completa (resolución, barras, oscuros...) no se eligen. --sin-calidad la salta.
    const rCal = path.join(RAIZ, `${carpeta}.calidad.json`);
    if (!process.argv.includes('--sin-calidad') && fs.existsSync(rCal)) { const fa = require('../edl/calidadClip').filtrarAptos(etiquetas, JSON.parse(fs.readFileSync(rCal, 'utf8'))); etiquetas = fa.etiquetas; console.log(`CALIDAD: ${fa.descartados.length} clip(s) descartados por calidad${fa.aviso ? ' — ' + fa.aviso : ''}`); }
    // Rostros medidos en local: corrigen la posición/tamaño/momento que había adivinado el modelo (de ahí salían los círculos "aleatorios"). --sin-rostros-locales los salta.
    const rRos = path.join(RAIZ, `${carpeta}.rostros.json`);
    if (!process.argv.includes('--sin-rostros-locales') && fs.existsSync(rRos)) { rostrosSerie = JSON.parse(fs.readFileSync(rRos, 'utf8')); const ap = require('../edl/rostrosLocales').aplicar(etiquetas, rostrosSerie); etiquetas = ap.etiquetas; console.log(`ROSTROS LOCALES: ${ap.corregidos} clips corregidos, ${ap.sinCara} sin cara detectada`); }
    { const L = require('../edl/letrasEnToma'), q = L.ordenar(carpeta, Object.keys(etiquetas)), n = Object.keys(etiquetas).length - q.length; if (n) { etiquetas = Object.fromEntries(q.map(id => [id, etiquetas[id]])); console.log(`LETRAS: ${n} clip(s) de ${carpeta} fuera por tener letras encima sin arreglo`); } }
    const r = require('../envivo/episodio').es(carpeta) ? { elecciones: new Map(), avisos: [] } : await elegirClips(g.beats, etiquetas, { protagonista, pista: pistaComentarios() }); // las tomas del episodio son todas de la misma persona hablando: no hay nada que preguntar
     elecciones = r.elecciones; await hidratar([...elecciones.values()].map(c => c.id));
    console.log(`CLIPS REALES de ${carpeta}: ${Object.keys(etiquetas).length} etiquetados, ${elecciones.size} frases con clip ${r.avisos.join(' || ')}`);
    for (const [i, c] of elecciones) { const t = etiquetas[c.id]; cfgClips[c.id] = infoClip(c.id); console.log(`  [${c.nivel || 'exacta'}] frase ${i + 1} ← ${t.fecha} "${t.descripcion.slice(0, 80)}" | ${c.motivo}`); }
  } else console.log('sin clips reales (falta etiquetar la carpeta o --sin-clips)');

  const porBeatMontaje = new Map(); // frase → { clave: carpeta, ids } : de qué carpeta salen las tomas de fondo de esa frase (si no está, la de la protagonista)
  // VIDEOS DE OTRAS PERSONAS: si el guion nombra a alguien con carpeta propia (aquí o en Drive), en las frases que la nombran van tomas SUYAS (--sin-clips-otros lo salta)
  if (!process.argv.includes('--sin-clips-otros') && !process.argv.includes('--sin-clips') && (g.script || g.beats)) {
    try {
      const CO = require('../edl/clipsDeOtros'), leerJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
      let mapaDrive = {}; try { mapaDrive = process.env.RESPALDO_DRIVE === '0' ? {} : await require('../drive').obtenerCarpetasFamosos(); } catch { /* sin Drive: solo carpetas locales */ }
      const EP = require('../envivo/episodio'), aprobEp = new Set(((leerJ(arg('--carpetas-aprobadas', ''), {}) || {}).otras || []).map(o => o.carpeta));
      const locales = fs.readdirSync(RAIZ).filter(f => f.endsWith('.etiquetas.json')).map(f => f.replace(/\.etiquetas\.json$/, '')).filter(c => !EP.es(c) || aprobEp.has(c)); // «Del episodio» solo si se aprobó: su nombre no es una persona
      const cargar = c => { let et = Object.fromEntries(Object.entries(leerJ(path.join(RAIZ, `${c}.etiquetas.json`), {})).filter(([, t]) => !t.escena)); const cal = leerJ(path.join(RAIZ, `${c}.calidad.json`), null); if (cal && Object.keys(et).length) et = require('../edl/calidadClip').filtrarAptos(et, cal).etiquetas; et = Object.fromEntries(require('../edl/letrasEnToma').ordenar(c, Object.keys(et)).map(id => [id, et[id]])); const duraciones = {}; for (const x of leerJ(path.join(RAIZ, `${c}.clips.json`), [])) if (x && x.duracion) duraciones[x.id] = x.duracion; return { etiquetas: et, duraciones, calidad: cal || {} }; };
      const indexar = async c => { require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'biblioteca-indexar-nuevos.js'), c], { stdio: 'inherit' }); };
      // además de las personas que listó la lectura, las que el guion nombra y tienen carpeta (p. ej. Kike Jav → Kike_Jav_Cuy)
      // Carpetas APROBADAS a mano (pestaña Crear video): solo esas, nada de adivinar ni de buscar en internet. Cada una conserva los nombres con que el guion nombra a la persona.
      const distrib = arg('--distribucion', null) ? leerJ(arg('--distribucion'), null) : null; // reparto de frases por carpeta aprobado a mano
      const aprob = arg('--carpetas-aprobadas', null) ? leerJ(arg('--carpetas-aprobadas'), null) : null, regAprob = aprob ? require('../edl/aliasPersonas').cargar() : null;
      const personasAprob = aprob ? (aprob.otras || []).filter(o => o.carpeta && o.carpeta !== carpeta).map(o => { const base = o.carpeta.replace(/_/g, ' '); return { nombre: (o.nombres && o.nombres[0]) || base, carpeta: o.carpeta, alias: [...new Set([...(o.nombres || []), base, ...Object.keys(regAprob.alias).filter(a => regAprob.alias[a].carpeta === o.carpeta)])] }; }) : null;
      if (aprob) console.log('OTROS: carpetas aprobadas a mano: ' + (personasAprob.map(p => p.carpeta).join(', ') || 'ninguna'));
      const textoGuion = g.script || g.beats.map(b => b.frase).join(' '), extra = aprob ? [] : CO.personasEnTexto(textoGuion, [...new Set([...locales, ...Object.keys(mapaDrive)])], { excluir: [carpeta, protagonista], yaListadas: (g.personas || []).map(p => p.nombre) });
      if (extra.length) console.log('OTROS: nombrados con carpeta propia: ' + extra.map(x => x.nombre + ' → ' + x.carpeta).join(', '));
      // alias aprendidos (sin IA) y, para los nombres sin carpeta, una búsqueda en internet UNA sola vez (queda guardada en data-motor/alias-personas.json)
      const AL = require('../edl/aliasPersonas'); await AL.sincronizar({ log: m => console.log('OTROS: ' + m) }); const todasC = [...new Set([...locales, ...Object.keys(mapaDrive)])], reg = AL.cargar(), excl = [carpeta, protagonista];
      const aprendidos = aprob ? [] : AL.personasEnTexto(textoGuion, todasC, reg).filter(x => x.carpeta !== carpeta && !extra.some(e => e.carpeta === x.carpeta));
      const porResolver = aprob ? [] : (g.personas || []).filter(p => !CO.buscarCarpeta(p.nombre, todasC, { excluir: excl }) && !aprendidos.some(x => x.alias.includes(CO.norm(p.nombre))));
      const resueltas = []; let consultas = 0;
      for (const p of porResolver) {
        if (process.argv.includes('--sin-alias-web') || consultas >= 4) break;
        const conocido = Boolean(reg.alias[CO.norm(p.nombre)] || reg.sinCarpeta[CO.norm(p.nombre)]); if (!conocido) consultas++;
        const r = await AL.resolver(p.nombre, { carpetas: todasC, reg, excluir: excl, contexto: (g.hechos || []).slice(0, 3).map(h => h.texto).join(' ') });
        if (r.carpeta && r.carpeta !== carpeta) { resueltas.push({ nombre: p.nombre, carpeta: r.carpeta, alias: [p.nombre] }); console.log(`OTROS: "${p.nombre}" es ${r.carpeta} (${r.origen})`); }
      }
      // escena del en vivo: va solo en su frase; si la frase dura más, sigue con la carpeta principal
      const deEscena = i => { const c = distrib.frases[i], id = (distrib.clips || {})[i]; return EP.es(c) && id && Boolean((leerJ(path.join(RAIZ, `${c}.etiquetas.json`), {})[id] || {}).escena); };
      const manual = distrib && distrib.frases ? new Map(Object.entries(distrib.frases).map(([i, c]) => [Number(i), c]).filter(([i, c]) => Number.isInteger(i) && c && !deEscena(i))) : null;
      const otros = await CO.planificar({ manual, rotar: HT, asignar: process.argv.includes('--sin-gemini-otros') ? null : CO.elegirCarpetas, tiempos: V.map(v => ({ t0: v.t0, t1: v.t1 + 0.4 })), beats: g.beats, personas: aprob ? personasAprob : [...(g.personas || []).filter(p => !resueltas.some(r => r.nombre === p.nombre)), ...extra, ...aprendidos, ...resueltas], protagonista: [carpeta, protagonista], existentes: elecciones, carpetasLocales: locales, carpetasDrive: Object.keys(mapaDrive), cargar, indexar, log: m => console.log('OTROS: ' + m) });
      carpetasDePersonas = (aprob ? personasAprob : [...extra, ...aprendidos, ...resueltas]).filter(p => p && p.carpeta).map(p => ({ carpeta: p.carpeta, alias: [...new Set([p.nombre, ...(p.alias || [])])] }));
      const porCarpeta = new Map(); for (const [id, c] of otros.carpetaDe) { if (!porCarpeta.has(c)) porCarpeta.set(c, []); porCarpeta.get(c).push(id); }
      for (const [c, ids] of otros.pools) for (const id of ids) { if (!porCarpeta.has(c)) porCarpeta.set(c, []); if (!porCarpeta.get(c).includes(id)) porCarpeta.get(c).push(id); } // pool de tomas de calidad de cada carpeta (cubren el tiempo de sus frases)
      for (const [c, ids] of porCarpeta) { // bajar de Drive solo esas tomas y medirlas
        const clipsC = leerJ(path.join(RAIZ, `${c}.clips.json`), []), ros = leerJ(path.join(RAIZ, `${c}.rostros.json`), {}), et = cargar(c).etiquetas, ruta = Object.fromEntries(clipsC.map(x => [x.id, x.ruta]));
        for (const id of ids) if (ruta[id]) rutaAClip.set(ruta[id], { carpeta: c, id });
        const faltan = ids.filter(id => ruta[id] && !fs.existsSync(ruta[id]));
        if (faltan.length) { try { const h = await require('../edl/clipsDrive').asegurar(c, faltan, { log: m => console.log('  ' + m) }); console.log(`DRIVE: ${h.bajados} clip(s) de ${c} bajados`); } catch (e) { console.log('no pude bajar clips de ' + c + ':', String(e.message).slice(0, 120)); } }
        for (const id of ids) {
          const par = [...otros.elecciones].find(([, v]) => v.id === id);
          if (!ruta[id] || !fs.existsSync(ruta[id]) || !et[id]) { if (par) otros.elecciones.delete(par[0]); continue; }
          cfgClips[id] = { ruta: ruta[id], ...dimensiones(ruta[id]), rostro: et[id].rostro, duracion: et[id].duracion || (clipsC.find(x => x.id === id) || {}).duracion, caras: ros[id] ? ros[id].cuadros : null };
        }
      }
      for (const [i, c] of otros.carpetaPorFrase) { const ids = (otros.pools.get(c) || []).filter(id => cfgClips[id]); if (ids.length) porBeatMontaje.set(i, { clave: c, ids }); }
      for (const [i, c] of otros.elecciones) { elecciones.set(i, c); console.log(`  [otra persona] frase ${i + 1} ← ${c.persona}: ${c.motivo}`); }
      // tomas elegidas a mano en la distribución (de cualquier carpeta) y las propuestas del episodio: mandan sobre lo que eligió el sistema
      for (const [k, id] of Object.entries((distrib && distrib.clips) || {})) {
        const i = Number(k), c = distrib.frases[k], x = g.beats[i] && leerJ(path.join(RAIZ, `${c}.clips.json`), []).find(q => q.id === id); if (!x) continue;
        if (!fs.existsSync(x.ruta) && !EP.es(c)) { try { await require('../edl/clipsDrive').asegurar(c, [id], { log: m => console.log('  ' + m) }); } catch (e) { console.log('no pude bajar tu toma ' + id + ':', String(e.message).slice(0, 100)); } }
        if (!fs.existsSync(x.ruta)) continue;
        const t = leerJ(path.join(RAIZ, `${c}.etiquetas.json`), {})[id] || {}, ros = leerJ(path.join(RAIZ, `${c}.rostros.json`), {})[id]; cfgClips[id] = { ruta: x.ruta, ...(EP.es(c) ? { ancho: 1080, alto: 1920 } : dimensiones(x.ruta)), rostro: t.rostro, duracion: t.duracion || x.duracion, caras: ros ? ros.cuadros : null };
        elecciones.set(i, { id, ss: 0, motivo: t.descripcion || 'elegida a mano', nivel: 'exacta', persona: EP.es(c) ? 'el episodio' : 'tu elección', carpeta: c, senalar: Boolean(t.marca) }); console.log(`  [${EP.es(c) ? 'episodio' : 'elegida a mano'}] frase ${i + 1} ← ${id} «${(t.dice || t.descripcion || '').slice(0, 60)}»`);
      }
      otros.avisos.forEach(a => console.log('OTROS:', a)); await AL.sincronizar({});
    } catch (e) { console.log('sin clips de otras personas:', String(e.message).slice(0, 140)); }
  }
  // MOMENTOS DEL EVENTO (scripts/tomas-de-evento.js con --guion): la toma que muestra lo que cuenta una frase va EN esa frase.
  // Solo si el archivo es de este mismo guion (el gemelo tiene otras frases) y la frase no tiene ya un clip elegido.
  try {
    const leerJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
    const fM = path.join(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))), 'tomas-evento.json'), mo = fs.existsSync(fM) ? JSON.parse(fs.readFileSync(fM, 'utf8')) : null;
    if (mo && (mo.frases || []).length === g.beats.length && mo.frases.every((x, i) => x === g.beats[i].frase)) for (const [k, ls] of Object.entries(mo.porFrase || {})) {
      const i = Number(k); if (elecciones.has(i)) continue;
      // dos frases del mismo momento (Mara Topic: frases 1 y 11 en su discurso): primero una toma que aún no salió; si no queda, se repite
      const usadas = new Set([...elecciones.values()].map(e => e.id)), ok = [];
      for (const x of ls) {
        const c = leerJ(path.join(RAIZ, `${x.carpeta}.clips.json`), []).find(q => q.name === x.archivo), et = c && leerJ(path.join(RAIZ, `${x.carpeta}.etiquetas.json`), {})[c.id]; if (!et) continue;
        const ruta = [c.ruta, path.join(DM, 'tomas', x.carpeta, x.archivo)].find(r => r && fs.existsSync(r)); if (ruta) ok.push({ x, c, et, ruta });
      }
      const el = ok.find(o => !usadas.has(o.c.id)) || ok[0]; if (!el) continue;
      const { x, c, et, ruta } = el, ros = leerJ(path.join(RAIZ, `${x.carpeta}.rostros.json`), {})[c.id]; cfgClips[c.id] = { ruta, ...dimensiones(ruta), rostro: et.rostro, duracion: et.duracion, caras: ros ? ros.cuadros : null };
      elecciones.set(i, { id: c.id, ss: 0, motivo: x.motivo || et.descripcion, nivel: 'exacta', persona: 'el evento', carpeta: x.carpeta }); console.log(`  [evento] frase ${i + 1} ← ${x.archivo} (${x.motivo || ''})`);
    }
  } catch (e) { console.log('momentos del evento: ' + String(e.message).slice(0, 120)); }
  // TUS LINKS (pausa del guion): el tramo del video que elegiste entra en el segundo exacto de su palabra, con su duración (≤ 3 s) y su posición.
  // No reemplaza la toma de la frase: va encima (en la tarjeta, a pantalla completa o en un recuadro de arriba). Lo arma el ensamblador.
  const insertosCfg = [];
  try {
    const IN = require('../edl/insertos'), dN = path.dirname(arg('--guion', path.join(DM, 'guion-reina.json')));
    for (const x of await IN.preparar(g, dN)) {
      const t0 = IN.tiempoPara(palabras, x.x);
      insertosCfg.push({ ruta: x.ruta, ss: x.desde, t0, t1: t0 + x.dura, pos: x.pos }); console.log(`  [tu link] ${t0.toFixed(1)} s · ${x.dura} s · ${x.pos} ← ${x.url} (desde ${x.desde} s)`);
    }
  } catch (e) { console.log('tus links: ' + String(e.message).slice(0, 120)); }
  // qué toma va en cada frase y de quién es (para revisar y depurar: noticias/<video>/tomas.json)
  try { fs.writeFileSync(path.join(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))), 'tomas.json'), JSON.stringify([...elecciones].sort((a, b) => a[0] - b[0]).map(([i, c]) => ({ frase: i + 1, clip: c.id, carpeta: c.carpeta || carpeta, persona: c.persona || null, nivel: c.nivel || 'exacta', motivo: c.motivo })), null, 1)); } catch { /* opcional */ }
  const SIN_MUNECO = process.argv.includes('--sin-muneco'); // sin personajes: tomas reales + motion graphics
  const dir = process.argv.includes('--sin-llm') ? { escenas: directorPorReglas(g.beats, g.hechos, elecciones, { sinMuneco: SIN_MUNECO }), origen: 'reglas', avisos: [] } : await dirigir(g.beats, g.hechos, { clips: elecciones, sinMuneco: SIN_MUNECO });
  console.log(`DIRECTOR (${dir.origen}) ${dir.avisos.join(' || ')}`);
  // REVISOR DEL PLAN (una llamada de texto, barata): verifica que lo visual acompañe lo narrado y mejora lo técnico. Sus cambios pasan por los validadores; --sin-revisor lo salta.
  let revisionPlan = null;
  if (!process.argv.includes('--sin-llm') && !process.argv.includes('--sin-revisor')) {
    try {
      const refs = require('../edl/exitos').referencias(DM, { canal: g.canal || '' });
      revisionPlan = await require('../edl/revisorPlan').revisarPlan({ beats: g.beats, hechos: g.hechos, clips: elecciones, escenas: dir.escenas, referencias: refs });
      dir.escenas = revisionPlan.escenas;
      console.log(`REVISOR: ${revisionPlan.aplicados.length} cambio(s)${refs ? ' (con referencias de videos exitosos)' : ''}${revisionPlan.avisos.length ? ' · ' + revisionPlan.avisos.join(' | ') : ''}`);
      revisionPlan.aplicados.forEach(c => console.log(`  frase ${c.beat}: ${c.de} -> ${c.a} · ${c.motivo}`));
    } catch (e) { console.log('(el revisor del plan no pudo correr: ' + String(e.message).slice(0, 100) + ')'); }
  }
  // PRIORIDAD: donde hay una toma de otra persona nombrada, la escena es ese clip (el director o el revisor podían haberla cambiado por mapa/lista/video y la toma se perdía)
  { const D = require('../edl/director'), pr = D.directorPorReglas(g.beats, g.hechos, elecciones, { sinMuneco: process.argv.includes('--sin-muneco') });
    dir.escenas = dir.escenas.map(e => { const c = elecciones.get(e.beat - 1), r = pr[e.beat - 1]; if (c && c.persona && e.principal !== 'clip' && r && r.principal === 'clip' && !D.validarEscena(r, g.beats, g.hechos, elecciones).length) { console.log(`  frase ${e.beat}: ${e.principal} -> clip (toma de ${c.persona}, tiene prioridad)`); return { ...r, extras: e.extras || r.extras }; } return e; }); }
  // GUION VISUAL: 3 a 5 momentos elegidos leyendo la historia completa (letras animadas), menos insignias y gráficos solo si el número es la noticia. --sin-guion-visual lo salta.
  if (!process.argv.includes('--sin-llm') && !process.argv.includes('--sin-guion-visual')) {
    try {
      const GV = require('../edl/guionVisual'), gv = await GV.proponer(g.beats, { tema: g.titulo || '', ocupadas: dir.escenas.filter(e => GV.BAJAS.includes(e.principal)).map(e => e.beat) }), r = GV.aplicar(dir.escenas, gv, g.beats);
      const malas = r.escenas.filter(e => require('../edl/director').validarEscena(e, g.beats, g.hechos, elecciones).length);
      if (!malas.length) dir.escenas = r.escenas; else console.log('GUION VISUAL: no se aplicó (escenas inválidas: ' + malas.map(e => e.beat).join(', ') + ')');
      console.log(`GUION VISUAL (${gv.origen}): ${gv.momentos.length} momento(s)${gv.avisos.length ? ' · ' + gv.avisos.join(' | ') : ''}`); gv.momentos.forEach(m => console.log(`  frase ${m.beat}: ${m.estilo} «${m.texto}» · ${m.motivo}`)); r.cambios.filter(c => !/letras/.test(c)).forEach(c => console.log('  ' + c));
      GV.guardar(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))), gv, r.cambios);
    } catch (e) { console.log('(el guion visual no pudo correr: ' + String(e.message).slice(0, 120) + ')'); }
  }
  dir.escenas.forEach(e => console.log(`  ${e.beat}. ${e.principal}${e.muneco ? ` + muñeco ${e.muneco.pose}/${e.muneco.emocion}${e.muneco.accesorio ? '/' + e.muneco.accesorio : ''}` : ''} | extras: ${(e.extras || []).map(x => x.icono || x.tipo).join(', ') || '-'}`));
  // fotos de las otras personas nombradas (círculos flotantes); --sin-personas las quita
  if (!process.argv.includes('--sin-personas')) {
    try {
      const P2 = require('../edl/personas'), excluir = require('../edl/storyboard').REACCIONES.protagonista.alias.concat(protagonista.toLowerCase().split(' ')),
        otras = await P2.prepararPersonas(g.beats, { excluir, log: m => console.log(m), conocidas: g.personas, carpetas: carpetasDePersonas, deInstagram: process.argv.includes('--sin-instagram') ? false : null, contexto: (g.hechos || []).slice(0, 2).map(h => h.texto).join(' ') });
      fotosPersonas = otras; P2.asignarPersonas(dir.escenas, g.beats, otras); console.log(`PERSONAS con foto: ${otras.map(p => p.nombre).join(', ') || 'ninguna'}`);
      // VS y apoyo: solo si la frase lo pide y hay fotos de las personas nombradas (la protagonista sale de su mejor cuadro de rostro, medido en local)
      if (!process.argv.includes('--sin-sociales')) {
        const figuras = otras.map(p => ({ nombre: p.nombre, foto: p.foto, alias: p.alias }));
        // sin cara aprobada, la "mejor cara" de su carpeta solo con --cara-sin-aprobar (la carpeta puede tener a otras personas, incluso menores)
        const mejor = etiquetas && process.argv.includes('--cara-sin-aprobar') ? Object.values(etiquetas).filter(t => t.rostroLocal && rutaDe[t.id] && fs.existsSync(rutaDe[t.id]) && (t.carasEnTomaPrincipal || 1) <= 1).sort((x, y) => y.rostro.r - x.rostro.r)[0] : null;
        const apP = P2.fotoAprobada(protagonista, carpeta); // la foto aprobada manda: su carpeta puede tener a otras personas
        if (!apP && !mejor) console.log(`sin foto aprobada de ${protagonista}: no sale en VS/apoyo (apruébala en el gestor → pestaña Caras)`);
        if (mejor || (apP && apP.an)) {
          try {
            let fr = null, an = null;
            if (apP && apP.an) { fr = apP.ruta; an = apP.an; }
            else { fr = path.join(require('os').tmpdir(), 'protag_' + process.pid + '.jpg'); require('child_process').execFileSync(process.env.FFMPEG_BIN || require('ffmpeg-static'), ['-y', '-v', 'error', '-ss', String(mejor.rostro.t), '-i', rutaDe[mejor.id], '-frames:v', '1', fr]); an = { rostro: mejor.rostro, mira: 'frente' }; }
            const pc = await P2.prepararCirculo(fr, an, { lado: 'izq', salida: path.join(__dirname, '..', 'data-motor', 'personas', P2.slug(protagonista) + '_protagonista.jpg') });
            figuras.push({ nombre: protagonista, foto: pc.foto, alias: protagonista.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(w => w.length >= 4).concat(require('../edl/storyboard').REACCIONES.protagonista.alias) });
          } catch (e) { console.log('sin foto de la protagonista para VS/apoyo:', e.message.slice(0, 100)); }
        }
        const so = require('../edl/graficosSociales').asignarSociales(dir.escenas, g.beats, figuras, { abajo: SIN_MUNECO }); so.avisos.forEach(x => console.log('SOCIAL:', x));
      }
    } catch (e) { console.log('sin fotos de personas:', e.message.slice(0, 140)); }
  }
  // marca roja sobre la persona de la escena (una sola, grande y de frente: lo decidió envivo/episodio.js); sigue al rostro
  for (const e of dir.escenas) { const c = elecciones.get(e.beat - 1); if (e.principal === 'clip' && c && c.carpeta && c.carpeta.startsWith('_episodio-')) { if (c.senalar) e.clip.marca = { tipo: 'circulo', ancla: g.beats[e.beat - 1].frase.split(/\s+/)[0], segura: true }; else delete e.clip.marca; } }
  const errores = validarDireccion(dir.escenas, g.beats, g.hechos, elecciones); if (errores.length) throw new Error('dirección inválida: ' + errores.join('; '));
  // RESALTE DE OBJETO: si la frase nombra un objeto (el anillo, el carro…) y la toma lo muestra quieto y claro, se marca como la cara. Máx. 2 por video.
  if (!process.argv.includes('--sin-objetos')) { const OB = require('../edl/objetoEnClip'); let n = 0, ultimo = -9;
    for (const e of dir.escenas) { if (n >= 2) break; const k = e.beat - 1, o = e.principal === 'clip' && e.clip && k - ultimo >= 3 && OB.objetoDeFrase(g.beats[k] && g.beats[k].frase), info = o && cfgClips[e.clip.id]; if (!info || !info.ruta) continue;
      const caja = await OB.ubicar(info.ruta, e.clip.ss || 0, o); if (!caja) { console.log(`  objeto «${o}» (frase ${k + 1}): no se ve claro en la toma, sin marca`); continue; }
      e.clip.marca = { tipo: 'circulo', ancla: o, segura: true, objeto: caja }; n++; ultimo = k; console.log(`  objeto «${o}» (frase ${k + 1}): marcado en ${caja.cx.toFixed(2)},${caja.cy.toFixed(2)}`); } }
  // LOGOS: lo que los guiones nombran seguido (Miss Grand, Ecuavisa…) sale con su logo animado. Este guion suma sus menciones; lo que ya
  // va en 2 videos o más busca su logo oficial. No va en frases que ya tienen tarjeta abajo (cifra, lista, mapa, cita, sello…). --sin-logos lo apaga.
  let cfgLogos = [];
  if (!process.argv.includes('--sin-logos')) {
    try {
      const LG = require('../edl/logos'), dirG = path.basename(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json')))), idVideo = (dirG.match(/^gestor-\d{4}-\d\d-\d\d-[a-z0-9]+/) || [dirG])[0]; // el gemelo cuenta como el mismo video
      await LG.aprender(g.beats.map(b => b.frase).join(' '), idVideo, { log: m => console.log(m) });
      const bajas = new Set(dir.escenas.filter(e => ['cifra', 'lista', 'mapa', 'grafico', 'cita'].includes(e.principal) || (e.extras || []).some(x => ['sello', 'urgente', 'historia', 'polemica'].includes(x.tipo))).map(e => e.beat - 1));
      cfgLogos = LG.logosDelGuion(g.beats, { saltar: bajas });
      console.log(cfgLogos.length ? 'LOGOS: ' + cfgLogos.map(l => `«${l.nombre}» (frase ${l.beat + 1})`).join(', ') : 'LOGOS: ninguno en este guion');
    } catch (e) { console.log('logos: ' + String(e.message).slice(0, 120)); }
  }
  // El plan final (con lo que cambió el revisor) queda junto al guion: sirve para comparar después qué secuencias visuales funcionan (ver edl/exitos.js).
  try { fs.writeFileSync(path.join(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))), 'plan.json'), JSON.stringify({ escenas: dir.escenas.map(({ beat, principal, extras }) => ({ beat, principal, extras: (extras || []).map(x => x.tipo) })), origen: dir.origen, revisor: revisionPlan ? { aplicados: revisionPlan.aplicados, descartados: revisionPlan.descartados } : null, fecha: new Date().toISOString() }, null, 1)); } catch { /* opcional */ }
  // montaje de fondo: clips de la protagonista con rostro, primero los de acción y luego por tamaño del rostro (cada uno se usa una sola vez).
  // --sin-montaje vuelve al diseño anterior (ventana pequeña de 3 s + relleno de huecos).
  // tiempo real que le toca a la protagonista (el resto es de otras carpetas) → cuántas tomas hacen falta → solo las de mejor calidad
  const calProt = (() => { try { return JSON.parse(fs.readFileSync(path.join(RAIZ, `${carpeta}.calidad.json`), 'utf8')); } catch { return {}; } })();
  const tProt = V.reduce((s, v, k) => s + (porBeatMontaje.has(k) ? 0 : Math.max(0, v.t1 + 0.4 - v.t0)), 0) + Math.max(0, hasta - w.duracion), // + la cola tras la voz (hasta el mínimo de 62,4 s), que también se llena con sus tomas
    // un 25 % de margen: protección y letras descartan tomas en el camino; sin margen el montaje se quedaba sin tomas al final y repetía (17 % de los cortes, medido 2026-12-27)
    necesariasProt = Math.min(50, Math.max(16, Math.ceil(tProt / 2.6 * 1.25) + 3));
  // PROTECCIÓN del pecho (gestor → carpeta → Protección): se aplica a las carpetas de este video que la tengan activada
  const PROT = require('../edl/proteccion'), dirGuion = path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))); PROT.limpiar();
  const proteccion = PROT.crearSesion({ activas: [...new Set([carpeta, ...[...porBeatMontaje.values()].map(x => x.clave), ...[...elecciones.values()].map(c => c.carpeta).filter(Boolean), ...carpetasDePersonas.map(x => x.carpeta)])], texto: g.script || g.beats.map(b => b.frase).join(' '), log: m => console.log(m) });
  if (proteccion) for (const x of porBeatMontaje.values()) x.ids = proteccion.ordenar(x.clave, x.ids);
  const candLibre = etiquetas ? HT.rotar(carpeta, require('../edl/repartoTomas').ordenarPorCalidad(candidatosRelleno(Object.values(etiquetas).filter(t => t.rostro && !t.escena && rutaDe[t.id])), calProt, { necesarias: necesariasProt })) : []; // las que no se han usado en videos anteriores, primero
  // GEMELO: las tomas que ya salieron en el video principal (renders/<principal>.variedad.json) van al final de la fila; solo se usan si no queda otra
  const idDeClip = c => c.replace(/\.mp4$/i, '').replace(/^src_/, '').replace(/-[0-9a-f]{12}$/, ''); // la toma protegida se guarda como <id>-<hash>.mp4
  const tramosPrincipal = {}; // segundos de cada toma que ya salieron en el principal: el gemelo usa OTRO pedazo (lienzo/ensamblador.js)
  const yaEnPrincipal = (() => { const sal = arg('--salida', ''), m = path.basename(sal, '.mp4').match(/^(gestor-.+?)-(lanaple|supelupe|chismexpicante|embajadoresdelchisme)$/); if (!m) return new Set();
    try { const v = JSON.parse(fs.readFileSync(path.join(path.dirname(sal), m[1] + '.variedad.json'), 'utf8')); for (const [k, t] of Object.entries(v.tramos || {})) (tramosPrincipal[idDeClip(k)] = tramosPrincipal[idDeClip(k)] || []).push(...t);
      return new Set((v.clips || []).map(idDeClip)); } catch { return new Set(); } })();
  if (yaEnPrincipal.size) console.log(`GEMELO: ${yaEnPrincipal.size} tomas del principal quedan al final de la fila`);
  const candSinPrincipal = yaEnPrincipal.size ? [...candLibre.filter(id => !yaEnPrincipal.has(id)), ...candLibre.filter(id => yaEnPrincipal.has(id))] : candLibre;
  const cand = proteccion && etiquetas ? proteccion.ordenar(carpeta, candSinPrincipal, etiquetas) : candSinPrincipal;
  if (etiquetas) for (const id of Object.keys(etiquetas)) if (rutaDe[id]) rutaAClip.set(rutaDe[id], { carpeta, id }); await hidratar(cand.slice(0, necesariasProt * (proteccion && proteccion.protegida(carpeta) ? 2 : 1))); // se bajan solo las que hacen falta
  const LET = require('../edl/letrasEnToma'); const lista = cand.filter(id => fs.existsSync(rutaDe[id])); // relleno con criterio: tomas donde sale ella (≤ 2 personas, rostro visible)
  const montaje = etiquetas && !process.argv.includes('--sin-montaje') ? { ids: lista, previos: tramosPrincipal, porBeat: porBeatMontaje, pocas: clv => { const r = LET.resumen(clv === 'protagonista' ? carpeta : clv); return r.conLetras > 0 && r.limpias < 8; }, info: id => cfgClips[id] && !rutaDe[id] ? { ...cfgClips[id] } : ({ ruta: rutaDe[id], rostro: etiquetas[id].rostro, duracion: etiquetas[id].duracion, ...dimensiones(rutaDe[id]), caras: rostrosSerie[id] ? rostrosSerie[id].cuadros : null }) } : null;
  const relleno = etiquetas && !montaje ? { ids: lista, info: infoClip } : null;
  // STORYBOARD: el experto decide el guion visual (muñeco con los datos, reacciones por plantilla, planos, lados, nunca parado; video que ilustra cuando el muñeco no aporta)
  const sb = process.argv.includes('--sin-storyboard') || SIN_MUNECO ? { escenas: dir.escenas, storyboard: [] } : planificar(dir.escenas, g.beats, { emocionesValidas: EMOCIONES, gestosValidos: GESTOS, hayVideo: Boolean(montaje) });
  const escenas = sb.escenas.filter(e => V[e.beat - 1].t0 < hasta);
  // cabeza y kit (--cabeza): rig-foto (por defecto: muñeco articulado de piezas de foto, assets/foto-rig) | plastilina | fotos (muñeco de foto de una pieza)
  const KP = path.join(__dirname, '..', 'assets', 'kit-plastilina', 'rig'), KF = path.join(__dirname, '..', 'assets', 'foto-rig'), modoCab = arg('--cabeza', fs.existsSync(path.join(KF, 'rig.json')) ? 'rig-foto' : 'plastilina');
  const usaPlast = modoCab === 'plastilina' && fs.existsSync(path.join(KP, 'cabeza.png')), usaRigFoto = modoCab === 'rig-foto' && fs.existsSync(path.join(KF, 'rig.json'));
  const slug = carpeta.split('_')[0].toLowerCase(), persona = arg('--persona', fs.existsSync(path.join(KF + '-' + slug, 'rig.json')) ? slug : ''), // por defecto el muñeco de la protagonista si existe (Leidy_Alvarez → assets/foto-rig-leidy)
     cab = usaRigFoto ? { kit: 'rig-foto', trajeFoto: persona ? 'bastonera-foto@' + persona : undefined } // --persona leidy: cabeza y bocas de la protagonista (assets/foto-rig-leidy) // muñeco articulado de piezas de FOTO (assets/foto-rig): manos de piel, bocas fotográficas por visema
    : usaPlast ? { kit: 'plastilina' } // muñeco articulado de piezas (assets/kit-plastilina/rig)
    : { foto: fs.readFileSync(path.join(KIT, 'cabeza-relleno-mujer.png')), recorte: { cx: 0.5, cy: 0.345, rx: 0.353, ry: 0.28 } };
  // voz del muñeco: abertura/energía del audio y VISEMAS sacados del texto y los tiempos de cada palabra (sincronía labial)
  const FPS = 30, env = await envolventeDeVoz(AUDIO_VIDEO, { fps: FPS, duracion: hasta }), visemas = visemasDesdePalabras(palabras.map(p => ({ texto: p.palabra, t0: p.t0, t1: p.t1 })), FPS, Math.ceil(hasta * FPS) + 1), vozTotal = { ...env, visemas };
  // REGLA: la protagonista no habla con la voz del narrador, solo reacciona; su boca solo se sincroniza donde el guion la CITA (comillas o beat.cita). --lipsync-total solo para pruebas.
  const citas = ventanasDeCitas(g.beats, palabras, V), voz = process.argv.includes('--lipsync-total') ? vozTotal : vozSoloEnCitas(vozTotal, citas, FPS);
  console.log(citas.length ? `CITAS (la protagonista habla): ${citas.map(c => c.t0.toFixed(1) + '-' + c.t1.toFixed(1) + 's').join(', ')}` : 'Sin citas: la protagonista solo reacciona (no hay sincronía labial).');
  const letras = process.argv.includes('--sin-revisar-letras') ? proteccion : LET.crearSesion({ proteccion, log: m => console.log(m) }); // tomas con letras encima: otro momento, otro encuadre o fuera (edl/letrasEnToma.js)
  const proteger = letras ? (info, ss, tarjeta) => { const c = rutaAClip.get(info.ruta) || { carpeta: path.basename(path.dirname(info.ruta)), id: path.basename(info.ruta, '.mp4').replace(/^src_/, '') }, q = (info.caras || []).filter(x => x.t >= ss - 0.3 && x.t <= ss + 3 && x.caras && x.caras.length).map(x => x.caras[0].cx).sort((a, b) => a - b); return letras.toma({ ...c, ruta: info.ruta, ss, tarjeta, centro: info.ancho > info.alto * 0.6 && q.length ? q[q.length >> 1] : 0.5 }); } : null;
  const { elementos, claves, avisos, rutasUsadas } = ensamblar(escenas, g.beats.slice(0, escenas.length), V, palabras, { ...cab, logos: cfgLogos, proteger, serieDe: process.argv.includes('--sin-rostros-locales') ? null : require('../edl/rostrosLocales').serieDensa, cola: hasta > V[V.length - 1].t1 + 0.9 ? { t0: V[V.length - 1].t1 + 0.4, t1: hasta } : null, proporcion: 0.30, clips: cfgClips, insertos: insertosCfg, relleno, montaje, voz, ajustarSs: sinNegro, lottie: true, alias: aliasProtagonista(protagonista, carpeta, [...(g.personas || []).map(p => p.nombre), ...carpetasDePersonas.flatMap(p => [p.carpeta.replace(/_/g, ' '), ...(p.alias || [])])].filter(x => x && !String(x).toLowerCase().includes(protagonista.toLowerCase()))) });
  if (proteccion) { try { fs.writeFileSync(path.join(dirGuion, 'proteccion.json'), JSON.stringify(proteccion.hechas, null, 1)); } catch { /* opcional */ } const n = e => proteccion.hechas.filter(h => h.estado === e).length; console.log(`PROTECCIÓN: ${n('normal')} normal(es), ${n('cerca')} más cerca, ${n('sticker')} con sticker, ${n('blur')} difuminada(s), ${n('descartada')} descartada(s)`); }
  if (letras && letras !== proteccion) { try { fs.writeFileSync(path.join(dirGuion, 'letras.json'), JSON.stringify(letras.hechas, null, 1)); } catch { /* opcional */ } const n = e => letras.hechas.filter(h => h.estado === e).length; console.log(`LETRAS: ${n('normal')} toma(s) sin letras, ${n('tramo')} en otro momento, ${n('recorte')} reencuadrada(s), ${n('descartada')} descartada(s)${n('sin medir') ? `, ${n('sin medir')} SIN MEDIR` : ''}`); }
  if (avisos.length) console.log('AVISOS:', avisos.join(' | '));
  const subtitulos = (process.env.SUBTITULOS === 'karaoke' ? crearSubtitulos : require('../lienzo/subtitulosGolpe').crearSubtitulosGolpe)({ palabras: palabras.filter(p => p.t0 < hasta), claves, w: 1080, h: 1920, estilo }); // A Golpe por defecto (elegido 2026-12-12); SUBTITULOS=karaoke vuelve al anterior
  const salida = arg('--salida', path.join(DM, 'lamina', 'video-narrativo.mp4'));
  if (sb.storyboard.length) { const md = salida.replace(/.mp4$/i, '') + '.storyboard.md'; fs.mkdirSync(path.dirname(salida), { recursive: true }); fs.writeFileSync(md, storyboardMarkdown(sb.storyboard, 'Storyboard · ' + path.basename(salida))); console.log('Storyboard:', md); }
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  const ini = Date.now();
  // música de fondo de la biblioteca de Drive (por tono); --sin-musica la quita, --tono fuerza el tono, --semilla cambia de pista
  let fondo = null; if (!process.argv.includes('--sin-musica')) { try { const mf = require('../lienzo/musicaFondo'), tono = arg('--tono', mf.tonoDeGuion(g.script)); fondo = await mf.prepararFondo({ tono, duracion: hasta, jobId: 'motor' + process.pid, semilla: Number(arg('--semilla', 0)) || null, clave: `${g.titulo || ''}|${arg('--canal', '')}` }); console.log(`MÚSICA: ${fondo.nombre} (tono ${fondo.tono}, ${fondo.gananciaDb} dB)`); } catch (e) { console.log('sin música de fondo:', e.message.slice(0, 160)); } }
  // Portada 9:16 en el primer cuadro + JPG aparte (--sin-portada la quita). Si algo falla, el video sale igual, sin portada.
  let portadaPng = null;
  if (!process.argv.includes('--sin-portada')) {
    try {
      const PFo = require('../edl/portadaFoto'), FL_PORTADAS = path.join(DM, 'portadas-usadas.json'), nombreVideo = path.basename(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))));
      let ledgerPortadas = {}; try { ledgerPortadas = JSON.parse(fs.readFileSync(FL_PORTADAS, 'utf8')); } catch { /* primera vez */ }
      // los cortes de la protagonista que de verdad salen en este video: la portada sale de uno de ellos (no siempre la misma foto)
      const delVideo = [...new Set([...(rutasUsadas || [])].map(r => rutaAClip.get(r)).filter(x => x && x.carpeta === carpeta).map(x => x.id))];
      const PF = require('../edl/portadaFlujo'), pr = await PF.crear({ proteger: proteccion && (f => proteccion.foto(carpeta, f)), g, carpeta, canal: canalPortada, personas: fotosPersonas, estilo, salida, foto: arg('--portada-foto', null), delVideo, excluir: [...String(arg('--portada-excluir', '')).split(',').filter(Boolean), ...PFo.recientes(ledgerPortadas, carpeta, nombreVideo)] });
      if (pr && pr.fotoDe && pr.fotoDe !== 'manual') { try { require('../edl/respaldoIndice').escribirSeguro(FL_PORTADAS, PFo.anotarUso(ledgerPortadas, carpeta, nombreVideo, pr.fotoDe)); } catch { /* opcional */ } }
      if (pr) { try { fs.writeFileSync(path.join(path.dirname(arg('--guion', path.join(DM, 'guion-reina.json'))), 'portada.json'), JSON.stringify({ clipId: pr.fotoDe, titular: pr.titular })); } catch { /* opcional */ }
        portadaPng = pr.png; console.log(`PORTADA: "${pr.titular}" (resalte "${pr.resalte}", ${pr.etiqueta}) · foto ${pr.fotoDe} → ${path.relative(RAIZ, pr.jpg)}`); }
    } catch (e) { console.log('sin portada:', String(e.message).slice(0, 140)); }
  }
  try { const vr = require('../edl/variedad').medir(elementos); require('fs').writeFileSync(salida.replace(/\.mp4$/i, '') + '.variedad.json', JSON.stringify(vr, null, 1)); if (vr.repetida) console.log(`⚠️ POCA VARIEDAD: una toma ocupa el ${Math.round(vr.peso * 100)} % del video (${vr.distintas} tomas distintas en ${vr.cortes} cortes): no se subirá sola a Drive`); } catch (e) { console.log('(no se pudo medir la variedad: ' + e.message + ')'); }
  await renderizar({ portada: portadaPng, duracion: hasta, audio: AUDIO_VIDEO, musica: fondo && fondo.listo, salida, estilo, subtitulos, elementos: elementos.filter(e => e.t0 < hasta), alCuadro: (i, n) => process.stdout.write(`\r${i}/${n}  `) });
  // Rotación entre videos: lo que de verdad salió en pantalla se anota para que el próximo video (y el gemelo) use otras tomas hasta que se agote la carpeta.
  try { const items = [...(rutasUsadas || [])].map(r => rutaAClip.get(r)).filter(Boolean); if (items.length && !process.argv.includes('--sin-historial')) { HT.registrar(items); console.log(`HISTORIAL: ${items.length} toma(s) anotadas para no repetirlas en el próximo video`); } } catch (e) { console.log('(no se pudo anotar el historial de tomas: ' + String(e.message).slice(0, 80) + ')'); }
  console.log(`\nLISTO ${salida} (${Math.round((Date.now() - ini) / 1000)} s, ${elementos.length} elementos)`);
})().catch(e => { console.error('\nFALLO', e); process.exit(1); });
