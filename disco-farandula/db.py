"""Índice del disco (SQLite). Un registro por archivo archivado: en qué carpeta/canal está y sus piezas en Telegram.

modo: "archivo"   = una sola pieza (el archivo tal cual);
      "segmentos" = el video se partió con ffmpeg en partes que se ven solas; al bajar se unen con concat;
      "bytes"     = el archivo se cortó por bytes (solo si no se pudo partir como video); al bajar se pegan.
"""
import json
import sqlite3
import threading
import time

import config

_lock = threading.Lock()
_con = None
version = 0

ESQUEMA = """
CREATE TABLE IF NOT EXISTS videos (
  uid TEXT PRIMARY KEY, carpeta TEXT NOT NULL, titulo TEXT, nombre TEXT NOT NULL, origen TEXT, clave TEXT,
  tamano INTEGER, modo TEXT NOT NULL, piezas TEXT NOT NULL, adjuntos TEXT NOT NULL DEFAULT '[]',
  meta TEXT NOT NULL DEFAULT '{}', creado REAL, verificado REAL
);
CREATE INDEX IF NOT EXISTS videos_clave ON videos(clave);
"""


def abrir(ruta=None):
    global _con
    ruta = ruta or config.DB_PATH
    _con = sqlite3.connect(str(ruta), check_same_thread=False)
    _con.row_factory = sqlite3.Row
    _con.executescript(ESQUEMA)
    return _con


def cerrar():
    global _con
    if _con:
        _con.close()
        _con = None


def _cambio():
    global version
    version += 1


def _fila(r):
    d = dict(r)
    for k in ("piezas", "adjuntos", "meta"):
        d[k] = json.loads(d[k] or ("{}" if k == "meta" else "[]"))
    return d


def agregar(*, uid, carpeta, nombre, piezas, modo, tamano, titulo=None, origen=None, clave=None, adjuntos=(), meta=None, verificado=None):
    with _lock:
        _con.execute("INSERT OR REPLACE INTO videos VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                     (uid, carpeta, titulo, nombre, origen, clave, tamano, modo, json.dumps(piezas), json.dumps(list(adjuntos)),
                      json.dumps(meta or {}, ensure_ascii=False), time.time(), verificado))
        _con.commit()
        _cambio()


def marcar_verificado(uid):
    with _lock:
        _con.execute("UPDATE videos SET verificado=? WHERE uid=?", (time.time(), uid))
        _con.commit()
        _cambio()


def videos(carpeta=None):
    q, a = "SELECT * FROM videos", ()
    if carpeta:
        q, a = q + " WHERE carpeta=?", (carpeta,)
    return [_fila(r) for r in _con.execute(q + " ORDER BY creado DESC", a)]


def video(uid):
    r = _con.execute("SELECT * FROM videos WHERE uid=?", (uid,)).fetchone()
    return _fila(r) if r else None


def por_clave(clave):
    r = _con.execute("SELECT * FROM videos WHERE clave=? ORDER BY creado DESC LIMIT 1", (clave,)).fetchone()
    return _fila(r) if r else None


def uids():
    return {r[0] for r in _con.execute("SELECT uid FROM videos")}


def borrar(uid):
    with _lock:
        _con.execute("DELETE FROM videos WHERE uid=?", (uid,))
        _con.commit()
        _cambio()


def respaldar_a(destino):
    with _lock:
        dst = sqlite3.connect(str(destino))
        _con.backup(dst)
        dst.close()
