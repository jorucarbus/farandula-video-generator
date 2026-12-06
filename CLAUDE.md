# Motor EDL de video de farándula: reglas del producto y protocolos

Este clon (`feat/edl-motor`) es el motor de video narrativo. NUNCA tocar la carpeta de la app viva de farandula. Idioma: español neutro (ecuatoriano), nunca de España ni voseo.

## Reglas del producto (decididas por la dueña del canal; no se renegocian)
1. **La protagonista NO habla con la voz del narrador.** Solo REACCIONA a lo que escucha (gestos, miradas, parpadeo, emociones). Su boca solo se sincroniza donde el guion la CITA (comillas « » “ ” " " o `beat.cita: true`). Código: `lienzo/citas.js` + `scripts/video-narrativo.js` (`--lipsync-total` solo para pruebas). Sin citas, la boca queda en reposo.
2. **3 s máximo por clip real** (innegociable por uso legítimo; el código lo cumple, la razón es legal).
3. **Sin menores:** `--nacimiento YYYY-MM-DD` (Leidy_Alvarez: 2006-11-30); los clips de antes de los 18 se excluyen.
4. **Nunca clonar voces reales.** Los hechos sensibles (familia, vida sentimental) se revisan a mano antes de publicar. NO repetir avisos legales ni sermones: la dueña del canal ya decidió su nivel de riesgo (2026-11-24); solo mencionar algo legal si cambia una decisión concreta.
5. **Composición:** el video NUNCA va detrás del muñeco; con video, ventana flotante (~.56 de ancho) y solo tarjetas pequeñas de datos, tan abajo como la zona segura permita; sin video, el muñeco o la animación grande va al centro. Subtítulos en zona segura legible. Las expresiones nunca quedan tapadas.
6. **Muñeco = marionetas tipo Adobe Character Animator:** piezas sueltas movidas por código (cinemática inversa, resortes), NO una imagen regenerada por pose. Sin bailes de moda (no mantener movimientos). El pelo va detrás de la espalda (capa aparte).
7. **Estilo del muñeco actual:** rig de FOTOS (`assets/foto-rig`, traje `bastonera-foto`) con borde blanco tipo sticker. La plastilina y los dibujos vectoriales están DESCARTADOS (no volver a proponerlos).
8. **Uniones (hombro, codo, muñeca, cadera, cuello):** doble perfil. Cada pieza lleva su extremo redondo y se solapa con la siguiente; el pivote está en la unión; la pieza del torso va encima del brazo; manos como piezas aparte (relajada, abierta, puño, señalar) detrás del puño; codo en ángulo marcado, no curvo.
9. **Idioma/copy:** español neutro; el modo de respuesta del asistente es conciso.

## Protocolo ANTES de mostrar algo al usuario (checklist obligatorio)
- [ ] `npm test` en verde (reportar el número real de tests).
- [ ] Si cambió algo visible: renderizar y MIRAR la imagen (hoja `scripts/rig-prueba-foto.js`, cara `scripts/rig-cara-foto.js`, bocas `scripts/rig-bocas-foto.js`, o un tramo de video). Nunca afirmar "se ve bien" sin haber abierto la imagen.
- [ ] En video: correr `node scripts/qa-cuadros.js <video.mp4>` (detecta pantallas vacías) y revisar la hoja de cuadros que genera.
- [ ] Contrastar con la lista de reglas de arriba: ¿habla la protagonista sin cita? ¿video detrás del muñeco? ¿subtítulos tapados? ¿cortes visibles en uniones?
- [ ] Decir con honestidad lo que sigue mal (no solo lo que funciona) y lo que NO se verificó (p. ej. "no lo vi en movimiento", "no escuché el audio").
- [ ] Commit con la línea `Co-Authored-By` indicada, `git push` y VERIFICAR que `HEAD == origin/feat/edl-motor` (`git fetch` + `git rev-parse HEAD origin/feat/edl-motor`).
- [ ] Gasto externo (Gemini imágenes, etc.): avisar cuánto se usó.

