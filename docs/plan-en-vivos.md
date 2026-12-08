# Plan: en vivos → citas → noticias (2026-11-29)

Reemplaza al plan viejo "stream-monitor" (2026-09), que solo grababa audio y lo subía a Drive. Ahora se guarda
el **video** del en vivo, se sacan de ahí las citas con más potencial, la usuaria elige desde **Telegram**, y el
motor arma la noticia **alrededor de la cita** (con su audio original) para el canal y su gemelo según el país.

## Flujo completo

1. **Agenda** (gestor, pestaña "En vivos"): link, nombre, país (Ecuador | México), hora. En YouTube también se
   puede "vigilar canal": cada pocos minutos se revisa si empezó un directo.
2. **Grabar** el en vivo completo con la mejor calidad que emita el streamer (Full HD si la hay; no se puede
   superar lo que se transmite). YouTube primero (yt-dlp; streamlink opcional), otras plataformas después.
3. **Whisper local** con tiempos por palabra (venv `whisper-venv`, `WHISPER_PY`; GPU RTX 3070 si carga, si no CPU).
4. **Gemini solo con TEXTO** (tarea mecánica barata, nunca el video): las citas más controversiales o con más
   potencial viral, cada una con t0/t1 exactos (tomados de las palabras de Whisper), tema, por qué pega y
   personas mencionadas.
5. **Bot de Telegram propio** (lo crea la usuaria con BotFather; token y chat autorizado en `.env`, nunca en
   logs): "terminó el en vivo X (país): N citas" y botones para elegir.
6. **Recortar** cada cita elegida del video grabado (ffmpeg, margen corto antes y después).
7. **Noticia alrededor de la cita**: el narrador contextualiza, entra la cita en video con su audio original (lo
   que dure la frase: **excepción aprobada a la regla de 3 s, solo para la cita**) y el narrador complementa con
   datos del resto del en vivo (y web opcional). Con la cita ya insertada, Whisper vuelve a medir el **armado
   final** (narración + cita) para los tiempos de subtítulos y gráficos. Canal + gemelo según el país:
   Ecuador = Embajadores del Chisme + La Naple; México = Chismex Picante + Supe Lupe (`canales.json`).
8. **Drive** como hoy (`scripts/publicar-en-drive.js`) y Telegram manda título y descripción de cada video.
9. **Archivo**: grabación completa + transcripción a un canal privado de Telegram "Grabaciones en vivo",
   reutilizando `C:\Users\jorucarbus\telegram-disco` (Telethon, cuenta de usuario; partes ≤ 2 GB; cifrado
   opcional). Lo local se borra solo tras confirmar la subida. `disco.session` es la sesión real: nunca se
   borra ni se copia; las pruebas usan una sesión temporal.
10. **La PC queda prendida**: se evita la suspensión mientras haya agenda; el gestor ya se reabre solo
    (`gestor/mantener-gestor.bat`).

## Etapas (cada una se prueba antes de pasar a la siguiente)

### Etapa 1 — grabar + Whisper + citas (CLI)
Un comando: `node -r dotenv/config scripts/en-vivo-citas.js <link> [--pais ecuador|mexico] [--nombre X]
[--recortes 3] [--modelo small] [--hasta-minutos N]`.

| Pieza | Archivo | Qué hace |
|---|---|---|
| Grabación | `envivo/grabar.js` | yt-dlp, `bv*+ba/b` (mejor video + mejor audio), MP4/MKV; para directos `--live-from-start` opcional; carpeta `data-motor/en-vivos/<fecha>-<nombre>/` |
| Audio | `envivo/grabar.js` | WAV 16 kHz mono con ffmpeg (lo que oye Whisper) |
| Transcripción | `herramientas/whisper_palabras.py` + `edl/tiemposPalabras.js` | se agrega elección de dispositivo (`WHISPER_DEVICE=cuda|cpu|auto`) y segmentos; `transcripcion.json` |
| Citas | `envivo/citas.js` | arma el texto con marcas de tiempo por bloque, pide a Gemini (`TAREAS.citasEnVivo`, cadena mecánica) citas literales; los tiempos NO los inventa el modelo: se buscan las palabras de la cita en la transcripción y se toman t0/t1 de Whisper. Cita que no se encuentra literal = descartada |
| Recortes | `envivo/recortar.js` | ffmpeg, margen 0,35 s antes / 0,5 s después, re-codifica (corte exacto, no al keyframe) |
| Pruebas | `test/envivo.test.js` | búsqueda de la cita en las palabras, descarte de inventadas, armado de bloques, argumentos de yt-dlp/ffmpeg, todo sin red |

Salida en la carpeta del en vivo: `video.*`, `audio.wav`, `transcripcion.json`, `citas.json`
(`[{texto, t0, t1, tema, motivo, personas, puntaje}]`), `recortes/cita-01.mp4…`.

