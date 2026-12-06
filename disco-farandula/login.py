"""Sesión y canales del disco de farándula. Se corre en TU terminal (pide el número y el código de Telegram).

  python login.py            inicia sesión (sesión propia: disco-farandula.session) y, si faltan, liga los 4 canales
  python login.py canales    liga los 4 canales con sus invitaciones (INVITE_<carpeta> en .env); se une si hace falta
  python login.py agregar <carpeta> <nombre del canal>   liga una carpeta a un canal tuyo buscándolo por nombre

Con el servidor del disco APAGADO (la sesión no se puede usar desde dos programas a la vez).
No toca el disco VR ni su disco.session.
"""
import asyncio
import os
import re
import socket
import sys

from telethon import utils
from telethon.tl.functions.messages import CheckChatInviteRequest, ImportChatInviteRequest
from telethon.tl.types import ChatInviteAlready, ChatInvitePeek

import config
import tg

TELEFONO = re.compile(r"^\+?[\d\s\-()]{8,20}$")


def pedir_telefono():
    while True:
        v = input("Tu número con código de país (ej. +593991234567): ").strip()
        if TELEFONO.match(v):
            return v
        print("  Eso no parece un número. Empieza con + y el código del país.")


def servidor_encendido():
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex((config.HOST, config.PORT)) == 0


def guardar_env(claves):
    """Escribe/actualiza claves en el .env del disco sin tocar lo demás (nunca imprime los valores)."""
    lineas = config.ENV_PATH.read_text(encoding="utf-8").splitlines() if config.ENV_PATH.exists() else []
    for k, v in claves.items():
        for i, l in enumerate(lineas):
            if l.strip().startswith(f"{k}="):
                lineas[i] = f"{k}={v}"
                break
        else:
            lineas.append(f"{k}={v}")
        os.environ[k] = str(v)
    config.ENV_PATH.write_text("\n".join(lineas) + "\n", encoding="utf-8")


def hash_de_invitacion(link):
    m = re.search(r"(?:t\.me/\+|t\.me/joinchat/|tg://join\?invite=)([\w-]+)", link or "")
    return m.group(1) if m else None


async def canal_por_invitacion(link):
    h = hash_de_invitacion(link)
    if not h:
        raise ValueError("invitación no válida")
    r = await tg.client(CheckChatInviteRequest(h))
    if isinstance(r, (ChatInviteAlready, ChatInvitePeek)):
        return r.chat
    r = await tg.client(ImportChatInviteRequest(h))  # no era miembro: se une
    return r.chats[0]


async def ligar_canales():
    nuevos = {}
    for slug, nombre in config.CARPETAS:
        link = os.environ.get(f"INVITE_{slug}")
        if not link:
            print(f"  {nombre}: falta INVITE_{slug} en .env")
            continue
        try:
            chat = await canal_por_invitacion(link)
            nuevos[f"CANAL_{slug}"] = utils.get_peer_id(chat)
            print(f"  {nombre} -> canal «{chat.title}»")
        except Exception as e:
            print(f"  {nombre}: no pude entrar ({type(e).__name__}: {e})")
    if nuevos:
        guardar_env(nuevos)
    return nuevos


async def agregar(slug, nombre_canal):
    if slug not in config.NOMBRE_CARPETA:
        raise SystemExit(f"Carpeta desconocida. Usa una de: {', '.join(config.NOMBRE_CARPETA)}")
    encontrados = [d.entity async for d in tg.client.iter_dialogs()
                   if d.is_channel and nombre_canal.casefold() in (d.entity.title or "").casefold()]
    if len(encontrados) != 1:
        raise SystemExit(f"Encontré {len(encontrados)} canales con «{nombre_canal}»: escribe el nombre completo.")
    guardar_env({f"CANAL_{slug}": utils.get_peer_id(encontrados[0])})
    print(f"{config.NOMBRE_CARPETA[slug]} -> «{encontrados[0].title}»")


async def main():
    if servidor_encendido():
        raise SystemExit(f"El servidor del disco está encendido (puerto {config.PORT}). Apágalo primero "
                         f"(botón en el gestor o POST /api/apagar) y vuelve a correr esto.")
    config.DATOS.mkdir(parents=True, exist_ok=True)
    tg.crear_cliente()
    await tg.client.start(phone=pedir_telefono)
    yo = await tg.client.get_me()
    print(f"Sesión del disco de farándula: {yo.first_name} (@{yo.username or 'sin usuario'})")
    args = sys.argv[1:]
    if args[:1] == ["agregar"] and len(args) >= 3:
        await agregar(args[1], " ".join(args[2:]))
    elif args[:1] == ["canales"] or not config.canales():
        print("Ligando las 4 carpetas con sus canales:")
        await ligar_canales()
    else:
        print("Canales ya ligados:", ", ".join(config.NOMBRE_CARPETA[s] for s in config.canales()))
    await tg.client.disconnect()
    print("Listo. El gestor enciende el disco solo (o: python server.py).")


if __name__ == "__main__":
    asyncio.run(main())
