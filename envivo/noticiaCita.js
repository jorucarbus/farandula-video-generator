// Etapa 3: noticia alrededor de una cita de un en vivo.
// El guion se escribe con una frase que PRESENTA la cita y termina en dos puntos (:); la cita no va en el texto de la voz.
// El video narrativo se renderiza como siempre (voz, tomas, subtítulos y gráficos con sus tiempos intactos) y después se
// EMPALMA el clip de la cita con su audio original justo después de esos dos puntos: la narración se corre, no se tapa.
// Es la única toma que puede pasar de 3 s (excepción aprobada). Durante la cita: el video del en vivo a lo ancho sobre su
// propio fondo desenfocado, rótulo «EN VIVO · nombre» y subtítulos con lo que dice la persona (palabras de Whisper).
const fs = require('fs');
const path = require('path');
const VOC = require('./voces');
const { palabrasDeGuion, alinearPalabras } = require('../edl/tiemposPalabras');

const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ');
const VACIAS = new Set('que de la el los las y a en un una por con para no se lo su es al del mi me yo nos le si ya mas pero como muy todo esto eso ese esa'.split(' '));
const contenido = t => new Set(norm(t).split(/\s+/).filter(w => w.length > 3 && !VACIAS.has(w)).map(w => w.slice(0, 5))); // raíz corta: «lloró» ~ «llorando»

