"""Reels recientes de un perfil de Instagram (video), con la sesión del Selector (cookies del Firefox de la superapp).

Uso: py scripts/ig-reels.py <usuario> <carpeta_salida> [cuantos]
Imprime UNA línea JSON: {"ok", "usuario", "videos": [rutas], "error"}. Pocos, con las pausas del Selector (tomas de paso).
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
        salir(ok=False, error="uso: ig-reels.py <usuario> <carpeta_salida> [cuantos]")
    usuario = sys.argv[1].lstrip("@").strip()
    destino = Path(sys.argv[2])
    cuantos = int(sys.argv[3]) if len(sys.argv) > 3 else 3
    if not usuario.replace(".", "").replace("_", "").isalnum():
        salir(ok=False, error="usuario inválido")
    try:
        import selector_tiktok as S
    except BaseException as ex:
        salir(ok=False, error=f"no encuentro el Selector en {SELECTOR}: {ex}")
    cfg = S.con_defaults({})
    S.sumar_uso("ig_reels")
    destino.mkdir(parents=True, exist_ok=True)
    args = S.args_gallerydl(cfg) + ["-D", str(destino), "--range", f"1-{cuantos}", "--filter", "extension == 'mp4'",
                                    f"https://www.instagram.com/{usuario}/reels/"]
    code, out, err = S.correr(args, timeout=600)
    tipo = S.clasificar(err or "")
    videos = sorted(str(p) for p in destino.glob("*.mp4"))
    if not videos and tipo in ("sesion", "bloqueo"):
        salir(ok=False, usuario=usuario, error=("sin sesión de Instagram en el Firefox de la superapp" if tipo == "sesion" else "Instagram mostró señales de bloqueo: no insistir hoy"))
    salir(ok=bool(videos), usuario=usuario, videos=videos, error="" if videos else (err or "sin reels")[-200:])


main()
