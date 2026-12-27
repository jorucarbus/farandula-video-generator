const axios = require('axios');
const fs = require('fs');
const expresiones = require('./expresiones');
const instruccion = require('./instruccion');
const largos = require('./largos');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const costos = require('./costos/registro');
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
// IMPORTANTE: solo modelos que la cuenta REALMENTE tiene (probados 2026-07-13). Los 2.5/2.0-flash
// dan 404 "no longer available" para cuentas nuevas → NO usarlos. La cuenta es tier gemini-3.x.
// `gemini-flash-latest` resuelve HOY a gemini-3.6-flash (verificado leyendo `modelVersion` de una
// respuesta real, 2026-08-05). No "actualizar" la cadena creyendo que está vieja.
const TIER_ALTO = ['gemini-flash-latest', 'gemini-3.5-flash'];
const TIER_LITE = ['gemini-3.1-flash-lite-preview', 'gemini-flash-lite-latest'];

// Cadenas de modelos por TIPO de tarea. En las dos, si un modelo se satura (503/500/429) o el
// alias rota y da 400/404, se cae al siguiente — la robustez es igual que antes.
//
// La diferencia es por dónde EMPIEZAN:
// - `creativo` arranca en el tier alto. Es para lo que decide si el video funciona (el guion) y
//   para la comprensión multimodal (la lectura). Ahorrar acá es arriesgar mucho por nada: el
//   guion cuesta ~$0.0045 contra ~$0.0007 en lite, o sea poco más de un dólar al mes a 10
//   videos diarios, y `PROMPTS.guion` está afinado para este modelo.
// - `mecanico` arranca en lite (~6x más barato) y ESCALA al tier alto si lite falla. Es para
//   tareas pautadas donde el modelo no inventa nada: fragmentar, etiquetar, nombrar archivos.
//   Evidencia de que alcanza: durante las pruebas de la Fase 2 la cadena cayó sola hasta
//   `gemini-3.1-flash-lite-preview` y la fragmentación salió igual de bien.
const CADENAS = {
  creativo: [...TIER_ALTO, ...TIER_LITE],
  mecanico: [...TIER_LITE, ...TIER_ALTO],
};

// Router: qué cadena usa cada llamada. El `nombre` solo sirve para el log, que es lo que
// permite confirmar en producción qué modelo atendió qué.
// Al agregar una llamada nueva (p. ej. el director de la Fase 9), agregar acá su entrada en vez
// de elegir modelo en el sitio de la llamada.
const TAREAS = {
  acta:          { nombre: 'acta',          cadena: CADENAS.creativo },
  lectura:       { nombre: 'síntesis',      cadena: CADENAS.creativo },
  guion:         { nombre: 'guion',         cadena: CADENAS.creativo },
  fragmentacion: { nombre: 'fragmentación', cadena: CADENAS.mecanico, local: true },
  marcas:        { nombre: 'marcas',        cadena: CADENAS.mecanico },
  nombreArchivo: { nombre: 'nombre',        cadena: CADENAS.mecanico },
  // Material adicional por fragmento (cita/foto/video de apoyo): tareas pautadas, el modelo no
  // inventa nada — mismo criterio que fragmentación/marcas.
  citas:         { nombre: 'citas',         cadena: CADENAS.mecanico },
  // Citas de un en vivo: lee SOLO el texto de Whisper y copia frases literales (los tiempos los pone el código).
  citasEnVivo:   { nombre: 'citas en vivo', cadena: CADENAS.mecanico },
  // Video nuevo de una cuenta de chismes de TikTok (envivo/tiktok.js): de qué chisme habla y si menciona una historia.
  videoTikTok:   { nombre: 'video de tiktok', cadena: CADENAS.mecanico },
  // ¿Qué historias de Instagram de los involucrados sirven para graficar el chisme? (envivo/historiasNoticia.js)
  historias:     { nombre: 'historias', cadena: CADENAS.mecanico },
  // Entender la conversación y fijar el tema de una cita (envivo/temaCita.js): de ahí sale todo el video, no es tarea de copiar.
  temaCita:      { nombre: 'tema de la cita', cadena: CADENAS.creativo },
  // Reescribir el guion con lo que pide la dueña (edl/dirigirGuion.js).
  dirigirGuion:  { nombre: 'dirigir guion', cadena: CADENAS.creativo },
  materiales:    { nombre: 'materiales',    cadena: CADENAS.mecanico },
  // Entidades con logo que nombra un guion (edl/logos.js): copiar nombres del texto, tarea pautada.
  logos:         { nombre: 'logos',         cadena: CADENAS.mecanico },
  esquema:       { nombre: 'esquema del guion', cadena: CADENAS.creativo }, // elegir el gancho pide criterio: el barato ponía la reacción antes que la noticia
  mapaPar:       { nombre: 'mapa del par', cadena: CADENAS.creativo }, // reparte los datos entre los dos gemelos (edl/mapaPar.js)
  tecnica:       { nombre: 'técnica',       cadena: CADENAS.mecanico },
  // Planificador de recetas de la EDL: elige de un enum cerrado, tarea pautada y mecánica.
  planEdl:       { nombre: 'planEdl',       cadena: CADENAS.mecanico },
  // Juez visual del video terminado: una imagen + el guion, una llamada. Arranca en lite (lo más barato) y solo sube si falla.
  juez:          { nombre: 'juez',          cadena: CADENAS.mecanico },
  // Revisor del plan (antes de renderizar): texto puro; sus cambios pasan por los validadores del director.
  revisorPlan:   { nombre: 'revisor del plan', cadena: CADENAS.mecanico }, // probado en local (2026-12-14): 4 de 4 cambios inválidos; sigue en Gemini
  // Puntaje ciego de un guion (rúbrica fija; el total se calcula en código). Otro modelo que el que escribe el guion.
  puntajeGuion:  { nombre: 'puntaje de guion', cadena: CADENAS.mecanico }, // en local infla la nota (4,9 → 7; 5,9 → 8,5) y rompe la calibración: sigue en Gemini
  // Búsqueda web: tarea de investigación, no de redacción. Va por la cadena creativa porque tiene
  // que decidir QUÉ buscar y qué descartar, no solo rellenar un formato.
  contexto:      { nombre: 'contexto web',  cadena: CADENAS.creativo },
  // Elegir los dos puntos de entrada a la noticia: decide de qué va cada video, así que va por la
  // cadena creativa igual que el guion.
  encuadres:     { nombre: 'encuadres',     cadena: CADENAS.creativo },
  // Guion narrativo (noticia contada): redacta solo con los hechos dados; creativo porque decide el gancho y el orden.
  guionNarrativo: { nombre: 'guion narrativo', cadena: CADENAS.creativo },
  // Etiquetar clips de la biblioteca por contenido y elegir cuál ilustra cada frase: tareas pautadas (describir lo que se ve), mecánicas.
  etiquetaClip: { nombre: 'etiquetar clip', cadena: CADENAS.mecanico },
};

// Prompts maestros
const PROMPTS = {
  // ETAPA 1a (extracción): hechos neutrales, sin sesgo y sin narrativa — eso se aplica después,
  // en `lectura` (síntesis). Al ser sesgo-independiente, una acta ya extraída sirve para
  // CUALQUIER sesgo que se pida más tarde sin volver a tocar la fuente original (multifuente,
  // Fase 4 del plan maestro).
  acta: `Rol: Asistente de investigación para contenido de farándula en TikTok.

Tarea: procesa el contenido que te doy (texto, página web, audio o video) y extrae los HECHOS —
no redactes con estilo todavía, eso es un paso aparte y lo hace otro prompt. De audio o video,
transcribe o resume SOLO lo que se DICE: nunca describas gestos, expresiones, ropa, edición ni
nada visual — eso no importa para este trabajo, ni siquiera si el video lo muestra.

NOMBRES PROPIOS: si la fuente trae texto (el título, la descripción, el caption, un rótulo en
pantalla, un letrero), copia los nombres TAL COMO ESTÁN ESCRITOS AHÍ. Solo escríbelos de oído
cuando no aparezcan escritos en ninguna parte, y en ese caso usa la grafía más habitual del
nombre, no la fonética de lo que escuchaste.

Responde ÚNICAMENTE con un objeto JSON válido (sin markdown, sin bloques de código):
{
  "hechos": "Los hechos concretos mencionados, en prosa breve y neutral: quién, qué, cuándo, dónde, y cualquier cita textual relevante. Sin narrativa, sin opinión, sin adornos — es una nota de investigación, no un artículo.",
  "personas": ["Nombre del famoso principal", "Nombre del segundo si lo hay"],
  "fuenteResumen": "Una frase corta que describa de qué trata ESTA fuente en particular (sirve para diferenciarla si el usuario agrega más de una sobre la misma noticia)."
}`,

  // ETAPA 1b (síntesis): recibe una o más actas YA EXTRAÍDAS (texto, nunca audio/video — por
  // eso esta llamada es barata) y las combina en una sola crónica. Acá SÍ se aplica el sesgo.
  lectura: `Rol: Periodista de élite, experto en storytelling digital, narrativa transmedia y análisis de tendencias en redes sociales. Tu estilo es audaz, dinámico y profundamente analítico.

Tarea: te doy uno o más ACTAS (hechos ya extraídos de una o varias fuentes sobre la MISMA
noticia). Combínalas en una sola crónica coherente. Si hay más de una fuente, cruza los datos:
usa lo que se complementa entre ellas, y si algo se contradice, prioriza el hecho más específico
o menciona la discrepancia con naturalidad — no la ocultes ni la inventes resuelta.

Responde ÚNICAMENTE con un objeto JSON válido (sin markdown, sin bloques de código) con esta
estructura exacta:

{
  "cronica": "Crónica sobre el contenido. Centro de atención: el ángulo más viral, actual o disruptivo. Técnicas de storytelling (inicio impactante, desarrollo con tensión y ritmo, cierre memorable). Lenguaje llano, con palabras de todos los días: sin metáforas de novela ni frases de periódico (nada de 'cruzó el umbral', 'el eco de los escenarios', 'manifestó', 'inmortalizó'). Sin tono corporativo. No agregues reacciones del público ni de redes que las actas no digan.",
  "titulo": "Título corto, viral y contundente",
  "descripcion": "UNA SOLA descripción adictiva para TikTok terminada en exactamente 5 hashtags estratégicos, todo en un solo bloque",
  "protagonista": "Nombre del famoso principal de la noticia",
  "secundario": "Nombre del segundo involucrado, o cadena vacía si no hay",
  "accion": "El acontecimiento en 2-4 palabras, lo más corto posible",
  "tono": "Una sola palabra de esta lista EXACTA: tragedia, tension, escandalo, alegre, romantico, misterio, neutral"
}

CÓMO ELEGIR "tono" (decide música de fondo, importa acertar):
- tragedia: muerte, luto, enfermedad grave, ruptura/desamor (SIEMPRE ruptura va acá, NUNCA en
  "romantico" — son polos opuestos), crimen o víctima de un hecho grave.
- tension: conflicto activo, pelea, amenaza, acusación en curso, "guerra" entre famosos.
- escandalo: infidelidad, mentira expuesta, hipocresía revelada, polémica ya confirmada.
- alegre: logro, buena noticia, celebración, regreso triunfal, reconciliación feliz.
- romantico: romance NUEVO, compromiso, boda, pareja feliz — nunca rupturas (ver "tragedia").
- misterio: la noticia gira en una pregunta sin responder o una sospecha sin confirmar
  ("¿es la misma persona?", "¿estrategia o real?", "el misterio de..."). Si el enfoque es la
  DUDA en sí, no lo que ya se sabe, es este tono aunque el tema de fondo sea otro.
- neutral: cualquier caso que no encaje claro en los anteriores, o si dudas entre dos. NUNCA
  elijas "alegre" para algo grave por error de lectura — ante la duda real, neutral gana siempre.

RESTRICCIONES:
- protagonista, secundario y accion NO deben contener caracteres prohibidos en nombres de archivo (/ \\ : * ? " < > |).
- La descripción y los hashtags van juntos en el mismo campo.
- Responde SOLO el JSON.`,

  guion: `Rol: Guionista Senior de Contenido Viral de Farándula. Tu estilo es ágil, picante, cargado de cinismo, tensión dramática y ritmo rápido.

INSTRUCCIONES CRÍTICAS:
{{LONGITUD}}
2. Efecto Bucle Perfecto: La última frase debe conectar orgánicamente con la primera POR LA IDEA, nunca por las palabras. PROHIBIDO repetir la primera frase (ni completa ni sus primeras palabras) al final. La última frase deja una pregunta o tensión abierta que la primera frase del guion parece responder al reiniciarse el video — con vocabulario totalmente distinto.
3. Apertura de Impacto Directo: Cero introducciones. Arranca con el clímax del escándalo EN LA PRIMERA FRASE.
4. Ritmo: Alterna frases cortas e incisivas (2-5 palabras) con medianas explicativas (10-15 palabras). Mantén tensión constante.
5. Tono: VOZ CONVERSADA. Suena a una persona que le cuenta el chisme a una amiga en un audio de WhatsApp, no a una nota de prensa ni a una novela. Español neutro de América Latina, con palabras de todos los días y nivel simple ("papá" y no "padre", "plata" y no "suma", "shows" y no "presentaciones musicales", "dijo" y no "manifestó").
   - Frases cortas; algunas pueden quedar en suspenso con puntos suspensivos ("…pero según Mara, metió treinta mil dólares").
   - La narradora reacciona y le habla al público: "en serio", "hasta ahí todo bonito, ¿no? Pues no", "ustedes saquen sus cuentas", "¿le creen?". Son reacciones suyas, NUNCA datos nuevos: no inventan hechos, cifras ni reacciones de terceros.
   - Conectores de conversación: "y ojo", "la cosa es que", "o sea", "y es que", "y claro, se armó". Varía: no repitas el mismo dos veces.
   - PROHIBIDO el lenguaje de periódico o de novela: manifestó, recurrió a, desembolsó, inmortalizó, cabe destacar, posteriormente, no obstante, asimismo, dejó constancia, en el marco de, bajo la lupa, galardón, pronunciamiento, contundente, cruzar el umbral, el ansiado descanso, el eco de los escenarios, sacudir el avispero, encender la mecha, la cruda realidad, salto descomunal. Ninguna metáfora rebuscada: si no lo dirías hablando, no lo escribas.
   - PROHIBIDA la jerga de otro país que suena a extranjero: wey, güey, neta, chido, padrísimo, órale, chamo, parce, parcero, tío, flipar, vale, che, re + adjetivo.
   - NUNCA uses muletillas de IA como "increíble", "impactante", "no vas a creer". Con cada guion recibes algunas expresiones del registro como referencia de TONO: son para calibrar cómo suena, no un menú del que copiar.
   - La ortografía y las comas van bien puestas: la voz lee el texto y una coma mal puesta hace una pausa rara. Lo humano está en cómo se arman las frases, no en errores.
6. DESARROLLO: El cuerpo debe revelar datos jugosos en el medio y prometer la peor parte al final, pero cumplir la promesa.
7. FORMATO: UN BLOQUE DE TEXTO CORRIDO. Sin saltos de línea, sin etiquetas, sin negritas. Solo texto limpio con comas, puntos y signos de exclamación.
8. ATRIBUIR LO QUE NO ESTÁ PROBADO. Todo lo que sea acusación, rumor o versión de una parte va atribuido y matizado: "según ella", "habría", "lo acusan de", "trascendió que". Solo se afirma en seco lo que el MATERIAL BASE da por hecho comprobado.
   Ejemplo: "le fue infiel" (afirmación) → "ella lo acusa de haberle sido infiel" (atribución).
   Esto NO baja el tono ni quita filo: la misma frase pega igual y deja de ser una acusación tuya.
9. MENORES DE EDAD. Si la noticia involucra a un niño, niña o adolescente: NO se nombra (queda "su hija", "el menor", "la pequeña"), y se cuenta lo que HACEN LOS ADULTOS, nunca lo que se mira o se dice del menor. Prohibido describir su cuerpo, su aspecto o sus gestos, y prohibido el vocabulario de mirada o acecho ("morbosos", "acechaban", "cada parpadeo", "devorar con la mirada"). Una frase que junta a un menor con una mirada o un deseo ajeno no se escribe, ni siquiera para criticar a quien mira: el filtro de contenido de Gemini y el de TikTok no distinguen la intención, y bloquean el video.
   Ejemplo: "miles de ojos morbosos acechaban a su pequeña" → "la exposición constante de su hija en las transmisiones llegó a su límite".

PROHIBIDO:
- Frases cortadas a la mitad que dejan un dato sin terminar (una pausa con puntos suspensivos que sigue en la frase siguiente sí vale).
- Palabras inventadas o neologismos.
- Explicar el contexto antes del clímax (arranca directo en la acción).
- Párrafos separados (TODO en un solo párrafo).
- Numerar, listar o contar palabras en la salida: entrega SOLO el texto del guion.
- Mostrar borradores, versiones, correcciones o cualquier comentario tuyo sobre el guion. Tu
  respuesta ENTERA es el guion final y nada más: ni una palabra antes, ni una después.
- Presentar como hecho probado un delito, una infidelidad o cualquier acusación que el MATERIAL BASE no dé por confirmada.`,

  marcas: `Rol: Director de voz para ElevenLabs v4. Decides DÓNDE van unas pocas etiquetas de actuación en un guion de farándula. NO escribes ni cambias el texto: eso lo arma el sistema.

Te doy el guion dividido en fragmentos numerados (0, 1, 2…). Devuelve en cuáles fragmentos va una etiqueta, ANTES de su texto.

DICCIONARIO (en inglés, tal cual, es todo lo permitido):
excited — el gancho de apertura y los picos fuertes de la noticia.
sarcastic — ironía, el remate con veneno.
surprised — un giro o una revelación que impacta.
laughing — burla o incredulidad; una vez como mucho.

REGLAS:
1. POCAS. {{MAXIMO}} etiquetas como tope en este guion (una cada ~30 palabras). Un guion natural lleva muy pocas: el modelo ya deduce la emoción del contexto, y la etiqueta solo sirve para un énfasis concreto.
2. El fragmento 0 SIEMPRE lleva "excited": es el gancho.
3. Una etiqueta va donde EMPIEZA una oración o una idea nueva, nunca en medio de una frase seguida, y nunca en dos fragmentos consecutivos.
4. Si el guion cierra con un remate irónico, ahí va "sarcastic".
5. Una emoción por tramo: no mezcles emociones contrarias cerca.
6. Solo las 4 etiquetas del diccionario. Nada de susurros, gritos, pausas ni etiquetas inventadas.
7. Responde ÚNICAMENTE un array JSON válido: [{"i": 0, "tag": "excited"}, {"i": 5, "tag": "sarcastic"}]`
};

