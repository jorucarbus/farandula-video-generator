"""Telegram por MTProto (cuenta de usuario), como el disco VR: piezas subidas en paralelo con caption #disco_pieza.
Diferencia: sin cifrado, y las piezas de video van como VIDEO (se reproducen en Telegram), no como documento."""
import asyncio
import hashlib
import math

from telethon import TelegramClient, errors, helpers
from telethon.tl.functions.upload import SaveBigFilePartRequest, SaveFilePartRequest
from telethon.tl.types import DocumentAttributeFilename, DocumentAttributeVideo, InputFile, InputFileBig

import config

client = None
PARTE = 512 * 1024
SUBIDAS_PARALELAS = 8
UMBRAL_GRANDE = 10 * 1024 * 1024
_canales = {}
titulos = {}


def crear_cliente(sesion=None):
    global client
    if not config.API_ID or not config.API_HASH:
        raise SystemExit(f"Falta API_ID / API_HASH en {config.ENV_PATH}")
    client = TelegramClient(sesion or config.SESSION, config.API_ID, config.API_HASH)
    return client


async def conectar():
    await client.connect()
    if not await client.is_user_authorized():
        raise SystemExit("No hay sesión de Telegram para el disco de farándula. Ejecuta: python login.py")


async def canal(cid):
    if cid not in _canales:
        try:
            _canales[cid] = await client.get_input_entity(cid)
        except ValueError:
            await client.get_dialogs()
            _canales[cid] = await client.get_input_entity(cid)
    return _canales[cid]


async def verificar_canales():
    estado = {}
    for slug, cid in config.canales().items():
        try:
            await canal(cid)
            titulos[cid] = getattr(await client.get_entity(cid), "title", "?")
            estado[slug] = None
        except Exception as e:
            estado[slug] = f"{type(e).__name__}: {e}"
    return estado


async def _con_reintentos(req):
    for intento in range(6):
        try:
            return await client(req)
        except errors.FloodWaitError as e:
            await asyncio.sleep(e.seconds + 1)
        except (ConnectionError, asyncio.TimeoutError, errors.RPCError):
            if intento == 5:
                raise
            await asyncio.sleep(2 ** intento)


async def subir(ruta, inicio, largo, nombre, caption, canal_id, video=None, thumb=None, progreso=None):
    """Sube bytes [inicio, inicio+largo) como un mensaje del canal. `video` ({duracion, ancho, alto}) = se manda como
    video reproducible con streaming. Devuelve (message_id, tamaño en Telegram)."""
    file_id = helpers.generate_random_long()
    partes = math.ceil(largo / PARTE)
    grande = largo > UMBRAL_GRANDE
    lock, sem, hechos = asyncio.Lock(), asyncio.Semaphore(SUBIDAS_PARALELAS), 0
    with open(ruta, "rb") as f:
        md5 = None
        if not grande:
            f.seek(inicio)
            md5 = hashlib.md5(f.read(largo)).hexdigest()

        async def parte(i):
            nonlocal hechos
            async with sem:
                async with lock:
                    f.seek(inicio + i * PARTE)
                    datos = f.read(min(PARTE, largo - i * PARTE))
                req = SaveBigFilePartRequest(file_id, i, partes, datos) if grande else SaveFilePartRequest(file_id, i, datos)
                if not await _con_reintentos(req):
                    raise RuntimeError(f"Telegram rechazó la parte {i}")
                hechos += len(datos)
                if progreso:
                    progreso(hechos)

        await asyncio.gather(*(parte(i) for i in range(partes)))
    archivo = InputFileBig(file_id, partes, nombre) if grande else InputFile(file_id, partes, nombre, md5)
    atributos = [DocumentAttributeFilename(nombre)]
    if video:
        atributos.insert(0, DocumentAttributeVideo(duration=float(video["duracion"]), w=int(video["ancho"]), h=int(video["alto"]),
                                                   supports_streaming=True))
    msg = await client.send_file(await canal(canal_id), archivo, caption=caption, force_document=not video,
                                 attributes=atributos, mime_type="video/mp4" if video else None, thumb=thumb,
                                 supports_streaming=bool(video), silent=True)
    doc = msg.document
    return msg.id, (doc.size if doc else None)


async def comprobar(piezas):
    """Confirma que cada pieza existe en su canal con el tamaño esperado. Devuelve la lista de problemas (vacía = bien)."""
    problemas, por_canal = [], {}
    for p in piezas:
        por_canal.setdefault(p["canal"], []).append(p)
    for cid, lista in por_canal.items():
        msgs = await client.get_messages(await canal(cid), ids=[p["msg"] for p in lista])
        for p, m in zip(lista, msgs):
            if m is None or m.document is None:
                problemas.append(f"falta la pieza {p['msg']}")
            elif m.document.size != p["size"]:
                problemas.append(f"pieza {p['msg']}: {m.document.size} bytes en Telegram, {p['size']} esperados")
    return problemas


async def bajar(pieza, destino, progreso=None):
    m = await client.get_messages(await canal(pieza["canal"]), ids=pieza["msg"])
    if m is None or m.document is None:
        raise FileNotFoundError(f"la pieza {pieza['msg']} ya no existe")
    await client.download_media(m, file=str(destino), progress_callback=(lambda h, t: progreso(h)) if progreso else None)
    return destino


async def borrar_mensajes(piezas):
    por_canal = {}
    for p in piezas:
        por_canal.setdefault(p["canal"], []).append(p["msg"])
    for cid, ids in por_canal.items():
        await client.delete_messages(await canal(cid), ids)
