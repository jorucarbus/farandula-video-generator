"""Disco Telegram de farándula: archivo de renders publicados y grabaciones de en vivos.

Instancia PROPIA, separada del disco VR (C:\\Users\\jorucarbus\\telegram-disco): otra sesión, otro índice, otro .env y otro
puerto. Sin cifrado. El código vive en el repo; los datos (sesión, índice, .env, temporales) en DISCO_DATOS, fuera de git.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

CODIGO = Path(__file__).resolve().parent
DATOS = Path(os.environ.get("DISCO_DATOS") or r"C:\Users\jorucarbus\disco-farandula")
ENV_PATH = DATOS / ".env"
load_dotenv(ENV_PATH, override=True)  # su .env manda sobre lo heredado (el gestor trae PORT=3001, etc.)

API_ID = int(os.environ.get("API_ID") or 0)
API_HASH = os.environ.get("API_HASH", "")

# Una carpeta por canal de TikTok, cada una ligada a SU canal de Telegram (CANAL_<slug> en .env, lo escribe login.py).
# El orden es el aceptado por la dueña del canal. El primero es el principal (CHANNEL_ID).
CARPETAS = [
    ("chismexpicante", "Chismex Picante"),
    ("supelupe", "Supe Lupe"),
    ("embajadoresdelchisme", "Embajadores del Chisme"),
    ("lanaple", "La Naple"),
]
NOMBRE_CARPETA = dict(CARPETAS)
# Las grabaciones de en vivos van al canal principal de su país.
CARPETA_POR_PAIS = {"ecuador": "embajadoresdelchisme", "mexico": "chismexpicante"}


def canal_de(slug):
    v = os.environ.get(f"CANAL_{slug}")
    return int(v) if v else None


def canales():
    """{slug: id} de los canales ya configurados."""
    return {s: canal_de(s) for s, _ in CARPETAS if canal_de(s)}


CHANNEL_ID = canal_de(CARPETAS[0][0])

# Pieza máxima. Cuenta gratis: 2000 MiB; se deja margen. Los videos más grandes se parten en segmentos que se ven solos.
MAX_PIEZA = int(os.environ.get("MAX_PIEZA_MB") or 1900) * 1024 * 1024
HOST = "127.0.0.1"
PORT = int(os.environ.get("DISCO_PUERTO") or 8095)
TMP_DIR = Path(os.environ.get("TMP_DIR") or DATOS / "tmp")
DB_PATH = DATOS / "index.db"
SESSION = str(DATOS / "disco-farandula")  # crea disco-farandula.session: equivale a la sesión de Telegram
FFMPEG = os.environ.get("FFMPEG_BIN") or "ffmpeg"
FFPROBE = os.environ.get("FFPROBE_BIN") or "ffprobe"