const MESES = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const fechaLarga = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${Number(m[3])} de ${MESES[m[2] - 1]} de ${m[1]}` : ''; };
const esPodcast = f => Boolean(f && f.tipo === 'podcast');
// Podcast: la fecha del episodio NO se cuenta por defecto (decisión de la dueña: una anécdota o un chiste valen igual hoy). Solo si la cita es
// coyuntural y el episodio ya no es reciente se ubica en su momento. Devuelve 'sin fecha' o 'ubicar'.
const DIAS_RECIENTE = 14;
const temporalidad = (cita, f, ahora = Date.now()) => (cita.tiempo === 'coyuntural' && fechaLarga(f.publicado) && ahora - Date.parse(f.publicado) > DIAS_RECIENTE * 864e5 ? 'ubicar' : 'sin fecha');
const mesAnio = iso => fechaLarga(iso).replace(/^\d+ de /, '');
const SIN_ACTUALIDAD = 'No inventes actualidad: nada de "hoy", "ayer", "recién", "acaba de decir", "última hora" ni "en vivo".';
// Lo que ubica una cita coyuntural vieja: «cuando esperaba a su bebé» (del análisis) o «en noviembre de 2026». '' si no hace falta.
// Solo sirve si habla de quien dice la cita: «cuando el influencer se hizo famoso» es de otra persona y ubicaría mal (entonces, mes y año).
const propio = m => (m && !/^cuando (el|la|los|las|un|una|su|sus)\s/i.test(m) ? m : '');
const momentoDe = (cita, f, ahora) => (esPodcast(f) && temporalidad(cita, f, ahora) === 'ubicar' ? propio(cita.momento) || `en ${mesAnio(f.publicado)}` : '');
// El guionista suele ignorar la orden de ubicarla: si el guion no lo hace, se agrega junto al nombre del podcast (o como frase antes de la
// que presenta la cita). Corre antes de la voz y de la aprobación, sin costo.
function asegurarMomento(script, { momento, podcast }) {
  const s = String(script || '').normalize('NFC'); podcast = podcast && podcast.normalize('NFC'); if (!momento) return { script: s, cambiado: false };
  const ubicada = new RegExp(`\\b(en (ese|aquel) (entonces|momento|tiempo)|por (entonces|esos días|esas fechas)|en (esa|aquella) época|cuando (recién|apenas|todavía|aún|acababa|estaba|esperaba|vivía|atravesaba|enfrentaba)|(${MESES.join('|')}) (de|del) \\d{4})(?![\\p{L}])`, 'iu');
  if (ubicada.test(s) || s.toLowerCase().includes(momento.toLowerCase())) return { script: s, cambiado: false };
  const i = podcast ? s.toLowerCase().indexOf(podcast.toLowerCase()) : -1;
  if (i >= 0) { let k = i + podcast.length; if (/["»”]/.test(s[k] || '')) k++; return { script: `${s.slice(0, k)}, ${momento}${/^\s+\S/.test(s.slice(k)) ? ',' : ''}${s.slice(k)}`, cambiado: true }; }
  const fr = s.match(/[^.!?:…]+[.!?:…]+["»”]?\s*|[^.!?:…]+$/g) || [], d = fr.findIndex(x => /:\s*$/.test(x)), p = d >= 0 ? d : Math.min(1, fr.length);
  return { script: [...fr.slice(0, p).map(x => x.trim()), `Fue ${momento}.`, ...fr.slice(p).map(x => x.trim())].join(' '), cambiado: true };
}
const reglaTiempo = (cita, f, ahora) => (temporalidad(cita, f, ahora) === 'ubicar'
  ? `Es una opinión de ese momento (${mesAnio(f.publicado)}): OBLIGATORIO ubicarla UNA vez, en la primera mitad, con una frase corta y natural que empiece con "cuando" o "en ese entonces" y use solo el contexto de la fuente (${propio(cita.momento) ? `por ejemplo «${cita.momento}»` : 'qué vivía entonces'}); si no hay contexto, di "en ${mesAnio(f.publicado)}". Cuenta la situación en pasado, no como algo que sigue ocurriendo. `
  : 'No menciones cuándo se dijo ni se publicó: sin fechas del episodio, sin "hace años" ni "en un episodio antiguo". ') + SIN_ACTUALIDAD;
// Rótulo sobre el clip: el podcast lleva el nombre del programa; el en vivo, quién habla.
const rotuloDe = (f, persona) => (esPodcast(f) ? `PODCAST · ${f.nombre || ''}` : `EN VIVO · ${persona || (f || {}).nombre || ''}`).replace(/ · $/, '');

// Texto para la lectura: cabecera + transcripción alrededor de la cita (la cita va marcada entre « »).
function textoFuente(tr, cita, { ventana = 600, maxCaracteres = 19000, persona = '', ahora } = {}) {
  const f = tr.fuente || {}, pal = tr.palabras || [];
  const dentro = p => p.s >= cita.t0 - 0.05 && p.e <= cita.t1 + 0.05;
  let a = cita.t0 - ventana, b = cita.t1 + ventana, txt;
  for (;;) {
    const sel = pal.filter(p => p.s >= a && p.e <= b); let abierto = false, antes = null; const partes = [];
    for (const p of sel) {
      if (dentro(p) && !abierto) { partes.push('«'); abierto = true; }
      if (!dentro(p) && abierto) { partes.push('»'); abierto = false; }
      if (p.v ? !(antes && VOC.mismaVoz(antes, p)) : antes) partes.push(p.v ? `[${VOC.etiqueta(p)}]` : '[sin separar]');
      antes = p.v ? p : null;
      partes.push(p.w);
    }
    if (abierto) partes.push('»');
    txt = partes.join(' ').replace(/« /g, '«').replace(/ »/g, '»');
    if (txt.length <= maxCaracteres || ventana < 30) break;
    ventana = Math.floor(ventana * 0.75); a = cita.t0 - ventana; b = cita.t1 + ventana;
  }
  if (esPodcast(f)) {
    const conVoces = pal.some(p => p.v), dialogo = conVoces && VOC.esDialogo(VOC.turnos(VOC.deCita(pal, cita)));
    const cuando = temporalidad(cita, f, ahora) === 'ubicar' ? mesAnio(f.publicado) : '';
    return `Transcripción automática (puede tener errores de oído en nombres) del podcast "${f.nombre}"${f.titulo ? `, episodio "${f.titulo}"` : ''}${cuando ? `, de ${cuando}` : ''}. ${reglaTiempo(cita, f, ahora)} ` +
      (conVoces ? 'Conversan varias personas. Quién habla va entre corchetes antes de cada parte: [nombre]; [Voz A], [Voz B] = persona sin identificar; [¿?] = no se distingue; [sin separar] = no se sabe quién. Atribuye a cada persona SOLO lo que va tras su nombre; lo demás no se lo atribuyas a nadie con nombre. '
        : 'Conversan varias personas y el texto NO separa quién habla: no atribuyas a nadie una frase si no es evidente. ') +
      `Lo que está entre « » ${dialogo ? `es un diálogo${persona ? ` donde lo principal lo dice ${persona}` : ''}` : `lo dijo ${persona || 'una de las personas del episodio'}`} y es la frase destacada que se mostrará en el video.\n\n${txt}`;
  }
  const fecha = (tr.creado || f.fecha || '').slice(0, 10);
  return `Transcripción automática (puede tener errores de oído en nombres) del en vivo de ${f.nombre || 'la persona'}${f.titulo ? ` titulado "${f.titulo}"` : ''}${fecha ? `, ${fecha}` : ''}. ${f.momento ? `Pasó el ${fechaLarga(f.momento)}: no digas "hoy", "anoche", "acaba de" ni "en este momento". ` : ''}Lo que está entre « » es la frase destacada que se mostrará en el video.\n\n${txt}`;
}

// Lo que se le pide al guionista (va junto a las indicaciones del canal). ts = turnos de la cita si las voces están separadas.
function instruccionCita(cita, persona, f = null, ahora, ts = []) {
  const t = String(cita.texto || '').replace(/\s+/g, ' ').trim(), corto = t.length > 260 ? t.slice(0, 257) + '…' : t;
  const dialogo = VOC.esDialogo(ts), lineas = ts.map(x => `${x.n || (x.v === '-' ? 'alguien' : 'otra persona')}: «${x.texto}»`).join(' / ');
  return (dialogo ? `En el video se insertará un clip con este diálogo del podcast ${f.nombre}, donde lo principal lo dice ${persona || 'una persona'}: ${lineas.length > 700 ? lineas.slice(0, 697) + '…' : lineas}. Atribuye a cada persona solo lo suyo; lo que dice «alguien» u «otra persona» no se lo atribuyas a nadie con nombre. `
    : `En el video se insertará un clip donde ${persona || 'la persona'} dice textualmente ${esPodcast(f) ? `en el podcast ${f.nombre}` : 'en su en vivo'}: «${corto}». `) +
    (esPodcast(f) ? `Di que ${dialogo ? 'fue' : 'lo contó'} en el podcast ${f.nombre}. ${reglaTiempo(cita, f, ahora)} ` : '') +
    'Escribe UNA frase que presente ese clip y termine en dos puntos (:), justo antes de que suene; NO escribas ni parafrasees la cita en el guion. ' +
    'Después de los dos puntos sigue la historia retomando lo que acaba de decir. Usa los dos puntos solo en esa frase.';
}

// Dónde entra la cita en el guion: tras la primera frase que termina en ':'; si no hay, tras la frase que más se parece a la
// cita (nunca después de la última, para que haya retoma). Devuelve { caracter, palabrasAntes, motivo }.
function puntoDeInsercion(script, cita) {
  const s = String(script || ''), frases = []; let m, re = /[^.!?:…]+[.!?:…]+["»”]?\s*|[^.!?:…]+$/g;
  while ((m = re.exec(s))) if (m[0].trim()) frases.push({ texto: m[0], fin: m.index + m[0].length });
  if (!frases.length) return { caracter: 0, palabrasAntes: 0, motivo: 'guion vacío: al inicio' };
  if (Number.isInteger(cita.caracter) && cita.caracter > 0 && cita.caracter <= s.length) { const c = cita.caracter; return { caracter: c, palabrasAntes: palabrasDeGuion(s.slice(0, c)).length, motivo: 'donde lo marcaste' }; }
  const conDos = frases.findIndex(f => /:\s*$/.test(f.texto));
  let i, motivo;
  if (conDos >= 0 && conDos < frases.length - 1) { i = conDos; motivo = 'después de los dos puntos'; }
  else {
    const c = contenido(cita.texto); // solo lo que DICE (el nombre de la persona sale en casi todas las frases)
    let mejor = -1; i = 0;
    frases.slice(0, Math.max(1, frases.length - 1)).forEach((f, k) => { const w = contenido(f.texto); let n = 0; for (const x of w) if (c.has(x)) n++; if (n > mejor) { mejor = n; i = k; } });
    motivo = conDos === frases.length - 1 ? 'los dos puntos estaban al final: tras la frase más parecida a la cita' : 'sin dos puntos: tras la frase más parecida a la cita';
  }
  const caracter = frases[i].fin;
  return { caracter, palabrasAntes: palabrasDeGuion(s.slice(0, caracter)).length, motivo };
}

// Si el guion no trae la frase que presenta la cita (termina en ':'), se la arma sin gastar: a la frase más parecida a la cita
// se le agrega «y así lo contó:». Se corre ANTES de la voz, así la narración ya la dice. Devuelve { script, cambiado }.
function asegurarDosPuntos(script, cita) {
  const s = String(script || ''), p = puntoDeInsercion(s, cita);
  if (p.motivo === 'después de los dos puntos' || !p.caracter) return { script: s, cambiado: false, motivo: p.motivo };
  const antes = s.slice(0, p.caracter).replace(/\s+$/, ''), despues = s.slice(p.caracter).replace(/^\s+/, ''), resto = (despues ? ' ' + despues : '');
  const nuevo = /[.…]$/.test(antes) && !/\.\.\.$|…$/.test(antes) ? antes.replace(/\.$/, ', y así lo contó:') : antes + ' Así lo contó:';
  return { script: nuevo + resto, cambiado: true, motivo: p.motivo };
}

// Solo para MOSTRAR al aprobar: el guion con «[CITA]» donde entra el clip. Al aprobar se quita (quitarMarca).
const MARCA = '[CITA]';
function marcarCita(script, cita) { const p = puntoDeInsercion(script, cita || {}); return String(script).slice(0, p.caracter).replace(/\s+$/, '') + ' ' + MARCA + ' ' + String(script).slice(p.caracter).replace(/^\s+/, ''); }
const quitarMarca = t => String(t).replace(/\s*\[CITA\]\s*/gi, ' ').replace(/\s+/g, ' ').trim();

// Cita en 5 partes (envivo/partesCita.js): se marcan [GANCHO], [CONTEXTO] y [REMATE] con su texto. Sin partes, la [CITA] de siempre.
const guionMarcado = g => (!g.cita ? g.script : g.cita.partes ? require('./partesCita').marcar(g.script, g.cita.partes) : marcarCita(g.script, g.cita));
// Texto que devuelve la dueña → { script sin marcas, cita con las posiciones nuevas (null si no hay cambio de lugar que anotar) }
function leerGuionMarcado(crudo, cita) {
  const PC = require('./partesCita'), script = PC.quitar(quitarMarca(crudo));
  if (!cita) return { script: quitarMarca(crudo), cita: null };
  if (cita.partes) { if (!/\[(GANCHO|CONTEXTO|REMATE)\b/i.test(crudo)) return { script, cita: null }; return { script, cita: { ...cita, partes: PC.leerMarcas(crudo, cita.partes) } }; }
  const i = String(crudo).search(/\[CITA\]/i); return { script, cita: i >= 0 ? { ...cita, caracter: quitarMarca(String(crudo).slice(0, i)).length } : null };
}

// Segundo exacto del corte en la voz: en el silencio entre la última palabra antes y la primera después.
function tiempoDeCorte(script, voz, palabrasAntes) {
  const al = alinearPalabras(script, voz.palabras || [], { duracion: voz.duracion });
  if (!al.length || palabrasAntes <= 0) return 0;
  if (palabrasAntes >= al.length) return al[al.length - 1].t1;
  const a = al[palabrasAntes - 1].t1, b = al[palabrasAntes].t0;
  return +(b > a ? a + Math.min(0.12, (b - a) / 2) : a).toFixed(3);
}

// Bloques de subtítulo de la cita (relativos al inicio del tramo): hasta 3 palabras, cortando en pausas.
function bloquesCita(palabras, desde, { maxPalabras = 3, pausa = 0.45 } = {}) {
  const out = []; let cur = [];
  const cerrar = () => { if (cur.length) out.push({ t0: cur[0].s - desde, t1: cur[cur.length - 1].e - desde, texto: cur.map(p => p.w).join(' '), ...(cur[0].v ? { v: cur[0].v, n: cur[0].n } : {}) }); cur = []; };
  for (const p of palabras) { if (cur.length && (cur.length >= maxPalabras || p.s - cur[cur.length - 1].e > pausa || !VOC.mismaVoz(cur[0], p))) cerrar(); cur.push(p); }
  cerrar();
  for (let k = 0; k < out.length; k++) { out[k].t0 = Math.max(0, out[k].t0); if (k + 1 < out.length) out[k].t1 = Math.min(Math.max(out[k].t1, out[k].t0 + 0.35), out[k + 1].t0); }
  return out;
}

const tiempoASS = t => { const cs = Math.max(0, Math.round(t * 100)), h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, s = Math.floor(cs / 100) % 60; return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const limpiarASS = t => String(t).replace(/[{}\\]/g, '').replace(/\n/g, ' ');

// Margen inferior de los subtítulos: debajo del video de la cita si cabe (el video fuente suele traer su propio texto abajo);
// si el video llena la pantalla, en la zona segura de siempre. ancho/alto = tamaño del cuadro ya recortado.
function margenSubtitulos(ancho, alto) {
  if (!ancho || !alto) return 560;
  const h = Math.min(1920, Math.round(alto * Math.min(1080 / ancho, 1920 / alto))), y0 = Math.max(0, (1920 - h) / 2 - 140), libre = 1920 - (y0 + h);
  const m = Math.round(libre - 130);
  return m >= 300 ? Math.min(m, 900) : 560;
}

// Diálogo: un color por persona (blanco = quien dice lo principal) y su nombre chico encima. Voz sin identificar: color sin nombre;
// voz que no se distingue: gris y sin nombre. Con una sola voz, los subtítulos de siempre.
const COLORES = ['&H0000D7FF&', '&H00FFE16B&', '&H0087F58C&', '&H00C08CFF&']; // BGR: amarillo, celeste, verde, rosado
function pintarVoces(bloques, persona = '') {
  const claves = [...new Set(bloques.filter(b => b.v && b.v !== '-').map(b => b.n || b.v))]; if (claves.length < 2) return bloques;
  const otras = claves.filter(c => c !== persona), color = c => (c === persona ? '&H00FFFFFF&' : COLORES[otras.indexOf(c) % COLORES.length]);
  return bloques.map(b => ({ ...b, color: !b.v || b.v === '-' ? '&H00C8C8C8&' : color(b.n || b.v), nombre: b.n || '' }));
}

function assCita(bloques, { rotulo = 'EN VIVO', dura = 10, fuente = 'Outfit', margen = 560, rotuloY = 250 } = {}) {
  if (margen > 400 && bloques.some(b => b.nombre)) margen -= 70; // la línea del nombre no se pega al video
  return ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Sub,${fuente},84,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,6,2,2,90,90,${margen},1`,
    `Style: Rotulo,${fuente},50,&H00FFFFFF,&H00FFFFFF,&H003F17E5,&H003F17E5,1,0,0,0,100,100,0,0,3,14,0,8,90,90,${rotuloY},1`, '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 1,${tiempoASS(0)},${tiempoASS(dura)},Rotulo,,0,0,0,,${limpiarASS(rotulo.toUpperCase())}`,
    ...bloques.map(b => `Dialogue: 0,${tiempoASS(b.t0)},${tiempoASS(b.t1)},Sub,,0,0,0,,${b.nombre ? `{\\fs46\\c${b.color}}${limpiarASS(b.nombre.toUpperCase())}\\N{\\fs84}` : ''}${b.color ? `{\\c${b.color}}` : ''}${limpiarASS(b.texto.toUpperCase())}`)].join('\n') + '\n';
}

