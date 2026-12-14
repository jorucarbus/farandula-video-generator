# Ahorro de Gemini (2026-12-14)

Pedido de ella: pasar a la IA local lo que se pueda (ElevenLabs no: plan anual pagado).

## Hecho
- **Técnica del guion** (`guionGrafo.js`, 14 % del gasto): el catálogo viajaba entero (63 600 caracteres, ~17 700 tokens por llamada). Ahora va compacto: sin el grupo de teoría/libros, sin fuentes de ideas ni función del diálogo, sin el archivo de origen y con la explicación cortada a su primera frase. 24 200 caracteres (−62 %), 170 técnicas, nombres exactos. `catalogoFormateado({ completo: true })` da el de antes.
- **Fragmentación** (extraer hechos y clasificar frases) va primero a la IA local (qwen3:8b) y cae a Gemini si Ollama está apagado, tarda más de `LOCAL_TIMEOUT_S` (150 s) o falla. `LOCAL_MECANICO=0` lo apaga. Contra lo que había hecho Gemini en 5 guiones: rol de la frase igual en 30/38, hechos que respaldan cada frase 80 % iguales; 2-11 s por guion.

## Probado y descartado (sigue en Gemini)
- Revisor del plan: 4 de 4 propuestas locales no pasaron el validador del director.
- Puntaje ciego: la IA local infla la nota (4,9 → 7; 5,9 → 8,5) y rompe la calibración.
- Etiquetar clips: ver informe del 2026-12-06 (acierta poco y es lento).

## No verificado
- La técnica con el catálogo compacto no se pudo probar con Gemini (saldo agotado ese día).
- La extracción de hechos local (`pautaGuion.extraerHechos`) no se comparó por separado.
