# Informe: modelos locales (Ollama + Whisper), noche del 2026-12-06

Tres pruebas gratis en la PC (RTX 3070 8 GB). **Gasto externo: $0** (sin Gemini ni ElevenLabs; solo se bajó audio de YouTube para probar). **Nada quedó activado en el flujo real**: todo es opt-in.

## 1. Memoria por persona (`memoria/`, bge-m3 + qwen3:8b) — FUNCIONA

- `node scripts/memoria.js ingerir` leyó los en vivos y las noticias ya hechas: **601 entradas, 70 personas**, 38 citas textuales ('dijo'), 3 sin confirmar.
- Nombres parecidos se unen por sonido (Dalia Bucarán = Dalia Bucaram). Las carpetas gemelas no duplican.
- `contexto "<persona>" "<tema>"` devuelve lo más parecido, con fecha y fuente. Es CONTEXTO: no son hechos de la noticia nueva y lo no confirmado no sale.
- Juez de contradicciones: acertó 6/6 en pares inventados; en 60 pares reales **no encontró ninguna** (~3,9 s por par). Normal: hoy hay pocas declaraciones repetidas de la misma persona.
- **Falta**: no entra todavía al prompt del guion. Siguiente paso, si te sirve: pasar `bloqueContexto()` como fuente extra de solo contexto.

## 2. Prefiltro de en vivos (`envivo/prefiltro.js`, qwen3:8b) — FUNCIONA, umbral 6

Puntúa cada bloque de 60 s (0-10) para mandar a Gemini solo lo jugoso. Whisper local transcribió 2 h de audio en ~3,5 min; el prefiltro tarda ~3,1 s por bloque (24 h de reality ≈ 72 min de GPU).

| Material | umbral 5 | 6 | 7 | 8 |
|---|---|---|---|---|
| FarándulaChévere (las 3 citas de Gemini sobreviven en todos) | 80 % | 80 % | 58 % | 58 % |
| Emma Guerrero, 19 min | 100 % | 100 % | 73 % | 63 % |
| Gala de nominación, 29 min | 89 % | 61 % | 18 % | 18 % |
| LHDF, 71 min | 100 % | 100 % | 74 % | 65 % |

(% = texto que pasaría a Gemini.)

- En la gala bajó bien el relleno (ritual, votaciones), pero con umbral 7 ya se pierden razones de nominación citables. **Recomendado: umbral 6** para realitys.
- **Límite honesto**: el material de prueba son programas de farándula ya editados, casi todo es útil. Un reality 24/7 tiene mucho más relleno: ahí el ahorro debería ser mayor, pero no se midió.
- **Conectado** (2026-12-12) a `en-vivo-citas.js`: en vivos de 30 min o más, umbral 6, solo si Ollama está prendido; `PREFILTRO=0` lo apaga.

## 3. Etiquetado local de clips (`ETIQUETAR_LOCAL=1`, qwen2.5vl:7b) — NO SIRVE AÚN

50 clips de la biblioteca contra las etiquetas que ya puso Gemini (`node scripts/comparar-etiquetas-local.js --n 50`):

| Qué | Coincide con Gemini |
|---|---|
| tipo de toma | 48 % |
| número de personas | 78 % |
| rostro visible | 56 % |
| palabras comunes en la descripción | 6 % |

- **Lento**: 116 s por clip en promedio (78 s al inicio, 176 s al final). El modelo pesa 6,2 GB y Windows ya usa ~5,5 GB de la tarjeta, así que corre mitad en CPU. 3.457 clips ≈ 110 h: no es práctico.
- Las descripciones locales se leen razonables y a veces más detalladas, pero el TIPO no es fiable: muchas veces Gemini puso «otro» y el local eligió algo concreto (música, concurso_belleza…), y otras confunde selfie con evento. El 6 % de palabras comunes no dice que esté mal: describen lo mismo con otras palabras.
- Para que valga: probar cuadros más chicos (448 px), un modelo de visión más liviano, o hacerlo con la PC sin otras apps abiertas. Hasta entonces, **seguir con Gemini** para etiquetar.

### Segunda prueba (2026-12-12): cuadros de 448 px (`CUADRO_LOCAL_PX=448`), 10 clips
| Qué | 640 px (06-dic, 50 clips) | 448 px (12-dic, 10 clips) |
|---|---|---|
| segundos por clip | 116 | 39 |
| tipo de toma | 48 % | 10 % |
| personas | 78 % | 60 % |
| rostro visible | 56 % | 60 % |

Más rápido (3 veces), pero acierta MENOS. **Decisión: `ETIQUETAR_LOCAL` sigue apagado; se etiqueta con Gemini.** Lo que queda por probar sería un modelo de visión distinto (requiere descargarlo).
Resultado en `data-motor/pruebas-local/etiquetas-comparacion-448.json`.

## Archivos de resultados (no van a git)
`data-motor/memoria/base.json`, `data-motor/memoria/contradicciones.json`, `data-motor/pruebas-local/prefiltro-resultado.json`, `prefiltro-3.json`, `etiquetas-comparacion.json`.

## No verificado
- Memoria: conectada al guion (2026-12-12, `CP.conMemoria`); probada con Yeferson Cossio (2 antecedentes del 3-dic, 70 s con la ingesta). Prefiltro: conectado pero sin correr aún con un reality 24/7 real.
- Prefiltro con un reality 24/7 real.
- Etiquetado local con la GPU libre (la medición se hizo con Windows y apps abiertas).
