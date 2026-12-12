# Motor EDL de video de farándula: reglas del producto y protocolos

Este clon (`feat/edl-motor`) es la producción diaria: gestor/superapp en http://127.0.0.1:3100, bot de Telegram y superapp remota en Railway (`/remoto`). NUNCA tocar la carpeta de la app vieja (`D:\claude pro apps\farandula-video-generator`). Idioma: español neutro (ecuatoriano), nunca de España ni voseo.

## Reglas del producto (decididas por la dueña del canal; no se renegocian)
1. **3 s máximo por toma de video ajeno** (uso legítimo). Excepción: el clip de una cita (en vivo, podcast, historia) dura lo que dure la cita, a 1.1x (`CITA_VELOCIDAD`). Lo generado aquí (gráficos, rótulos) no cuenta.
2. **Sin menores:** clips de antes de los 18 se excluyen (`--nacimiento YYYY-MM-DD`).
3. **Nunca clonar voces reales.** Hechos sensibles (familia, vida sentimental) se revisan a mano. NO repetir avisos legales.
4. **Picante sí, invención no:** el guion usa solo datos de la fuente y del contexto real de la persona; nada de biografía ni tangentes ("nació en…"); no convertir una broma en humillación.
5. **Sin 3D, sin muñeco, sin ilustraciones** (decisión 2026-11-24): solo videos reales + motion graphics 2D. El código del muñeco (`lienzo/`, rig de fotos, storyboard) queda archivado: no proponerlo ni tocarlo. Fondos animados por canal: descartados.
6. **Gemelos:** solo la cita literal puede repetirse; el resto del guion no se parece y toma su matiz del contexto del protagonista.

## Operación (lo que rompe cosas si se ignora)
- **Reiniciar el gestor** solo si cambiaron archivos de `gestor/` y NO hay trabajos `corriendo` ni `en cola` en `/api/trabajos` (`/api/salud` da `corriendo=false` por un instante entre pasos). Matar solo el pid del node que escucha en 3100: `mantener-gestor.bat` lo reabre. Nunca lanzar otro node aparte. Si se cortó un trabajo: `POST /api/reanudar {id}`. Cambios en `scripts/`, `edl/` o `envivo/` no necesitan reinicio.
- **Nunca `require`** `scripts/noticia-a-video.js` ni `scripts/compilado-diario.js` (arrancan solos y gastan). Editarlos sí. `noticia-a-video.js` usa CRLF.
- **Secretos:** nunca mostrar ni registrar el token del bot, el chat id, REMOTO_TOKEN, CLAVE ni cookies. Viven solo en `.env` y Railway.
- **Plataformas:** no automatizar páginas de TikTok (salió captcha: no se esquiva). Las llamadas a APIs privadas de Instagram o TikTok con cookies fueron bloqueadas: no reintentar por otro camino. Usar yt-dlp, gallery-dl y el Selector (cookies del Firefox de la superapp).
- **Videos nunca por Railway:** se ven por Telegram o en la carpeta temporal de Drive (fuera de `Redes_Canales`, que es compartida).
- **Gemini** se cobra en el proyecto `gen-lang-client-0790456846`; si responde 402 los videos salen sin clips. Costos: pestaña «Costos» o `node scripts/costos.js --dias 7`.
- **git:** agregar archivos por ruta explícita (en la raíz hay archivos sin seguimiento del perfil de Firefox que nunca se suben).

## Protocolo ANTES de mostrar algo
- [ ] `npm test` en verde (reportar el número real).
- [ ] Si cambió algo visible: renderizar y MIRAR la imagen o el tramo de video. Nunca afirmar "se ve bien" sin haberlo abierto. En video: `node scripts/qa-cuadros.js <video.mp4>`.
- [ ] Decir con honestidad lo que sigue mal y lo que NO se verificó.
- [ ] Commit con la línea `Co-Authored-By` indicada, `git push` y verificar `git ls-remote origin feat/edl-motor` == `HEAD`.
- [ ] Gasto externo (Gemini, ElevenLabs): decir cuánto.
- Piezas gráficas nuevas: primero UNA de prueba; si dice "se ve feo", volver a la última aprobada y proponer UNA alternativa.

## Mapa del sistema
- **Noticia → video:** `scripts/noticia-a-video.js` (lectura de la fuente, guion con pauta `edl/pautaGuion.js` + motor `grafo`, pausas del gestor: guion → carpetas → distribución → voz y video). Mínimo 60 s en canales normales (`videosCortos` se queda para los no monetizados).
- **Voz:** `guion.voz` = `gratis` (Qwen local, `vozLocal.js`) o `eleven`; sin elección, citas y canales no monetizados van gratis.
- **Tomas:** biblioteca `data-motor/biblioteca/<Carpeta>` + `.clips.json`/`.etiquetas.json`/`.calidad.json`/`.letras.json`; indexar con `scripts/biblioteca-indexar-nuevos.js`. Calidad gratis con ffmpeg (`edl/calidadClip.js`, tarjeta 665×1183, ampliación ≤1,6×); letras con OCR local (`edl/letrasEnToma.js`); caras aprobadas a mano (`edl/carasAprobadas.js`, sin reconocimiento automático).
- **Tomas de paso:** `edl/tomasDePaso.js` + `scripts/tomas-de-paso.js`; pestaña «Artistas»; registro de fuentes en `data-motor/fuentes-personas.json`.
- **En vivos y citas:** `scripts/en-vivo-citas.js` (yt-dlp + Whisper local `large-v3-turbo` + Gemini solo texto), agenda `envivo/agenda.js`, al paso `envivo/alPaso.js`; los en vivos se borran a las 48 h y las citas quedan en `data-motor/historial/eventos.jsonl` (pestaña «Cronología»). Matar yt-dlp en Windows deja ffmpeg huérfano: usar `detenerArbol`.
- **Vigía:** `gestor/vigiaTikTok.js` (cuentas de `TIKTOK_VIGIA`), historias IG (`scripts/ig-historias.py`), huella de audio (`scripts/huella-audio.py`), grupos de historias (`envivo/grupoHistorias.js`), contexto de persona (`edl/contextoPersona.js`), comentarios de YouTube por tema (`envivo/comentarios.js`).
- **Compilado 16:9:** `scripts/compilado-diario.js` (La Naple / Supe Lupe), aprobado solo en la PC.
- **Telegram:** `gestor/telegramBot.js` + `gestor/telegramControl.js`. **Archivo:** disco de Telegram de farándula (`disco-farandula/`, puerto 8095); nunca tocar `disco.session` del disco VR.

## Modelos locales (Ollama, opt-in, informe en `docs/informe-local-2026-12-06.md`)
RTX 3070 8 GB: Whisper, Qwen-TTS y Ollama se turnan. En uso: embeddings y JSON de `memoria/ollama.js` (tema de citas, rebobinar, ficha de reality). Conectados desde 2026-12-12 (si Ollama está apagado, el flujo sigue como antes): memoria por persona en el guion (`CP.conMemoria`, ≤2 antecedentes de más atrás; `--sin-memoria` lo salta) y `envivo/prefiltro.js` en en vivos ≥30 min (umbral 6; `PREFILTRO=0`). Etiquetado local `ETIQUETAR_LOCAL=1`: APAGADO, acierta mucho menos que Gemini (docs/informe-local-2026-12-06.md).
