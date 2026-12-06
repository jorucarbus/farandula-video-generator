"""Respaldo del índice en los canales (sin cifrado) y recuperación, con el mismo protocolo que el disco VR:
#indice_disco = índice SQLite; #disco_pieza uid i/n = pieza de un archivo (sirve para reconstruir si se pierde el índice)."""
import asyncio
import logging
import re
from datetime import datetime

import config
import db
import tg

log = logging.getLogger("backup")
ETIQUETA = "#indice_disco"
ETIQUETA_PIEZA = "#disco_pieza"
ESPERA = 60
_CAPTION = re.compile(rf"^{ETIQUETA_PIEZA} (\w+) (\d+)/(\d+)\n([^\n]*)(?:\n(.*))?", re.S)


def caption_pieza(uid, i, n, nombre, titulo=None, modo=None):
    """Primera línea: protocolo; segunda: nombre del archivo; tercera (opcional): título legible para quien mira el canal."""
    extra = " · ".join(x for x in (titulo, f"parte {i} de {n}" if n > 1 else None, modo if modo == "bytes" else None) if x)
    return f"{ETIQUETA_PIEZA} {uid} {i}/{n}\n{(nombre or '')[:300]}" + (f"\n{extra[:600]}" if extra else "")


def leer_caption(texto):
    m = _CAPTION.match(texto or "")
    if not m:
        return None
    uid, i, n, nombre, extra = m.groups()
    return {"uid": uid, "i": int(i), "n": int(n), "nombre": nombre.strip(), "extra": (extra or "").strip()}


async def respaldar():
    copia = config.TMP_DIR / "index-respaldo.db"
    config.TMP_DIR.mkdir(parents=True, exist_ok=True)
    db.respaldar_a(copia)
    enviados = 0
    try:
        for slug, cid in config.canales().items():
            try:
                c = await tg.canal(cid)
                msg = await tg.client.send_file(c, copia, caption=f"{ETIQUETA} {datetime.now():%Y-%m-%d %H:%M}", force_document=True, silent=True)
                viejos = [m.id async for m in tg.client.iter_messages(c, search=ETIQUETA) if m.id != msg.id]
                if viejos:
                    await tg.client.delete_messages(c, viejos)
                enviados += 1
            except Exception as e:
                log.warning("No pude respaldar el índice en %s: %s", slug, e)
    finally:
        copia.unlink(missing_ok=True)
    if not enviados:
        raise RuntimeError("no se pudo respaldar el índice en ningún canal")
    log.info("Índice respaldado en %s canal(es)", enviados)


_respaldada = 0


async def bucle():
    global _respaldada
    while True:
        await asyncio.sleep(ESPERA)
        if db.version == _respaldada:
            continue
        v = db.version
        try:
            await respaldar()
            _respaldada = v
        except Exception:
            log.exception("Falló el respaldo del índice; se reintenta")


async def restaurar():
    candidatos = []
    for slug, cid in config.canales().items():
        try:
            async for m in tg.client.iter_messages(await tg.canal(cid), search=ETIQUETA, limit=1):
                if m.document:
                    candidatos.append((m.date, m))
        except Exception as e:
            log.warning("No pude buscar respaldos en %s: %s", slug, e)
    if not candidatos:
        return False
    _, m = max(candidatos, key=lambda x: x[0])
    await tg.client.download_media(m, file=str(config.DB_PATH))
    log.info("Índice restaurado desde el respaldo del %s", m.date)
    return True


async def reconstruir():
    """Agrega al índice lo que esté en los canales y falte (sin título ni metadatos, solo nombre y piezas)."""
    grupos = {}
    for slug, cid in config.canales().items():
        async for m in tg.client.iter_messages(await tg.canal(cid), search=ETIQUETA_PIEZA):
            c = leer_caption(m.message)
            if not c or not m.document:
                continue
            g = grupos.setdefault(c["uid"], {"n": c["n"], "nombre": c["nombre"], "carpeta": slug, "piezas": {}})
            g["piezas"][c["i"]] = {"msg": m.id, "canal": cid, "size": m.document.size}
    existentes, agregados = db.uids(), 0
    for uid, g in grupos.items():
        if uid in existentes or len(g["piezas"]) != g["n"]:
            continue
        piezas = [g["piezas"][i] for i in range(1, g["n"] + 1)]
        modo = "archivo" if g["n"] == 1 else ("segmentos" if g["nombre"].lower().endswith(".mp4") else "bytes")
        db.agregar(uid=uid, carpeta=g["carpeta"], nombre=g["nombre"], piezas=piezas, modo=modo, tamano=sum(p["size"] for p in piezas))
        agregados += 1
    return agregados
