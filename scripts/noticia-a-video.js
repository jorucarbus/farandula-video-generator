// DE LINK A MP4 sin intervención: lectura → crónica → guion (motor "grafo") → revisión → frases con rol y hechos → voz → director → render.
// Reutiliza la tubería de la app de siempre (lecturaFuente, gemini, guionGrafo, revisionGuion, largos, ajustes) y el motor sin muñeco.
// Cada etapa deja su archivo en data-motor/noticias/<nombre>/ y se SALTA si ya existe (--rehacer la repite), así un fallo no obliga a
// pagar de nuevo lo que ya salió bien.
//
// Uso:
//   node scripts/noticia-a-video.js <link> --canal "Chismex Picante" --carpeta Mara_Topic [--nombre mara] [--hasta-guion] [--rehacer]
//   node scripts/noticia-a-video.js --texto "texto de la noticia" ...        (o --archivo ruta.txt)
//   Lo que venga después de "--" se pasa tal cual a scripts/video-narrativo.js (p. ej. -- --tono emotivo --sin-musica).
// --hasta-guion: se detiene con el guion escrito (para aprobarlo o editarlo en guion.json); al volver a correr sin la bandera sigue desde ahí.
// Todos los canales salen de más de un minuto (2026-12-08). Los que no monetizan ya no hacen videos cortos: se narran con la voz local gratis (vozLocal.js).
require('dotenv').config();
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const RAIZ = path.join(__dirname, '..'), DM = path.join(RAIZ, 'data-motor');

const args = process.argv.slice(2), corte = args.indexOf('--'), propios = corte >= 0 ? args.slice(0, corte) : args, extra = corte >= 0 ? args.slice(corte + 1) : [];
const arg = (n, d) => { const i = propios.indexOf(n); return i >= 0 ? propios[i + 1] : d; }, bandera = n => propios.includes(n);
const link = propios.find(a => /^https?:\/\//i.test(a));
const normalizar = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const contarPalabras = t => (String(t).match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g) || []).length;
const log = (...a) => console.log(...a);