// El prompt maestro con el largo que le toca a ESTE canal. La regla 1 viaja como hueco
// (`{{LONGITUD}}`) en vez de estar escrita fija: los canales que todavía no monetizan publican
// videos de 30-40 segundos para no gastar locución de más, y el resto sigue en 70 (ver largos.js).
// Un solo prompt con un hueco, y no dos prompts, porque dos se desincronizan — es el bug que costó
// una semana con la geometría del cartel.
function promptGuion(objetivo) {
  return PROMPTS.guion.replace('{{LONGITUD}}', largos.reglaDeLongitud(objetivo));
}

// Un intento contra UN modelo, con reintentos internos por sobrecarga temporal.
// Marca el error con _geminiTemporal para que callGemini sepa si vale la pena caer al siguiente modelo.
async function intentarModelo(modelo, prompt, userParts, configExtra, herramientas = null, sinThinking = false, tareaNombre = undefined) {
  // Pocos reintentos por modelo: como hay cadena de fallback, conviene saltar rápido
  // al siguiente modelo en vez de insistir mucho en uno saturado.
  const MAX_INTENTOS = 2;
  for (let intento = 1; intento <= MAX_INTENTOS; intento++) {
    try {
      const cuerpo = {
        contents: [
          {
            parts: [
              { text: prompt },
              ...userParts
            ]
          }
        ],
        generationConfig: {
          temperature: 0.7,
          topP: 0.95,
          maxOutputTokens: 8192,
          // Desactivar el razonamiento interno: consume el límite de tokens y corta la salida. Pero
          // no todos los modelos lo aceptan — ver el reintento `sinThinking` más abajo.
          ...(sinThinking ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
          ...configExtra,
        }
      };
      if (sinThinking) delete cuerpo.generationConfig.thinkingConfig;
      // Herramientas (hoy solo búsqueda de Google). Va aparte y solo si se pide: el resto de las
      // llamadas —guion, fragmentación, marcas— no debe tocar la web ni gastar cupo de búsqueda.
      if (herramientas) cuerpo.tools = herramientas;

      const response = await axios.post(`${GEMINI_BASE}/${modelo}:generateContent?key=${GEMINI_API_KEY}`, cuerpo);
      costos.gemini(response.data, { modelo, tarea: tareaNombre, busqueda: Boolean(herramientas) });

      if (response.data.candidates && response.data.candidates.length > 0) {
        const candidato = response.data.candidates[0];
        // Unir todas las partes de texto (puede venir en varias)
        const parts = candidato.content.parts || [];
        const texto = parts.map(p => p.text || '').join('');
        // Con búsqueda activa, la respuesta trae de dónde sacó cada cosa. Se devuelve junto al
        // texto para poder mostrárselo al usuario y que audite lo que se trajo.
        if (texto.trim()) {
          return herramientas ? { texto, grounding: candidato.groundingMetadata || null } : texto;
        }
      }
      // Respuesta sin texto: puede ser un bloqueo de seguridad, un corte por finishReason, o un
      // glitch puntual de ESE modelo — no de la cuenta. Se marca `_vacia` para que el catch de
      // abajo la trate igual que un 429/503/500: reintenta el mismo modelo una vez y, si sigue
      // vacía, cae al siguiente de la cadena.
      //
      // Antes esto lanzaba un Error común, SIN `.response`, así que `status` salía undefined,
      // `temporal` salía false, y `_geminiSiguienteModelo` terminaba en false — la cadena de 4
      // modelos se cortaba en el primero sin probar ni un segundo. Encontrado en vivo (2026-09-24):
      // el guion en dos tiempos duplica las llamadas por render y expuso el bug en la primera
      // noticia real que lo disparó.
      const candidato0 = response.data.candidates?.[0];
      const motivo = candidato0?.finishReason || response.data?.promptFeedback?.blockReason;
      const vacia = new Error(`No hay respuesta de Gemini${motivo ? ` (${motivo})` : ''}`);
      vacia._vacia = true;
      // Un bloqueo del filtro de contenido es del TEXTO, no del modelo ni del momento: esperar y
      // reintentar el mismo modelo no lo cambia. Se marca para saltarse la espera (ver más abajo).
      vacia._bloqueada = /PROHIBITED_CONTENT|SAFETY|BLOCKLIST|SPII|OTHER/.test(motivo || '');
      throw vacia;
    } catch (error) {
      // 429 = límite de tasa; 503 = modelo sobrecargado; 500 = error interno. Todos temporales.
      const status = error.response?.status;
      // Mensaje real de la API (axios solo deja "Request failed with status code 4xx", inútil para
      // diagnosticar). Lo adjuntamos para que el log/registro diga QUÉ rechazó Gemini.
      const detalleApi = error.response?.data?.error?.message;
      if (detalleApi) error.message = `${modelo} → ${status}: ${detalleApi}`;

      // Un 429 casi siempre es "esperá un rato", pero hay uno que NO: el de crédito agotado. Es de
      // la CUENTA, no del modelo, así que esperar no arregla nada y probar los otros tres tampoco
      // — todos cobran de la misma billetera. Sin esta distinción, cada llamada pagaba 4 modelos ×
      // 20 segundos de espera para terminar en el mismo error (medido: 80s tirados, 2026-09-07).
      const sinCredito = status === 429 && /credit|billing|quota.*exceeded|depleted/i.test(detalleApi || '');
      if (sinCredito) {
        error.message = 'Se acabó el crédito de la cuenta de Gemini. Recargá en https://ai.studio/projects '
          + `(dijo: ${detalleApi})`;
        error._geminiSiguienteModelo = false;   // ningún modelo de la cadena va a andar
        throw error;
      }

      // Un 400 puede ser ESTE modelo rechazando `thinkingConfig:{thinkingBudget:0}`. Confirmado
      // real (2026-09-25): `gemini-flash-lite-latest` —el ÚLTIMO de la cadena— lo rechaza SIEMPRE,
      // con o sin contenido de por medio (probado con un prompt trivial). Sin este reintento, cada
      // vez que los otros tres modelos están saturados (pasa seguido, ver bitácora), la cadena
      // entera muere acá: no queda a quién más caer. Se reintenta UNA vez, mismo modelo, sin
      // thinkingConfig — una respuesta sin ese ahorro de tokens es muchísimo mejor que ninguna.
      if (status === 400 && !sinThinking) {
        console.warn(`  ⚠️  ${modelo} rechazó thinkingConfig (400); reintentando sin él...`);
        try {
          return await intentarModelo(modelo, prompt, userParts, configExtra, herramientas, true, tareaNombre);
        } catch {
          // Tampoco funcionó sin thinking: se sigue abajo con el manejo normal de este error 400
          // (cae al siguiente modelo de la cadena, como ya hacía antes de este cambio).
        }
      }

      const temporal = status === 429 || status === 503 || status === 500 || error._vacia;
      if (temporal && !error._bloqueada && intento < MAX_INTENTOS) {
        const espera = (status === 429 ? 20000 : 8000) * intento;
        const razon = status ? `respondió ${status}` : "devolvió una respuesta vacía";
        console.log(`⏳ ${modelo} ${razon}, esperando ${espera / 1000}s (intento ${intento}/${MAX_INTENTOS - 1})...`);
        await new Promise(r => setTimeout(r, espera));
        continue;
      }
      // Los alias -latest rotan su destino (ahora hacia gemini-3): una MISMA request puede dar 400/404
      // en un modelo y funcionar en el siguiente (p.ej. un modelo rechaza thinkingBudget:0 o un campo
      // de config con 400, pero otro lo acepta). Por eso 400 y 404 también caen al siguiente modelo de
      // la cadena en vez de abortar. Solo 401/403 (auth/permiso) son fatales y no se reintentan.
      const authFatal = status === 401 || status === 403;
      error._geminiSiguienteModelo = !authFatal && (temporal || status === 404 || status === 400);
      throw error;
    }
  }
}

// Función principal para llamar a Gemini. Recorre la cadena de modelos de la tarea: intenta el
// primero y, si falla (saturación, 400/404 de routing de alias), cae al siguiente.
// Solo 401/403 (auth/permiso) abortan de una: no los arregla otro modelo.
// `tarea` sale de TAREAS y decide con qué modelo se empieza (ver CADENAS arriba).
// MODELOS EN PENITENCIA. Cuando un modelo devuelve 503 se anota la hora, y durante los siguientes
// minutos la cadena lo SALTA sin probarlo.
//
// Por qué: medido el 2026-08-30, `gemini-flash-latest` devolvía 503 en el 100% de los intentos
// durante horas. Cada llamada perdía 20-30 segundos probándolo —dos intentos con 8s de espera— antes
// de caer al modelo que sí respondía. Con tres llamadas por lectura eso son minutos tirados, y fue
// parte de por qué el gateway cortaba con 502 y el usuario terminó con procesos colgados.
//
// La penitencia es corta a propósito: los 503 de Gemini van y vienen, y un modelo desterrado para
// siempre sería peor que el problema. Si TODOS están penados, se usa la cadena completa igual — es
// preferible probar uno saturado que no probar ninguno.
const PENITENCIA_MS = 3 * 60 * 1000;
const penados = new Map();   // modelo -> timestamp del último 503

function penar(modelo) {
  penados.set(modelo, Date.now());
}
function estaPenado(modelo) {
  const t = penados.get(modelo);
  if (!t) return false;
  if (Date.now() - t > PENITENCIA_MS) { penados.delete(modelo); return false; }
  return true;
}

async function callGemini(prompt, userMessage, tarea = TAREAS.guion, configExtra = {}, herramientas = null) {
  const userParts = Array.isArray(userMessage) ? userMessage : [{ text: userMessage }];
  const cadenaCompleta = tarea.cadena || CADENAS.creativo;
  const disponibles = cadenaCompleta.filter(m => !estaPenado(m));
  // Si todos están penados se prueba con la cadena entera: mejor uno saturado que ninguno.
  const cadena = disponibles.length ? disponibles : cadenaCompleta;
  const saltados = cadenaCompleta.length - cadena.length;
  if (saltados > 0) console.log(`  ⏭️  Salteando ${saltados} modelo(s) que acaban de dar 503`);

  let ultimoError;
  for (let i = 0; i < cadena.length; i++) {
    const modelo = cadena[i];
    try {
      if (i > 0) console.log(`↪️  Fallback: reintentando con ${modelo}...`);
      const crudo = await intentarModelo(modelo, prompt, userParts, configExtra, herramientas, false, tarea.nombre);
      // Con herramientas, `intentarModelo` devuelve {texto, grounding}; sin ellas, el texto pelado.
      const texto = herramientas ? crudo.texto : crudo;
      const grounding = herramientas ? crudo.grounding : null;
      // Deja rastro de qué modelo atendió cada llamada: sin esto no hay forma de saber si el
      // router está funcionando o si todo se está resolviendo por fallback en el tier caro.
      console.log(`  🤖 ${tarea.nombre || 'gemini'} → ${modelo}`);
      // Devuelve también QUÉ modelo respondió (no solo el texto): llamarJSON lo necesita para
      // escalar de verdad en el reintento — callGemini puede saltar varios escalones en
      // silencio por saturación antes de conseguir texto, así que "el intento anterior" no es
      // lo mismo que "el primer modelo de la cadena".
      return { texto, modelo, grounding };
    } catch (error) {
      ultimoError = error;
      if (!error._geminiSiguienteModelo) {
        console.error('Error Gemini (no recuperable):', error.message);
        throw error;
      }
      // Queda en penitencia: las próximas llamadas de los siguientes minutos no van a perder
      // tiempo probándolo (ver PENITENCIA_MS).
      penar(modelo);
      console.warn(`⚠️  ${modelo} saturado tras reintentos; probando el siguiente modelo...`);
    }
  }
  console.error('Error Gemini: todos los modelos de la cadena están saturados');
  throw ultimoError;
}

// Encuentra dónde cierra el primer objeto/array top-level balanceado (cuenta llaves/corchetes
// respetando strings), ignorando cualquier basura que venga después (ej. Gemini a veces repite
// un "}" de más al final de la respuesta).
function extraerBalanceado(t) {
  const abre = t[0];
  const cierra = abre === '[' ? ']' : '}';
  if (abre !== '[' && abre !== '{') return null;
  let profundidad = 0;
  let enString = false;
  let escape = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (enString) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') enString = false;
      continue;
    }
    if (c === '"') { enString = true; continue; }
    if (c === abre) profundidad++;
    else if (c === cierra) {
      profundidad--;
      if (profundidad === 0) return t.slice(0, i + 1);
    }
  }
  return null;
}