Lista = probado con un video real corto de YouTube y `npm test` en verde.

### Etapa 2 — bot de Telegram para elegir
- `envivo/telegram.js`: Bot API por HTTPS (sin librerías), `getUpdates` en bucle largo dentro del gestor.
- Solo responde al chat autorizado (`TELEGRAM_CHAT_ID`); token en `TELEGRAM_BOT_TOKEN`. Nunca se imprimen.
- Mensaje por en vivo terminado + una tarjeta por cita (texto, tema, motivo, duración) con botones
  "Hacer noticia" / "Descartar"; se puede mandar el recorte como video para oírlo.
- Lo elegido queda en `citas.json` (`elegida: true`) y entra a la cola del gestor.
- **Pregunta para la usuaria en esta etapa**: ¿aprobar el guion también desde Telegram (Aprobar / Otra versión)
  o que salga directo?

### Etapa 3 — noticia alrededor de la cita (el cambio grande)
- Crónica/hechos desde la transcripción completa del en vivo (texto, barato) + web opcional.
- Guion con un beat `cita` real: narración de entrada → **clip de la cita con audio original** → retoma.
- `scripts/video-narrativo.js` / `lienzo`: insertar el clip con su audio (desplaza la voz, no la tapa), con la
  excepción de duración solo para ese clip; el resto sigue con la regla de 3 s.
- Después de insertar, **Whisper sobre el audio final** (narración + cita) → tiempos de subtítulos, zooms y
  gráficos. Durante la cita: subtítulos de la cita (lo que dice la persona), boca del muñeco no aplica.
- Gemelo según país (`canales.json`), Drive con `publicar-en-drive.js`, Telegram manda título + descripción.

### Etapa 4 — archivo en Telegram + agenda que vigila
- Puente Node → `telegram-disco` (Python/Telethon) para subir grabación + transcripción al canal privado
  "Grabaciones en vivo", en partes ≤ 2 GB; borrar lo local solo tras confirmar.
- Pestaña "En vivos" en `gestor/public/index.html` + endpoints en `gestor/servidor.js` (`/api/envivos`).
- Vigilar canal de YouTube (yt-dlp sobre `/@canal/live`, cada 3-5 min), grabar al empezar.
- Evitar suspensión de Windows mientras haya agenda (`SetThreadExecutionState` vía PowerShell o `powercfg`).

## Decisiones fijas
- Gemini nunca ve el video ni el audio del en vivo: solo texto. Los tiempos salen de Whisper, no del modelo.
- La cita va con su audio original; es la única toma que puede pasar de 3 s.
- Sin menores: se respeta `--nacimiento` cuando aplique a la persona del en vivo.
- No hacer `require` de `scripts/noticia-a-video.js` ni `scripts/compilado-diario.js`.
- Secretos de Telegram solo en `.env`; `disco.session` intocable.

## Estado

### Etapa 1 — HECHA (2026-11-29)
`node -r dotenv/config scripts/en-vivo-citas.js <link> [--nombre X] [--pais ecuador|mexico] [--recortes 3] [--max 10]
[--modelo large-v3-turbo] [--hasta-minutos N] [--desde-inicio] [--vad] [--sin-citas]`. Código en `envivo/`
(`grabar.js`, `citas.js`, `recortar.js`), pruebas en `test/envivo.test.js`.

Probado con:
- Video grabado (Dalia Bucaram, 5 min, 1080p AV1): grabación 1080p, Whisper en GPU 14 s, 3 citas ubicadas
  literalmente, recortes de 7,5 a 30 s. Re-transcribí cada recorte: empiezan y terminan en las palabras de la cita.
- En vivo real (Ecuavisa, cortado a 1 min): 720p60 (lo máximo que emite), archivo bien cerrado, 0 citas (eran
  resultados electorales: correcto que no haya).

Lo aprendido (ya aplicado):
- **Modelo `large-v3-turbo` en GPU** por defecto para en vivos: `small` oía mal ("símo de básica"). Se instalaron
  `nvidia-cublas-cu12` y `nvidia-cudnn-cu12` en `whisper-venv`; `herramientas/whisper_palabras.py` agrega sus DLL y,
  con `WHISPER_DEVICE=auto`, cae a CPU si la GPU no carga.
- **Sin VAD por defecto**: el filtro de silencios borraba la voz que suena bajo música y descuadraba los tiempos
  (una cita empezaba 7 s antes). Sin VAD: 671 palabras contra 538, tiempos correctos, sin repeticiones inventadas.
  `--vad` sigue disponible para en vivos con mucho silencio.