## Protocolo para nuevas piezas gráficas
1. Primero probar UNA pieza o pose y mostrarla; recién con el visto bueno hacer el resto.
2. Si el usuario dice "se ve feo", no insistir: volver a la última versión aprobada y proponer UNA alternativa distinta.
3. Cada corrección repetida por el usuario se guarda aquí (regla) y en la memoria (`feedback`), para no repetirla.

## Ejecución
- `node scripts/video-narrativo.js --sin-llm --nacimiento 2006-11-30 --salida data-motor/lamina/x.mp4` (flags: `--hasta`, `--sin-clips`, `--sin-montaje`, `--cabeza rig-foto|plastilina|fotos`, `--lipsync-total`).
- El modelo de Gemini que elige clips necesita saldo en el proyecto `gen-lang-client-0790456846` (no el de Drive); si responde 402 el video sale casi sin clips y con huecos.
- Kit del rig de fotos: `node scripts/kit-foto-rig.js` (piezas desde `assets/kit`); bocas: `scripts/bocas-generar.js` + `scripts/bocas-elegir.js`; manos: `scripts/manos-generar.js`.

## Storyboard (experto en guion visual) — `edl/storyboard.js` + `edl/reacciones.json`
- Corre después del director y antes de ensamblar (`scripts/video-narrativo.js`; `--sin-storyboard` lo apaga). No gasta tokens: son reglas. Escribe `<video>.storyboard.md` (tabla por frase: pantalla, muñeco, plano, emoción, gestos, motivo) para revisar y aprobar.
- **El muñeco nunca va solo ni parado:** acompaña a los mapas/escenarios (comentarista abajo, señalando el dato), a las cifras/listas con carga emocional, y en toda frase con muñeco hace al menos una reacción o gesto de escucha. Un dato chico sin reacción va solo, con tomas de video (variedad).
- **Plantillas de reacción** (`edl/reacciones.json`, editable): qué le gusta (triunfo, orgullo, agradecimiento, fiesta), qué le duele (decepción, polémica, rechazo, preocupación) y neutros (duda, asombro, chisme). Si el logro es de OTRA persona con nombre propio → plantilla `rival` (inquietud, no celebra). `protagonista.alias` lista las palabras que nombran a la protagonista.
- **Planos de cámara:** cuerpo, lado, compañero (abajo), medio y PRIMER PLANO (solo reacciones fuertes, con enfriamiento de 3 frases), con movimiento suave (resortes). El muñeco cae SOLO la primera vez; después entra con fundido.
- **Emociones fotográficas** (por persona, `assets/foto-rig-<slug>`): feliz, sorpresa, triste, enojo, duda, orgullo, asco, preocupación, amor (`scripts/emociones-generar.js` + `scripts/bocas-elegir.js`). Gestos nuevos: senala_arriba, cabeza, menton, asiente.
- Para otra persona: `scripts/personas-foto.js` (geometría), generar cabeza (`cabeza-persona-generar.js`), bocas y emociones, `kit-foto-rig.js --persona <slug>`; `--persona` o la carpeta de la biblioteca eligen el muñeco.

### Reglas de composición añadidas (2026-11-24)
- **El muñeco debe aportar:** una frase con muñeco sin reacción, sin dato que señalar y que no abre ni cierra el video se convierte en principal `video` (tomas reales que ilustren). El muñeco solo se queda si hay algo que sentir/señalar o si no hay video disponible.
- **Lados:** el muñeco ocupa un lado (cuerpo/medio/primer plano/escenario, `lado: izq|der`, espejado con `espejo`) y las insignias/el escenario van al lado contrario; el lado cambia cada vez que el muñeco vuelve tras otra pieza. El comentarista de los mapas va centrado abajo.
- **Subtítulos:** una línea más arriba (y0 = 10.5 % − 1 línea) y máximo 2 líneas por bloque; el mapa con acompañante es más corto (alto .32) para no chocar.
- **Marcas sobre el video:** el círculo rojo solo va si el rostro se ve (r ≥ 0.17) y la palabra ancla habla de la protagonista (alias/corona/reina…); si no, la toma va sin marca (aviso en el log).
- **Pelo de atrás:** gira exactamente con la cabeza (`peloSigue`); si se desfasa, sobresale como una segunda pieza.

