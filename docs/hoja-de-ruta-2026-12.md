# Hoja de ruta del motor (17 de diciembre de 2026)

Todo lo que se conversó y todavía no está hecho, ordenado por fases. Cada fase se apoya en la anterior.
👤 = lo decide o lo hace ella. 🔎 = hecho en código pero falta verlo en un video real.

---

## Fase 0: cerrar lo abierto (1 o 2 días)

| # | Qué | Quién |
|---|---|---|
| 0.1 | Reiniciar el gestor para que el botón «Publicado» mueva el video a «archivo» en Drive (esperar a que no haya trabajos) | yo |
| 0.2 | 🔎 Gancho nuevo (la frase contundente y completa): mirarlo en el próximo video con cita | yo + 👤 |
| 0.3 | 🔎 Pronunciación de nombres (Úrsula «Estrénch»): escucharla en un video nuevo | 👤 |
| 0.4 | 🔎 Primer video que llega solo al canal de archivo de Telegram de su marca | yo |
| 0.5 | Aprobar o rechazar las plantillas en la pestaña Plantillas: lotes 1 a 3 y las 8 de letras. Nada sale en los videos sin su aprobación | 👤 |
| 0.6 | Cuentas de Tony Aguirre (y de quien no tenga carpeta) para sacar tomas | 👤 |
| 0.7 | Correr el resumen de Itatí López / Jay Lexis con la función de resumen de tema que ya existe | yo |
| 0.8 | Probar el catálogo de técnicas compacto con Gemini (ahorro de tokens, pendiente desde el 14 de diciembre) | yo |

## Fase 1: guion visual (el cerebro de las animaciones)

Hoy el director pone una pieza por frase sin leer la historia completa: insignias en el 83 % de las frases y gráficos cuando hay un número aunque no importe.

1. Paso nuevo después del guion: una llamada barata a Gemini lee el guion completo y elige **3 a 5 momentos visuales**.
2. Para cada momento decide:
   - la frase;
   - el tono: golpe, burla, tristeza o sorpresa;
   - el ambiente;
   - la técnica:
     - letras animadas;
     - emblema de la historia;
     - escena;
     - recorrido en mapa;
     - gráfico, solo si el número ES la noticia.
3. Se muestra junto al guion para aprobar. Si ella no lo toca, pasa solo.
4. El director usa el tipo «letras» y baja las insignias.
5. Prueba: rehacer un video real y compararlo lado a lado con el que salió.

## Fase 2: kit de luz (sin descargas)

- **Nivel 1, luz de ambiente coherente:**
  - una sola dirección de luz para toda la escena;
  - borde de luz y sombra en el piso;
  - resplandor en neón, fuego y flash;
  - viñeta y tinte de color.
- **Nivel 2, relieve con luz que se mueve:** filtros de iluminación del navegador. Letras, emojis y logos parecen tener volumen y la luz los cruza.
- **Ambientes listos** que elige el guion visual:

  | Ambiente | Luz |
  |---|---|
  | playa | sol de atardecer |
  | fiesta | luces de colores que giran |
  | encierro o policía | fría azul con parpadeo rojo |
  | escándalo | flash de cámaras |
  | romance | rosada suave |
  | noche en la ciudad | neón |

- Se aplica a todas las plantillas: las de letras y las anteriores.
- Primero, una prueba de antes y después con «¡SE CASAN!» y la insignia.

## Fase 3: elementos animados y escenas (👤 permiso para descargar)

- **Elementos sueltos, unos 20 para empezar:**
  - fiesta, viaje, autos, aviones, animales;
  - público, encierro, corazón roto, dinero, policía, árboles.
- **De dónde salen:**
  - **Emojis animados de Google (Noto):** según los paquetes que los usan, la licencia es CC BY 4.0, pero hay que confirmarlo en la página oficial antes de usarlos. Piden crédito a Google.
  - **LottieFiles:** gratis para uso comercial.
- **Plantillas nuevas:**
  - **Escena con elementos:** tarjeta pequeña en el último tercio con los elementos que pide la historia.
  - **Recorrido en mapa:** el avión o el auto que va de un lugar a otro con línea punteada, sobre el globo que ya existe.
- **Mapas más elaborados:** pedido pendiente. Ella iba a pasar repositorios de código abierto para evaluarlos.

## Fase 4: escenarios dibujados y emblemas (con ella, en Brave)

- Generar con Nano Banana desde su cuenta Gemini Pro, en un chat donde ella guía y yo escribo los prompts.
- **Escenarios por capas con fondo transparente** (cielo, fondo, frente):
  - playa, selva, ciudad de noche, carretera;
  - encierro o cárcel, fiesta, Mansión VIP.
- **Emblemas recurrentes:**
  - el logo de la Mansión VIP animado;
  - realities, programas de TV y shows.
- Biblioteca reutilizable: se hacen una vez y se usan en muchos videos.
- **Luz nivel 3:** mapa de relieve de cada dibujo y una luz que se mueve con profundidad real (farol, sol, ventana).
- Más adelante: modelos que den fotogramas consistentes para movimientos (sprites 2D, sin muñecos).

## Fase 5: material de los videos

| # | Qué |
|---|---|
| 5.1 | Historias y posts que menciona la noticia («posteó en sus historias» → ir a buscar eso) |
| 5.2 | Comentarios de YouTube → buscar tomas de lo que mencionan |
| 5.3 | Resaltar un OBJETO dentro del clip (círculo, flecha, foco); el resalte de la cara ya existe |
| 5.4 | Composición de las piezas laterales en horizontal (16:9) para los compilados |

## Fase 6: guion

| # | Qué |
|---|---|
| 6.1 | **Modo trama:** de un párrafo, investigar y desarrollar la historia completa con sus conexiones (ej.: Eli Segovia y Gerardo Morán, qué dice su esposa) |
| 6.2 | Relleno con criterio cuando la fuente es delgada (sin inventar ni irse a la biografía) |
| 6.3 | Revisar si el arreglo de ideas repetidas (13 de diciembre) ya alcanza o falta fusionar frases casi iguales |

## Para después (solo si hace falta)

- **Civitai:** estilos de emblemas y títulos si Nano Banana no logra alguno. Pide una tarjeta de video potente o GPU por horas. Hay que revisar la licencia de cada modelo y bajar solo `.safetensors`.
- **Video con IA (Wan y otros):** por ahora no, porque deforma las letras, es lento y falla.
- **Rive:** animaciones de la comunidad, pero piden otro reproductor.

---

## Orden recomendado

**0 → 1 → 2 → 3 → 4**, y las fases 5 y 6 en paralelo cuando haya hueco. Las razones:

- El guion visual (fase 1) va primero: sin él, nada de lo nuevo aparece en los videos.
- La luz (fase 2) no pide descargas y mejora todo lo que ya existe.
- Los elementos (fase 3) y los escenarios (fase 4) necesitan su permiso y su tiempo en Brave.
