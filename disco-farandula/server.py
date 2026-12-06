"""Servidor local del disco de farándula (127.0.0.1:PORT). Lo usa el gestor del motor (puerto 3100) para archivar.

GET  /api/salud                 sesión, canales y trabajo en curso
GET  /api/videos[?carpeta=]     índice
POST /api/archivar              {ruta, carpeta, titulo?, clave?, origen?, adjuntos?:[rutas], meta?} -> {trabajo}
GET  /api/trabajos[/<id>]       estado de los trabajos (en cola, subiendo, listo, error)
POST /api/verificar             {uid} -> vuelve a comprobar las piezas en Telegram
POST /api/bajar                 {uid, destino} -> baja y une las piezas (trabajo)
POST /api/reconstruir           agrega al índice lo que esté en los canales y falte
POST /api/apagar                respalda el índice y se cierra (antes de `python login.py agregar|canales`)
"""
import asyncio
import json
import logging
import os
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parent))
import backup  # noqa: E402
import config  # noqa: E402
import db  # noqa: E402
import partir  # noqa: E402
import tg  # noqa: E402

log = logging.getLogger("disco")
ESTADO = {"sesion": False, "mensaje": "arrancando", "canales": {}, "arranque": time.time()}
TRABAJOS = {}
COLA = asyncio.Queue()
ETIQUETA_ADJUNTO = "#disco_adjunto"


def _miniatura(video, destino):
    try:
        subprocess.run([config.FFMPEG, "-y", "-v", "error", "-ss", "1", "-i", str(video), "-frames:v", "1",
                        "-vf", "scale=320:-2", str(destino)], timeout=60, check=True)
        return destino if Path(destino).exists() else None
    except Exception:
        return None


def nombre_de_pieza(nombre, i, n):
    if n == 1:
        return nombre
    p = Path(nombre)
    return f"{p.stem} (parte {i} de {n}){p.suffix}"


async def archivar(t):
    a = t["pedido"]
    ruta, carpeta = Path(a["ruta"]), a["carpeta"]
    if carpeta not in config.NOMBRE_CARPETA:
        raise ValueError(f"carpeta desconocida: {carpeta}")
    cid = config.canal_de(carpeta)
    if not cid:
        raise ValueError(f"la carpeta {carpeta} no tiene canal: ejecuta disco-farandula/login.bat canales")
    if not ruta.is_file():
        raise FileNotFoundError(str(ruta))
    if a.get("clave") and (ya := db.por_clave(a["clave"])) and ya.get("verificado"):
        t["resultado"] = {"uid": ya["uid"], "yaEstaba": True}
        return
    uid = uuid.uuid4().hex[:12]
    tmp = config.TMP_DIR / f"subida-{uid}"
    try:
        t["fase"] = "preparando"
        plan = await asyncio.to_thread(partir.preparar, ruta, tmp)
        partes, modo = plan["partes"], plan["modo"]
        # Si ffmpeg lo pasó a .mp4 (segmentos o remux), el archivo que se recupera al bajar es .mp4.
        nombre = ruta.stem + ".mp4" if partes[0]["ruta"] != ruta else ruta.name
        total = sum(p["largo"] for p in partes)
        t.update(fase="subiendo", total=total, hecho=0)
        piezas, base = [], 0
        tmp.mkdir(parents=True, exist_ok=True)
        for i, p in enumerate(partes, 1):
            n = len(partes)
            thumb = _miniatura(p["ruta"], tmp / f"thumb-{i}.jpg") if p["video"] else None
            msg, size = await tg.subir(p["ruta"], p["inicio"], p["largo"], nombre_de_pieza(nombre, i, n),
                                       backup.caption_pieza(uid, i, n, nombre, a.get("titulo"), modo), cid,
                                       video=p["video"], thumb=thumb, progreso=lambda h, b=base: t.update(hecho=b + h))
            base += p["largo"]
            piezas.append({"msg": msg, "canal": cid, "size": size or p["largo"], "nombre": nombre_de_pieza(nombre, i, n),
                           "duracion": (p["video"] or {}).get("duracion")})
        adjuntos = []
        for r in a.get("adjuntos") or []:
            r = Path(r)
            if not r.is_file():
                continue
            msg, size = await tg.subir(r, 0, r.stat().st_size, r.name, f"{ETIQUETA_ADJUNTO} {uid} {r.name}", cid)
            adjuntos.append({"msg": msg, "canal": cid, "size": size or r.stat().st_size, "nombre": r.name})
        t["fase"] = "verificando"
        problemas = await tg.comprobar(piezas + adjuntos)
        if problemas:
            raise RuntimeError("la subida no quedó completa: " + "; ".join(problemas[:5]))
        db.agregar(uid=uid, carpeta=carpeta, nombre=nombre, piezas=piezas, modo=modo, tamano=total, titulo=a.get("titulo"),
                   origen=a.get("origen"), clave=a.get("clave"), adjuntos=adjuntos, meta=a.get("meta"), verificado=time.time())
        t["resultado"] = {"uid": uid, "piezas": len(piezas), "modo": modo, "adjuntos": len(adjuntos), "verificado": True}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