(async () => {
  const largos = require('../largos'), gemini = require('../gemini'), ajustes = require('../ajustes').obtener();
  const canal = arg('--canal', 'Chismex Picante'), ficha = require('../canales').obtener(canal), objetivo = largos.NORMAL;
  const dosTiempos = Boolean(ajustes.guionDosTiempos) && objetivo.id === 'normal';
  log(`Canal "${canal}" → guion ${objetivo.id} (${objetivo.min}-${objetivo.max} palabras${dosTiempos ? ', en dos tiempos' : ''})`);

  // ---- 1) nombre de trabajo y archivos
  let nombre = arg('--nombre', null);
  const carpetaTmp = nombre ? path.join(DM, 'noticias', nombre) : null;
  const rehacer = bandera('--rehacer');
  // Gemelos: --desde <nombre> reutiliza la lectura de la noticia que ya se hizo para el canal hermano (se paga una sola vez) y
  // le pasa su guion al modelo como "no te le parezcas".
  const desde = arg('--desde', null); let evitar = null;
  if (desde) {
    if (!nombre) throw new Error('--desde necesita --nombre (la carpeta de este canal)');
    const o = path.join(DM, 'noticias', desde), d = carpetaTmp;
    if (rehacer || !fs.existsSync(path.join(d, 'lectura.json'))) { if (!fs.existsSync(path.join(o, 'lectura.json'))) throw new Error(`--desde: no existe la lectura de "${desde}"`); fs.mkdirSync(d, { recursive: true }); { const lj = JSON.parse(fs.readFileSync(path.join(o, 'lectura.json'), 'utf8')); delete lj.encuadreAplicado; if (lj.cronicaBase) lj.cronica = lj.cronicaBase; fs.writeFileSync(path.join(d, 'lectura.json'), JSON.stringify(lj, null, 1)); } log(`Lectura copiada de "${desde}" (gemelo)`); }
    if (fs.existsSync(path.join(o, 'guion.json'))) evitar = JSON.parse(fs.readFileSync(path.join(o, 'guion.json'), 'utf8')).script;
  }
  if (ficha) log(`Ficha de canal: ${ficha.nombre}${ficha.sesgo ? ' (con sesgo propio)' : ''}${ficha.vozId ? ' (voz propia)' : ''}`);
  let lectura = carpetaTmp && fs.existsSync(path.join(carpetaTmp, 'lectura.json')) && (!rehacer || desde) ? JSON.parse(fs.readFileSync(path.join(carpetaTmp, 'lectura.json'), 'utf8')) : null;

  // El pedido de la interfaz: varias fuentes (links y/o texto), indicaciones propias y si se busca contexto en internet. Sin esto, todo funciona como antes.
  const pedido = arg('--fuentes-json', null) ? JSON.parse(fs.readFileSync(arg('--fuentes-json'), 'utf8')) : {};
  // Lo que pidió la dueña: al crear la noticia y después, al dirigir el guion (direccion.json). Todas sus indicaciones valen en todas las etapas.
  const DG = require('../edl/dirigirGuion'), conDireccion = carpetaTmp && fs.existsSync(path.join(carpetaTmp, 'direccion.json'));
  const instruccionUsuario = require('../instruccion').normalizar(conDireccion ? DG.texto(carpetaTmp) : pedido.instruccion || arg('--instruccion', ''));
  if (instruccionUsuario) log(`Indicaciones del usuario: "${instruccionUsuario}"`);
  // Noticia alrededor de una cita de un en vivo (envivo/noticiaCita.js): el guion la presenta con una frase que termina en ':' y al final se empalma el clip con su audio original.
  const citaPedido = pedido.cita && pedido.cita.envivo && pedido.cita.id ? pedido.cita : null;
  if (citaPedido) log(`Cita del en vivo: ${citaPedido.id} de ${citaPedido.envivo}`);
  const leerTema = async () => { // noticia de una cita: el tema manda (envivo/temaCita.js) y reemplaza a la lectura de la transcripción
    const TC = require('../envivo/temaCita'), NC = require('../envivo/noticiaCita'), dE = path.join(DM, 'en-vivos', path.basename(citaPedido.envivo)), { cita, tr, fuente } = NC.datosCita(dE, citaPedido.id), podcast = NC.esPodcast(fuente);
    const T = await TC.preparar({ ...tr, fuente }, cita, { persona: citaPedido.persona, indicacion: instruccionUsuario, conocidos: TC.conocidosDe(dE), podcast, elenco: citaPedido.elenco || '', regla: podcast ? NC.reglaTiempo(cita, fuente) : fuente.momento ? `Pasó el ${NC.fechaLarga(fuente.momento)}: nada de "hoy", "anoche" ni "acaba de".` : '' });
    if (!cita.deQueEditado) try { TC.cambiarCita(dE, citaPedido.id, x => { x.deQue = T.deQue; }); } catch { /* solo es para mostrarlo */ }
    log(`TEMA: ${T.tema}\n  De qué habla: ${T.deQue}\n  ${T.datos.length} dato(s), ${T.comentario.length} idea(s) de comentario${T.momentos.length ? `, mismo tema en ${T.momentos.map(m => m.desde).join(', ')}` : ', sin otros momentos del mismo tema'}${T.fuera.length ? ` · no se nombra: ${T.fuera.join(', ')}` : ''}`);
    return { fuente: '(cita)', tipoReal: 'cita', ...TC.lecturaDe(T, fuente), temaCita: T, ...(instruccionUsuario ? { instruccion: instruccionUsuario } : {}) };
  };
  // ---- 1b) dirigir el guion: la dueña lo leyó y pidió cambios. Se parte del guion actual; si cambia el tema o el ángulo, se rehace desde la crónica.
  let dirigido = null; const direccion = carpetaTmp && lectura ? DG.pendiente(carpetaTmp) : null;
  if (direccion) {
    const g0 = JSON.parse(fs.readFileSync(path.join(carpetaTmp, 'guion.json'), 'utf8')), c0 = lectura.cronica, actual = g0.borrador ? require('../envivo/noticiaCita').leerGuionMarcado(g0.borrador, g0.cita).script : g0.script;
    log(`Reescribiendo con tus indicaciones: ${direccion.indicaciones.map(i => `«${i.texto}»`).join(' · ') || '(quitaste las anteriores)'}`);
    dirigido = { ...(citaPedido && !lectura.temaCita ? { alcance: 'tema' } : await DG.reescribir({ script: actual, direccion, hechos: lectura.hechos || g0.hechos || [], cronica: typeof c0 === 'string' ? c0 : (c0 || {}).cronica, titulo: g0.titulo, clips: g0.cita && g0.cita.instruccion, hermano: evitar || '', largo: `unas ${contarPalabras(actual)} palabras` })), anterior: actual, g0 };
    if (dirigido.alcance === 'tema') {
      log('  Cambia el tema o el ángulo: se rehace desde la crónica'); lectura.instruccion = instruccionUsuario;
      const hl = desde && JSON.parse(fs.readFileSync(path.join(DM, 'noticias', desde, 'lectura.json'), 'utf8')); // el hermano ya lo releyó con la misma indicación
      if (citaPedido) lectura = hl && hl.temaCita && hl.instruccion === instruccionUsuario ? { ...hl, cronica: null, encuadreAplicado: null } : await leerTema();
      else { lectura.hechos = (lectura.hechos || []).filter(h => h.contexto); lectura.releer = true; lectura.cronica = await gemini.sintetizarCronica([lectura.acta], 'neutral', '', instruccionUsuario); for (const k of ['encuadres', 'encuadreAplicado', 'cronicaBase']) delete lectura[k]; }
    } else if (!lectura.temaCita && !lectura.encuadreAplicado) lectura.encuadreAplicado = 'ninguno';
  }
  // ---- 2) lectura + crónica (la parte que más tokens gastaba escribiéndola a mano)
  if (lectura && citaPedido && !lectura.temaCita && !dirigido && !fs.existsSync(path.join(carpetaTmp, 'guion.json'))) lectura = null; // lectura de antes de fijar el tema: «Otra versión» la rehace
  if (!lectura && citaPedido && nombre) { lectura = await leerTema(); fs.mkdirSync(carpetaTmp, { recursive: true }); }
  if (!lectura) {
    const FM = require('../edl/fuentesMultiples');
    let lista = Array.isArray(pedido.fuentes) && pedido.fuentes.length ? pedido.fuentes : null;
    if (!lista) {
      if (arg('--texto', null)) lista = [{ tipo: 'texto', contenido: arg('--texto') }];
      else if (arg('--archivo', null)) lista = [{ tipo: 'texto', contenido: fs.readFileSync(arg('--archivo'), 'utf8') }];
      else if (link) lista = [{ tipo: 'link', contenido: link }];
      else throw new Error('Falta la noticia: un link, --texto o --archivo');
    }
    log(`Leyendo ${lista.length} fuente(s)…`);
    const { extraerActaDeFuente } = require('../lecturaFuente'), actas = [], tipos = [];
    for (const f of lista) {
      try { const r = await extraerActaDeFuente(f.tipo, String(f.contenido).trim()); actas.push(r.acta); tipos.push(r.tipoReal); log(`  fuente leída: ${FM.etiquetaDe(f)} (${r.tipoReal})`); }
      catch (e) { if (lista.length === 1) throw e; log(`  fuente descartada (${FM.etiquetaDe(f)}): ${String(e.message).slice(0, 100)}`); }
    }
    if (!actas.length) throw new Error('No se pudo leer ninguna de las fuentes');
    const acta = FM.unirActas(actas), tipoReal = tipos.join('+');
    // Comentarios con más likes de la fuente (YouTube): orientan el ángulo, no son hechos (envivo/comentarios.js).
    const COM = require('../envivo/comentarios'), comentarios = [];
    for (const f of lista.filter(x => x.tipo === 'link' && COM.esYouTube(x.contenido)).slice(0, 2)) comentarios.push(...await COM.de(String(f.contenido).trim()));
    comentarios.sort((x, y) => y.likes - x.likes); if (comentarios.length) log(`  ${comentarios.length} comentarios populares de la fuente (el más votado: ${comentarios[0].likes} likes)`);
    const cr = await gemini.sintetizarCronica(actas, 'neutral', COM.paraGuion(comentarios), instruccionUsuario);
    lectura = { fuente: lista.map(f => f.tipo === 'link' ? f.contenido : '(texto)').join(' | '), tipoReal, acta, cronica: cr, ...(instruccionUsuario ? { instruccion: instruccionUsuario } : {}), ...(comentarios.length ? { comentarios: comentarios.slice(0, 10) } : {}) };
    nombre = nombre || normalizar(cr.titulo || 'noticia').slice(0, 40);
    fs.mkdirSync(path.join(DM, 'noticias', nombre), { recursive: true });
    fs.writeFileSync(path.join(DM, 'noticias', nombre, 'lectura.json'), JSON.stringify(lectura, null, 1));
    log(`Lectura (${tipoReal}) → "${cr.titulo}" · crónica de ${contarPalabras(cr.cronica)} palabras`);
  } else if (!lectura.temaCita) log(`Lectura ya hecha (${nombre}); se reutiliza`);
  // Cita: los dos videos son dos miradas al MISMO tema; cada uno escribe su crónica con su ángulo.
  if (lectura.temaCita) {
    const marco = `ángulo ${desde ? 2 : 1}`, a = lectura.temaCita.angulos.find(x => x.marco === marco) || lectura.temaCita.angulos[0];
    if (!lectura.cronica || lectura.encuadreAplicado !== marco) {
      lectura.cronica = await gemini.sintetizarCronica([lectura.acta], 'neutral', a ? require('../encuadres').instruccionPara(a) : '', [require('../envivo/temaCita').interes(lectura.temaCita), instruccionUsuario].filter(Boolean).join(' '));
      lectura.encuadreAplicado = marco; log(`Crónica (${marco}${a ? ': ' + a.titulo : ''}) → "${lectura.cronica.titulo}"`);
    }
    fs.writeFileSync(path.join(carpetaTmp, 'lectura.json'), JSON.stringify(lectura, null, 1));
  }
  // GEMELOS (--gemelos): cada video cuenta los MISMOS hechos desde una puerta de entrada distinta (encuadre). El primero toma el encuadre 1 y el gemelo el 2; cada uno re-escribe su
  // propia crónica con el suyo (misma idea de la app vieja: "los grafos solo convierten esas crónicas a guiones"). Sin esto los dos guiones salían de la MISMA crónica y se parecían demasiado.
  if (bandera('--gemelos') && !lectura.encuadreAplicado && lectura.acta) {
    try {
      const EN = require('../encuadres');
      if (!lectura.encuadres) { lectura.encuadres = await EN.proponerDos(gemini, [lectura.acta], instruccionUsuario); log(`Encuadres para los gemelos: ${lectura.encuadres.encuadres.map(e => e.marco).join(' + ')}${lectura.encuadres.suficiente ? '' : ' (la noticia solo da para un ángulo honesto)'}`); }
      const idx = desde ? 1 : 0, enc = lectura.encuadres.encuadres[idx];
      if (enc && (desde || lectura.encuadres.encuadres.length >= 1)) {
        if (!lectura.cronicaBase) lectura.cronicaBase = lectura.cronica;
        lectura.cronica = await gemini.sintetizarCronica([lectura.acta], 'neutral', EN.instruccionPara(enc), instruccionUsuario); lectura.encuadreAplicado = enc.marco;
        log(`Encuadre de este video: ${enc.marco} — ${enc.titulo}`);
      } else lectura.encuadreAplicado = 'ninguno';
      fs.writeFileSync(path.join(DM, 'noticias', nombre, 'lectura.json'), JSON.stringify(lectura, null, 1));
    } catch (e) { log('Encuadres: no se pudieron aplicar (' + String(e.message).slice(0, 100) + '); los dos videos parten de la misma crónica'); }
  }
  const dir = path.join(DM, 'noticias', nombre), fGuion = path.join(dir, 'guion.json'), fPal = path.join(dir, 'palabras.json');
  const cronica = typeof lectura.cronica === 'string' ? lectura.cronica : lectura.cronica.cronica;

  // Noticia con cita en 5 partes (gancho → narrador → contexto → narrador → remate). Los trozos se proponen una vez por noticia; el gemelo abre con el otro gancho si lo hay.
  if (citaPedido && !bandera('--cita-simple') && !lectura.partesCita) {
    try {
      const PC = require('../envivo/partesCita'), NC = require('../envivo/noticiaCita'), dE = path.join(DM, 'en-vivos', path.basename(citaPedido.envivo)), { cita, tr, fuente } = NC.datosCita(dE, citaPedido.id);
      const r = await PC.proponer(tr.palabras, cita, { podcast: NC.esPodcast(fuente), persona: citaPedido.persona, ...(lectura.temaCita ? { tema: lectura.temaCita.tema, momentos: lectura.temaCita.momentos } : {}) });
      (r ? r.avisos : []).forEach(a => log('  partes de la cita:', a));
      if (r && r.contexto && !PC.videoDeParte(dE, r.contexto)) { log('  bajando el video del contexto…'); let v = null; try { v = await PC.bajarParte(dE, `${citaPedido.id}-contexto`, r.contexto, tr, { log }); } catch (e) { log('  ' + e.message); } if (!v) { log('  no se pudo bajar el contexto: el video sale sin él'); r.contexto = null; } }
      lectura.partesCita = r && r.ganchos.length ? { ganchos: r.ganchos, contexto: r.contexto, remate: r.remate } : { no: 'sin un gancho que no cambie el sentido' };
    } catch (e) { log('Partes de la cita: ' + String(e.message).slice(0, 120)); lectura.partesCita = { no: 'falló la propuesta' }; }
    fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1));
    if (lectura.partesCita.no) log(`Cita sin estructura de 5 partes (${lectura.partesCita.no}): va entera tras la frase que la presenta`);
  }
  const pc = citaPedido && lectura.partesCita && !lectura.partesCita.no ? lectura.partesCita : null, partes = pc && { gancho: (desde && pc.ganchos[1]) || pc.ganchos[0], contexto: pc.contexto, remate: pc.remate };
  if (partes) { const PC = require('../envivo/partesCita'), NC = require('../envivo/noticiaCita'), { cita, fuente } = NC.datosCita(path.join(DM, 'en-vivos', path.basename(citaPedido.envivo)), citaPedido.id); citaPedido.partes = partes; citaPedido.instruccion = PC.instruccion(partes, citaPedido.persona, fuente, NC.esPodcast(fuente) ? NC.reglaTiempo(cita, fuente) : ''); log(`GANCHO (${partes.gancho.duracion} s): «${partes.gancho.texto}»\nCONTEXTO: ${partes.contexto ? `(${partes.contexto.duracion} s) «${partes.contexto.texto}»` : 'no hay'}\nREMATE (${partes.remate.duracion} s): «${partes.remate.texto}»`); }

  // ---- 3) guion con el motor "grafo" + revisión + frases con rol y hechos
  let g = fs.existsSync(fGuion) && !rehacer && !dirigido ? JSON.parse(fs.readFileSync(fGuion, 'utf8')) : null;
  if (!g) {
    // 3a) los DATOS de la noticia (acta + crónica): la verdad contra la que se mide el guion
    const pauta = require('../edl/pautaGuion'); let base = `${lectura.acta.hechos}\n\n${cronica}`;
    if (!lectura.hechos || lectura.releer) { lectura.hechos = [...await pauta.extraerHechos(base), ...(lectura.hechos || [])]; delete lectura.releer; fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1)); }
    log(`Datos de la noticia: ${lectura.hechos.length}`);
    // 3a-ter) contexto del protagonista (cronología en disco: antecedentes + cómo lo contaron los creadores). El gemelo entra por los antecedentes.
    const CP = require('../edl/contextoPersona'), protas = [citaPedido && citaPedido.persona, ...(lectura.acta.personas || [])].filter(Boolean);
    if (!lectura.contextoPersona) { try { const hoyCP = [lectura.temaCita && lectura.temaCita.tema, ...((lectura.temaCita || {}).datos || []), instruccionUsuario, lectura.acta.hechos].filter(Boolean); lectura.contextoPersona = CP.contexto(DM, [...new Set(protas)], hoyCP); if (protas[0] && !process.argv.includes('--sin-memoria')) { const mm = await CP.conMemoria(lectura.contextoPersona, protas[0], hoyCP, { excluir: nombre }); log(mm.agregadas ? `Memoria de ${protas[0]}: ${mm.agregadas} antecedente(s) de más atrás` : `Memoria de ${protas[0]}: nada que sume${mm.motivo ? ' (' + mm.motivo + ')' : ''}`); } fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1)); } catch (e) { lectura.contextoPersona = { antecedentes: [], lecturas: [] }; log('Contexto del protagonista: no se pudo (' + String(e.message).slice(0, 80) + ')'); } }
    // Lo que dice la gente: si la fuente no trajo comentarios (TikTok/Instagram no los dan), los del mismo hecho en YouTube (envivo/comentarios.js)
    if (!(lectura.comentarios || []).length && !lectura.comentariosTema) { try { lectura.comentariosTema = await require('../envivo/comentarios').deTema([lectura.temaCita && lectura.temaCita.tema, lectura.cronica && lectura.cronica.titulo, instruccionUsuario].filter(Boolean).join('. ').slice(0, 600), [...new Set(protas)], { donde: (lectura.temaCita || {}).donde || '', log }); } catch (e) { lectura.comentariosTema = []; log('Comentarios del tema: no se pudo (' + String(e.message).slice(0, 80) + ')'); } fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1)); }
    const ctxP = lectura.contextoPersona; if (ctxP.antecedentes.length || ctxP.lecturas.length) log(`Contexto de ${protas[0] || 'la protagonista'}: ${ctxP.antecedentes.length} antecedente(s), ${ctxP.lecturas.length} lectura(s) de creadores`);
    // 3a-bis) contexto de internet (solo si se pidió): hechos con fuente citada; los sensibles quedan apartados para decisión humana (no entran al guion)
    // Modo trama: si la fuente es solo un párrafo (o se pidió), se investigan las conexiones y lo que dijo cada una; eso entra como hechos del guion
    const trama = Boolean(pedido.trama || bandera('--trama') || (Array.isArray(pedido.fuentes) && pedido.fuentes.length && pedido.fuentes.every(x => x.tipo !== 'link') && pedido.fuentes.map(x => String(x.contenido || '')).join(' ').length < 900));
    if (trama) log('Modo trama: la fuente es un párrafo; investigo las conexiones y lo que dijo cada una');
    if ((pedido.web || bandera('--web') || trama) && !lectura.contextoWeb) {
      try {
        const inv = await require('../edl/investigarHechos').investigarHechos(lectura.hechos, { tema: lectura.cronica.titulo || '', personas: lectura.acta.personas || [], trama });
        lectura.contextoCitas = inv.citas; lectura.contextoApartado = inv.apartados || [];
        // Solo lo corroborado entra, y como contexto OPCIONAL (el guion no está obligado a usarlo). Lo no corroborado queda apartado: antes se colaba con "supuestamente" y mezcló programas de nombre parecido.
        const sinCorroborar = inv.nuevos.filter(n => !n.confirmado); lectura.contextoApartado = [...lectura.contextoApartado, ...sinCorroborar.map(n => ({ ...n, motivo: 'sin corroborar' }))];
        inv.nuevos = inv.nuevos.filter(n => n.confirmado);
        lectura.contextoWeb = inv.nuevos.map(n => n.texto); // lo que valida invenciones: solo lo corroborado
        lectura.hechos = [...lectura.hechos, ...inv.nuevos.map(n => ({ texto: n.texto, contexto: !trama }))]; // en modo trama lo hallado ES la historia: entra como hecho
        fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1));
        log(`Contexto de internet: +${inv.nuevos.length} dato(s) con fuente${(inv.apartados || []).length ? `, ${inv.apartados.length} sensible(s) apartado(s) (no entran al guion)` : ''}`);
        inv.avisos.forEach(a => log('  contexto:', a));
      } catch (e) { log('Contexto de internet: no se pudo (' + String(e.message).slice(0, 100) + '); se sigue sin él'); }
    }
    if (lectura.contextoWeb && lectura.contextoWeb.length) base += '\n\n' + lectura.contextoWeb.join('\n');
    if (ctxP.antecedentes.length || ctxP.lecturas.length) base += '\n\n' + [...ctxP.antecedentes, ...ctxP.lecturas].join('\n'); // los antecedentes son reales: no cuentan como invento // lo que viene de internet también cuenta como dato real para detectar invenciones
    // MAPA DEL PAR (edl/mapaPar.js): con gemelos, cada guion solo VE sus datos (central + los suyos); el principal arma el mapa y el gemelo
    // lo hereda con la lectura (--desde). MAPA_PAR=0 lo apaga. H = los datos de ESTE video; lectura.hechos sigue con todos.
    const MP = require('../edl/mapaPar'), ladoPar = desde ? 'B' : 'A';
    let mapaP = null;
    if ((bandera('--gemelos') || desde) && !lectura.temaCita && !citaPedido && process.env.MAPA_PAR !== '0') {
      if (!lectura.mapaPar || lectura.mapaPar.n !== lectura.hechos.length) {
        if (!desde) { lectura.mapaPar = await MP.armar(lectura.hechos, { encuadres: (lectura.encuadres || {}).encuadres || [], piso: Number(process.env.MAPA_PISO || 170) }); fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1)); }
        else { lectura.mapaPar = null; log('Mapa del par: el principal se hizo sin mapa (o con otros datos); este gemelo ve todos los datos, como antes'); }
      }
      mapaP = lectura.mapaPar && lectura.mapaPar.n === lectura.hechos.length ? lectura.mapaPar : null;
      if (mapaP) log(`Mapa del par${mapaP.modelo ? '' : ' (sin modelo)'}: ${mapaP.central.length} central, ${mapaP.A.length} del principal, ${mapaP.B.length} del gemelo${mapaP.compartidos ? ` (+${mapaP.compartidos} compartido(s) para que cada guion llegue al largo sin rellenar)` : ''}${mapaP.palabras ? ` · palabras de datos ${mapaP.palabras.A}/${mapaP.palabras.B}` : ''}${mapaP.suficiente ? '' : ' (pocos datos: los dos cuentan todo)'}; este video es ${ladoPar === 'A' ? 'el principal' : 'el gemelo'}`);
    }
    let H = mapaP ? MP.paraLado(lectura.hechos, mapaP, ladoPar) : lectura.hechos;
    const comentario = lectura.hechos.filter(h => h.comentario).map(h => h.texto).join('\n'); if (comentario) base += '\n\nCOMENTARIO GENERAL DEL NARRADOR (permitido como comentario):\n' + comentario;
    if (instruccionUsuario) base += '\n\nINDICACIONES DE LA DUEÑA:\n' + instruccionUsuario;
    // 3b) guion con el motor grafo, con TODOS los datos y permiso de picante; si faltan datos o aparece algo inventado, UN reintento dirigido
    // Largo adaptado a los datos: con pocos datos, exigir 185-200 palabras obliga al modelo a rellenar. 165 palabras ya dan ~62 s de voz (mínimo para monetizar);
    // en ese caso se escribe de un solo pase (el método en dos tiempos supone material para ~190 palabras).
    const palabrasDatos = H.reduce((n, h) => n + contarPalabras(h.texto), 0);
    let objUsado = objetivo, dos = dosTiempos;
    if (objetivo.id === 'normal' && palabrasDatos < 200) {
      objUsado = { ...largos.NORMAL, min: 158, max: 172, minAceptable: 152 }; dos = false;
      log(`Pocos datos (${palabrasDatos} palabras): guion de ${objUsado.min}-${objUsado.max} palabras, de un solo pase, para no rellenar`);
    }
    if (partes) { const n = Math.min(objUsado.max, require('../envivo/partesCita').palabrasNarrador(partes, palabrasDatos)); objUsado = { id: 'cita', min: n - 12, max: n, minAceptable: n - 25, segundos: `unos ${Math.round(n / 2.65)} segundos` }; dos = false; log(`Con los clips de la cita, la narración va de ${n - 12} a ${n} palabras`); }
    const corto = objUsado.id !== 'normal'; // (también con la cita en partes) los canales cortos eligen los datos más fuertes en vez de cubrirlos todos
    const maxPalabras = Math.round(objUsado.max * 1.15); // por encima de esto el guion es demasiado largo
    // Gemelo: indicaciones concretas sacadas del esqueleto del guion hermano (dato de apertura, orden, pregunta, comentario, frase del clip)
    // ESQUEMA (edl/esquemaGuion.js): los datos que dicen lo mismo se juntan en UNA idea y las ideas se ordenan de lo más viral y nuevo a lo demás;
    // el escritor cuenta la historia de corrido desde ahí (antes recibía la lista de datos y escribía una frase por dato, repitiendo la misma idea).
    let esquema = null;
    if (!corto && !lectura.temaCita && !(dirigido && dirigido.alcance === 'texto')) { const ES = require('../edl/esquemaGuion'), enc = ((lectura.encuadres || {}).encuadres || []).find(e => e.marco === lectura.encuadreAplicado);
      // sin mapa del par: una sola vez por noticia, el gemelo (--desde copia la lectura) usa el mismo esquema. Con mapa, cada uno el suyo y cada uno abre con
      // lo más vendedor de SUS datos (2026-12-27: ninguno tiene que abrir con la noticia)
      const n0 = H.length, kE = mapaP ? 'esquema' + ladoPar : 'esquema'; esquema = lectura[kE] && lectura[kE].n === n0 ? lectura[kE] : await ES.armar(H, { indicacion: enc ? enc.instruccion : '' });
      if (esquema) lectura[kE] = { ...esquema, n: n0 };
      if (esquema) { H = ES.conGrupos(H, esquema); if (!mapaP) lectura.hechos = H; log(`Esquema: ${esquema.ideas.length} ideas de ${H.filter(h => !h.contexto && !h.comentario).length} datos → ${esquema.ideas.map((x, k) => `${k + 1}) ${x.idea.slice(0, 60)}`).join(' · ')}`); }
      else log('Esquema: no se armó (pocos datos o sin modelo); se escribe con la lista de datos'); }
    const GEM = require('../edl/gemelos'), notaGemelo = [evitar ? GEM.nota(evitar, H, { mismaApertura: Boolean(esquema) && (!mapaP || mapaP.compartidos > 0) }) : '', MP.nota(lectura.hechos, mapaP, ladoPar)].filter(Boolean).join('\n\n');
    const escribir = async nota => {
      // lo de los clips va en el material: el campo de indicaciones se corta a 400 caracteres y se perdía la mitad
      const material = pauta.bloqueMaterial(cronica, H, [nota, notaGemelo].filter(Boolean).join('\n\n'), { corto, esquema }) + (ctxP.antecedentes.length || ctxP.lecturas.length ? '\n\n' + CP.bloque(ctxP, { gemelo: Boolean(desde), persona: protas[0] }) : '') + ((lectura.comentariosTema || []).length ? '\n\n=== ' + require('../envivo/comentarios').paraGuion(lectura.comentariosTema).replace('en la fuente', 'en YouTube sobre este mismo hecho') + '\n=== FIN ===' : '') + (citaPedido && citaPedido.instruccion ? `

=== CÓMO ENTRAN LOS CLIPS ORIGINALES (OBLIGATORIO, manda sobre la estructura; no es contenido) ===
${citaPedido.instruccion}
=== FIN ===` : '');
      const instrGuion = [instruccionUsuario, ficha && ficha.sesgo].filter(Boolean).join(' ');
      return dos ? gemini.escribirGuionEnDosTiempos(material, null, null, [], evitar, 'grafo', instrGuion) : gemini.escribirGuion(material, null, null, [], evitar, 'grafo', instrGuion, objUsado);
    };
    const anterior = dirigido && dirigido.alcance === 'tema' ? `GUION ANTERIOR (la dueña pidió cambiarlo con sus indicaciones; conserva solo lo que siga sirviendo):\n${dirigido.anterior}` : '', porTexto = dirigido && dirigido.alcance === 'texto';
    let script = porTexto ? dirigido.script : await escribir(anterior), prob = pauta.problemas(script, H, base, { maxPalabras, corto });
    log(`Guion 1: ${contarPalabras(script)} palabras · datos cubiertos ${Math.round(prob.cobertura.pct * 100)}% · ${prob.ok ? 'sin invenciones' : 'PROBLEMAS: ' + prob.lista.join(' ; ')}`);
    if (porTexto) { const malos = [...prob.inventados.numeros, ...prob.inventados.nombres]; // dirigido: su pedido manda sobre largo y estilo; solo se corrige lo inventado
      if (malos.length) { const r = await DG.reescribir({ script, direccion, hechos: H, titulo: dirigido.g0.titulo, clips: citaPedido && citaPedido.instruccion, nota: `CORRIGE: esto no está en los DATOS, quítalo sin cambiar lo demás: ${malos.join(', ')}` }); if (r.script) { script = r.script; log(`  quitado por no estar en los datos: ${malos.join(', ')}`); } } }
    else if (!prob.ok) {
      const script2 = await escribir([pauta.notaDeCorreccion(prob), anterior].filter(Boolean).join('\n\n')), prob2 = pauta.problemas(script2, H, base, { maxPalabras, corto });
      log(`Guion 2: ${contarPalabras(script2)} palabras · datos cubiertos ${Math.round(prob2.cobertura.pct * 100)}% · ${prob2.ok ? 'sin invenciones' : 'PROBLEMAS: ' + prob2.lista.join(' ; ')}`);
      const largo2 = contarPalabras(script2) <= Math.round(objUsado.max * 1.25); // un reintento que revienta el largo no sirve aunque cubra todo
      if (largo2 && prob2.lista.length <= prob.lista.length && prob2.cobertura.pct >= prob.cobertura.pct - 0.05) { script = script2; prob = prob2; } else log('  se conserva el guion 1 (el 2 no mejoró o se pasó de largo)');
    }
    // 3c) revisión de siempre (menores, léxico, afirmaciones sin respaldo) contra TODOS los datos, no solo la crónica comprimida
    const contra = lectura.temaCita ? null : base; // con tema, la auditoría la hace temaCita.revisar: esta borraba el comentario general por «sin respaldo»
    const rev = await require('../revisionGuion').revisar(script, contra);
    (rev.avisos || []).forEach(a => log('  AVISO de revisión:', typeof a === 'string' ? a : JSON.stringify(a)));
    script = rev.guion;
    if ((rev.cambios || []).length) { const rev2 = await require('../revisionGuion').revisar(script, contra); script = rev2.guion; rev.cambios = [...rev.cambios, ...(rev2.cambios || [])]; log(`  segunda pasada de revisión: ${(rev2.cambios || []).length} cambio(s)`); }
    if (lectura.temaCita) { try { const rt = await require('../envivo/temaCita').revisar(script, lectura.temaCita, { indicaciones: instruccionUsuario, antecedentes: ctxP.antecedentes }); script = rt.script; rt.cambios.forEach(c => log(`  Fuera del tema: «${c.antes}» → ${c.nueva ? `«${c.nueva}»` : 'quitada'} (${c.motivo})`)); rev.cambios = [...(rev.cambios || []), ...rt.cambios.map(c => ({ antes: c.antes, despues: c.nueva, motivo: 'tema: ' + c.motivo }))]; } catch (e) { log('  no se pudo revisar el tema frase por frase: ' + String(e.message).slice(0, 100)); } }
    try { const nr = await require('../edl/nombresRepetidos').variar(script, lectura.acta.personas); if (nr.antes.length) log(`  Nombres repetidos (${nr.antes.map(x => `${x.nombre} en ${x.frases} frases`).join(', ')}): ${nr.cambiado ? 'guion suavizado' : 'queda igual, ' + nr.motivo}`); script = nr.script; } catch (e) { log('  no se pudo revisar la repetición de nombres: ' + String(e.message).slice(0, 100)); }
    // 3c-bis) aviso de tiempo (SIN llamadas extra): cuánto durará la voz según la calibración. Si el guion sale largo, la lección está en largos.js (se pide menos desde el primer pase).
    { const DU = require('../edl/duracionEstimada'), est = DU.estimar(script); log(`Duración estimada de la voz: ${est.toFixed(0)} s (tope del video ${DU.LIMITE_VIDEO} s)${est > DU.LIMITE_VIDEO - DU.COLA ? ' ⚠ pasa el tope: el video respetará la narración completa' : ''}`); }
    const bienEscrito = t => (citaPedido && citaPedido.grafias ? require('../envivo/voces').corregirGrafias(t, citaPedido.grafias) : t); // nombres propios como los escribe la dueña
    script = bienEscrito(script);
    if (citaPedido && citaPedido.momento) { const m = require('../envivo/noticiaCita').asegurarMomento(script, citaPedido); if (m.cambiado) { script = m.script; log(`  Cita coyuntural: el guion no la ubicaba; se agregó «${citaPedido.momento}»`); } }
    if (partes) { const { tr, cita } = require('../envivo/noticiaCita').datosCita(path.join(DM, 'en-vivos', path.basename(citaPedido.envivo)), citaPedido.id), q = require('../envivo/partesCita').quitarEco(script, tr.palabras.filter(p => p.s > cita.t0 - 180 && p.e < cita.t1 + 180).map(p => p.w).join(' ')); script = q.script; q.fuera.forEach(t => log(`  Frase quitada (copiaba la transcripción): «${t}»`)); }
    if (partes) { const ac = require('../envivo/partesCita').asegurarCierre(script); if (ac.cambiado) { script = ac.script; log('  Cierre ajustado: la última frase deja servido el remate'); } }
    // Con cita: las revisiones quitan frases y el guion puede quedar corto. Voz estimada + clips tiene que pasar el minuto (mínimo para monetizar).
    if (partes) { const DU = require('../edl/duracionEstimada'), PC = require('../envivo/partesCita'), falta = 64 - (DU.estimar(script) + PC.segundosClips(partes)); // 64: el estimador se pasa ~8 % (33 s estimados, 30,5 reales)
      if (falta > 0) { const meta = contarPalabras(script) + Math.ceil(falta * 2.7) + 8; log(`Guion corto: voz + clips ≈ ${Math.round(64 - falta)} s, no llega al minuto; se pide de ${meta} palabras`);
        let s2 = await escribir(`EL GUION ANTERIOR QUEDÓ CORTO: el video no llega al minuto. Escribe uno de AL MENOS ${meta} palabras con más DATOS de los que tienes (sin rellenar con frases vacías y sin inventar). Mismas reglas de los clips.\n\nGUION ANTERIOR:\n${script}`);
        s2 = (await require('../revisionGuion').revisar(s2, contra)).guion; s2 = bienEscrito(PC.asegurarCierre(s2).script);
        const p2 = pauta.problemas(s2, H, base, { maxPalabras: Math.round(maxPalabras * 1.3), corto });
        if (DU.estimar(s2) > DU.estimar(script) && p2.inventados.numeros.length + p2.inventados.nombres.length === 0) { script = s2; log(`  alargado a ${contarPalabras(script)} palabras (≈ ${Math.round(DU.estimar(script) + PC.segundosClips(partes))} s con los clips)`); } else log('  el guion alargado no sirvió (inventaba o no creció): queda el anterior'); } }
    else if (citaPedido) { const ad = require('../envivo/noticiaCita').asegurarDosPuntos(script, { texto: citaPedido.texto || '' }); if (ad.cambiado) { script = ad.script; log(`  Cita: el guion no la presentaba con ':'; se agregó «así lo contó:» (${ad.motivo})`); } }
    // Gemelo: si igual se parece al del canal hermano (sin modelo: esqueleto + frases repetidas), UN reintento. Se acepta si se parece menos, no inventa y no acorta el video.
    if (evitar && !porTexto) { const raz = GEM.parecido(script, evitar, H, { mismaApertura: Boolean(esquema) && (!mapaP || mapaP.compartidos > 0) });
      if (raz.length) { log(`Se parece al gemelo: ${raz.join('; ')}; se reescribe`);
        let s2 = await escribir(`TU GUION SE PARECE DEMASIADO AL DEL OTRO CANAL: ${raz.join('; ')}. Reescríbelo entero para que no se parezca en nada (otro arranque, otro orden, otro comentario, otra frase antes del clip), con los mismos datos y el mismo largo.\n\nTU GUION ANTERIOR:\n${script}`);
        s2 = (await require('../revisionGuion').revisar(s2, contra)).guion; s2 = bienEscrito(s2);
        if (partes) s2 = require('../envivo/partesCita').asegurarCierre(s2).script; else if (citaPedido) s2 = require('../envivo/noticiaCita').asegurarDosPuntos(s2, { texto: citaPedido.texto || '' }).script;
        const r2 = GEM.parecido(s2, evitar, H, { mismaApertura: Boolean(esquema) && (!mapaP || mapaP.compartidos > 0) }), p2 = pauta.problemas(s2, H, base, { maxPalabras: Math.round(maxPalabras * 1.3), corto }), DU = require('../edl/duracionEstimada');
        const largoOk = !partes || DU.estimar(s2) + require('../envivo/partesCita').segundosClips(partes) >= Math.min(64, DU.estimar(script) + require('../envivo/partesCita').segundosClips(partes) - 2);
        if (r2.length < raz.length && largoOk && p2.inventados.numeros.length + p2.inventados.nombres.length === 0) { script = s2; log(`  reescrito${r2.length ? ' (aún: ' + r2.join('; ') + ')' : ': ya no se parece'}`); } else log(`  se conserva el anterior (el nuevo ${!largoOk ? 'acortaba el video' : r2.length >= raz.length ? 'se parecía igual' : 'inventaba'})`); } }
    { const ll = require('../edl/lenguajeLlano').llano(script); if (ll.cambios.length) { script = ll.script; log(`  Lenguaje llano: ${ll.cambios.join(' · ')}`); } }
    { const d = pauta.quitarDuplicadas(script); if (d.quitadas.length) { script = d.script; log(`  frase repetida quitada: ${d.quitadas.map(x => '«' + x.slice(0, 60) + '»').join(' · ')}`); } }
    // misma idea con otras palabras (lo de arriba solo ve palabras iguales): un modelo barato señala qué frase sobra y se quita aquí, sin reescribir
    if (!porTexto) { try { const ir = await require('../edl/ideasRepetidas').quitar(script, { hechos: H }); if (ir.quitadas.length) { script = ir.script; log(`  Idea repetida quitada (${ir.ideas.join(' · ')}): ${ir.quitadas.map(x => '«' + x.slice(0, 70) + '»').join(' · ')}`); } else if (ir.motivo) log('  ideas repetidas: ' + ir.motivo); } catch (e) { log('  ideas repetidas: no se revisó (' + String(e.message).slice(0, 80) + ')'); } }
    const final = pauta.problemas(script, H, base, { maxPalabras, corto });
    // 3d) frases con rol y hechos para el director
    const { guionABeats } = require('../edl/guionABeats'), b = await guionABeats(script, cronica, { hechosDados: H });
    b.avisos.forEach(a => log('  puente:', a));
    const desc = bienEscrito(String(lectura.cronica.descripcion || '')), tags = desc.match(/#\S+/g) || [];
    g = { hechos: b.hechos, beats: b.beats, script, origen: `automático: grafo + pauta de datos + revisión + puente (${b.origen})`, canal, objetivo: objetivo.id, palabras: contarPalabras(script),
      personas: (lectura.acta.personas || []).map(nombre => ({ nombre, rol: 'persona mencionada en la noticia' })), titulo: bienEscrito(lectura.cronica.titulo), descripcion: desc.replace(/#\S+/g, '').trim(), hashtags: require('../canales').sumarHashtags(tags, ficha), cambiosRevision: rev.cambios || [], ...(citaPedido ? { cita: citaPedido } : {}),
      control: { datosCubiertosPct: Math.round(final.cobertura.pct * 100), faltan: final.cobertura.faltan.map(f => f.texto), posiblesInventos: [...final.inventados.numeros, ...final.inventados.nombres] } };
    if (porTexto) { const a = dirigido.g0; Object.assign(g, { titulo: bienEscrito(dirigido.titulo || a.titulo), descripcion: bienEscrito(dirigido.descripcion || a.descripcion), hashtags: a.hashtags, ...(a.tituloPropio ? { tituloPropio: true } : {}) }); }
    if (final.lista.length) log('  ATENCIÓN tras la revisión:', final.lista.join(' ; '));
    fs.writeFileSync(path.join(dir, 'lectura.json'), JSON.stringify(lectura, null, 1)); require('../edl/horas').horasEnGuion(g); fs.writeFileSync(fGuion, JSON.stringify(g, null, 2)); if (dirigido) DG.listo(dir);
    log(`Guion: ${g.palabras} palabras, ${g.beats.length} frases → ${path.relative(RAIZ, fGuion)}`);
    // Puntaje ciego (EXPERIMENTAL, solo se registra): una llamada barata con la rúbrica fija. NO decide nada; sirve para compararlo luego con las vistas reales (scripts/probar-puntaje.js).
    if (!bandera('--sin-puntaje')) {
      try { const pg = await require('../edl/puntajeGuion').puntuar(script); fs.writeFileSync(path.join(dir, 'puntaje.json'), JSON.stringify(pg, null, 1)); log(`Puntaje ciego del guion (experimental): ${pg.total}/10${pg.plantillasDetectadas.length ? ` · ${pg.plantillasDetectadas.length} frase(s) de plantilla` : ''}${pg.resumen ? ' · ' + pg.resumen : ''}`); }
      catch (e) { log('(puntaje ciego no disponible: ' + String(e.message).slice(0, 80) + ')'); }
    }
  } else {
    log(`Guion ya escrito (${g.palabras} palabras); se reutiliza`);
    if (!g.personas && lectura.acta) { g.personas = (lectura.acta.personas || []).map(nombre => ({ nombre, rol: 'persona mencionada en la noticia' })); fs.writeFileSync(fGuion, JSON.stringify(g, null, 2)); }
  }
  // Gemelo: título y descripción propios (la lectura compartida los trae iguales a los del hermano). Solo una vez; se anota en el guion.
  if (desde && !g.tituloPropio) {
    try {
      const gh = JSON.parse(fs.readFileSync(path.join(DM, 'noticias', desde, 'guion.json'), 'utf8'));
      if (gh.titulo && g.titulo === gh.titulo) {
        const tg = await require('../edl/tituloGemelo').generar({ script: g.script, original: { titulo: gh.titulo, descripcion: gh.descripcion || '' }, sesgo: ficha ? ficha.sesgo : '' });
        if (tg) { g.tituloHeredado = g.titulo; g.titulo = tg.titulo; g.descripcion = tg.descripcion; g.tituloPropio = true; fs.writeFileSync(fGuion, JSON.stringify(g, null, 2)); log(`Gemelo: título propio → "${g.titulo}"`); }
        else log('Gemelo: no se pudo generar un título distinto; se conserva el heredado');
      } else g.tituloPropio = true;
    } catch (e) { log('Gemelo: sin título propio (' + String(e.message).slice(0, 80) + ')'); }
  }
  // Trozos del propio episodio para ilustrar al narrador (local, gratis; una vez por cita)
  let episodio = null;
  if (g.cita) {
    try {
      const dE = path.join(DM, 'en-vivos', path.basename(g.cita.envivo)), { cita, tr, fuente } = require('../envivo/noticiaCita').datosCita(dE, g.cita.id), ps = g.cita.partes ? [g.cita.partes.gancho, g.cita.partes.contexto, g.cita.partes.remate].filter(Boolean) : [cita];
      log('Tomas del episodio (en la PC, gratis)…');
      // dónde pasa en el directo lo que cuenta cada frase (el guion parafrasea: las palabras literales casi nunca coinciden); una llamada barata
      const momentos = fuente.tipo === 'podcast' ? null : await require('../envivo/momentos').momentoPorFrase(tr.palabras, g.beats.map(b => b.frase), { log }).catch(e => { log('  momentos del en vivo: ' + String(e.message).slice(0, 100)); return null; });
      episodio = require('../envivo/episodio').preparar(dE, g.cita.id, { cita, palabras: tr.palabras, fuente, partes: ps, beats: g.beats, momentos, personas: [g.cita.persona, fuente.nombre, ...(lectura.acta.personas || [])].filter(Boolean), log });
      if (episodio) log(`  ${episodio.tomas} toma(s)${episodio.escenas ? ` y ${episodio.escenas} escena(s)` : ''} en «Del episodio»${episodio.reutilizada ? ' (ya estaban)' : ''}`); else log('  sin tomas seguras de quien habla: no se ofrece «Del episodio»');
    } catch (e) { log('  sin tomas del episodio: ' + String(e.message).slice(0, 120)); }
  }
  if (bandera('--hasta-guion')) { log('\nSe detiene en el guion (--hasta-guion). Revísalo/edítalo y vuelve a correr sin la bandera para seguir.\n\n' + g.script); return; }

  // ---- 4) voz + tiempos por palabra (ElevenLabs) — se paga una vez por guion
  let carpeta = arg('--carpeta', null);
  // Carpetas aprobadas a mano en la pestaña Crear video (carpetas.json): mandan sobre la detección automática.
  const fAprob = path.join(dir, 'carpetas.json'); let aprobadas = null; try { aprobadas = JSON.parse(fs.readFileSync(fAprob, 'utf8')); } catch { /* sin aprobación: todo automático como siempre */ }
  if (aprobadas && aprobadas.protagonista && aprobadas.protagonista.carpeta) { carpeta = aprobadas.protagonista.carpeta; log(`CARPETA aprobada a mano: ${carpeta}${(aprobadas.otras || []).length ? ' + otras: ' + aprobadas.otras.map(o => o.carpeta).join(', ') : ''}`); }
  if (!carpeta || carpeta === 'auto') { // detección automática: la persona de la noticia que tiene carpeta en Drive (la más mencionada)
    const A = require('../edl/carpetaAuto'); let nombres;
    try { nombres = Object.keys(await require('../drive').obtenerCarpetasFamosos()); } catch (e) { throw new Error('No pude leer las carpetas de Drive para detectar al artista (' + String(e.message).slice(0, 80) + '). Elige la carpeta a mano.'); }
    const al = require('../edl/aliasPersonas').cargar().alias; let r = A.elegir(lectura, nombres, { alias: al });
    if (episodio) { const PR = require('../edl/propuestaCarpetas'), q = PR.conCita(PR.proponer({ guion: g, lectura, carpetas: nombres, alias: al }), { persona: g.cita.persona, episodio: episodio.tomas >= 4 ? episodio.carpeta : null, carpetas: nombres, alias: al }).protagonista; if (q) r = { carpeta: q.carpeta, persona: g.cita.persona || 'la cita', confianza: q.motivo, menciones: 1, otras: [] }; }
    if (!r) throw new Error(`No encontré en Drive una carpeta para ninguna de las personas de la noticia (${(lectura.acta.personas || []).join(', ') || 'ninguna'}). Elige la carpeta a mano; la lectura y el guion ya hechos se reutilizan.`);
    carpeta = r.carpeta; log(`CARPETA automática: ${carpeta} (por "${r.persona}", coincidencia ${r.confianza}, ${r.menciones} menciones${r.otras.length ? '; otras posibles: ' + r.otras.map(o => o.carpeta).join(', ') : ''})`);
  }
  // La voz lleva la fecha de cuando se generó: al rehacer un video otro día se reutiliza la que ya existe (no se vuelve a pagar ElevenLabs).
  const voces = fs.existsSync(path.join(DM, 'audios')) ? fs.readdirSync(path.join(DM, 'audios')).filter(f => f.endsWith(` ${nombre}.mp3`) && /^\d{4}-\d{2}-\d{2} /.test(f)).sort() : [];
  const audio = arg('--audio', path.join(DM, 'audios', voces.length && !rehacer ? voces[voces.length - 1] : `${new Date().toISOString().slice(0, 10)} ${nombre}.mp3`));
  const correr = (script, a) => { const r = spawnSync(process.execPath, [path.join(__dirname, script), ...a], { stdio: 'inherit', cwd: RAIZ, env: { ...process.env, ...(ficha && ficha.vozId ? { ELEVENLABS_VOICE_ID: ficha.vozId } : {}) } }); if (r.status !== 0) throw new Error(`${script} falló (código ${r.status})`); };
  if (fs.existsSync(audio) && fs.existsSync(fPal) && !rehacer) log('Voz ya generada; se reutiliza');
  else if (!rehacer && await require('../edl/vozPrevia').promover(dir, g, { canal, audio, palabras: fPal, toca: require('../vozLocal').toca(g, canal), log })) log('Voz: se usa la voz gratis que escuchaste al aprobar el guion (no se lee dos veces)');
  else { log(`Voz: ${g.script.length} caracteres…`); correr('noticia-voz.js', ['--canal', canal, '--guion', fGuion, '--audio', audio, '--palabras', fPal]); }

  // Gemelos: la portada del otro canal NO debe usar la misma foto. `render.json` recuerda de cuál video se hizo el gemelo (`desde`) para que también valga al re-renderizar.
  const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  // (los gemelos hechos antes de que se guardara `desde` se reconocen por el nombre: <video>-<clave del canal hermano>)
  const porNombre = (nombre.match(/^(gestor-.+?)-[a-z0-9]+$/) || [])[1], baseExiste = porNombre && fs.existsSync(path.join(DM, 'noticias', porNombre, 'lectura.json'));
  const desdeEfectivo = desde || (leerJ(path.join(DM, 'noticias', nombre, 'render.json')) || {}).desde || (baseExiste ? porNombre : null);
  const hermanos = (() => { try { return fs.readdirSync(path.join(DM, 'noticias')).filter(d => d !== nombre && ((leerJ(path.join(DM, 'noticias', d, 'render.json')) || {}).desde === (desdeEfectivo || nombre) || d === desdeEfectivo || (!desdeEfectivo && d.startsWith(nombre + '-')))); } catch { return []; } })();
  if (desdeEfectivo && process.env.GEMELO_VARIANTE !== '0') { process.env.GEMELO_VARIANTE = '1'; log('Gemelo: tomas en espejo y con otro acercamiento; la cita más rápida y más cerca (edl/varianteGemelo.js)'); }
  const excluirPortada = hermanos.map(d => (leerJ(path.join(DM, 'noticias', d, 'portada.json')) || {}).clipId).filter(Boolean);
  if (excluirPortada.length) log(`Portada: se evita la foto del video hermano (${excluirPortada.join(', ')})`);
  try { fs.writeFileSync(path.join(DM, 'noticias', nombre, 'render.json'), JSON.stringify({ carpeta, canal, ...(desdeEfectivo ? { desde: desdeEfectivo } : {}), actualizado: new Date().toISOString() }, null, 1)); } catch { /* opcional: sin esto el re-render detecta la carpeta solo */ }
  // ---- 5) director + ensamblador + render (motor sin muñeco). Mínimo de 60 s, salvo un guion corto de antes (al re-renderizarlo quedaría medio minuto de pura música).
  const salida = arg('--salida', path.join(DM, 'renders', `${nombre}.mp4`));
  // Corto = guion de ANTES del 2026-12-08 (desde ahí todo canal pasa el minuto). Un guion nuevo que salió corto igual se completa a 62,4 s con música y tomas.
  const fechaGuion = (nombre.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || (() => { try { return fs.statSync(fGuion).birthtime.toISOString().slice(0, 10); } catch { return ''; } })();
  const guionCorto = contarPalabras(g.script) < 120 && fechaGuion < '2026-12-08', minimo = guionCorto || (g.cita && g.cita.partes) ? ['--minimo', '0'] : []; // con la cita en partes el video termina en el remate: sin cola de relleno
  // Índice del artista (primera vez: baja, etiqueta con Gemini y mide SOLO los clips sin etiqueta; después no hace nada). Va ANTES de medir: una carpeta nueva todavía no tiene lista de clips.
  spawnSync(process.execPath, [path.join(__dirname, 'biblioteca-indexar-nuevos.js'), carpeta], { stdio: 'inherit', cwd: RAIZ });
  if (fs.existsSync(path.join(DM, 'biblioteca', carpeta + '.clips.json'))) { // si el índice no se pudo armar (sin Drive), se sigue sin medir en vez de caerse
    try { const py = require('../herramientas/python').pyRostros(), p = require('child_process').spawnSync(py.cmd, [...py.pre, path.join(__dirname, 'rostros-clips.py'), carpeta], { stdio: 'inherit', cwd: RAIZ }); if (p.status !== 0) log('(rostros locales no disponibles: se usan los del modelo)'); } catch { log('(sin python: se usan los rostros del modelo)'); }
    try { correr('calidad-clips.js', [carpeta]); } catch (e) { log('(no se pudo medir la calidad: ' + e.message + ')'); } // mide los clips nuevos (gratis, reanuda: no repite los ya medidos)
  }
  correr('video-narrativo.js', ['--guion', fGuion, '--palabras', fPal, '--audio', audio, '--carpeta', carpeta, '--canal', canal, ...(require('../envivo/episodio').es(carpeta) && g.cita && g.cita.persona ? ['--protagonista', g.cita.persona] : []), '--sin-muneco', '--salida', salida, ...minimo, ...(excluirPortada.length ? ['--portada-excluir', excluirPortada.join(',')] : []), ...(aprobadas ? ['--carpetas-aprobadas', fAprob] : []), ...(fs.existsSync(path.join(dir, 'distribucion.json')) ? ['--distribucion', path.join(dir, 'distribucion.json')] : []), ...(ficha && ficha.tonoMusica !== 'auto' && !extra.includes('--tono') ? ['--tono', ficha.tonoMusica] : []), ...extra]);
  if (g.cita) correr('insertar-cita.js', ['--guion', fGuion, '--palabras', fPal, '--video', salida]); // la cita del en vivo con su audio original, tras la frase que la presenta
  // ---- 6) juez: una mirada barata (1 llamada, 1 imagen) a lo que se ve mal. Nunca rompe el flujo; --sin-juez lo salta.
  if (!bandera('--sin-juez') && !process.env.SIN_JUEZ) {
    try { await require('../edl/juezVideo').juzgar({ video: salida, guion: g, dir, minimo: guionCorto ? 0 : 60, log }); }
    catch (e) { log('(el juez no pudo revisar el video: ' + String(e.message).slice(0, 100) + ')'); }
  }
  log(`\nListo: ${salida}\nTítulo: ${g.titulo}\nDescripción: ${g.descripcion || ''}\n${(g.hashtags || []).join(' ')}`);
})().catch(e => {
  console.error('FALLO', e.message);
  // Si falla la reescritura que pidió la dueña, el guion que tenía vuelve y sigue por aprobar, con el aviso.
  const n = arg('--nombre', null), d = n && path.join(DM, 'noticias', n), DG = require('../edl/dirigirGuion');
  if (d && bandera('--hasta-guion') && DG.pendiente(d)) { DG.volver(d, { error: String(e.message).slice(0, 200) }); console.log('El guion quedó como estaba.'); process.exit(0); }
  process.exit(1);
});