- Whisper estira la **primera palabra tras una pausa** hacia atrás: se recorta a 0,25 s + 0,09 s por letra.
- El margen del recorte (0,35 s antes / 0,5 s después) **no cruza la palabra vecina** (deja mínimo 0,12 s).
- Re-transcribir un clip corto con música da alucinaciones ("Gracias por ver el video" con duración 0): no sirve
  como única verificación; comparar con el contexto.
- En vivo con tope: `--downloader-args ffmpeg_o:-t N` (ffmpeg se cierra solo). Matar yt-dlp en Windows dejaba a su
  ffmpeg grabando huérfano: `detenerArbol` usa `taskkill /T /F` (respaldo y, en la etapa 4, cancelar grabaciones).
- Fecha de la carpeta en hora local (antes salía en UTC y cambiaba de día por la noche).

## Disco de Telegram de farándula (2026-12-05)
- Código en `disco-farandula/` (Python, basado en el disco VR, SIN cifrado); datos fuera de git en `C:\Users\jorucarbus\disco-farandula` (.venv, .env, `disco-farandula.session`, `index.db`, tmp). Puerto 8095 (`DISCO_PUERTO`; su `.env` manda sobre lo heredado: el gestor trae `PORT=3001`).
- 4 carpetas = 4 canales: chismexpicante, supelupe, embajadoresdelchisme, lanaple (invitaciones en `.env` como `INVITE_<carpeta>`; `login.bat canales` se une y escribe `CANAL_<carpeta>`).
- Video .mp4 ≤ 1,9 GB va tal cual (se ve en Telegram); más grande o .mkv se pasa a .mp4 y se parte con ffmpeg `-c copy` en segmentos que se ven solos; al bajar se unen con concat. Lo que no es video, por bytes.
- Archivador (`archivo/archivador.js`, `scripts/archivar.js`, pestaña «Archivo (Telegram)» del gestor): renders con `publicado=true` → canal de su ficha; en vivos con `usado.json` → canal de su país (Ecuador → Embajadores del Chisme, México → Chismex Picante). Subir → el disco verifica cada pieza → `/api/verificar` otra vez → recién ahí se borra lo local y Drive va a la papelera. Registro en `data-motor/archivo.json`.
- El gestor enciende el disco solo (cada 2 min) salvo que se apague con el botón (`data-motor/gestor/disco-apagado.flag`). `login.bat` solo con el disco apagado.
- NO verificado aún con Telegram real: falta que la dueña inicie sesión (`disco-farandula\login.bat`).

## Etapa 2 — aprobar el guion por Telegram (2026-12-05)
- Decisión de la dueña: las dos puertas. El guion queda «por aprobar» en el gestor como siempre Y llega al bot (`gestor/telegramBot.js`, Bot API con long polling, dentro del gestor). Lo primero que se apruebe vale; el otro lado se actualiza solo: el mensaje de Telegram se cierra diciendo qué pasó y dónde, y sus botones dejan de servir (cada envío lleva un número de vez).
- Desde Telegram: ✅ Aprobar, ↻ Otra versión, y corregir RESPONDIENDO al mensaje de un guion con el texto completo (se guarda y se aplica al aprobar). Usa los mismos endpoints del gestor, que se niegan si ya no espera: no hay doble aprobación.
- Activar: crear el bot con @BotFather, `TELEGRAM_BOT_TOKEN=` en `.env`, `node -r dotenv/config scripts/telegram-vincular.js` (manda `/vincular CÓDIGO` al bot; guarda `TELEGRAM_CHAT_ID`), reiniciar el gestor. Solo ese chat manda. El token nunca se imprime.
- Límites: solo la pausa del guion va a Telegram (carpetas y distribución siguen en el PC); la PC tiene que estar encendida. NO verificado con Telegram real.

## Etapa 3 — noticia alrededor de la cita (2026-12-06)
- Gestor, pestaña «En vivos»: cada en vivo con sus citas (se oyen los recortes) y «Hacer noticia» (quién habla, con gemelo). Canal por país (Ecuador → Embajadores del Chisme + La Naple; México → Chismex Picante + Supe Lupe). Endpoint `/api/envivo-noticia` (`gestor/enVivoRutas.js`).
- Lectura desde la transcripción del en vivo alrededor de la cita (±10 min, la cita marcada entre « »; `envivo/noticiaCita.js` `textoFuente`), solo texto.
- Guion: se le pide una frase que presente la cita y termine en ':' sin repetirla. Si el guion no la trae (pasó en la prueba real: el modelo/la revisión la quitaron), antes de la voz se agrega «…, y así lo contó:» a la frase más parecida a la cita (sin costo).
- Al aprobar (PC o Telegram) el guion se muestra con `[CITA]` donde entra el clip; si ella mueve la marca, entra donde la dejó (`g.cita.caracter`). La marca nunca llega a la voz.
- Render: el video narrativo sale como siempre (sus tiempos de subtítulos, zooms y gráficos no cambian) y `scripts/insertar-cita.js` EMPALMA después la cita: narración hasta el corte (en el silencio entre palabras) + clip del en vivo con su audio original + resto de la narración. Por eso no hace falta re-Whisper del armado: la narración no se mueve, solo se corre.
  - Clip: bordes negros quitados (cropdetect), a lo ancho sobre su propio fondo desenfocado, rótulo rojo «EN VIVO · nombre», subtítulos con las palabras de Whisper debajo del video (el video fuente suele traer su propio texto abajo).
  - Volumen: la cita se iguala al nivel medido del video (+1 LU); en la prueba la narración+música estaba en -26 LUFS y la cita cruda en -16.
  - Única toma que pasa de 3 s. La música se corta durante la cita y retoma después.
  - Al terminar marca el en vivo como usado (`usado.json`) para que el archivador pueda guardarlo en Telegram.