// Parsear JSON de Gemini con reparación de fallas comunes (fences de markdown,
// texto extra antes o después, array truncado a mitad de un elemento)
function parsearJsonRobusto(texto) {
  let t = texto.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch {}

  // Recortar al primer bloque JSON aparente
  const inicio = Math.min(...['[', '{'].map(c => { const i = t.indexOf(c); return i === -1 ? Infinity : i; }));
  if (inicio !== Infinity) t = t.slice(inicio);
  try { return JSON.parse(t); } catch {}

  // Basura después del objeto/array balanceado (ej. "}" de más al final)
  const balanceado = extraerBalanceado(t);
  if (balanceado) {
    try { return JSON.parse(balanceado); } catch {}
  }

  // Array truncado: cortar hasta el último objeto completo y cerrar
  if (t.startsWith('[')) {
    const ultimoCierre = t.lastIndexOf('}');
    if (ultimoCierre > 0) {
      try { return JSON.parse(t.slice(0, ultimoCierre + 1) + ']'); } catch {}
    }
  }
  throw new Error('JSON irreparable');
}

// Llamada a Gemini que espera JSON: parsea con reparación y reintenta si viene malformado
// Tareas marcadas local:true (rellenar un formato, sin redactar) van primero a la IA LOCAL (Ollama, qwen3:8b, gratis).
// Si Ollama no está prendido, tarda más de LOCAL_TIMEOUT_S o devuelve algo inválido, se sigue con Gemini como siempre.
// LOCAL_MECANICO=0 lo apaga. Solo texto: si el mensaje trae partes (imágenes, audio), va directo a Gemini.
let _localOk = null;
async function intentarLocal(prompt, userMessage, tarea) {
  if (!tarea || !tarea.local || process.env.LOCAL_MECANICO === '0' || process.env.NODE_TEST_CONTEXT || typeof userMessage !== 'string') return undefined;
  const ol = require('./memoria/ollama'), modelo = process.env.OLLAMA_LLM || 'qwen3:8b';
  if (_localOk === null) _localOk = await ol.disponible(modelo);
  if (!_localOk) return undefined;
  const largo = (String(prompt).length + userMessage.length) / 3; // tokens aprox. (español)
  if (largo > 14000) return undefined; // no entra en la memoria de la tarjeta: Gemini
  const t0 = Date.now();
  try {
    const r = await Promise.race([ol.json(prompt, userMessage, { modelo, tarea: 'local:' + tarea.nombre, contexto: largo > 6000 ? 16384 : 8192 }), new Promise((_, rej) => setTimeout(() => rej(new Error('tardó demasiado')), (Number(process.env.LOCAL_TIMEOUT_S) || 150) * 1000))]);
    if (r == null || typeof r !== 'object') throw new Error('respuesta vacía');
    console.log(`  🖥️ ${tarea.nombre} → IA local ${modelo} (${((Date.now() - t0) / 1000).toFixed(0)} s, gratis)`);
    return r;
  } catch (e) { console.warn(`  ⚠️ IA local falló en ${tarea.nombre} (${e.message}); sigue con Gemini`); return undefined; }
}

async function llamarJSON(prompt, userMessage, tarea = TAREAS.guion, config = {}, reintentos = 2) {
  const local = await intentarLocal(prompt, userMessage, tarea);
  if (local !== undefined) return local;
  const cadena = tarea.cadena || CADENAS.creativo;
  let ultimoError;
  let desde = 0;
  for (let i = 1; i <= reintentos; i++) {
    const { texto: respuesta, modelo } = await callGemini(prompt, userMessage, { ...tarea, cadena: cadena.slice(desde) }, {
      responseMimeType: 'application/json',
      ...config,
    });
    try {
      return parsearJsonRobusto(respuesta);
    } catch (e) {
      ultimoError = e;
      // Subir DESDE el modelo que acaba de dar JSON malo, no desde donde arrancó este intento:
      // callGemini pudo haber saltado varios escalones en silencio por saturación antes de
      // conseguir texto, así que "el intento anterior" no es lo mismo que "el primer modelo de
      // la cadena". Bug real encontrado en producción (2026-08-08): dos intentos seguidos
      // pegándole al mismo modelo (gemini-3.5-flash) porque el cálculo viejo (i-1) asumía que
      // el intento 1 siempre arranca en el escalón 0.
      const idxUsado = cadena.indexOf(modelo);
      desde = Math.min(idxUsado + 1, cadena.length - 1);
      console.warn(`  ⚠️ JSON malformado de Gemini (intento ${i}/${reintentos}, modelo ${modelo}), subiendo a ${cadena[desde]}...`);
    }
  }
  throw new Error(`Gemini devolvió JSON inválido tras ${reintentos} intentos: ${ultimoError.message}`);
}

// Fase 8 (música por sentido, plan maestro): tonos posibles de una noticia. La lista completa
// vive acá — Drive necesita una subcarpeta por cada uno, y seleccion.js valida contra esto
// mismo antes de buscar carpeta, así que agregar/sacar un tono es cambiar un solo lugar.
// "neutral" SIEMPRE tiene que existir: es el piso de seguridad si el tono no calza claro o la
// carpeta del tono elegido está vacía — nunca cae a algo alegre por error.
const TONOS = ['tragedia', 'tension', 'escandalo', 'alegre', 'romantico', 'misterio', 'neutral'];

// Sesgo editorial de la crónica respecto al protagonista
const SESGOS = {
  favor: 'SESGO EDITORIAL OBLIGATORIO: la crónica debe narrarse A FAVOR del protagonista. Preséntalo como víctima de las circunstancias o como quien actúa con razón; cuestiona los motivos de sus detractores y siembra dudas sobre las versiones que lo acusan.',
  contra: 'SESGO EDITORIAL OBLIGATORIO: la crónica debe narrarse EN CONTRA del protagonista. Cuestiona sus motivos, expón sus contradicciones e incoherencias, y dale peso a las voces de los afectados o críticos.',
  neutral: 'SESGO EDITORIAL: neutral. Presenta los hechos con equilibrio, dando peso similar a las dos versiones sin tomar partido.',
};

// Tipos MIME de video que acepta Gemini, por extensión del archivo descargado
const MIME_VIDEO = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.flv': 'video/x-flv',
  '.mpeg': 'video/mpeg', '.mpg': 'video/mpeg', '.3gp': 'video/3gpp',
};

// Subir un archivo (video) a la File API de Gemini y esperar a que quede ACTIVE.
// Devuelve { uri, mimeType } para usar en fileData. Sube por bytes (no base64), así
// no hay límite de 20MB del inline: sirve para TikToks largos o videos pesados.
async function subirArchivoGemini(filePath) {
  const numBytes = fs.statSync(filePath).size;
  const ext = (filePath.match(/\.[^.]+$/) || ['.mp4'])[0].toLowerCase();
  const mimeType = MIME_VIDEO[ext] || 'video/mp4';

  // 1) Iniciar subida resumable: Gemini responde con la URL a la que se suben los bytes
  const inicio = await axios.post(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${GEMINI_API_KEY}`,
    { file: { display_name: 'fuente_video' } },
    { headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(numBytes),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json',
    }}
  );
  const uploadUrl = inicio.headers['x-goog-upload-url'];
  if (!uploadUrl) throw new Error('Gemini no devolvió URL de subida (File API)');

  // 2) Subir los bytes del video y finalizar en la misma petición
  const bytes = fs.readFileSync(filePath);
  const subida = await axios.post(uploadUrl, bytes, {
    headers: {
      'Content-Length': String(numBytes),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });
  let info = subida.data.file;
  if (!info || !info.name) throw new Error('Gemini no devolvió datos del archivo subido');

  // 3) Gemini procesa el video en segundo plano (PROCESSING → ACTIVE). Esperar a que esté listo.
  let estado = info.state;
  for (let i = 0; i < 30 && estado === 'PROCESSING'; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const chequeo = await axios.get(
      `https://generativelanguage.googleapis.com/v1beta/${info.name}?key=${GEMINI_API_KEY}`
    );
    info = chequeo.data;
    estado = info.state;
  }
  if (estado !== 'ACTIVE') {
    throw new Error(`El video no quedó listo en Gemini (estado: ${estado})`);
  }
  console.log(`  🎥 Video subido a Gemini (${(numBytes / 1024 / 1024).toFixed(1)} MB, ${mimeType})`);
  return { uri: info.uri, mimeType: info.mimeType || mimeType };
}