## Modo sin muñeco (decisión del usuario, 2026-11-24)
`node scripts/video-narrativo.js ... --sin-muneco`: el director nunca pone muñeco; lo que iba al muñeco pasa a `video` (montaje de tomas reales). Sin storyboard del muñeco. Tras un clip pedido (≤ 3 s) el resto de la frase se llena con otras tomas, nunca pantalla vacía.
Emparejado de tomas en 3 niveles: **exacta** (muestra lo que dice la frase) > **relacionada** (mismo tipo de situación) > **relleno con criterio** (cualquier toma donde sale ella: sola con rostro visible, o en pareja con su rostro grande; las demás solo cuando se acaban). Una cifra pequeña escrita con letras ("dos piezas") no es dato destacable.

## Duración mínima, música, mapas y personas (2026-11-24)
- **Mínimo 60 s** (62,4 s): si la voz es más corta se completa con silencio y la cola va solo con tomas + música (`--minimo` cambia el objetivo). No se alarga la voz ni se re-escalan los tiempos.
- **Música de fondo** = la biblioteca de Drive de siempre (carpetas por tono, pistas con `[inicio]` y `[lufs]`, ganancia emparejada, sin ducking): `lienzo/musicaFondo.js`. `--tono`, `--semilla` (otra pista), `--sin-musica`.
- **Mapa sobre la tarjeta del video**: sin muñeco, el mapa/cifra/lista se dibuja en la parte baja sobre el montaje (el video sigue de fondo). El mapa acepta ciudades de Ecuador (`lugar`) o un país del catálogo `PAISES` (`pais`: acerca desde una vista amplia, con marcador y nombre).
- **Fotos de las otras personas** (`edl/personas.js`): se detectan en el guion, se bajan de Wikipedia/Wikimedia (o se usa `data-motor/personas/<nombre-apellido>.jpg` puesta a mano, que manda) y salen en un círculo flotante cuando se las nombra, del lado desde el que miran hacia adentro (si no, se espeja). Sin foto fiable no hay círculo. `--sin-personas` las quita.
- **Tarjetas abajo (2026-11-24):** sin muñeco, mapa/cifra/lista van en la parte BAJA, sobre el borde inferior de la tarjeta del video (cy ≈ 0,79); no importa que salgan de la zona segura; lo único que no puede pasar es que tapen el video por completo.
- **Rostro del círculo:** el rostro de la foto se detecta con `box_2d` de Gemini (rectángulo 0-1000), recorte cuadrado de 3 veces el radio centrado en el rostro.
- **App agente (futuro):** ofrecer la opción de AUMENTAR/cambiar las fotos de los mencionados (el usuario pasa los Instagram oficiales o sube una foto; `data-motor/personas/<nombre-apellido>.jpg` manda sobre Wikipedia).
- **Zoom digital y gráfico que crece (2026-11-24, de los reels de Instagram):** las tomas del montaje dan un golpe de zoom (~10 %, sube en 0,12 s y se relaja en ~0,7 s) en cada palabra clave (anclas de insignias, mapas y gráficos), separados ≥ 2,2 s. Principal `grafico`: 2 a 5 barras que crecen en su palabra (cifra y etiqueta literales de la frase; la mayor en rojo) sobre la tarjeta del video; las reglas lo activan con 2+ cifras con su palabra. Prueba visual: `node scripts/probar-grafico.js`.
- **Sonidos reales (2026-11-24):** los efectos (pop, clic, tick, golpe, trazo, ding y el nuevo whoosh de las transiciones) usan muestras CC0 de Freesound vía Openverse en `assets/sfx/` (autor, licencia y origen en `assets/sfx/MANIFEST.json`); si faltan, queda el sintético de respaldo; `SFX_SINTETICOS=1` fuerza el sintético. Reponer o cambiar: `node scripts/sfx-buscar.js "<consulta>"` y editar `ELEGIDOS` en `scripts/sfx-descargar.js`.