- Pendiente: elegir la cita desde Telegram (tarjetas «Hacer noticia») va con la etapa 4 (cuando la agenda grabe sola y avise al terminar el en vivo).

## Etapa 4 — agenda que vigila y graba sola (2026-12-06)
- `envivo/agenda.js` (dentro del gestor, revisa cada minuto; `SIN_AGENDA=1` la apaga). Estado: `data-motor/en-vivos/agenda.json`.
  - **Canales vigilados** (YouTube): cada 4 min mira `<canal>/live`; si hay directo nuevo, lo graba desde el inicio (tope 6 h).
  - **Programados**: link + hora; revisa desde 5 min antes hasta 90 min después (cada 2 min); un video ya subido se graba a la hora.
  - Cada grabación es un proceso aparte y desprendido (`scripts/en-vivo-citas.js --parar-si <marca>`), fuera de la cola de videos: sigue si el gestor se reinicia (se vuelve a seguir por su pid). Máximo 2 a la vez. Falla sin que nadie la detenga → se reintenta hasta 3 veces.
  - «Detener y sacar citas» escribe la marca de parar: corta la grabación y sigue con Whisper + citas sobre lo grabado. «Cancelar» mata el árbol sin citas.
- `envivo/despierto.js`: mientras haya grabación, canal vigilado o programado en las próximas 12 h, la PC no se suspende (`SetThreadExecutionState`; la pantalla sí puede apagarse). Sin agenda, suspensión normal.
- Al terminar: aviso por Telegram (`gestor/enVivoTelegram.js`) con resumen + tarjetas de las 5 mejores citas (con su recorte si pesa < 45 MB) y botones «🎬 Hacer noticia» (llama a `/api/envivo-noticia`; el guion llega luego al bot para aprobarlo) / «Descartar». Cada cita se pide una sola vez.
- Panel «Agenda» en la pestaña En vivos: vigilar canal, grabar ahora, programar, grabaciones en curso con su registro.
- Verificado: pruebas (7) con yt-dlp y procesos falsos; grabación real de un video de 5 min desde «Grabar ahora», que siguió viva al reiniciar el gestor. NO verificado: Telegram real (falta crear el bot), un directo real de horas, la PC suspendiéndose de verdad.

## Etapa 5 — podcasts ya publicados (2026-12-07)
- Pestaña «En vivos y podcasts» → «Analizar podcast»: uno o varios links de YouTube (`link | invitado` por línea), nombre, invitado, país. Cola aparte en la agenda (`st.cola`): de a uno, sin ocupar los 2 cupos de los directos. Si falla, retoma donde quedó (3 intentos, 10 min entre ellos).
- Canal tipo `podcast`: cada hora mira `<canal>/videos` (no `/streams`: un podcast que solo se transmite en directo se vigila como en vivo). Solo episodios nuevos desde que se agregó y de al menos `minDuracion` (20 min). Estreno, directo en curso o recién terminado (`post_live`): espera. «Ver últimos episodios» deja elegir a mano. Un canal de podcast NO mantiene la PC despierta; un episodio en cola sí.
- `envivo/podcast.js` + `en-vivo-citas.js --podcast`: baja solo el audio → Whisper → citas → en video solo el tramo de cada cita (10 s antes, 4 s después, hasta 1080p) en `tramos/` con `tramos.json`.
  - El inicio de cada tramo se MIDE comparando su audio con el del episodio (también delata un doblaje automático). Parecido < 0,6 en dos intentos → se baja el video completo y se avisa (`avisoVideo`).
  - Los tramos se piden por HLS: con los formatos directos YouTube frena a ffmpeg y se cuelga (> 15 min sin bajar nada; por HLS, 7 s).
  - `videoDeCita()` da archivo + segundo del episodio en que empieza; lo usan `insertar-cita.js`, los recortes y el gestor. El archivador manda el tramo de la cita usada y los demás como adjuntos (el disco verifica ambos antes de borrar).