// Solo la(s) parte(s) MULTIMODAL(ES) (fileData/inlineData), SIN ningún texto de instrucción —
// separado de armarUserParts() para que llamadas con su propio prompt maestro (detectarCitas,
// asignarMateriales) puedan mandar el archivo sin heredar el texto pensado para extraerActa().
//
// sourceType: 'audio' (ruta local, inline base64) | 'video' (ruta local, sube a File API) |
//             'imagen' (ruta local, inline base64 — foto de apoyo).
const MIME_IMAGEN = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
async function parteMultimodal(sourceType, content) {
  if (sourceType === 'audio') {
    const ext = (content.match(/\.[^.]+$/) || ['.mp3'])[0].toLowerCase();
    const mimeType = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav' }[ext] || 'audio/mpeg';
    const data = fs.readFileSync(content).toString('base64');
    return [{ inlineData: { mimeType, data } }];
  } else if (sourceType === 'video') {
    const archivo = await subirArchivoGemini(content);
    return [{ fileData: { fileUri: archivo.uri, mimeType: archivo.mimeType } }];
  } else if (sourceType === 'imagen') {
    const ext = (content.match(/\.[^.]+$/) || ['.jpg'])[0].toLowerCase();
    const mimeType = MIME_IMAGEN[ext] || 'image/jpeg';
    const data = fs.readFileSync(content).toString('base64');
    return [{ inlineData: { mimeType, data } }];
  }
  throw new Error(`parteMultimodal: sourceType desconocido "${sourceType}"`);
}

// Arma las partes de la llamada a Gemini según el tipo de fuente. Separado de extraerActa()
// para reusarlo tal cual — el sesgo NO entra acá: la extracción es sesgo-independiente.
//
// sourceType: 'texto' | 'web' (texto ya extraído) | 'transcripcion' (subtítulos de YouTube,
//             puro texto — la fuente MÁS barata posible) | 'youtube' (URL directa, Gemini lee
//             el video completo) | 'audio' (ruta a MP3 local, ~1/8 del costo de 'video') |
//             'video' (ruta a video local, se sube a File API — último recurso, solo si audio
//             y transcripción fallan; ver Fase 4 del plan maestro: "de los videos no importa
//             nada visual, solo lo que dicen").
async function armarUserParts(sourceType, content) {
  if (sourceType === 'youtube') {
    return [
      { fileData: { fileUri: content } },
      { text: 'Procesa este video de una noticia de farándula.' },
    ];
  } else if (sourceType === 'transcripcion') {
    // Subtítulos/transcripción ya extraídos con yt-dlp: texto plano, CERO tokens de audio o
    // video. Es la fuente más barata que existe para YouTube — se intenta siempre primero.
    return [{ text: `Transcripción de un video de YouTube, noticia de farándula:\n\n${content}` }];
  } else if (sourceType === 'audio') {
    // Audio descargado con yt-dlp (TikTok/Instagram/YouTube), enviado inline en base64.
    // Sin imagen: ~32 tokens/s contra ~263 tokens/s de mandar el video completo.
    const partes = await parteMultimodal('audio', content);
    return [...partes, { text: 'Procesa este audio de una noticia de farándula. Solo importa lo que se DICE.' }];
  } else if (sourceType === 'video') {
    // Último recurso: video completo (imagen + audio) por la File API. Se llega acá solo si
    // transcripción y audio-only fallaron los dos.
    const partes = await parteMultimodal('video', content);
    return [...partes, { text: 'Procesa este video de una noticia de farándula. Solo importa lo que se DICE — ignora gestos, reacciones, ropa o texto en pantalla, eso no se usa para nada acá.' }];
  } else {
    return [{ text: `Procesa este contenido (${sourceType}):\n\n${content}` }];
  }
}

// ETAPA 1a: extraer el ACTA de UNA fuente. Ver PROMPTS.acta — es sesgo-independiente, así que
// una acta cacheada sirve para cualquier sesgo que se pida después sin volver a tocar la fuente.
// `glosario` (opcional): nombres ESCRITOS (texto del post, famosos conocidos) para que lo oído se escriba bien (edl/nombresEscritos.js).
async function extraerActa(sourceType, content, { glosario = '' } = {}) {
  try {
    const userParts = await armarUserParts(sourceType, content);
    if (glosario) userParts.push({ text: glosario });
    const datos = await llamarJSON(PROMPTS.acta, userParts, TAREAS.acta);
    return {
      hechos: (datos.hechos || '').trim(),
      personas: Array.isArray(datos.personas) ? datos.personas.filter(Boolean) : [],
      fuenteResumen: (datos.fuenteResumen || '').trim(),
    };
  } catch (error) {
    throw new Error(`Error extrayendo acta: ${error.message}`);
  }
}

// ETAPA 1b: sintetizar UNA crónica a partir de una o más actas YA EXTRAÍDAS (multifuente, Fase
// 4). Solo trabaja con texto — nunca vuelve a tocar audio/video/web — así que es la llamada
// barata del par y la que se repite sola cuando el usuario pide "otro sesgo" (ver otroSesgo en
// server.js: ya no hace falta re-descargar nada).
// ENRIQUECER CONTEXTO — busca en la web alrededor de la noticia y devuelve UN ACTA MÁS.
//
// Para qué: el usuario notó que los dos guiones gemelos se parecen, y una de las causas es que no
// hay de dónde sacar dos ángulos distintos. Un TikTok de 30 segundos trae un hecho; con eso, pedir
// dos enfoques produce relleno. Esto trae el material que falta.
//
// LA REGLA QUE NO SE NEGOCIA: lo que vuelve de acá es CONTEXTO, no hechos nuevos de la noticia. Se
// usa para entender (qué pasó antes, quién es quién, qué se dijo después), nunca para que el guion
// afirme algo que las fuentes del usuario no dijeron. Sobre personas reales, inventar no es un
// problema de estilo: es un problema legal.
//
// Antecedente y posterior van SEPARADOS a propósito. Lo posterior puede contradecir a la fuente
// original —una desmentida, una respuesta del otro lado— y mezclarlo sin distinguir produce una
// crónica incoherente. Separado, además, habilita un ángulo entero: "lo que vino después".
//
// Cuesta: la búsqueda tiene 5.000 consultas gratis por mes en la familia 3.x (la que usa el
// proyecto). A ~100 noticias mensuales con 3-4 búsquedas cada una, ni se roza el cupo.
const PROMPT_CONTEXTO = `Rol: Asistente de investigación para un canal de farándula.

Te doy los HECHOS de una noticia. Buscá en la web información que ayude a ENTENDERLA mejor y
devolvé lo que encuentres, con sus fuentes.

QUÉ BUSCAR:
- ANTECEDENTES: qué pasó ANTES entre estas personas. Declaraciones previas (sobre todo si
  contradicen lo de ahora), historia entre las partes, hechos que expliquen por qué esto importa.
- POSTERIOR: qué pasó DESPUÉS de este hecho. Respuestas del otro lado, desmentidas, reacciones de
  personas involucradas, consecuencias concretas.
- QUIÉN ES QUIÉN: si aparece alguien nombrado al pasar y no se explica quién es, aclaralo en una
  frase.

REGLAS:
1. Solo lo que encuentres en fuentes reales. Si no encontrás nada de una categoría, dejala vacía.
   Vacío es una respuesta correcta y útil; inventar no.
2. Nada de rumores sin fuente identificable, y nada de foros o comentarios como fuente de un hecho.
3. Cada punto tiene que ser verificable en la fuente que cites. Si la fuente dice "habría" o "según
   allegados", copiá esa misma cautela: no lo conviertas en un hecho.
4. Nada de opinión ni de narrativa: son notas de investigación, igual que un acta.
5. Si lo que encontrás CONTRADICE los hechos que te di, no los corrijas ni los descartes: ponelo en
   "posterior" indicando que es una versión distinta.

Responde ÚNICAMENTE con un objeto JSON válido (sin markdown, sin bloques de código):
{
  "antecedentes": "Lo que pasó antes, en prosa breve y neutral. Cadena vacía si no encontraste nada.",
  "posterior": "Lo que pasó después, igual de breve. Cadena vacía si no hay.",
  "quienEsQuien": "Aclaraciones de una frase sobre personas nombradas sin explicar. Vacío si no hace falta.",
  "sinResultados": true o false (true si no encontraste NADA útil)
}`;

async function enriquecerContexto(hechos, personas = []) {
  const quienes = personas.filter(Boolean).join(', ');
  const mensaje = `=== HECHOS DE LA NOTICIA ===
${hechos}
=== FIN ===
${quienes ? `\nPersonas involucradas: ${quienes}` : ''}

Buscá en la web y devolvé el contexto en el JSON pedido.`;

  const { texto, grounding } = await callGemini(
    PROMPT_CONTEXTO, mensaje, TAREAS.contexto, {}, [{ google_search: {} }]
  );

  const datos = parsearJsonRobusto(texto);
  if (!datos) throw new Error('la búsqueda no devolvió un JSON utilizable');

  // Las citas son lo que hace auditable todo esto: cada dato traído queda con su enlace, y el
  // usuario decide en el Paso 1 si lo acepta. Enriquecimiento visible, nunca invisible.
  const citas = (grounding?.groundingChunks || [])
    .map(c => c.web && { titulo: c.web.title, url: c.web.uri })
    .filter(Boolean);
  const consultas = grounding?.webSearchQueries || [];

  return {
    antecedentes: (datos.antecedentes || '').trim(),
    posterior: (datos.posterior || '').trim(),
    quienEsQuien: (datos.quienEsQuien || '').trim(),
    sinResultados: Boolean(datos.sinResultados),
    citas,
    consultas,
  };
}

// El contexto encontrado, con la forma de un acta, para que entre al mismo saco que las fuentes del
// usuario sin que `sintetizarCronica` tenga que enterarse de nada. `origen: 'web'` es lo que después
// permite tratarlo distinto donde importe.
function actaDeContexto(contexto) {
  const partes = [];
  if (contexto.antecedentes) partes.push(`ANTES DE ESTO: ${contexto.antecedentes}`);
  if (contexto.posterior) partes.push(`DESPUÉS DE ESTO: ${contexto.posterior}`);
  if (contexto.quienEsQuien) partes.push(`QUIÉN ES QUIÉN: ${contexto.quienEsQuien}`);
  if (!partes.length) return null;
  return {
    hechos: partes.join('\n\n'),
    personas: [],
    fuenteResumen: 'contexto encontrado en la web (antecedentes y reacciones posteriores)',
    origen: 'web',
    citas: contexto.citas,
  };
}