async def bajar(t):
    v = db.video(t["pedido"]["uid"])
    if not v:
        raise KeyError("no está en el índice")
    destino = Path(t["pedido"].get("destino") or (config.DATOS / "bajados" / v["nombre"]))
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = config.TMP_DIR / f"bajada-{v['uid']}"
    tmp.mkdir(parents=True, exist_ok=True)
    try:
        t.update(fase="bajando", total=v["tamano"], hecho=0)
        rutas, base = [], 0
        for i, p in enumerate(v["piezas"], 1):
            r = tmp / f"p{i:03d}{Path(p.get('nombre') or v['nombre']).suffix}"
            await tg.bajar(p, r, progreso=lambda h, b=base: t.update(hecho=b + h))
            base += p["size"]
            rutas.append(r)
        if len(rutas) == 1:
            shutil.move(str(rutas[0]), destino)
        else:
            t["fase"] = "uniendo"
            await asyncio.to_thread(partir.unir, rutas, destino, v["modo"])
        t["resultado"] = {"ruta": str(destino)}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


async def trabajador():
    while True:
        tid = await COLA.get()
        t = TRABAJOS[tid]
        t.update(estado="trabajando", inicio=time.time())
        try:
            await (archivar if t["tipo"] == "archivar" else bajar)(t)
            t["estado"] = "listo"
        except Exception as e:
            log.exception("Trabajo %s falló", tid)
            t.update(estado="error", error=f"{type(e).__name__}: {e}"[:500])
        t["fin"] = time.time()


def _encolar(tipo, pedido):
    tid = uuid.uuid4().hex[:10]
    TRABAJOS[tid] = {"id": tid, "tipo": tipo, "pedido": pedido, "estado": "en_cola", "creado": time.time()}
    COLA.put_nowait(tid)
    return TRABAJOS[tid]


def _publico(t):
    return {k: v for k, v in t.items() if k != "pedido"} | {"ruta": t["pedido"].get("ruta"), "clave": t["pedido"].get("clave")}


def _solo_local(req):
    if req.remote not in ("127.0.0.1", "::1"):
        raise web.HTTPForbidden()


def _exige_sesion():
    if not ESTADO["sesion"]:
        raise web.HTTPServiceUnavailable(text=json.dumps({"error": ESTADO["mensaje"]}), content_type="application/json")


rutas = web.RouteTableDef()


@rutas.get("/api/salud")
async def salud(req):
    trab = [t for t in TRABAJOS.values() if t["estado"] in ("en_cola", "trabajando")]
    return web.json_response({**ESTADO, "carpetas": [{"slug": s, "nombre": n, "canal": bool(config.canal_de(s))} for s, n in config.CARPETAS],
                              "pendientes": len(trab), "pid": os.getpid()})


