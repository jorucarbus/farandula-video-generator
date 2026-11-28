"""Fotos recientes de un perfil de Instagram, con la sesión del Selector (cookies del Firefox de la superapp).

Uso: py scripts/ig-perfil.py <usuario> <carpeta_salida> [cuantas]
Imprime UNA línea JSON: {"ok", "usuario", "nombre", "fotos": [rutas], "error"}.

Se apoya en el Selector (../selector-videos/selector_tiktok.py) para no duplicar cómo se leen las cookies ni las pausas
prudentes contra bloqueos. Solo baja imágenes (fotos de posts y portadas de reels), pocas, con pausas.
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
        salir(ok=False, error="uso: ig-perfil.py <usuario> <carpeta_salida> [cuantas]")
    usuario = sys.argv[1].lstrip("@").strip()
    destino = Path(sys.argv[2])
    cuantas = int(sys.argv[3]) if len(sys.argv) > 3 else 6
    if not usuario.replace(".", "").replace("_", "").isalnum():
        salir(ok=False, error="usuario inválido")
    try:
        import selector_tiktok as S
    except SystemExit:
        salir(ok=False, error="el Selector no tiene sus dependencias (corre INSTALAR.bat del Selector)")
    except Exception as ex:
        salir(ok=False, error=f"no encuentro el Selector en {SELECTOR}: {ex}")
    cfg = S.con_defaults({})   # Firefox de la superapp (SELECTOR_NAVEGADOR / SELECTOR_PERFIL_FIREFOX)
    S.sumar_uso("ig_perfiles")
    args = S.args_gallerydl(cfg) + ["-j", "--post-range", f"1-{cuantas * 2}", f"https://www.instagram.com/{usuario}/posts/"]
    code, out, err = S.correr(args, timeout=300)
    try:
        datos = json.loads(out) if out.strip().startswith("[") else []
    except Exception:
        datos = []
    texto_err = (next((m[1].get("message", "") for m in datos if m and m[0] == -1), "") + "\n" + err).strip()
    tipo = S.clasificar(texto_err) if not any(m and m[0] == 3 for m in datos) else None
    if tipo in ("sesion", "bloqueo"):
        salir(ok=False, usuario=usuario, error=("sin sesión de Instagram en el Firefox de la superapp" if tipo == "sesion" else "Instagram mostró señales de bloqueo: no insistir hoy"))
    nombre, urls, vistos = "", [], set()
    for m in datos:
        if not m or m[0] != 3:
            continue
        k = m[2]
        nombre = nombre or k.get("fullname") or k.get("full_name") or ""
        u = k.get("display_url") or (m[1] if isinstance(m[1], str) and k.get("extension") in ("jpg", "jpeg", "png", "webp") else "")
        sc = k.get("post_shortcode") or k.get("shortcode") or u
        if u and sc not in vistos:
            vistos.add(sc)
            urls.append(u)
        if len(urls) >= cuantas:
            break
    if not urls:
        salir(ok=False, usuario=usuario, nombre=nombre, error=(texto_err.splitlines()[-1] if texto_err else "el perfil no devolvió fotos (¿privado o no existe?)")[:200])
    destino.mkdir(parents=True, exist_ok=True)
    fotos = []
    for i, u in enumerate(urls):
        f = destino / f"{usuario}_{i}.jpg"
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                f.write_bytes(r.read())
            fotos.append(str(f))
        except Exception:
            continue
    salir(ok=bool(fotos), usuario=usuario, nombre=nombre, fotos=fotos, error="" if fotos else "no se pudo bajar ninguna foto")


if __name__ == "__main__":
    main()
