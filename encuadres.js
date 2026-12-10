// Encuadres: dos PUNTOS DE ENTRADA distintos a los mismos hechos, uno por video gemelo.
//
// EL PROBLEMA QUE RESUELVE. El usuario: "capaz el problema de que se parezcan los guiones es que
// toman de una sola crónica de la primera lectura". Tenía razón, y el código lo confirma: la
// crónica del gemelo solo se genera aparte si el sesgo es favor/contra Y el motor es `grafo`. Con
// sesgo neutral —que es el default— los dos guiones salen de la MISMA crónica, así que el
// parafraseo es su techo. La estructura del motor `grafo` cambia el ORDEN en que se cuenta, no QUÉ
// se cuenta.
//
// POR QUÉ NO ALCANZA CON "UNO A FAVOR Y OTRO EN CONTRA". Esa palanca ya existe y funciona, pero
// obliga a tomar postura moral para diferenciarse, y con noticias donde no hay a quién defender
// produce un video forzado. Un encuadre es otra cosa: es desde DÓNDE se entra a la historia. Los
// mismos hechos, sin mentir ni tomar partido, entrando por otro lado.
//
// DE DÓNDE SALE EL CATÁLOGO. De los marcos genéricos con los que la investigación en comunicación
// clasifica cualquier noticia (conflicto, interés humano, responsabilidad, moralidad, consecuencia
// económica), más un recurso clásico de redacción: cambiar quién es el protagonista de la historia.
// La misma pelea contada desde el que atacó, desde el que respondió o desde el tercero que quedó en
// el medio son tres notas distintas con los mismos hechos.
//
// VERSUS (decisión de la dueña, 2026-12-09): si la noticia es un enfrentamiento y las DOS partes dieron su versión, el canal
// principal (el que monetiza, primer video) cuenta la versión del protagonista y el gemelo la del antagonista. Cada uno
// toma partido por su lado, pero atribuyendo («según ella», «él asegura»): nada de lo que dice una parte se cuenta como
// hecho probado. Si el antagonista no dijo nada, no se le inventa una versión: se usan dos marcos normales.
//
// LA REGLA DURA: los dos encuadres tienen que ser de FAMILIAS distintas. Dos variantes de
// "conflicto" no son dos ángulos, son el mismo ángulo con otras palabras — que es exactamente el
// problema que se está tratando de arreglar.

// Cada marco con el nombre que el modelo va a ver y una explicación en términos de farándula, no
// académicos: el prompt tiene que servirle a un guionista, no a un investigador.
const instruccion = require('./instruccion');

const MARCOS = {
  conflicto: 'El choque entre las partes: quién enfrentó a quién, qué se dijeron, cómo escaló.',
  humano: 'El costo personal: qué significó esto para la persona, qué se le vino encima, cómo la afecta.',
  responsabilidad: 'De quién es la culpa: quién provocó esto, quién debía actuar y no actuó, a quién le toca responder.',
  moralidad: 'Lo que estuvo bien o mal: qué línea se cruzó, qué dice esto de cómo se manejan las cosas en ese ambiente.',
  economico: 'La plata: contratos, patrocinios, trabajos que se caen, cuánto le cuesta esto en concreto.',
  protagonista: 'La misma historia contada desde OTRA persona: el que respondió, el tercero que quedó en el medio, el entorno.',
  cronologia: 'Lo que vino después: no el hecho, sino sus consecuencias y las reacciones que destapó.',
  antecedente: 'Lo que pasó antes: la historia previa que explica por qué esto no salió de la nada.',
  version_protagonista: 'SOLO en un versus: la versión del PROTAGONISTA (la persona de la que trata la noticia o con la que el público simpatiza): lo que dijo, sus argumentos, cómo lo vive. Se pone de su lado, atribuyendo lo que afirma.',
  version_antagonista: 'SOLO en un versus: la versión de la OTRA parte: lo que dijo, publicó o lo que dicen quienes la defienden, según los hechos. Se pone de su lado, atribuyendo lo que afirma.',
};
const BANDOS = ['version_protagonista', 'version_antagonista'];

const PROMPT_ENCUADRES = `Rol: Editor de un canal de farándula que maneja DOS canales hermanos.

Te doy los HECHOS de una noticia. Los dos canales van a publicar sobre ella, y no pueden salir con
el mismo video. Tu trabajo es elegir DOS PUNTOS DE ENTRADA distintos a esta misma historia.

Un punto de entrada NO es una opinión ni una postura: es desde dónde se cuenta. Los dos videos
cuentan los mismos hechos y ninguno miente; lo que cambia es qué se pone adelante y qué queda de
fondo.

MARCOS DISPONIBLES:
{{MARCOS}}

REGLAS:
1. Los dos encuadres TIENEN que ser de marcos distintos. Dos variantes del mismo marco no sirven.
2. Elige por lo que ESTOS hechos aguantan, no por lo que suena mejor en general. Si no hay nada de
   plata en juego, no elijas el marco económico; si nadie más está involucrado, no elijas
   protagonista alterno.
3. Cada encuadre tiene que responder al menos una de estas preguntas: qué cambia, por qué importa,
   a quién afecta, qué lo demuestra, por qué ahora. Si no responde ninguna, no es un ángulo.
4. PROHIBIDO inventar hechos para sostener un encuadre. Si un ángulo necesita algo que los hechos no
   dicen, ese ángulo no sirve: elige otro.
5. Si los hechos son tan pocos que no dan para dos ángulos honestos, dilo: pon "suficiente" en
   false y propón UNO solo bien hecho. Forzar el segundo produce relleno, y eso se nota.
6. VERSUS: si la noticia es un enfrentamiento entre dos personas o bandos Y en los hechos aparece la
   versión de LOS DOS (lo que dijo cada uno, o lo que dicen quienes defienden a cada uno), los dos
   encuadres son OBLIGATORIAMENTE: primero "version_protagonista" y segundo "version_antagonista".
   Protagonista: la persona de la que trata principalmente la noticia, o con la que el público
   simpatiza. Si una de las partes no tiene versión en los hechos, NO uses esos dos marcos.
   Fuera de un versus, esos dos marcos están prohibidos.

Responde ÚNICAMENTE con un objeto JSON válido (sin markdown, sin bloques de código):
{
  "suficiente": true o false (false si el material no da para dos ángulos honestos),
  "encuadres": [
    {
      "marco": "la clave exacta del marco elegido, de la lista de arriba",
      "titulo": "De qué va este video, en 4-8 palabras",
      "instruccion": "Cómo narrar la crónica con este encuadre: qué se pone adelante, qué queda de fondo, con qué se abre. 2-4 frases dirigidas a quien escribe."
    }
  ],
  "versus": { "hay": true o false, "protagonista": "nombre o vacío", "antagonista": "nombre o vacío", "dosVersiones": true o false (las dos partes dieron su versión según los hechos) },
  "porque": "Una frase: por qué estos dos ángulos y no otros"
}`;