@rutas.get("/api/videos")
async def videos(req):
    _exige_sesion()
    return web.json_response(db.videos(req.query.get("carpeta")))


@rutas.post("/api/archivar")
async def p_archivar(req):
    _solo_local(req)
    _exige_sesion()
    a = await req.json()
    if not a.get("ruta") or not a.get("carpeta"):
        raise web.HTTPBadRequest(text="faltan ruta y carpeta")
    return web.json_response(_publico(_encolar("archivar", a)))


@rutas.post("/api/bajar")
async def p_bajar(req):
    _solo_local(req)
    _exige_sesion()
    return web.json_response(_publico(_encolar("bajar", await req.json())))


@rutas.get("/api/trabajos")
async def trabajos(req):
    return web.json_response([_publico(t) for t in sorted(TRABAJOS.values(), key=lambda t: -t["creado"])][:100])


@rutas.get("/api/trabajos/{tid}")
async def trabajo(req):
    t = TRABAJOS.get(req.match_info["tid"])
    if not t:
        raise web.HTTPNotFound()
    return web.json_response(_publico(t))


@rutas.post("/api/verificar")
async def verificar(req):
    _exige_sesion()
    v = db.video((await req.json()).get("uid"))
    if not v:
        raise web.HTTPNotFound()
    problemas = await tg.comprobar(v["piezas"] + v["adjuntos"])
    if not problemas:
        db.marcar_verificado(v["uid"])
    return web.json_response({"uid": v["uid"], "ok": not problemas, "problemas": problemas})


@rutas.post("/api/reconstruir")
async def reconstruir(req):
    _solo_local(req)
    _exige_sesion()
    return web.json_response({"agregados": await backup.reconstruir()})


@rutas.post("/api/apagar")
async def apagar(req):
    _solo_local(req)
    if any(t["estado"] in ("en_cola", "trabajando") for t in TRABAJOS.values()):
        return web.json_response({"ok": False, "error": "hay trabajos en curso"}, status=409)
    async def cerrar():
        await asyncio.sleep(0.3)
        if ESTADO["sesion"]:
            try:
                await backup.respaldar()
            except Exception:
                log.exception("no pude respaldar al apagar")
        os._exit(0)
    asyncio.get_running_loop().create_task(cerrar())
    return web.json_response({"ok": True})


async def arrancar(app):
    config.TMP_DIR.mkdir(parents=True, exist_ok=True)
    tg.crear_cliente()
    try:
        await tg.client.connect()
        if not await tg.client.is_user_authorized():
            ESTADO["mensaje"] = "sin sesión: ejecuta disco-farandula/login.bat en tu terminal (con el disco apagado)"
            return
        if not config.canales():
            ESTADO["mensaje"] = "sin canales: ejecuta disco-farandula/login.bat canales"
            return
        ESTADO["canales"] = await tg.verificar_canales()
        if not config.DB_PATH.exists():
            await backup.restaurar()
        db.abrir()
        ESTADO.update(sesion=True, mensaje="listo")
        app["tareas"] = [asyncio.create_task(trabajador()), asyncio.create_task(backup.bucle())]
    except Exception as e:
        ESTADO["mensaje"] = f"error al conectar: {type(e).__name__}: {e}"[:300]
        log.exception("Error al conectar")


def main():
    config.DATOS.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s",
                        handlers=[logging.FileHandler(config.DATOS / "disco.log", encoding="utf-8"), logging.StreamHandler()])
    app = web.Application(client_max_size=1024 ** 2)
    app.add_routes(rutas)
    app.on_startup.append(arrancar)
    web.run_app(app, host=config.HOST, port=config.PORT, print=lambda *_: log.info("Disco de farándula en http://%s:%s", config.HOST, config.PORT))


if __name__ == "__main__":
    main()
