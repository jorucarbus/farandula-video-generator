"""Foto de perfil (avatar) de una cuenta de Instagram, con la sesión del Selector. Sirve para los LOGOS de programas,
marcas y concursos que no están en Wikipedia: su foto de perfil casi siempre es el logo (edl/logos.js).

Uso: py scripts/ig-avatar.py <usuario> <archivo_salida.jpg>
Imprime UNA línea JSON: {"ok", "usuario", "nombre", "archivo", "error"}.
"""
import json
import os
import sys
import urllib.request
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
        salir(ok=False, error="uso: ig-avatar.py <usuario> <archivo_salida>")
    usuario = sys.argv[1].lstrip("@").strip()
    destino = Path(sys.argv[2])
    if not usuario.replace(".", "").replace("_", "").isalnum():
        salir(ok=False, error="usuario inválido")
    try:
        import selector_tiktok as S
    except SystemExit:
        salir(ok=False, error="el Selector no tiene sus dependencias")
    except Exception as ex:
        salir(ok=False, error=f"no encuentro el Selector en {SELECTOR}: {ex}")
    cfg = S.con_defaults({})
    S.sumar_uso("ig_perfiles")
    code, out, err = S.correr(S.args_gallerydl(cfg) + ["-j", f"https://www.instagram.com/{usuario}/avatar/"], timeout=180)
    try:
        datos = json.loads(out) if out.strip().startswith("[") else []
    except Exception:
        datos = []
    texto_err = (next((m[1].get("message", "") for m in datos if m and m[0] == -1), "") + "\n" + err).strip()
    tipo = S.clasificar(texto_err) if not any(m and m[0] == 3 for m in datos) else None
    if tipo in ("sesion", "bloqueo"):
        salir(ok=False, usuario=usuario, error=("sin sesión de Instagram" if tipo == "sesion" else "Instagram mostró señales de bloqueo: no insistir hoy"))
    url, nombre = "", ""
    for m in datos:
        if m and m[0] == 3 and isinstance(m[1], str):
            url = m[1]
            k = m[2] if len(m) > 2 and isinstance(m[2], dict) else {}
            nombre = k.get("fullname") or k.get("full_name") or ""
            break
    if not url:
        salir(ok=False, usuario=usuario, error=(texto_err.splitlines()[-1] if texto_err else "sin foto de perfil")[:200])
    try:
        destino.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            destino.write_bytes(r.read())
    except Exception as ex:
        salir(ok=False, usuario=usuario, error=f"no se pudo bajar: {ex}"[:200])
    salir(ok=True, usuario=usuario, nombre=nombre, archivo=str(destino))


if __name__ == "__main__":
    main()
