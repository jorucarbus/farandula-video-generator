"""Historias activas de una cuenta de Instagram, con la sesión del Selector (cookies del Firefox de la superapp).

Uso: py scripts/ig-historias.py <usuario> <carpeta_salida> [max]
Imprime UNA línea JSON: {"ok", "usuario", "archivos": [{"ruta", "tipo": "video"|"foto", "fecha" (UTC)}], "error"}.
Mismo camino que ig-perfil.py (gallery-dl + pausas del Selector). Ojo: Instagram muestra a la cuenta de la sesión como espectadora.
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
VIDEO = (".mp4", ".mov", ".webm")


def salir(**d):
    print(json.dumps(d, ensure_ascii=False))
    sys.exit(0)


def main():
    if len(sys.argv) < 3:
        salir(ok=False, error="uso: ig-historias.py <usuario> <carpeta_salida> [max]")
    usuario = sys.argv[1].lstrip("@").strip()
    destino = Path(sys.argv[2])
    tope = int(sys.argv[3]) if len(sys.argv) > 3 else 12
    if not usuario.replace(".", "").replace("_", "").isalnum():
        salir(ok=False, error="usuario inválido")
    try:
        import selector_tiktok as S
    except SystemExit:
        salir(ok=False, error="el Selector no tiene sus dependencias (corre INSTALAR.bat del Selector)")
    except Exception as ex:
        salir(ok=False, error=f"no encuentro el Selector en {SELECTOR}: {ex}")
    cfg = S.con_defaults({})
    S.sumar_uso("ig_historias")
    destino.mkdir(parents=True, exist_ok=True)
    antes = {p.name for p in destino.iterdir()}
    args = S.args_gallerydl(cfg) + ["--range", f"1-{tope}", "-D", str(destino), "-f", "{date:%Y%m%d%H%M}_{media_id}.{extension}",
                                    f"https://www.instagram.com/stories/{usuario}/"]
    code, out, err = S.correr(args, timeout=300)
    nuevos = sorted(p for p in destino.iterdir() if p.name not in antes and p.suffix.lower() in VIDEO + (".jpg", ".jpeg", ".png", ".webp"))
    if not nuevos:
        tipo = S.clasificar(err or out or "")
        if tipo == "sesion":
            salir(ok=False, usuario=usuario, error="sin sesión de Instagram en el Firefox de la superapp")
        if tipo == "bloqueo":
            salir(ok=False, usuario=usuario, error="Instagram mostró señales de bloqueo: no insistir hoy")
        ult = [l for l in (err or "").splitlines() if l.strip()]
        salir(ok=False, usuario=usuario, error=(ult[-1] if ult else "no tiene historias activas")[:200])
    archivos = [{"ruta": str(p), "tipo": "video" if p.suffix.lower() in VIDEO else "foto", "fecha": f"{p.name[:4]}-{p.name[4:6]}-{p.name[6:8]}T{p.name[8:10]}:{p.name[10:12]}:00Z"} for p in nuevos]
    salir(ok=True, usuario=usuario, archivos=archivos, error="")


if __name__ == "__main__":
    main()