- **Quién habla siempre lo confirma la dueña** (gestor o Telegram: «🎬 Lo dijo X» / «✍️ Otra persona»). El modelo solo sugiere: en la prueba real le atribuyó a Gina López una frase de la conductora («…de que Gina está con él por interés»). Si la frase nombra a quien supuestamente habla, no hay sugerencia. `/api/envivo-noticia` rechaza un podcast sin `persona`.
- Textos: rótulo «PODCAST · nombre»; lectura y guion dicen en qué podcast, nunca «hoy», «acaba de decir» ni «en vivo».
- **La fecha del episodio no se cuenta por defecto** (decisión de la dueña, 2026-12-07). Gemini clasifica cada cita en la misma llamada: `atemporal` (anécdota, chiste, confesión: sin fecha ni «hace años»; la lectura ni siquiera la recibe) o `coyuntural` (polémica, opinión o decisión de ese momento). La coyuntural de un episodio de más de 14 días se ubica una vez: `momento` («cuando esperaba a su bebé», solo con datos del episodio) o mes y año. El guionista ignoró esa orden en las 3 pruebas reales, así que `asegurarMomento` lo agrega por código antes de aprobar. El tipo se ve en la tarjeta (gestor y Telegram) con la fecha y se cambia en el gestor (queda en `citas.json`).
- El quitador de bordes negros es más estricto en podcast: tomaba el fondo negro del estudio como borde y recortaba casi hasta la cabeza.
- yt-dlp va con `youtube:lang=es`: sin eso los títulos llegan traducidos al inglés.
- Medido (Gina López en «Quiero saber de ti», 1 h 57 min): Whisper 281 s; Gemini 3 llamadas, **$0,014 por episodio**; 10 tramos con desfase de 0,04 s (corregido; imagen a ≤ 1 cuadro del episodio); 137 MB en vez de ~1,4 GB.
- NO verificado: guion real de un podcast (lectura + guion + voz), Telegram y archivado reales, un episodio nuevo detectado solo en un canal vigilado, el respaldo de video completo con un episodio real.

## Etapa 6 — quién dice cada parte de un podcast (2026-12-07)
- `herramientas/voces.py` + `envivo/voces.js`: separación LOCAL y gratis en CPU (pyannote segmentation 3.0 + huella de voz WeSpeaker resnet152). Venv aparte, `C:\Users\<usuario>\voces-venv` (Python 3.13: `sherpa-onnx numpy scipy onnxruntime`), con los modelos en `voces-venv\modelos` (`segmentacion.onnx` y `wespeaker_en_voxceleb_resnet152_LM.onnx`, de las publicaciones oficiales de k2-fsa/sherpa-onnx). Otras rutas: `VOCES_PY`, `VOCES_MODELOS`. Si falta o falla, el análisis sigue sin voces.
- Corre entre Whisper y Gemini. Queda en `voces.json` (una letra por palabra de la transcripción) y `voces/` (muestras para oír). Con invitados y conductores puestos, ese es el máximo de voces.
- **Participantes** por episodio en el gestor (editable); los conductores se recuerdan por podcast (`data-motor/voces/podcasts.json`). La dueña oye las muestras y dice quién es cada voz; nunca se adivina. Una voz nombrada se propone en los próximos episodios de ESE podcast (parecido ≥ 0,6 y 0,15 más que la segunda), con botón «Confirmar».
- Cada parte de una cita se puede corregir con su selector. Donde hablan encima o la voz no es clara queda «¿?»: sin nombre en lectura, guion y subtítulos.
- Gemini recibe el texto con `[nombre]` / `[Voz A]` / `[¿?]` y puede elegir un diálogo corto como cita. Lectura y guion atribuyen a cada quien solo lo suyo. Subtítulos en diálogo: blanco para quien dice lo principal, un color por cada otra persona, nombre chico encima si está identificada, gris si no se distingue. El rótulo sigue siendo solo el podcast.
- Episodio ya analizado: «Separar voces» en el gestor o `node envivo/voces.js <carpeta>`; usa los tramos de las citas, sin Gemini.
- Medido: 71 min de audio en 195 s; los 10 tramos de El Pabellón en 15 s. Límites: frases de menos de ~0,7 s, risas y voces encima fallan o quedan «¿?»; el cambio de voz puede caer una palabra antes o después.
- NO verificado: un episodio completo con voces y Gemini de punta a punta, ni reconocer una voz en otro episodio real.
- **Nombres mal oídos** (editable en el panel de participantes, por podcast): `Kreizivoy = Crazy Boy, Creasy Boy…; Luisao = Luis Sao, Luisado…`. Se corrige en las palabras antes de Gemini, en citas, subtítulos y lectura, y otra vez en guion, título, descripción y hashtags.
- Directo que empezó hace más de 6 h (reality 24/7): la agenda lo graba desde AHORA, no desde el inicio.

