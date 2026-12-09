# Superapp remota (Railway)

Muestra la Superapp de la PC en cualquier navegador (Mac del trabajo, teléfono) detrás de una contraseña.
La PC hace todo el trabajo; Railway solo pasa los clics y las páginas.

- La PC se conecta **hacia** Railway (no se abre ningún puerto en la casa).
- **Los videos no pasan por Railway.** En su lugar aparecen dos botones:
  - **📲 Enviar a Telegram**: la PC manda el video al chat del bot (hasta 49 MB).
  - **☁ Pasar a Drive**: la PC lo copia a `Mi unidad / Superapp remoto (temporal)`; Drive para escritorio lo sube y aparece en la compu del trabajo. Se borra solo a los 3 días.
- El Selector (descargas) solo se abre en la PC.
- Si la PC está apagada o la Superapp cerrada, el link dice «La PC no está conectada».

## Seguridad

- Contraseña obligatoria (mínimo 10 caracteres). 5 intentos fallidos desde un lugar → 15 min fuera; 30 en una hora entre todos → nadie entra por 1 h.
- La sesión dura 7 días. Cambiar la contraseña cierra todas las sesiones.
- La PC se identifica con un token largo; sin él nadie puede hacerse pasar por la PC.
- Nada se guarda en Railway.

## Ponerlo en marcha (una sola vez)

1. En Railway, proyecto **generous-empathy**, entorno **production** → **New** → **GitHub Repo** → este repositorio, rama `feat/edl-motor`.
2. En el servicio nuevo, **Settings**:
   - **Root Directory**: `/remoto`
   - **Watch Paths**: `/remoto/**` (así los cambios del motor no lo reinician)
   - **Healthcheck Path**: `/_salud`
   - **Networking → Generate Domain** (queda algo como `superapp-remota-production.up.railway.app`).
   - Nombre sugerido del servicio: `superapp-remota`.
3. **Variables** del servicio:
   - `CLAVE` = la contraseña que tú elijas para entrar (larga).
   - `TOKEN_PC` = el valor de `REMOTO_TOKEN` que está en el `.env` de la PC (cópialo tal cual).
4. En el `.env` de la PC, quita el `#` de la línea `REMOTO_URL` y pon tu dominio:
   `REMOTO_URL=wss://superapp-remota-production.up.railway.app/_pc`
5. Reinicia el gestor (o la PC). En `data-motor/gestor/servidor.log` debe aparecer «Remoto: conectado al puente de Railway».
6. Abre `https://superapp-remota-production.up.railway.app` y entra con tu contraseña.