## En vivos → citas (2026-11-29, plan en `docs/plan-en-vivos.md`)
- Etapa 1 hecha: `node -r dotenv/config scripts/en-vivo-citas.js <link> --pais ecuador|mexico` graba (yt-dlp, mejor calidad emitida), transcribe con Whisper LOCAL `large-v3-turbo` en GPU (sin VAD: borra voz bajo música) y Gemini lee SOLO el texto; los tiempos de cada cita salen de Whisper (cita no literal = descartada). Carpeta `data-motor/en-vivos/<fecha>-<nombre>-<id>/`.
- Matar yt-dlp en Windows deja su ffmpeg huérfano: usar `detenerArbol` (`envivo/grabar.js`).
- Disco de Telegram de farándula (`disco-farandula/`, puerto 8095, sin cifrado) + pestaña «Archivo (Telegram)» del gestor: archiva renders publicados y en vivos usados; borra local/Drive SOLO tras verificar las piezas en el canal. Sesión propia (`login.bat`, con el disco apagado); nunca tocar `disco.session` del disco VR.
- Guion por Telegram (etapa 2): `gestor/telegramBot.js`; el guion se aprueba en el PC o en el bot, lo primero vale y el otro lado se cierra solo. Activar: `TELEGRAM_BOT_TOKEN` en `.env` + `scripts/telegram-vincular.js`. Nunca mostrar el token ni el chat.
- Noticia alrededor de una cita de en vivo (etapa 3): gestor pestaña «En vivos» → `/api/envivo-noticia`; el guion presenta la cita con ':' (marca `[CITA]` al aprobar, se puede mover) y `scripts/insertar-cita.js` empalma el clip con su audio original al final del render (única toma > 3 s).
- Agenda (etapa 4, `envivo/agenda.js`): el gestor vigila canales de YouTube (`/live` cada 4 min) y programados por hora, graba solo en procesos desprendidos (`--parar-si`), mantiene la PC despierta mientras haya agenda (`envivo/despierto.js`) y al terminar manda las citas a Telegram con «Hacer noticia» (`gestor/enVivoTelegram.js`). `SIN_AGENDA=1` la apaga.

## Registro de costos (2026-12-06)
- `costos/registro.js` anota cada llamada que cuesta en `data-motor/costos/AAAA-MM.jsonl`: Gemini (tokens de `usageMetadata`, `modelVersion` real, pensamiento como salida, audio aparte, búsquedas de Google), ElevenLabs (caracteres), imágenes de los scripts del kit, Whisper local (segundos de GPU, $0, con su equivalente en RunPod serverless) y RunPod cuando se use. El USD se calcula al anotar con `costos/precios.json` (editar ahí cuando cambien; los marcados `supuesto` no figuran con ese nombre en la página de Google). Gemini Flash sube a $1.50/$7.50 el 2027-01-01.
- A qué se carga: `COSTO_TRABAJO` (el gestor lo pone en cada trabajo) y `COSTO_ETIQUETA` (`envivo:<carpeta>` en la agenda). Nunca lanza; no escribe durante `node --test` salvo con `COSTOS_DIR`; `SIN_COSTOS=1` lo apaga.
- Ver: pestaña «Costos» del gestor o `node scripts/costos.js --dias 7`. ElevenLabs va a precio de lista de la API: con plan de suscripción el gasto real es la cuota del plan.

## Modelos locales (Ollama, 2026-12-06) — gratis, opt-in, informe en `docs/informe-local-2026-12-06.md`
- GPU: RTX 3070 8 GB; Windows y las apps ocupan ~5,5 GB, así que los modelos de 6+ GB corren mitad en CPU. Whisper y Ollama se turnan.
- `memoria/` (bge-m3 + qwen3:8b): memoria por persona. `node scripts/memoria.js ingerir | contexto "<persona>" "<tema>" | contradicciones | resumen`. Es CONTEXTO, nunca hechos nuevos; lo no confirmado no se usa. Aún no entra al prompt del guion.
- `envivo/prefiltro.js` (qwen3:8b): puntaje 0-10 por bloque de 60 s antes de Gemini; umbral sugerido 6 para realitys. Aún no está conectado a `en-vivo-citas.js`.
- `edl/biblioteca.js` `llamarLocalCuadros` (qwen2.5vl:7b): etiquetado local de clips, `ETIQUETAR_LOCAL=1`. Medido contra Gemini: ver informe.