function bloqueDeMarcos() {
  return Object.entries(MARCOS).map(([clave, desc]) => `- ${clave}: ${desc}`).join('\n');
}

// Propone dos encuadres a partir de las actas. `gemini` entra por parámetro para no crear un ciclo
// de requires (gemini.js no importa este módulo; lo usa el servidor).
//
// Devuelve siempre algo utilizable o lanza: quien llama decide si degrada. La regla del proyecto es
// que nada de esto puede tumbar la lectura, así que el servidor lo envuelve.
async function proponerDos(gemini, actas, instruccionUsuario = '') {
  const hechos = (actas || []).map(a => a?.hechos).filter(Boolean).join('\n\n');
  if (!hechos.trim()) throw new Error('no hay hechos de los que sacar encuadres');

  const prompt = PROMPT_ENCUADRES.replace('{{MARCOS}}', bloqueDeMarcos());
  // El interes que fijo el usuario manda sobre los DOS encuadres: son dos puertas de entrada a la
  // misma historia, no dos historias. Sin esto, uno de los dos videos se iba para otro lado.
  const foco = instruccion.bloqueParaEncuadres(instruccionUsuario);
  const datos = await gemini.llamarJSON(prompt, `=== HECHOS ===\n${hechos}\n=== FIN ===${foco}`, gemini.TAREAS.encuadres);

  const lista = Array.isArray(datos?.encuadres) ? datos.encuadres : [];
  const validos = lista
    .filter(e => e && e.instruccion && MARCOS[e.marco])
    .map(e => ({ marco: e.marco, titulo: (e.titulo || '').trim(), instruccion: e.instruccion.trim() }));

  if (!validos.length) throw new Error('el modelo no devolvió encuadres utilizables');

  // La regla dura, verificada en código y no confiada al prompt: si volvieron dos del mismo marco,
  // el segundo no aporta nada y se descarta. Es el mismo criterio que se usó con la estructura del
  // motor `grafo`, donde pedírselo al modelo no alcanzó.
  const unicos = [];
  for (const e of validos) {
    if (!unicos.some(u => u.marco === e.marco)) unicos.push(e);
  }

  return ordenarBandos(unicos, datos);
}

// Versus verificado en código: los dos bandos van juntos y en orden (protagonista al canal principal). Un bando suelto o sin
// las dos versiones confirmadas se descarta, porque contar una sola parte como «bando» sería inventarle postura a la otra.
function ordenarBandos(unicos, datos = {}) {
  const v = datos.versus || {}, dos = Boolean(v.hay && v.dosVersiones), b = unicos.filter(e => BANDOS.includes(e.marco));
  let lista = unicos;
  if (dos && b.length === 2) lista = BANDOS.map(m => unicos.find(e => e.marco === m));
  else if (b.length) lista = unicos.filter(e => !BANDOS.includes(e.marco));
  if (!lista.length) throw new Error('el modelo no devolvió encuadres utilizables');
  const versus = dos && b.length === 2 ? { protagonista: String(v.protagonista || '').trim(), antagonista: String(v.antagonista || '').trim() } : null;
  return {
    suficiente: Boolean(datos.suficiente) && lista.length >= 2,
    encuadres: lista.slice(0, 2),
    porque: (datos.porque || '').trim(),
    ...(versus ? { versus } : {}),
  };
}

// La instrucción de encuadre, con la forma que espera `sintetizarCronica`. Se arma acá para que el
// recordatorio de no inventar viaje pegado al encuadre, siempre.
function instruccionPara(encuadre) {
  if (!encuadre?.instruccion) return '';
  const bando = BANDOS.includes(encuadre.marco) ? `ESTE VIDEO TOMA PARTIDO por esa versión: la cuenta como suya y con empatía, pero ATRIBUYE lo que esa parte afirma («según ella», «él asegura», «su entorno dice»): lo que dice una parte no se cuenta como hecho probado. La otra parte puede aparecer, sin burla ni insulto.\n` : '';
  return `ENCUADRE OBLIGATORIO DE ESTA CRÓNICA: ${encuadre.instruccion}\n${bando}`
    + `Esto decide QUÉ se pone adelante y qué queda de fondo — no habilita agregar ni un solo hecho `
    + `que las fuentes no digan. Si el encuadre pide algo que los hechos no tienen, se cuenta lo que `
    + `sí hay desde ese ángulo.`;
}

module.exports = { MARCOS, BANDOS, proponerDos, ordenarBandos, instruccionPara, bloqueDeMarcos, PROMPT_ENCUADRES };