// Varios clips (gancho, contexto, remate): narración cortada en cada `tc` y el clip en medio. clips: [{ grabacion, tc, desde, dura, ass, recorte, ganancia }] (ass y fontsdir RELATIVOS al cwd: en Windows «C:» rompe el filtro)
// en orden; `fin` = dónde acaba la narración (el video termina con el último clip si entra justo ahí). componer(c, k) permite otro encuadre.
function argsEmpalmeVarios({ narrado, clips, fin, fontsdir, salida, nivel = -16, fps = 30, componer = null }) {
  const v = `fps=${fps},scale=1080:1920,setsar=1,format=yuv420p`, a = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo', esc = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const f = [], orden = [], ent = []; let t = 0;
  const voz = (x, y, n) => { const d = y - x; if (d < 0.015) return; f.push(`[0:v]trim=${x.toFixed(3)}:${y.toFixed(3)},setpts=PTS-STARTPTS,${v}[nv${n}]`, `[0:a]atrim=${x.toFixed(3)}:${y.toFixed(3)},asetpts=PTS-STARTPTS,${a}${d > 0.2 ? `,afade=t=in:d=0.04,afade=t=out:st=${(d - 0.04).toFixed(3)}:d=0.04` : ',volume=0'}[na${n}]`); orden.push(`[nv${n}][na${n}]`); };
  clips.forEach((c, k) => {
    voz(t, c.tc, k); t = c.tc; ent.push('-ss', String(c.desde), '-t', String(c.dura), '-i', c.grabacion);
    const base = componer && componer(c, k);
    f.push(...(base || [`[${k + 1}:v]setpts=PTS-STARTPTS${c.recorte ? ',' + c.recorte : ''},split[p${k}][q${k}]`, `[p${k}]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=28:4,eq=brightness=-0.14[f${k}]`, `[q${k}]scale=1080:1920:force_original_aspect_ratio=decrease[e${k}]`, `[f${k}][e${k}]overlay=(W-w)/2:max(0\\,(H-h)/2-140)[b${k}]`]),
      `[b${k}]ass='${esc(c.ass)}':fontsdir='${esc(fontsdir)}',${v}[cv${k}]`,
      `[${k + 1}:a]asetpts=PTS-STARTPTS,volume=${(c.ganancia || 0).toFixed(1)}dB,alimiter=limit=0.84:level=false,${a},apad,atrim=0:${c.dura},afade=t=in:d=0.05,afade=t=out:st=${Math.max(0, c.dura - 0.08).toFixed(3)}:d=0.08[ca${k}]`);
    orden.push(`[cv${k}][ca${k}]`);
  });
  voz(t, fin, 'z');
  f.push(`${orden.join('')}concat=n=${orden.length}:v=1:a=1[v][a]`);
  return ['-y', '-v', 'error', '-i', narrado, ...ent, '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', salida];
}