## Etapa 7 — noticia con cita en 5 partes (2026-12-07, forma por defecto)
- GANCHO (clip, tras el cuadro de portada) → narrador → CONTEXTO (clip) → narrador → REMATE (la parte fuerte completa; el video termina ahí). `envivo/partesCita.js`; `--cita-simple` en `noticia-a-video.js` vuelve a la cita única.
- Una llamada barata a Gemini propone los trozos literales (~$0,0007 por noticia); los tiempos son de Whisper. El gancho (1,8-5,5 s) se corrige o se descarta si deja fuera un «no», «dice que», una condición, una pregunta, o si después se desmiente o era broma. Solo lo dice quien dice la cita. Sin gancho honesto: formato de una `[CITA]`.
- Contexto de 4-13 s, dicho sobre todo por la misma persona y sin quedar a medias; si no hay, el video sale sin él. Si cae fuera de los tramos bajados, se baja aparte y se ubica con Whisper.
- Narración de 85 a 165 palabras según los clips y los datos. La lectura de un podcast usa ±80 s alrededor de la cita (antes ±10 min: metía otros temas del episodio). La instrucción de los clips va en el material: en el campo de indicaciones se cortaba a 400 caracteres.
- Se quita del guion la frase que copia la transcripción; la última termina en «:». Un «momento» que habla de otra persona («cuando el influencer se hizo famoso») ya no ubica la cita: se usa mes y año.
- Al aprobar (PC y Telegram): `[GANCHO: «…»]`, `[CONTEXTO: «…»]`, `[REMATE: «…»]`; se mueven, y borrar gancho o contexto los quita. El gemelo abre con el segundo gancho si existe.
- Medido con la cita-05 de El Pabellón (voz de prueba de Windows): clips a −17,4 LUFS, narrador a −18,4; 60,6 s en total (después se subió el mínimo de palabras).
- Verificada la bajada real de un contexto fuera de los tramos (cita-05). NO verificado: con ElevenLabs, aprobación real por Telegram, gemelo.

## Etapa 8 — encuadre vertical de los clips (2026-12-07), local y gratis
- `herramientas/encuadre.py` (cortes de plano + rostros con BlazeFace por ventanas, para ver rostros chicos) + `envivo/encuadre.js`. Por plano: una persona (o dos que caben juntas) a pantalla completa; dos separadas en pantalla partida; varias, sin rostro seguro o alguien que se sale del recorte, a lo ancho como antes. El encuadre no se mueve dentro de un plano. `insertar-cita.js --sin-encuadre 1` lo apaga. Caché en `data-motor/encuadres/`.
- No se elige quién habla por el movimiento de la boca: medido, es ruido con micrófono y manos delante. Con dos personas se ven las dos.
- Medido: 4 a 10 s por clip. Mirado en El Pabellón, «Quiero saber de ti» y una pantalla partida armada a propósito (no hay material real con dos personas en un mismo plano).
- Límite: tras una transición animada puede quedar un instante del plano siguiente con el encuadre anterior.
- `herramientas/python.js` busca el Python que tiene mediapipe: el `python` del PATH pasó a ser 3.15 sin librerías y la detección de rostros de los videos nuevos fallaba sin avisar.

## Etapa 9 — qué se ve mientras habla el narrador (2026-12-07), local y gratis
- Orden por frase: carpeta de la persona nombrada, carpeta de quien dice la cita, «Del episodio». Solo carpetas aprobadas; un nombre suelto llega sin marcar. Si quien dice la cita no tiene carpeta segura, la principal es «Del episodio».
- «Del episodio» (`envivo/episodio.js`) es una carpeta más de la biblioteca (`_episodio-<en vivo>-<cita>`): hasta 20 tomas verticales de 3 s, sin los segundos que ya suenan como clip. Solo planos de quien dice la cita: agrupa las cámaras por sus colores y deja las que salen mientras suena su voz; si no es claro, no hay tomas. No aparece en la biblioteca general y se borra sola a los 30 días.
- En la distribución cada frase con «Del episodio» muestra su captura; clic para cambiarla (`distribucion.json` → `clips`). Cambia la primera toma de la frase; el resto de una frase larga se completa solo.
- En vivo: si la frase cuenta algo que se oyó en el directo, va esa escena. Se busca en la transcripción (3 palabras de contenido juntas, o 2 muy raras, sin otro momento parecido) y se exige un rostro visible y estable. Círculo, recuadro o flecha roja solo con UNA persona, grande y de frente; sigue al rostro.
- Medido: El Pabellón, 383 s mirados en 143 s de PC, 16 tomas, todas de la invitada. La Mansión VIP (pelea de 16 min): 7 frases, 5 momentos bien ubicados, 3 con escena que sirve, 2 descartadas por no mostrar a nadie con claridad, 1 con marca centrada.
- Límites: no encuentra sucesos que no se dicen en voz alta (un llanto, un empujón). La cámara puede mostrar a otra persona mientras se oye la frase: revisar la captura. No marca objetos. En realitys no arma tomas base de quien habla (muchas cámaras); solo escenas.

