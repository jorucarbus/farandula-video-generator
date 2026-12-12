"""Videos recientes de un perfil de X (pestaña Multimedia), con la sesión del Selector (cookies del Firefox de la superapp).

Uso: py scripts/x-videos.py <usuario> <carpeta_salida> [cuantos]
Imprime UNA línea JSON: {"ok", "usuario", "videos": [rutas], "error"}. Pocos y con pausas, como ig-reels.py (tomas de paso).
"""
import json
import os
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent.parent
SELECTOR = Path(os.environ.get("SELECTOR_DIR") or (AQUI.parent / "selector-videos"))
os.environ.setdefault("SELECTOR_NAVEGADOR", "firefox")
os.environ.setdefault("SELECTOR_PERFIL_FIREFOX", str(AQUI.parent / "superapp-firefox-perfil"))
sys.path.insert(0, str(SELECTOR))


def salir(**d):
    print(json.dumps(d, ensure_ascii=False))
    sys.exit(0)


def main():
    if len(sys.argv) < 3:
        salir(ok=False, error="uso: x-videos.py <usuario> <carpeta_salida> [cuantos]")
    usuario = sys.argv[1].lstrip("@").strip()
    destino = Path(sys.argv[2])
    cuantos = int(sys.argv[3]) if len(sys.argv) > 3 else 4
    if not usuario.replace("_", "").isalnum():
        salir(ok=False, error="usuario inválido")
    try:
        import selector_tiktok as S
    except BaseException as ex:
        salir(ok=False, error=f"no encuentro el Selector en {SELECTOR}: {ex}")
    cfg = S.con_defaults({})
    S.sumar_uso("x_media")
    destino.mkdir(parents=True, exist_ok=True)
    nav, archivo = S.cookies_de(cfg, "x")
    args = [sys.executable, "-m", "gallery_dl", "-o", "videos=true", "--sleep-request", "6-12", "--sleep-429", "120"]
    args += ["-C", archivo] if archivo else (["--cookies-from-browser", nav] if nav else [])
    # --range cuenta publicaciones (con fotos también): se piden 3 veces más y se quedan solo los mp4
    args += ["-D", str(destino), "--range", f"1-{cuantos * 3}", "--filter", "extension == 'mp4'", f"https://x.com/{usuario}/media"]
    code, out, err = S.correr(args, timeout=600)
    tipo = S.clasificar(err or "")
    videos = sorted(str(p) for p in destino.glob("*.mp4"))[:cuantos]
    if not videos and tipo in ("sesion", "bloqueo"):
        salir(ok=False, usuario=usuario, error=("sin sesión de X en el Firefox de la superapp" if tipo == "sesion" else "X mostró señales de bloqueo: no insistir hoy"))
    salir(ok=bool(videos), usuario=usuario, videos=videos, error="" if videos else (err or "sin videos")[-200:])


main()
