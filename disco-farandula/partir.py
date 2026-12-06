"""Preparar un archivo para Telegram sin cifrar.

- Video .mp4 que entra en una pieza: va tal cual, como video que se reproduce en Telegram.
- Video más grande o en otro contenedor (.mkv, .ts…): se pasa a .mp4 y, si hace falta, se parte con ffmpeg (-c copy,
  sin recodificar) en segmentos de hasta MAX_PIEZA que se ven solos. Al bajar, el disco los une con concat.
- Si el video no se puede pasar a .mp4 (códec raro), o no es video: se corta por bytes como el disco VR.
"""
import json
import math
import subprocess
from pathlib import Path

import config

EXT_VIDEO = {".mp4", ".mkv", ".webm", ".ts", ".mov", ".m4v"}


def sondear(ruta):
    """{duracion, ancho, alto, codec} o None si no es video legible."""
    try:
        r = subprocess.run([config.FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries",
                            "stream=width,height,codec_name:format=duration", "-of", "json", str(ruta)],
                           capture_output=True, text=True, timeout=120)
        j = json.loads(r.stdout or "{}")
        s = (j.get("streams") or [{}])[0]
        d = float((j.get("format") or {}).get("duration") or 0)
        if not s.get("width") or not d:
            return None
        return {"duracion": d, "ancho": int(s["width"]), "alto": int(s["height"]), "codec": s.get("codec_name")}
    except Exception:
        return None


def tiempo_de_segmento(tamano, duracion, maximo, factor=0.9):
    """Segundos por segmento para que cada uno quede bajo `maximo` (con margen: los keyframes no caen parejo)."""
    if tamano <= maximo:
        return None
    return max(2, math.floor(duracion * (maximo * factor) / tamano))


def segmentar(ruta, destino_dir, segundos, ffmpeg=None):
    destino_dir = Path(destino_dir)
    destino_dir.mkdir(parents=True, exist_ok=True)
    for f in destino_dir.glob("seg-*.mp4"):
        f.unlink()
    args = [ffmpeg or config.FFMPEG, "-y", "-v", "error", "-i", str(ruta), "-map", "0:v:0", "-map", "0:a?", "-c", "copy"]
    if segundos:
        args += ["-f", "segment", "-segment_time", str(segundos), "-reset_timestamps", "1", "-segment_format", "mp4",
                 "-segment_format_options", "movflags=+faststart", str(destino_dir / "seg-%03d.mp4")]
    else:
        args += ["-movflags", "+faststart", str(destino_dir / "seg-000.mp4")]
    r = subprocess.run(args, capture_output=True, text=True, timeout=6 * 3600)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg: " + (r.stderr or "")[-300:])
    return sorted(destino_dir.glob("seg-*.mp4"))


def preparar(ruta, tmp_dir, maximo=None):
    """Devuelve {modo, partes:[{ruta, inicio, largo, video:{...}|None}]}. `inicio/largo` solo en modo bytes."""
    ruta, maximo = Path(ruta), maximo or config.MAX_PIEZA
    tam = ruta.stat().st_size
    info = sondear(ruta) if ruta.suffix.lower() in EXT_VIDEO else None
    if info is None:
        n = max(1, math.ceil(tam / maximo))
        modo = "archivo" if n == 1 else "bytes"
        return {"modo": modo, "partes": [{"ruta": ruta, "inicio": i * maximo, "largo": min(maximo, tam - i * maximo), "video": None} for i in range(n)]}
    if ruta.suffix.lower() == ".mp4" and tam <= maximo:
        return {"modo": "archivo", "partes": [{"ruta": ruta, "inicio": 0, "largo": tam, "video": info}]}
    factor = 0.9
    for _ in range(4):  # si un segmento salió más grande que el máximo, se reparte más fino
        try:
            segs = segmentar(ruta, Path(tmp_dir), tiempo_de_segmento(tam, info["duracion"], maximo, factor))
        except RuntimeError:
            n = max(1, math.ceil(tam / maximo))  # contenedor/códec que no entra en .mp4: por bytes
            return {"modo": "archivo" if n == 1 else "bytes",
                    "partes": [{"ruta": ruta, "inicio": i * maximo, "largo": min(maximo, tam - i * maximo), "video": None} for i in range(n)]}
        if all(s.stat().st_size <= maximo for s in segs):
            partes = []
            for s in segs:
                vi = sondear(s) or info
                partes.append({"ruta": s, "inicio": 0, "largo": s.stat().st_size, "video": vi})
            return {"modo": "archivo" if len(partes) == 1 else "segmentos", "partes": partes}
        factor *= 0.75
    raise RuntimeError("no se pudo partir el video en segmentos bajo el máximo")


def unir(partes, destino, modo, ffmpeg=None):
    """Une lo bajado: segmentos con concat (-c copy), bytes pegados en orden."""
    destino = Path(destino)
    if modo == "segmentos":
        lista = destino.with_suffix(".lista.txt")
        lista.write_text("".join(f"file '{Path(p).as_posix()}'\n" for p in partes), encoding="utf-8")
        try:
            r = subprocess.run([ffmpeg or config.FFMPEG, "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lista),
                                "-c", "copy", "-movflags", "+faststart", str(destino)], capture_output=True, text=True, timeout=6 * 3600)
            if r.returncode != 0:
                raise RuntimeError("ffmpeg concat: " + (r.stderr or "")[-300:])
        finally:
            lista.unlink(missing_ok=True)
    else:
        with open(destino, "wb") as out:
            for p in partes:
                with open(p, "rb") as f:
                    while (b := f.read(8 * 1024 * 1024)):
                        out.write(b)
    return destino