## Etapa 10 — traer un momento pasado de un directo (2026-12-07)
- Solo directos que siguen al aire: YouTube guarda unos 4 días y medio en trozos de 5 s. `envivo/rebobinar.js` + `herramientas/rebobinar.py`; en el gestor, «Buscar un momento pasado» (hora de México o de Ecuador).
- Con la hora (hasta 120 min): baja ese tramo en 1080p y sigue como un en vivo normal. Con un tema (ventana de hasta 12 h): baja solo el audio, Whisper local con VAD, y propone hasta 5 momentos (palabras + significado con bge-m3 + qwen3:8b como juez); ella elige cuál bajar, con 2 min de margen. Otra búsqueda en la misma ventana reusa la transcripción.
- Video y audio se piden desde el MISMO trozo (`sq:N`): calculado aparte quedaba 5 s corrido. Medido: 4 ms de diferencia.
- Va de a uno, no ocupa cupo de grabación ni impide grabar el mismo directo. El guion recibe la fecha y no dice «hoy» ni «acaba de».
- Medido: 9 h de transcripción buscadas en 48 s y la pelea Bellakath–Gaxiola salió primera; 30 min de audio de punta a punta en 106 s; 3 min de video (58 MB) con Whisper en 32 s.
- NO verificado: lanzado desde el gestor real, citas de Gemini y aviso de Telegram de un momento.

## Etapa 11 — ficha del reality (2026-12-07), gratis
- `envivo/ficha.js`, `scripts/ficha-reality.js`, datos en `data-motor/realitys/<id>.json`. Elenco, nombres mal oídos, hechos con fecha y fuentes. Se actualiza una vez al día hasta la fecha `hasta`.
- El modelo local solo clasifica titulares de Google News; el texto del hecho es un titular literal. Confirmado = dos medios, sin pregunta ni suposición y sin versiones contrarias. Legal, salud y pareja solo los confirma la dueña, y lo que ella marca manda. La fecha es la del titular, no la del suceso.
- Uso: corrige nombres en la transcripción, le da el elenco a Gemini y al buscador de momentos, y el narrador recibe solo lo confirmado de quienes salen en el clip.
- Medido: 100 titulares en 40 s; de 26 hechos, 3 confirmados. La eliminación de Gaxiola quedó «sin confirmar» porque otros titulares dicen que abandonó: se confirma con un clic.
- Límite: clasifica mal algunos (un concierto cancelado como «legal»). Las carpetas sugeridas están anotadas, no conectadas.

## Escotes — cubrir el pecho por carpeta (local y gratis)
- Gestor → carpeta de la biblioteca → «Cubrir pecho…»: apagado, «Solo si hay escote» o «Siempre que se vea el pecho» (cualquier ropa), con sticker o difuminado. Activas: `Alejandra_Gaxiola` (escote) y `karely_Ruiz` (siempre). Config en `data-motor/biblioteca/proteccion.json`.
- Orden por toma (`edl/proteccion.js` + `herramientas/escote.py`): elegir otra → encuadre cerrado a cara y hombros → sticker/difuminado que sigue al cuerpo → descartar. Si algo falla se descarta: nunca sale sin proteger. Si se acaban, se repiten las ya listas.
- Se aplica a las tomas del video (montaje, pedidas, episodio y escenas), a la portada y al compilado. Los círculos ya son solo cara. **NO cubre los clips de cita con audio original** (`scripts/insertar-cita.js`).
- Con Ollama (`qwen2.5vl:7b`): si la ropa tiene escote, cuántas personas hay y dónde está el pecho (5 cuadros por toma; la imagen va a 672 de ancho o las coordenadas salen corridas). Sin Ollama solo queda el encuadre cerrado; lo demás se descarta.
- Solo adultos: con la protección activa hay que marcar «Es mayor de edad» en la carpeta; sin eso no se usa ninguna toma (ni portada). Además la visión local mira 3 cuadros por toma y, si parece menor o duda, la descarta. «Mostrar tal cual» a mano se salta esa revisión por toma, no la de la carpeta.
- Con varias personas la toma se descarta: no hay reconocimiento de caras.
- Noticias graves (muerte, salud, violencia): difuminado siempre. Tope de 3 cubiertas seguidas solo con «Solo si hay escote».
- Stickers propios: PNG transparente en `data-motor/stickers` (`<carpeta>.png` queda fijo para esa persona). Trozos listos en `data-motor/protegidas`, se borran a los 15 días sin uso.
- Lo hecho en cada video: `noticias/<video>/proteccion.json`; en «Cubrir pecho…» se ve cada toma y se puede cambiar (vale para el próximo render).