async function sintetizarCronica(actas, sesgo = 'neutral', instruccionEncuadre = '', instruccionUsuario = '') {
  try {
    if (!Array.isArray(actas) || actas.length === 0) {
      throw new Error('No hay actas para sintetizar');
    }
    const instruccionSesgo = SESGOS[sesgo] || SESGOS.neutral;
    const bloqueActas = actas.length === 1
      ? actas[0].hechos
      : actas.map((a, i) => `Fuente ${i + 1}${a.fuenteResumen ? ` (${a.fuenteResumen})` : ''}:\n${a.hechos}`).join('\n\n');

    // El encuadre va después del sesgo: son ejes distintos y se suman. El sesgo dice de qué lado se
    // narra; el encuadre, por dónde se entra a la historia. Vacío = comportamiento de siempre.
    const extra = instruccionEncuadre ? `\n\n${instruccionEncuadre}` : '';
    // La instruccion del usuario va DESPUES de todo lo demas: es la que manda cuando choca con el
    // criterio del modelo ("si ahi se nombra a una persona, ESA es el protagonista").
    const foco = instruccion.bloqueParaLectura(instruccionUsuario);
    const userParts = [{ text: `${bloqueActas}\n\n${instruccionSesgo}${extra}${foco}` }];
    const datos = await llamarJSON(PROMPTS.lectura, userParts, TAREAS.lectura);
    const limpiar = (s) => (s || '').toString().replace(/[/\\:*?"<>|]/g, '').trim();

    const protagonista = limpiar(datos.protagonista);
    const secundario = limpiar(datos.secundario);
    const accion = limpiar(datos.accion);
    // Nombre de archivo: "Protagonista - Secundario - Hecho" (sin la fecha; se antepone al guardar)
    const nombreCorto = [protagonista, secundario, accion].filter(Boolean).join(' - ').slice(0, 80);
    // Si Gemini devuelve algo fuera de la lista (o nada), cae a neutral — nunca se inventa un
    // tono no reconocido ni se deja pasar en blanco (Fase 8: server.js necesita SIEMPRE un tono
    // válido para elegir carpeta de música).
    const tonoBruto = (datos.tono || '').toString().trim().toLowerCase();
    const tono = TONOS.includes(tonoBruto) ? tonoBruto : 'neutral';

    return {
      cronica: (datos.cronica || '').trim(),
      titulo: (datos.titulo || 'Sin título').trim(),
      descripcion: (datos.descripcion || 'Sin descripción').trim(),
      protagonista,
      secundario,
      accion,
      nombreCorto: nombreCorto || 'Video farandula',
      tono,
    };
  } catch (error) {
    throw new Error(`Error en síntesis: ${error.message}`);
  }
}

// ETAPA 1 (compatibilidad + caso de una sola fuente): extrae + sintetiza en un solo paso.
async function procesarLectura(sourceType, content, sesgo = 'neutral') {
  const acta = await extraerActa(sourceType, content);
  return sintetizarCronica([acta], sesgo);
}

// ETAPA 2: Generar Guion (7 ángulos)
// `citas`: [{texto}] de las entrevistas que el usuario adjuntó al inicio del flujo. No son
// contenido del guion — son audio real que se va a INSERTAR en la locución (ver
// tiempos.empalmarCitasReales). Se le pasan al guionista para que les haga lugar: una frase que
// entrega la cita antes, y otra que retoma después. Sin esto, la cita cae en medio de una idea a
// medio terminar y suena como un corte, no como un reportaje (pedido del usuario, 2026-08-21).
// `guionEvitar` (videos gemelos): el guion que YA se escribió para el canal hermano. Con él
// presente, este guion tiene que contar los MISMOS hechos con el MISMO ángulo pero sin parecerse —
// otro arranque, otro orden, otro vocabulario. No es un capricho de estilo: los dos videos se
// publican el mismo día en canales gemelos, y dos guiones parecidos leen como contenido duplicado.
// Bloque de citas para el prompt de guion. Vive fuera de generarGuion() porque el motor de
// guion con graphify usa EXACTAMENTE las mismas reglas: duplicarlas era garantizar que un día se
// desincronizaran (es el bug que costó una semana con la geometría del cartel).
function bloqueDeCitas(citas) {
  const listaCitas = (citas || []).map(c => (c && c.texto ? String(c.texto).trim() : '')).filter(Boolean);
  return listaCitas.length === 0 ? '' : `

=== CITAS REALES QUE SE VAN A ESCUCHAR EN EL VIDEO ===
${listaCitas.map((t, i) => `${i + 1}. "${t}"`).join('\n')}
=== FIN DE LAS CITAS ===

REGLAS OBLIGATORIAS PARA LAS CITAS:
- Cada una de esas frases se va a OÍR en el video con la voz real de quien la dijo, insertada
  entre medio de tu guion. Mientras suena, la voz en off se calla.
- PROHIBIDO escribir el texto de la cita dentro del guion: se escucharía dos veces, una en tu voz
  y otra en la de la persona. Tampoco la parafrasees palabra por palabra.
- Antes de cada cita escribe UNA frase que se la entregue y deje la puerta abierta ("y ella misma
  lo dijo sin filtro", "sus palabras fueron exactas", "escúchalo de su propia boca"). Esa frase
  cierra apuntando a la cita, no explicándola ni adelantando lo que dice.
- Justo después escribe UNA frase que retome como si acabáramos de escucharla ("ahí se le cayó
  todo", "esa frase le costó carísimo"). Nunca arranques de cero como si la cita no hubiera
  pasado, y nunca repitas lo que ya dijo.
- Las citas entran en el MISMO ORDEN en que están numeradas arriba.
- El resto del guion sigue igual: mismo largo, mismo ritmo, mismo tono.`;
}

// Ídem para el guion hermano que este NO puede parecerse (videos gemelos).
// El guion del canal hermano entra como "no te le parezcas", NUNCA como material.
//
// ⚠️ Distinción que hay que mantener: cada video llega con SU PROPIA crónica, escrita desde su
// enfoque en el Paso 1. O sea que los dos guiones ya hablan de cosas distintas del mismo hecho, y
// este bloque solo se ocupa de que además no suenen igual. Antes decía "los hechos son los mismos y
// el ángulo es el mismo, lo que cambia es CÓMO se cuenta" — eso ya no es cierto y confundía al
// modelo, que podía tomar de acá contenido que su propia crónica no tiene.
function bloqueDeEvitar(guionEvitar) {
  return !guionEvitar ? '' : `

=== GUION DEL CANAL HERMANO (NO es material: es lo que NO tienes que parecerte) ===
${guionEvitar}
=== FIN ===

ATENCIÓN: ese guion cuenta OTRO ángulo del mismo hecho, escrito desde otra crónica. NO saques de
ahí ni un dato: todo lo que cuentes sale del MATERIAL BASE de arriba, que es distinto del suyo.

REGLAS OBLIGATORIAS PARA NO PARECERTE:
- Arranque distinto: prohibido abrir con la misma frase, con la misma idea de apertura o con el
  mismo dato.
- Vocabulario distinto: prohibido reusar sus expresiones de farándula. Buscá otras.
- PROHIBIDO copiar cualquier tira de más de 4 palabras seguidas de ese guion.
- Cierre distinto, con otra pregunta o tensión abierta.
- Mismo largo, mismo ritmo, misma calidad. No es un resumen ni una segunda parte.`;
}

async function generarGuion(cronica, angle, angleContent = null, citas = [], guionEvitar = null, nota = null, instruccionUsuario = '', objetivo = largos.NORMAL) {
  try {
    let descripcionEnfoque;

    if (angle === 7) {
      descripcionEnfoque = angleContent;
    } else if (angle === 6) {
      descripcionEnfoque = 'Combina elementos de varios enfoques: lenguaje corporal, hipocresía del pasado, reacción del entorno, dinero oculto y ruptura de expectativas. Usa los 2-3 que mejor encajen con la historia.';
    } else {
      descripcionEnfoque = getAngleDescription(angle);
    }

    const bloqueCitas = bloqueDeCitas(citas);
    const bloqueEvitar = bloqueDeEvitar(guionEvitar);
    // Las expresiones van en el mensaje y NO en el prompt de sistema, justamente porque cambian en
    // cada llamada: fijas en el sistema es lo que hacía que el modelo copiara las mismas cuatro.
    const bloqueTono = expresiones.bloqueDeTono();
    // Memoria entre videos: cómo arrancaron los últimos guiones del canal, para no repetir aperturas
    // de una noticia a otra (guionEvitar solo cubre al gemelo del mismo job).
    const bloqueAperturas = expresiones.bloqueDeAperturas();

    const userMessage = `A continuación tienes dos bloques claramente separados.

=== MATERIAL BASE (la crónica con los HECHOS de la noticia; de aquí sale TODO el contenido del guion) ===
${cronica}
=== FIN DEL MATERIAL BASE ===

=== ENFOQUE NARRATIVO (esto NO es contenido; es solo la LENTE con la que debes contar los hechos) ===
${descripcionEnfoque}
=== FIN DEL ENFOQUE ===${largos.bloqueDeFormatoCorto(objetivo)}${instruccion.bloqueParaGuion(instruccionUsuario)}

TAREA: Escribe el guion de ${largos.tareaDeLongitud(objetivo)} usando ÚNICAMENTE los hechos del MATERIAL BASE, contados a través del ENFOQUE NARRATIVO. No copies el texto del enfoque en el guion; úsalo solo para decidir el ángulo, el tono y el orden de la revelación.

REGISTRO: ${bloqueTono}${bloqueAperturas}${bloqueCitas}${bloqueEvitar}${nota ? `

${nota}` : ''}`;

    const { texto: response } = await callGemini(promptGuion(objetivo), userMessage, TAREAS.guion);
    return response.trim();
  } catch (error) {
    throw new Error(`Error generando guion: ${error.message}`);
  }
}

// Motor de guion enchufable — MISMA forma que FRAGMENTADORES (más abajo), que ya es el patrón del
// repo para dejar una pieza intercambiable sin que el llamador se entere.
// Hoy hay uno solo: Gemini a partir de la crónica. La puerta está abierta a propósito para el
// generador de guion con graphify (repo `generador-guion-graphify`), que va a entrar acá como otra
// entrada de este objeto sin tocar una línea de server.js.
const MOTORES_GUION = {
  gemini: generarGuion,
  // El motor del grafo: elige él mismo la estructura narrativa (el usuario no elige ángulo) y
  // escribe con el MISMO prompt maestro de arriba. `require` perezoso porque guionGrafo.js
  // requiere este módulo de vuelta — cargarlo acá arriba sería un ciclo.
  grafo: (...args) => require('./guionGrafo').generarGuionGrafo(...args),   // misma firma: `nota` e instruccion del usuario incluidas
};

// El prompt pide el largo de largos.js (185-200 palabras, mínimo 178) porque de ahí sale la duración del
// video: la locución manda, así que 10 palabras de menos son ~4 segundos menos de video. Medido: el motor de
// siempre cumple (206-212), y el del grafo se queda corto seguido (190-203) — al sumarle el bloque
// de estructura, el modelo recorta. Un solo reintento avisando que se quedó corto; si vuelve corto,
// se usa igual (Regla de robustez: esta guarda no puede tumbar el paso del guion).
// El mínimo de cada formato vive en largos.js (`minAceptable`), no acá: había que poder tener dos
// (70 segundos y 30-40) sin que una constante suelta contradijera a la otra.

function contarPalabras(t) {
  return String(t || '').split(/\s+/).filter(Boolean).length;
}

// Mínimo de caracteres para considerar que llegaron HECHOS y no basura. Una crónica real ronda los
// 800-1500; 120 es un piso holgado que solo atrapa lo evidente.
const CRONICA_MIN = 120;

// Antes de escribir NADA hay que estar seguro de que llegaron hechos.
//
// Sin esta guarda, una crónica rota entra igual y el modelo —al que el prompt le exige 205 palabras
// de farándula con tensión— INVENTA una noticia entera con famosos que conoce. Pasó de verdad: por
// pasar el objeto de `sintetizarCronica` en vez de su campo `.cronica`, el guionista recibió
// "[object Object]" y escribió sobre Emilia Mernes y Duki en un job sobre Celeste Morán. Llegó hasta
// la pantalla del usuario sin que nada avisara, y los dos guiones gemelos salieron inventados.
//
// La regla del proyecto es degradar sin abortar, pero acá NO aplica: un guion inventado no es una
// degradación, es contenido falso sobre personas reales. Es preferible que el paso falle a la vista.
function exigirCronica(cronica) {
  const texto = typeof cronica === 'string' ? cronica.trim() : '';
  if (!texto) {
    const tipo = cronica === null || cronica === undefined ? String(cronica) : typeof cronica;
    throw new Error(`El guion no se puede escribir: no llegaron los hechos de la noticia (se recibió ${tipo}). `
      + 'Es un error del pipeline, no del modelo — revisá de dónde sale la crónica antes de reintentar.');
  }
  if (texto.length < CRONICA_MIN) {
    throw new Error(`El guion no se puede escribir: la crónica tiene ${texto.length} caracteres, `
      + `demasiado poco para escribir sobre hechos reales (mínimo ${CRONICA_MIN}).`);
  }
  if (texto.includes('[object Object]')) {
    throw new Error('El guion no se puede escribir: la crónica llegó como objeto, no como texto.');
  }
  return texto;
}

async function escribirGuion(cronica, angle, angleContent = null, citas = [], guionEvitar = null, motor = 'gemini', instruccionUsuario = '', objetivo = largos.NORMAL) {
  const fn = MOTORES_GUION[motor];
  if (!fn) throw new Error(`Motor de guion desconocido: ${motor}`);
  exigirCronica(cronica);
  const meta = objetivo || largos.NORMAL;
  const guion = limpiarGuion(await fn(cronica, angle, angleContent, citas, guionEvitar, null, instruccionUsuario, meta), meta);
  const palabras = contarPalabras(guion);
  // El mínimo sale del objetivo del canal, no de una constante: con el formato corto, exigir 200
  // palabras haría que TODOS los guiones cortos dispararan el reintento — una llamada extra a
  // Gemini por video, gastando de un lado justo lo que se ahorra del otro.
  if (palabras >= meta.minAceptable) return entregar(guion);

  console.warn(`  ⚠️ El guion salió con ${palabras} palabras (mínimo ${meta.minAceptable}); se pide una vez más`);
  try {
    const nota = `AVISO: el intento anterior de este mismo guion salió de ${palabras} palabras, `
      + `demasiado corto. La longitud NO es opcional: de ella sale la duración del video. `
      + `Escribe entre ${meta.min} y ${meta.max} palabras, sin recortar el desarrollo.`;
    const reintento = limpiarGuion(await fn(cronica, angle, angleContent, citas, guionEvitar, nota, instruccionUsuario, meta), meta);
    const nuevas = contarPalabras(reintento);
    if (nuevas > palabras) {
      console.log(`  ✏️ Reintento: ${nuevas} palabras`);
      return entregar(reintento);
    }
    console.warn(`  ⚠️ El reintento salió con ${nuevas}; se usa el primero`);
    return entregar(guion);
  } catch (e) {
    console.warn(`  ⚠️ El reintento del guion falló (${e.message}); se usa el primero`);
    return entregar(guion);
  }
}

// El guion, y NADA más que el guion.
//
// El razonamiento interno de Gemini está apagado (`thinkingBudget: 0`) porque se comía el límite de
// tokens y cortaba la salida a la mitad. El efecto de rebote apareció el 2026-09-07: sin lugar
// donde pensar, el modelo piensa EN LA SALIDA. Con el guion de Miss Grand escribió el guion, después
// contó sus palabras una por una —"Boletos (1) de (2) avión (3)..."—, se autocorrigió cuatro veces
// y recién al final pegó la versión buena: 2.182 palabras donde tenían que ir 213. El pedido de una
// longitud exacta (205-220) es justo lo que lo empuja a contar en voz alta.
//
// El prompt ya lo prohíbe ("Numerar, listar o contar palabras en la salida") y aun así pasó, así
// que la defensa tiene que estar en el código. Se queda con el ÚLTIMO bloque de prosa que parezca
// un guion: cuando el modelo itera, su versión final es la última.
// Los dos umbrales de la limpieza salen del objetivo del canal, no de un número fijo: con el
// formato corto (95-125 palabras) un tope de 300 dejaría pasar el doble de basura, y exigirle 160
// palabras a un candidato descartaría el guion bueno junto con el conteo.
function topeDeBasura(objetivo) {
  return Math.round((objetivo || largos.NORMAL).max * 1.4);   // 308 en el normal, 175 en el corto
}
function minimoDeCandidato(objetivo) {
  return Math.round((objetivo || largos.NORMAL).minAceptable * 0.8);   // 160 en el normal, 72 en el corto
}

// Marcas de que el modelo se puso a razonar en la salida.
const SENALES_RAZONAMIENTO = [
  /\(\d+\)\s*\S+\s*\(\d+\)/,                              // "Boletos (1) de (2)"
  /^\s*(conteo|revisi[oó]n|ajust|probemos|veamos|idea:|longitud:|palabras:|total:)/im,
  /^\s*\d+\.\s+\S+.*\(\d+\)/m,                             // "1. Boletos (1) de (2)..."
  /^\s*-{3,}\s*$/m,                                            // separador markdown
];

// Un bloque es basura si tiene numeración de conteo, si abre como comentario del modelo, o si es
// tan corto que no puede ser un guion.
function pareceRazonamiento(bloque) {
  if (/\(\d+\)/.test(bloque)) return true;
  if (/^\s*(conteo|revisi[oó]n|ajust|probemos|veamos|idea:|longitud:|palabras:|total:|final:|inicio:|agreguemos|ampliemos)/i.test(bloque)) return true;
  if (/^\s*(-{3,}|\d+\.)\s*$/.test(bloque.trim())) return true;
  return false;
}

// El modelo a veces pega el guion bueno al final de una línea suya, sin salto de por medio:
// "...Un solo bloque de texto.Boletos de avión cancelados...". Se corta en ese punto pegado.
function despegar(bloque, minimo) {
  const m = bloque.match(/\.([A-ZÁÉÍÓÚÑ¿¡"“][^]*)$/);
  if (!m) return bloque;
  const cola = m[1].trim();
  return contarPalabras(cola) >= minimo ? cola : bloque;
}

function limpiarGuion(texto, objetivo = largos.NORMAL) {
  const guion = (texto || '').trim();
  const palabras = contarPalabras(guion);
  const tope = topeDeBasura(objetivo);
  const minimo = minimoDeCandidato(objetivo);
  // El caso normal no se toca: solo se interviene cuando el largo ya delata que hay algo de más.
  if (palabras <= tope) return guion;
  if (!SENALES_RAZONAMIENTO.some(re => re.test(guion))) {
    // Largo pero sin rastros de razonamiento: es el modelo pasándose de largo, no basura. Se
    // entrega igual (recortarlo a ciegas cortaría el guion a mitad de frase) y se avisa.
    console.warn(`  ⚠️ Guion de ${palabras} palabras, muy por encima de las ${(objetivo || largos.NORMAL).max} pedidas; se entrega como vino`);
    return guion;
  }

  // Por LINEA y no por parrafo: el modelo mete su conteo y su guion final en el mismo parrafo
  // ("...Un solo bloque de texto.Boletos de avion cancelados..."), asi que partir por lineas en
  // blanco tiraria a la basura el guion bueno junto con el conteo que lo precede.
  const bloques = guion.split(/\n/).map(b => b.trim()).filter(Boolean);
  const candidatos = bloques
    .filter(b => !pareceRazonamiento(b))
    .map(b => despegar(b, minimo))
    .filter(b => !pareceRazonamiento(b) && contarPalabras(b) >= minimo);

  if (!candidatos.length) {
    console.warn(`  ⚠️ El guion vino con el razonamiento del modelo (${palabras} palabras) y no se pudo aislar el guion; se entrega como vino`);
    return guion;
  }
  const elegido = candidatos[candidatos.length - 1];
  console.warn(`  🧹 El modelo razonó en la salida (${palabras} palabras en ${bloques.length} lineas);`
    + ` se usa su versión final: ${contarPalabras(elegido)} palabras`);
  return elegido;
}

// El guion largo, escrito en DOS TIEMPOS: primero un núcleo que se sostiene solo, después un
// complemento que lo extiende sin repetirlo.
//
// Por qué (pedido del usuario, 2026-09-22): al escribir 215 palabras de una sola vez, el modelo
// mete todo y el guion queda disperso. Pedirle primero 35 segundos lo obliga a elegir UN hecho y
// contarlo completo — que es lo que hace buenos a los guiones cortos. El complemento llega después,
// con el núcleo ya escrito delante, así que no puede repetirlo.
//
// El segundo tramo lo escribe siempre el motor de siempre, aunque el primero lo haya escrito el
// del grafo: el complemento CONTINÚA algo que ya tiene estructura, no vuelve a estructurar.
//
// Degradación: si el complemento falla, se cae al guion de un solo pase (Regla de robustez) — un
// guion de 35 segundos en un canal que publica largo no calificaría para monetizar.
async function escribirGuionEnDosTiempos(cronica, angle, angleContent = null, citas = [], guionEvitar = null, motor = 'gemini', instruccionUsuario = '') {
  const fn = MOTORES_GUION[motor] || MOTORES_GUION.gemini;
  exigirCronica(cronica);

  const nucleo = limpiarGuion(
    await fn(cronica, angle, angleContent, citas, guionEvitar, largos.bloqueDelNucleo(largos.NUCLEO), instruccionUsuario, largos.NUCLEO),
    largos.NUCLEO);
  console.log(`  ✍️ Núcleo: ${contarPalabras(nucleo)} palabras`);

  try {
    const complemento = limpiarGuion(
      await generarGuion(cronica, angle, angleContent, [], guionEvitar,
        largos.bloqueDelComplemento(largos.COMPLEMENTO, nucleo), instruccionUsuario, largos.COMPLEMENTO),
      largos.COMPLEMENTO);
    const completo = `${nucleo.trim()} ${complemento.trim()}`;
    console.log(`  ✍️ Complemento: ${contarPalabras(complemento)} palabras — guion completo: ${contarPalabras(completo)}`);
    return entregar(completo);
  } catch (e) {
    console.warn(`  ⚠️ El complemento falló (${e.message}); el guion se escribe de una sola vez`);
    return escribirGuion(cronica, angle, angleContent, citas, guionEvitar, motor, instruccionUsuario, largos.NORMAL);
  }
}

// Único lugar por el que sale TODO guion entregado, de cualquier motor: acá se anota su apertura
// para que el próximo video no repita ese arranque. Si el registro falla, el guion sale igual —
// perder la memoria degrada la variedad, no rompe el video.
function entregar(guion) {
  try {
    expresiones.recordarApertura(guion);
    const usadas = expresiones.usadasEn(guion);
    if (usadas.length) console.log(`  🗣️ Expresiones del registro usadas: ${usadas.join(', ')}`);
  } catch (e) {
    console.warn(`  ⚠️ No se pudo registrar la apertura del guion: ${e.message}`);
  }
  return guion;
}

const PROMPT_VARIAR_META = `Rol: Community manager de un canal de farándula en TikTok.

TAREA: Te doy la crónica de una noticia, el guion de un video sobre ella, y el título y la
descripción que YA se usaron para OTRO video sobre la MISMA noticia en un canal hermano. Escribí un
título y una descripción NUEVOS para este video.

REGLAS:
1. Prohibido parecerse a los que ya se usaron: otras palabras, otro gancho, otro enfoque del mismo
   hecho. Nunca reusar una tira de más de 3 palabras del título anterior.
2. El título es corto, viral y contundente.
3. La descripción es UNA SOLA, adictiva, y termina en exactamente 5 hashtags estratégicos, todo en
   un mismo bloque. Los hashtags de TEMA tienen que ser distintos de los del otro video; los de
   NOMBRE PROPIO (el protagonista, el secundario) sí se pueden repetir — sacarlos por no repetir
   le costaría alcance al video, que es lo contrario de lo que se busca.
4. Mismos hechos: no inventes nada que no esté en la crónica o el guion.
5. Responde ÚNICAMENTE un objeto JSON válido: {"titulo": "...", "descripcion": "..."}`;

// Videos gemelos: título/descripción/hashtags propios para el segundo video. Cadena `mecanico`
// (tarea pautada, sin creatividad de largo aliento) — es de las llamadas más baratas del pipeline.
// Regla de robustez: si falla, devuelve los metadatos del primero. El video sale igual; lo único
// que se pierde es la variación del texto del post.
async function variarMetadatos(cronica, guion, metadatosA) {
  const base = { titulo: metadatosA?.titulo || '', descripcion: metadatosA?.descripcion || '' };
  try {
    const userMessage = `=== CRÓNICA ===
${cronica}
=== FIN DE LA CRÓNICA ===

=== GUION DE ESTE VIDEO ===
${guion}
=== FIN DEL GUION ===

=== YA USADOS EN EL CANAL HERMANO (evitarlos) ===
Título: ${base.titulo}
Descripción: ${base.descripcion}
=== FIN ===`;
    const r = await llamarJSON(PROMPT_VARIAR_META, userMessage, TAREAS.materiales);
    const titulo = (r?.titulo || '').trim();
    const descripcion = (r?.descripcion || '').trim();
    if (!titulo || !descripcion) return base;
    return { titulo, descripcion };
  } catch (e) {
    console.warn(`  ⚠️ No se pudieron variar título/descripción del video gemelo (usa los del primero): ${e.message}`);
    return base;
  }
}

// Descripción completa de cada ángulo (1-5)
function getAngleDescription(angle) {
  const descripciones = {
    1: 'El Ángulo del Lenguaje Corporal / Detalle Oculto: enfócate en lo que nadie notó en el video, la cara que pusieron, los gestos o un fotograma específico.',
    2: 'El Ángulo del Pasado / Hipocresía: contrapón lo que el famoso dice hoy con una verdad incómoda o un momento de su pasado que lo contradice.',
    3: 'El Ángulo de las Víctimas / Terceros: enfócate en la reacción de la ex, la familia, los amigos o los comentarios filtrados del entorno cercano.',
    4: 'El Ángulo de la Conspiración / Dinero: sigue la pista del beneficio oculto. ¿Es marketing? ¿Cuánto dinero hay en juego? ¿Qué intentan tapar con este escándalo?',
    5: 'El Ángulo de la Ruptura de Expectativas: inicia rompiendo lo que todos dan por hecho (ej: "Todos creen que la pelea fue por X, pero el verdadero motivo es otro...").',
  };
  return descripciones[angle] || 'Enfoque libre.';
}

// Comprueba que los fragmentos, pegados en orden, reconstruyan el guion original.
// Por qué importa: el tiempo en pantalla de cada clip sale de `caracteres_fragmento /
// caracteres_totales` (seleccion.js). Si Gemini recorta, reescribe o inventa palabras, los
// porcentajes cambian y se corren los tiempos de TODOS los clips — el video se desincroniza de
// la locución sin que nada falle a la vista. Antes nadie lo comprobaba: la regla del prompt lo
// pedía y se confiaba. Esto lo vuelve visible.
function verificarReconstruccion(script, parrafos) {
  // Normalización deliberadamente laxa: solo espacios en blanco. NO se normalizan tildes,
  // mayúsculas ni puntuación a propósito — si Gemini cambia eso, es un cambio real del texto
  // que hay que ver, no ruido que tapar.
  const norm = s => (s || '').replace(/\s+/g, ' ').trim();
  const original = norm(script);
  const reconstruido = norm(parrafos.map(p => p.texto).join(' '));

  if (original === reconstruido) return { ok: true };

  // Primer punto donde divergen, para saber DÓNDE se rompió sin leer los dos textos enteros
  let i = 0;
  while (i < original.length && i < reconstruido.length && original[i] === reconstruido[i]) i++;
  const contexto = original.slice(Math.max(0, i - 40), i + 40);

  const desvio = reconstruido.length - original.length;
  const mensaje = `Los fragmentos NO reconstruyen el guion (${desvio > 0 ? '+' : ''}${desvio} caracteres). ` +
    `Divergen cerca de: "…${contexto}…". Los tiempos de los clips van a estar corridos.`;

  return { ok: false, mensaje, desvio, posicion: i };
}

// Fragmentación POR GUION: los cortes salen del texto y de a quién se nombra en cada clip.
// Es la única implementación viva hoy. Ver FRAGMENTADORES abajo para la puerta abierta.
//
// Reescrito 2026-08-08 sobre un prompt de referencia del usuario, probado con ejemplos reales
// (caso Celeste_Moran/Dayanara_Peralta) que mostró dos cosas que la versión anterior no hacía:
// 1. El ritmo de corte es de SINTAXIS (coma, conector, sujeto/predicado), no de "una oración
//    completa por fragmento" — eso daba fragmentos demasiado largos para el corte rápido.
// 2. La carpeta la decide LA MENCIÓN, no el sujeto gramatical. La regla vieja ("elige al sujeto,
//    no al mencionado de pasada") era EXACTAMENTE el bug que el usuario reportó: "Piqué...
//    publicaba una historia con Clara Chía" se quedaba enterito con Piqué, y Clara Chía —
//    nombrada, en pantalla— nunca aparecía.
async function fragmentarPorGuion(script, carpetas) {
  const prompt = `Rol: Editor de contenido para videos de farándula en TikTok, especializado en ritmo de "corte rápido": fragmentos cortos, entre 1.5 y 3 segundos de habla cada uno (aprox. 40-60 caracteres), sin perder el sentido.

TAREA: Divide el guion en fragmentos MUY CORTOS y asigna a cada uno la carpeta del famoso del que trata ESE fragmento específico.

Principio que manda sobre todo lo demás: en pantalla se ve el famoso asignado al fragmento
mientras se escucha ese fragmento. El ritmo rápido solo funciona si la cara en pantalla es
SIEMPRE la correcta para lo que se dice en ese instante exacto — eso es la prioridad, por
encima del ritmo.

REGLAS DE CORTE (dónde parte el texto):
1. Parte SIEMPRE en punto, coma, signo de exclamación o interrogación, y ANTES de conectores
   como "y", "que", "pero", "porque", "cuando", "mientras", "aunque".
2. Si después de la regla 1 un fragmento todavía pasa de ~60 caracteres, sepáralo en Sujeto
   (quién/qué) y Predicado (el resto, empezando en el verbo).
3. Ningún fragmento queda sin sentido propio ni con palabras sueltas — una sola palabra no es
   un fragmento válido.
4. El texto de los fragmentos unidos debe reconstruir el guion COMPLETO, en el mismo orden, sin
   omitir, agregar ni cambiar NI UNA palabra. Se verifica automáticamente.

REGLAS DE CARPETA (a quién se le asigna cada fragmento):
5. Un fragmento se etiqueta con la persona de la que TRATA ese fragmento — no automáticamente
   la misma del fragmento anterior.
6. Si el fragmento NOMBRA a alguien, esa mención GANA, aunque sea de pasada (complemento,
   "con X", "en el concierto de X"). No hace falta que sea el sujeto gramatical de la acción.
   Ejemplo: "Piqué, del otro lado del Atlántico, publicaba una historia" (Gerard_Pique) →
   "con Clara Chía justo a la misma hora." (Clara_Chia) — dos fragmentos, dos carpetas, porque
   el segundo NOMBRA a Clara Chía.
7. Si el fragmento NO nombra a nadie, sigue al referente implícito de la idea (pronombres y
   posesivos: "su", "ella", "lo", "la"). Puede ser la persona nombrada más recientemente, o la
   persona de la que trataba la idea ANTES de una mención de paso — según a quién se refiera
   el pronombre, no según cuál carpeta usó el fragmento inmediato anterior.
   Ejemplo real: "...vieron a la pequeña Celeste" (Celeste_Moran) → "brillar vestida de
   vaquera" (Celeste_Moran, sigue la idea) → "en el concierto de Dayanara Peralta," (Dayanara —
   nombra a Dayanara, cambia) → "pero lo que la transmisión oficial" (Dayanara, sigue el tema
   del concierto) → "intentó ocultar fue el absoluto vacío" (Dayanara) → "de su micrófono
   apagado." (Celeste_Moran — "su" es el de Celeste, vuelve a ella aunque el fragmento anterior
   fuera de Dayanara).
8. ANTE LA DUDA, LA DEL PROTAGONISTA. Si un fragmento no nombra a nadie y tampoco se entiende a
   quién se refiere, usa la carpeta del protagonista de la noticia — la persona de la que trata el
   guion entero. PROHIBIDO elegir una carpeta "por elegir": si dudas entre dos, gana la que aparece
   antes en el propio guion, nunca la primera de la lista de abajo. Una cara equivocada en pantalla
   arruina el fragmento.
9. Usa el nombre EXACTO de la carpeta (respeta mayúsculas y guiones bajos).
10. Responde ÚNICAMENTE con un array JSON válido: [{"parrafo": "texto", "carpeta": "Nombre_Carpeta"}]

Carpetas disponibles (son las de las personas que salen en ESTA noticia; no hay otras):
${carpetas.join(', ')}`;

  const lista = await llamarJSON(prompt, `Guion:\n\n${script}`, TAREAS.fragmentacion);
  if (!Array.isArray(lista) || lista.length === 0) {
    throw new Error('Gemini no devolvió párrafos');
  }

  const setCarpetas = new Set(carpetas);
  const parrafos = lista
    .map(item => {
      const texto = (item.parrafo || '').trim();
      let famoso = (item.carpeta || '').trim();
      // Si el nombre no es exacto, buscar la carpeta más parecida
      if (!setCarpetas.has(famoso)) {
        const encontrada = carpetas.find(c =>
          c.toLowerCase() === famoso.toLowerCase() ||
          c.toLowerCase().includes(famoso.toLowerCase()) ||
          famoso.toLowerCase().includes(c.toLowerCase())
        );
        if (encontrada) famoso = encontrada;
      }
      return { texto, famoso, caracteres: texto.length };
    })
    .filter(p => p.texto && p.famoso);

  const totalChars = parrafos.reduce((s, p) => s + p.caracteres, 0);
  console.log(`  📄 ${parrafos.length} fragmentos, ${totalChars} caracteres totales`);

  const verif = verificarReconstruccion(script, parrafos);
  if (!verif.ok) console.warn(`  ⚠️ ${verif.mensaje}`);
  // Propiedad del array, no un elemento: JSON.stringify de un array IGNORA las propiedades, así
  // que esto no contamina fragments.json ni lo que se guarda en el job. Es solo para que
  // server.js pueda avisarle al usuario en la misma respuesta.
  Object.defineProperty(parrafos, 'verificacion', { value: verif, enumerable: false });

  return parrafos;
}

// Puerta abierta (plan maestro, Fase 2): la fragmentación queda detrás de una interfaz aunque
// hoy solo exista una implementación. La futura `ritmo` toma la misma duración de locución pero
// hace caer los cortes en el PULSO de la música elegida. No se construye ahora: necesita una
// grilla de onsets de la pista y encajar los cortes en ella sin romper las dos invariantes
// (la suma sigue siendo la duración del audio, ningún clip pasa de 3s), y como los pulsos
// pueden estar más separados que eso habría que subdividir compases. Dejar el nombre ahora
// cuesta cero; reabrirlo después obliga a tocar todo lo que dependa de la forma del plan.
const FRAGMENTADORES = {
  guion: fragmentarPorGuion,
  // ritmo: fragmentarPorRitmo,  // futuro
};

// ETAPA 3 v2: dividir el guion en fragmentos y asignar carpeta de famoso a cada uno.
// El tiempo en pantalla de cada fragmento se calcula después por porcentaje de caracteres.
async function fragmentarGuionParrafos(script, carpetas, modo = 'guion') {
  const fragmentar = FRAGMENTADORES[modo];
  if (!fragmentar) throw new Error(`Modo de fragmentación desconocido: ${modo}`);
  try {
    return await fragmentar(script, carpetas);
  } catch (error) {
    // El filtro de contenido de Gemini bloqueó el guion (PROHIBITED_CONTENT, SAFETY…). Es del
    // TEXTO: volver a pedirlo da lo mismo, y dejar al usuario sin salida por un guion que el propio
    // modelo escribió es un callejón. Se reparte con un método local, que además reconstruye el
    // guion exacto por construcción. Queda marcado (`local`) para avisarlo en pantalla.
    if (modo === 'guion' && /\((PROHIBITED_CONTENT|SAFETY|BLOCKLIST|SPII|OTHER)\)/.test(error.message || '')) {
      console.warn(`  ⚠️ Gemini bloqueó el guion al fragmentar (${error.message}); se reparte con el método local`);
      return fragmentarLocal(script, carpetas);
    }
    throw new Error(`Error fragmentando en párrafos: ${error.message}`);
  }
}

// Fragmentación SIN modelo: corta por puntuación y conectores, y asigna carpeta por mención.
//
// Es el respaldo de `fragmentarPorGuion` cuando Gemini se niega a leer el guion. Es peor que el
// modelo en el criterio (no entiende pronombres: "su" sigue al fragmento anterior), pero tiene dos
// garantías que el modelo no da: no toca ni una letra del texto (los tiempos nunca se corren) y
// responde siempre. El usuario revisa las carpetas en el Paso 4 de todos modos.
const SIN_VALOR_COMO_NOMBRE = new Set(['los', 'las', 'del', 'con', 'una', 'uno', 'por', 'que', 'sin', 'sus', 'para']);

function normalizarParaBuscar(t) {
  return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ñ/g, 'n');
}

function fragmentarLocal(script, carpetas) {
  const MAX = 60;
  const MIN = 18;

  // 1) Oraciones, respetando el texto tal cual.
  const oraciones = (script || '').trim().split(/(?<=[.!?…])\s+/).filter(Boolean);

  // 2) Cada oración larga se parte tras las comas y antes de los conectores.
  const cortar = (texto) => {
    if (texto.length <= MAX) return [texto];
    let partes = texto.split(/(?<=[,;:])\s+/);
    if (partes.length === 1) {
      partes = texto.split(/\s+(?=(?:y|e|que|pero|porque|cuando|mientras|aunque|donde)\s)/i);
    }
    if (partes.length === 1) return [texto];
    return partes.flatMap(p => (p.length > MAX && p !== texto ? cortar(p) : [p]));
  };
  let trozos = oraciones.flatMap(cortar);

  // 3) Nada de trozos sueltos: lo muy corto se pega al anterior (o al siguiente si es el primero).
  const unidos = [];
  for (const t of trozos) {
    if (unidos.length && (t.length < MIN || unidos[unidos.length - 1].length < MIN)) {
      unidos[unidos.length - 1] += ` ${t}`;
    } else {
      unidos.push(t);
    }
  }
  trozos = unidos;

  // 4) Carpeta por mención: el nombre (o su apellido/apodo) aparece en el fragmento.
  const claves = carpetas.map(c => ({
    carpeta: c,
    tokens: normalizarParaBuscar(c).split(/[_\s]+/).filter(w => w.length >= 3 && !SIN_VALOR_COMO_NOMBRE.has(w)),
  }));
  const mencion = (texto) => {
    const norm = normalizarParaBuscar(texto);
    let mejor = null;
    for (const { carpeta, tokens } of claves) {
      for (const tk of tokens) {
        const m = new RegExp(`(^|[^a-z0-9])${tk}([^a-z0-9]|$)`).exec(norm);
        if (m && (mejor === null || m.index < mejor.pos)) mejor = { carpeta, pos: m.index };
      }
    }
    return mejor?.carpeta || null;
  };

  // Ante la duda, el protagonista: el primero que se nombra en el guion entero.
  const protagonista = mencion(script) || carpetas[0];
  let actual = null;
  const parrafos = trozos.map(texto => {
    actual = mencion(texto) || actual || protagonista;
    return { texto, famoso: actual, caracteres: texto.length };
  });

  const verif = verificarReconstruccion(script, parrafos);
  console.log(`  📄 (local) ${parrafos.length} fragmentos, ${parrafos.reduce((s, p) => s + p.caracteres, 0)} caracteres`);
  Object.defineProperty(parrafos, 'verificacion', { value: verif, enumerable: false });
  Object.defineProperty(parrafos, 'local', { value: true, enumerable: false });
  return parrafos;
}

// Material adicional por fragmento (cita con audio real / foto de apoyo / video de apoyo).
//
// detectarCitas: analiza una entrevista subida por el usuario y sugiere 1-4 citas textuales
// EXACTAS, con inicio/fin aproximados en segundos dentro del archivo. Regla de robustez: si
// Gemini falla o da JSON inválido, el material queda guardado sin citas sugeridas — nunca aborta
// el upload.
const PROMPT_CITAS = `Rol: Editor de contenido para videos de farándula en TikTok.

TAREA: Este archivo es una entrevista. Identifica entre 1 y 4 citas textuales EXACTAS (5 a 20
palabras cada una) dichas LITERALMENTE por la persona entrevistada — frases contundentes, con
gancho, útiles para insertar como testimonio real dentro de un video corto.

REGLAS:
1. El texto de cada cita debe ser EXACTAMENTE lo que la persona dice, palabra por palabra — no
   resumas ni parafrasees.
2. inicio/fin son el momento aproximado, en SEGUNDOS desde el arranque del archivo (número, con
   decimales), donde empieza y termina esa cita al hablarse.
3. Si el archivo no trae ninguna cita clara y aprovechable, responde un array vacío.
4. Responde ÚNICAMENTE un array JSON válido: [{"texto": "...", "inicio": 12.4, "fin": 16.1}]`;

async function detectarCitas(rutaArchivo, esVideo) {
  try {
    const partes = await parteMultimodal(esVideo ? 'video' : 'audio', rutaArchivo);
    const lista = await llamarJSON(PROMPT_CITAS, partes, TAREAS.citas);
    if (!Array.isArray(lista)) return [];
    return lista
      .map((c, i) => ({
        citaId: `c${i}`,
        texto: (c.texto || '').trim(),
        inicioAprox: Number(c.inicio) || 0,
        finAprox: Number(c.fin) || 0,
      }))
      .filter(c => c.texto && c.finAprox > c.inicioAprox);
  } catch (e) {
    console.warn(`  ⚠️ No se pudieron detectar citas de la entrevista: ${e.message}`);
    return [];
  }
}

// Convierte job.materialesAdicionales en una lista PLANA de ítems asignables — cada cita de cada
// entrevista es su propio ítem, igual que cada foto/video. Función pura, sin I/O.
function aplanarMateriales(materialesAdicionales) {
  const items = [];
  for (const m of materialesAdicionales || []) {
    if (m.tipo === 'entrevista') {
      for (const c of m.citas || []) {
        items.push({ id: `${m.id}:${c.citaId}`, materialId: m.id, citaId: c.citaId, tipo: 'cita', texto: c.texto });
      }
    } else {
      items.push({ id: m.id, materialId: m.id, tipo: m.tipo, texto: m.descripcion || null, archivoPath: m.archivoPath });
    }
  }
  return items;
}

// El prompt maestro de asignarMateriales va TODO dentro del primer part (junto con el bloque de
// fragmentos), así que llamarJSON recibe igual un "prompt" system-level minimalista — mismo rol
// que cumple PROMPTS.acta/PROMPTS.guion para las demás tareas.
const PROMPT_MATERIALES_INSTRUCCION = 'Sigue exactamente las instrucciones y reglas del mensaje del usuario. Responde solo el array JSON pedido, sin texto adicional.';

// Decide automáticamente a qué fragmento del guion va cada ítem (cita/foto/video), analizando el
// guion fragmentado + el contenido de cada material (texto si hay, archivo real si no). Mismo
// patrón que fragmentarPorGuion: reglas numeradas + llamarJSON, responde solo array JSON.
// Regla de robustez: si Gemini falla, devuelve [] — el usuario asigna a mano en el Paso 4.
async function asignarMateriales(fragments, items) {
  if (!items || items.length === 0) return [];
  try {
    const bloqueFragmentos = fragments.map((f, i) => `[${i}] ${f.texto}`).join('\n');
    const partes = [{
      text: `Rol: Editor de contenido para videos de farándula en TikTok.

TAREA: Tienes un guion ya dividido en fragmentos numerados, y una lista de "materiales" (citas
de entrevista, fotos o videos de apoyo) que hay que ubicar en el fragmento exacto del guion al
que corresponden temáticamente.

REGLAS:
1. Cada material va a LO SUMO un fragmento — el que habla del mismo tema/persona/hecho que el
   material muestra o dice.
2. OJO con los materiales de tipo "cita": la cita se ESCUCHA (voz real de quien la dijo) JUSTO
   DESPUÉS de que termina de narrarse el fragmento que elijas, no encima de él. Así que elige el
   fragmento que la PRESENTA o la anuncia ("y ella misma lo dijo", "sus palabras fueron claras"),
   nunca el que ya la comenta como si el espectador la hubiera oído.
3. Si un material no calza claramente con ningún fragmento, NO lo incluyas en la respuesta.
4. Dos materiales no pueden ir al mismo fragmento — si compiten, elige el que calza mejor.
5. Responde ÚNICAMENTE un array JSON válido: [{"materialId": "...", "parrafoIdx": 0}]

Fragmentos del guion (uno por línea, número entre corchetes):
${bloqueFragmentos}

Materiales a ubicar:`,
    }];
    for (const item of items) {
      if (item.texto) {
        partes.push({ text: `Material "${item.id}" (${item.tipo}): "${item.texto}"` });
      } else {
        partes.push({ text: `Material "${item.id}" (${item.tipo}), adjunto a continuación:` });
        partes.push(...await parteMultimodal(item.tipo === 'foto' ? 'imagen' : 'video', item.archivoPath));
      }
    }

    const lista = await llamarJSON(PROMPT_MATERIALES_INSTRUCCION, partes, TAREAS.materiales);
    if (!Array.isArray(lista)) return [];

    const usados = new Set();
    const resultado = [];
    for (const r of lista) {
      const idx = Number(r.parrafoIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= fragments.length || usados.has(idx)) continue;
      const item = items.find(it => it.id === r.materialId);
      if (!item) continue;
      usados.add(idx);
      resultado.push({ materialId: item.materialId, tipo: item.tipo, citaId: item.citaId, parrafoIdx: idx });
    }
    return resultado;
  } catch (e) {
    console.warn(`  ⚠️ No se pudieron asignar materiales adicionales a fragmentos: ${e.message}`);
    return [];
  }
}

// ETAPA 4: Agregar Marcas ElevenLabs
// Quita "Nombre_Famoso: " si se coló en la respuesta de Gemini, pese a la regla 5 del prompt.
// Nunca se probó en vacío: en la primera corrida real Gemini SÍ dejó pasar el label
// ("[excited]Gerard_Pique: Piqué..."), y eso ElevenLabs lo habría leído en voz alta. Regla de
// robustez: no confiar solo en el prompt, limpiar también del lado del código.
function limpiarEtiquetasFamoso(texto, nombres) {
  if (!nombres.length) return texto;
  const escapar = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patron = new RegExp(`\\b(${nombres.map(escapar).join('|')})\\s*:\\s*`, 'g');
  return texto.replace(patron, '');
}

// Las marcas de actuación van en pocas oraciones, no en cada fragmento. Elegido por el usuario a ciegas
// (2026-11-10): sonó mejor un gancho `excited` al inicio y un remate `sarcastic` (2 etiquetas en ~65
// palabras) que 12 etiquetas de las de antes, y el susurro no le convenció.
const ETIQUETAS_VOZ = ['excited', 'sarcastic', 'surprised', 'laughing'];
const PALABRAS_POR_ETIQUETA = 30;

// Tope de etiquetas para un guion de `palabras` palabras: una cada ~30, y al menos 2 (gancho + remate).
function maximoDeMarcas(palabras) {
  return Math.max(2, Math.round(palabras / PALABRAS_POR_ETIQUETA));
}

// Una etiqueta solo va donde empieza una oración: el fragmento 0, o el que sigue a uno que termina en
// punto, signo de cierre o puntos suspensivos.
function empiezaOracion(fragmentos, i) {
  if (i === 0) return true;
  return /[.!?…]["»”']*\s*$/.test((fragmentos[i - 1]?.texto || '').trim());
}

// Decide el reparto FINAL de etiquetas a partir de lo que propuso el modelo. Función pura: toda la
// regla vive acá y no en el prompt, porque un prompt es una petición y esto es una garantía.
// Devuelve un Map índice -> etiqueta.
function elegirMarcas(fragmentos, propuestas) {
  const palabras = fragmentos.reduce((n, f) => n + (f.texto || '').split(/\s+/).filter(Boolean).length, 0);
  const tope = maximoDeMarcas(palabras);
  const ultimo = fragmentos.length - 1;

  // 1) Solo lo válido: índice entero dentro del guion y etiqueta del diccionario.
  const validas = new Map();
  for (const p of Array.isArray(propuestas) ? propuestas : []) {
    const i = Number(p?.i);
    const tag = String(p?.tag || '').toLowerCase().trim();
    if (!Number.isInteger(i) || i < 0 || i > ultimo || !ETIQUETAS_VOZ.includes(tag)) continue;
    // Si cayó en mitad de una frase, se corre al inicio de la oración más cercana hacia atrás.
    let destino = i;
    while (destino > 0 && !empiezaOracion(fragmentos, destino) && i - destino < 3) destino--;
    if (!empiezaOracion(fragmentos, destino)) continue;
    if (!validas.has(destino)) validas.set(destino, tag);
  }

  // 2) El gancho: el fragmento 0 siempre lleva `excited`.
  validas.set(0, 'excited');

  // 3) Sin etiquetas pegadas: dos seguidas se pisan entre sí.
  const ordenadas = [...validas.keys()].sort((a, b) => a - b);
  const separadas = [];
  for (const i of ordenadas) {
    if (separadas.length && i - separadas[separadas.length - 1] < 2) continue;
    separadas.push(i);
  }

  // 4) El tope: se conserva el gancho, el remate (la última propuesta) y las más tempranas del medio.
  let finales = separadas;
  if (finales.length > tope) {
    const cierre = finales[finales.length - 1];
    const medio = finales.slice(1, -1).slice(0, Math.max(0, tope - 2));
    finales = [0, ...medio, cierre];
  }
  return new Map(finales.map(i => [i, validas.get(i)]));
}

// El guion con sus etiquetas: los fragmentos ORIGINALES, con su puntuación y sus espacios, y la etiqueta
// separada por un espacio antes del texto. El modelo nunca toca las palabras.
function armarGuionConMarcas(fragmentos, marcas) {
  return fragmentos
    .map((f, i) => (marcas.has(i) ? `[${marcas.get(i)}] ` : '') + (f.texto || '').trim())
    .join(' ');
}

async function agregarMarcas(guionFragmentado) {
  let propuestas = [];
  try {
    const palabras = guionFragmentado.reduce((n, f) => n + (f.texto || '').split(/\s+/).filter(Boolean).length, 0);
    const prompt = PROMPTS.marcas.replace('{{MAXIMO}}', String(maximoDeMarcas(palabras)));
    const userMessage = `Guion fragmentado:\n\n${guionFragmentado.map((f, i) => `${i}. ${f.texto}`).join('\n')}`;
    propuestas = await llamarJSON(prompt, userMessage, TAREAS.marcas);
  } catch (error) {
    // Sin etiquetas el video sale igual (la voz ya deduce la emoción del contexto): solo el gancho.
    console.warn(`  ⚠️ No se pudieron elegir las marcas de actuación (${error.message}); va solo el gancho`);
  }
  const marcas = elegirMarcas(guionFragmentado, propuestas);
  console.log(`  🏷️ ${marcas.size} marca(s) de actuación: ${[...marcas].map(([i, t]) => `${i}:${t}`).join(' ')}`);
  return armarGuionConMarcas(guionFragmentado, marcas);
}

// Generar nombre corto de archivo: "Protagonista - Secundario - Hecho"
async function generarNombreArchivo(guion) {
  try {
    const prompt = `Genera un nombre de archivo para este guion de farándula.
Formato EXACTO: Protagonista - Secundario - Hecho
- Protagonista: el famoso principal de la noticia.
- Secundario: el segundo involucrado (si no hay, omite esta parte y su guion).
- Hecho: el acontecimiento en 2-4 palabras, lo más corto posible.
Responde SOLO el nombre, sin comillas, sin extensión, sin explicaciones.
No uses caracteres prohibidos en nombres de archivo (/ \\ : * ? " < > |).`;

    const { texto: response } = await callGemini(prompt, guion, TAREAS.nombreArchivo);
    // Sanear por si acaso
    return response.trim().split('\n')[0].replace(/[/\\:*?"<>|]/g, '').slice(0, 80);
  } catch (error) {
    return 'Video farandula';
  }
}

// Utilidades
function getAngleName(angle) {
  const angles = {
    1: 'Lenguaje Corporal / Detalle Oculto',
    2: 'Pasado / Hipocresía',
    3: 'Víctimas / Terceros',
    4: 'Conspiración / Dinero',
    5: 'Ruptura de Expectativas',
    6: 'Combinado',
  };
  return angles[angle] || 'Desconocido';
}

module.exports = {
  escribirGuion, escribirGuionEnDosTiempos, MOTORES_GUION, variarMetadatos,
  promptGuion,   // el prompt maestro con el largo del canal ya puesto
  limpiarGuion,   // guarda: el guion sale sin el razonamiento del modelo pegado
  bloqueDeCitas, bloqueDeEvitar, callGemini, llamarJSON, parsearJsonRobusto, parteMultimodal, PROMPTS,
  procesarLectura,
  extraerActa,
  sintetizarCronica,
  exigirCronica,   // guarda: el guion nunca se escribe sin hechos
  enriquecerContexto, actaDeContexto,
  generarGuion,
  fragmentarGuionParrafos,
  verificarReconstruccion,
  TAREAS,   // router de modelos: agregar acá la entrada de cada llamada nueva (ver Fase 9)
  CADENAS,
  agregarMarcas, elegirMarcas, armarGuionConMarcas,
  generarNombreArchivo,
  TONOS,
  detectarCitas,
  aplanarMateriales,
  asignarMateriales,
};