// Bordes negros de la grabación (p. ej. un video vertical dentro de un en vivo horizontal): 'crop=w:h:x:y' o null si no hay.
// maximo: si lo que queda ocupa más que esa parte del cuadro no se recorta. En podcast es 0,7 (y límite de negro más estricto): el fondo
// negro de un estudio no es un borde, y recortarlo le cortaba la cabeza a quien habla.
function recorteDeBordes(salidaCropdetect, ancho, alto, maximo = 0.92) {
  const m = [...String(salidaCropdetect).matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].pop();
  if (!m) return null;
  const [w, h, x, y] = m.slice(1).map(Number);
  if (w < 64 || h < 64 || (ancho && alto && w * h > maximo * ancho * alto)) return null; // casi todo el cuadro: no vale la pena
  return `crop=${w}:${h}:${x}:${y}`;
}
const argsCropdetect = (grabacion, desde, dura, limite = 24) => ['-hide_banner', '-ss', String(desde), '-t', String(Math.min(dura, 6)), '-i', grabacion, '-vf', `cropdetect=limit=${limite}:round=2:reset=0`, '-an', '-f', 'null', '-'];

// Datos de la cita para el pedido del video (lo que viaja en el guion como g.cita).
function datosCita(dirEnVivo, idCita) {
  const c = JSON.parse(fs.readFileSync(path.join(dirEnVivo, 'citas.json'), 'utf8')), cita = (c.citas || []).find(x => x.id === idCita);
  if (!cita) throw new Error(`no existe la cita ${idCita} en ${path.basename(dirEnVivo)}`);
  const tr = JSON.parse(fs.readFileSync(path.join(dirEnVivo, 'transcripcion.json'), 'utf8')), f = tr.fuente || c.fuente || {};
  if (esPodcast(f)) { VOC.preparar(tr, dirEnVivo); cita.texto = VOC.corregirGrafias(cita.texto, VOC.grafiasDe(dirEnVivo, f.nombre)); }
  else { const F = require('./ficha'), G = F.grafias(F.para(f)); tr.palabras = VOC.grafiasEnPalabras(tr.palabras, G); cita.texto = VOC.corregirGrafias(cita.texto, G); }
  const v = require('./podcast').videoDeCita(dirEnVivo, idCita); // grabación completa o tramo; base = segundo del episodio en que empieza el archivo
  return { cita, tr, fuente: f, video: v ? v.ruta : null, base: v ? v.base : 0 };
}

module.exports = { guionMarcado, leerGuionMarcado, argsEmpalmeVarios, reglaTiempo, momentoDe, asegurarMomento, temporalidad, fechaLarga, esPodcast, rotuloDe, marcarCita, quitarMarca, MARCA, textoFuente, instruccionCita, puntoDeInsercion, asegurarDosPuntos, tiempoDeCorte, bloquesCita, pintarVoces, assCita, recorteDeBordes, argsCropdetect, margenSubtitulos, datosCita };