## Propuesta SIN HACER — realitys 24/7 (espera aprobación)
Con la etapa 10 ya no hace falta grabar video 24 h. Propuesta nueva, apagada por defecto y por canal: cada 2 a 4 h baja solo el audio del bloque, Whisper, prefiltro local, Gemini con lo jugoso, y video únicamente de las citas (±5 min).

| Por día de 24 h | Grabar video en bloques | Audio + video de lo bueno |
|---|---|---|
| Internet | ~24 GB | ~3 a 5 GB |
| Disco de paso | hasta 30 GB | ~0,6 GB |
| Disco que queda | ~2 a 4 GB | ~2 a 4 GB |
| GPU | ~2 h 10 min | ~1 h 45 min (Whisper 34 + prefiltro 72) |
| Gemini | ~$0,05 | ~$0,05 |
| Si la PC se apaga | se pierde ese rato | se recupera hasta 4 días después |

Recomendada: la segunda. Riesgo: depende de que YouTube siga guardando el directo; si el canal lo corta, se pierde lo no bajado. Al mes, $1,50 a $5 de Gemini. Sin medir: el prefiltro con un reality real y varios días seguidos.

## Tema de la cita y «Dirígelo» (2026-12-07)
- `envivo/temaCita.js`: una frase de tema («De qué habla», corregible en cada tarjeta de cita y en Telegram) de la que sale todo lo demás. Busca en el episodio entero en local; con pocos datos, el guion es un comentario general sin hechos ni cifras inventadas, y `revisar` comprueba frase por frase. `contextoFijo {t0,t1}` en la cita fija el clip de CONTEXTO.
- `edl/dirigirGuion.js`: indicaciones de la dueña antes («¿Por dónde quieres que vaya?») y al aprobar («Dirígelo» + «Reescribir con esto»), en cualquier noticia. Se acumulan, se quitan y queda la versión anterior (`direccion.json`, `versiones/<n>/`). Reescribir los dos videos con cambio de tema cuesta unos $0,03.

## Tomas con letras encima (2026-12-07)
- `edl/letrasEnToma.js` + `herramientas/letras.py` y `letras.ps1`: OCR que ya trae Windows (local, gratis, sin descargas), 2 cuadros por segundo en los primeros 90 s (el resto de un video largo no se usa), con rostros y escena. El cambio de momento se queda en la misma escena: en otra puede salir otra persona. Queda en `data-motor/biblioteca/<carpeta>.letras.json`: qué dice, dónde, en qué segundos y clase (`puesta`, `marca` de usuario o app, `escena` = letrero o ropa, que no cuenta).
- Por toma: otro momento del mismo video sin letras; si no hay, encuadre que las deja fuera con la cabeza completa y sin ampliar más de 1,6×; si no, se descarta. No se difumina nada y no se aceptan «letras chicas», porque los subtítulos siempre están y serían dos textos a la vez.
- Corre al indexar una carpeta y, si un clip no está medido, justo antes de usarlo (video y compilado). La protección del pecho va después, sobre la toma ya sin letras. Portada y círculos: solo cuadros sin letras. `_episodio-…` no se revisa: su logo es la fuente.
- Carpeta con letras y menos de 8 tomas limpias: cuando se acaban no se repiten, se completa con la principal o «Del episodio». La distribución muestra «N tomas limpias» y cada captura su chip; clic en el chip: automático → usarla igual → no usarla.
- `texto_en_pantalla` ya no suma relación ni va en el catálogo con que Gemini elige clips.
- A mano: `node scripts/letras-clips.js <carpeta> [--rehacer]`. `--sin-revisar-letras` en `video-narrativo.js` lo apaga.

## Clips de cita: acercamientos y letra de los horizontales (2026-12-07), gratis
- `envivo/enfasis.js`: la toma se acerca en la frase del gancho, las cifras y lo que se dice más fuerte; solo en frases de quien protagoniza (si las voces están separadas), nunca dos seguidas ni más de una cada 3,5 s. Solo en planos de una persona: los planos a lo ancho y la pantalla partida quedan quietos.
- Subtítulos: flotan (suben, bajan y se inclinan apenas) con letras blancas sueltas; `--con-tarjeta 1` en `insertar-cita.js` les pone la tarjeta crema. Es la misma letra del compilado (`lienzo/compilado.js` `crearSubtitulos`), una frase por tarjeta, con marcador del color del canal en la palabra del énfasis. Sin nombres ni colores por persona.
