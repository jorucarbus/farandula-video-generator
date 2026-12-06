"""Pruebas sin red ni sesión: datos en un temporal, Telegram falso. Uso: .venv\\Scripts\\python -m unittest discover -s tests"""
import asyncio
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="disco-far-"))
os.environ.update(DISCO_DATOS=str(TMP), API_ID="1", API_HASH="x", CANAL_chismexpicante="-1001", CANAL_lanaple="-1004")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backup  # noqa: E402
import config  # noqa: E402
import db  # noqa: E402
import partir  # noqa: E402
import server  # noqa: E402
import tg  # noqa: E402


def video_de_prueba(ruta, segundos=12, ext=".mp4"):
    subprocess.run([config.FFMPEG, "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=size=640x360:rate=25:duration={segundos}",
                    "-f", "lavfi", "-i", f"sine=f=440:duration={segundos}", "-c:v", "libx264", "-g", "25", "-b:v", "800k",
                    "-c:a", "aac", "-shortest", str(ruta.with_suffix(ext))], check=True)
    return ruta.with_suffix(ext)


class Partir(unittest.TestCase):
    def test_mp4_chico_va_tal_cual(self):
        v = video_de_prueba(TMP / "chico")
        plan = partir.preparar(v, TMP / "t1", maximo=50 * 1024 * 1024)
        self.assertEqual(plan["modo"], "archivo")
        self.assertEqual(plan["partes"][0]["ruta"], v)
        self.assertAlmostEqual(plan["partes"][0]["video"]["duracion"], 12, delta=0.2)

    def test_grande_se_parte_en_segmentos_que_se_ven_y_se_unen(self):
        v = video_de_prueba(TMP / "grande", ext=".mkv")
        maximo = v.stat().st_size // 3
        plan = partir.preparar(v, TMP / "t2", maximo=maximo)
        self.assertEqual(plan["modo"], "segmentos")
        self.assertGreaterEqual(len(plan["partes"]), 3)
        for p in plan["partes"]:
            self.assertLessEqual(p["largo"], maximo)
            self.assertIsNotNone(p["video"])  # cada parte es un video legible por sí sola
        unido = partir.unir([p["ruta"] for p in plan["partes"]], TMP / "unido.mp4", "segmentos")
        self.assertAlmostEqual(partir.sondear(unido)["duracion"], 12, delta=0.5)

    def test_no_video_grande_por_bytes_y_se_pega_igual(self):
        f = TMP / "datos.bin"
        f.write_bytes(os.urandom(250_000))
        plan = partir.preparar(f, TMP / "t3", maximo=100_000)
        self.assertEqual(plan["modo"], "bytes")
        self.assertEqual([p["largo"] for p in plan["partes"]], [100_000, 100_000, 50_000])

    def test_tiempo_de_segmento(self):
        self.assertIsNone(partir.tiempo_de_segmento(10, 100, 20))
        self.assertEqual(partir.tiempo_de_segmento(4000, 3600, 1000), 810)


class Captions(unittest.TestCase):
    def test_ida_y_vuelta(self):
        c = backup.caption_pieza("abc123", 2, 3, "video.mp4", "Título")
        self.assertTrue(c.startswith("#disco_pieza abc123 2/3\nvideo.mp4\n"))
        self.assertEqual(backup.leer_caption(c), {"uid": "abc123", "i": 2, "n": 3, "nombre": "video.mp4", "extra": "Título · parte 2 de 3"})
        self.assertIsNone(backup.leer_caption("otra cosa"))


class TelegramFalso:
    def __init__(self, fallar_verificacion=False):
        self.subidos, self.fallar = [], fallar_verificacion

    async def subir(self, ruta, inicio, largo, nombre, caption, canal_id, video=None, thumb=None, progreso=None):
        self.subidos.append({"nombre": nombre, "caption": caption, "canal": canal_id, "video": bool(video), "largo": largo})
        if progreso:
            progreso(largo)
        return len(self.subidos), largo

    async def comprobar(self, piezas):
        return ["falta la pieza 1"] if self.fallar else []


class Archivar(unittest.TestCase):
    def setUp(self):
        db.abrir(TMP / f"idx-{self._testMethodName}.db")

    def tearDown(self):
        db.cerrar()

    def correr(self, falso, pedido):
        tg.subir, tg.comprobar = falso.subir, falso.comprobar
        t = {"pedido": pedido}
        asyncio.run(server.archivar(t))
        return t

    def test_sube_al_canal_de_su_carpeta_verifica_y_registra(self):
        v = video_de_prueba(TMP / "render")
        j = TMP / "guion.json"
        j.write_text(json.dumps({"titulo": "x"}))
        falso = TelegramFalso()
        t = self.correr(falso, {"ruta": str(v), "carpeta": "lanaple", "titulo": "Mara Topic", "clave": "render:a.mp4", "adjuntos": [str(j)]})
        self.assertTrue(t["resultado"]["verificado"])
        self.assertEqual([s["canal"] for s in falso.subidos], [-1004, -1004])
        self.assertTrue(falso.subidos[0]["video"])  # se ve en Telegram
        self.assertFalse(falso.subidos[1]["video"])  # el adjunto va como documento
        reg = db.por_clave("render:a.mp4")
        self.assertEqual((reg["carpeta"], reg["modo"], len(reg["adjuntos"])), ("lanaple", "archivo", 1))
        self.assertIsNotNone(reg["verificado"])
        # Repetir no vuelve a subir
        t2 = self.correr(falso, {"ruta": str(v), "carpeta": "lanaple", "clave": "render:a.mp4"})
        self.assertTrue(t2["resultado"]["yaEstaba"])
        self.assertEqual(len(falso.subidos), 2)

    def test_si_la_verificacion_falla_no_queda_registrado(self):
        v = video_de_prueba(TMP / "render2")
        with self.assertRaises(RuntimeError):
            self.correr(TelegramFalso(fallar_verificacion=True), {"ruta": str(v), "carpeta": "lanaple", "clave": "render:b.mp4"})
        self.assertIsNone(db.por_clave("render:b.mp4"))

    def test_carpeta_sin_canal_o_desconocida(self):
        v = video_de_prueba(TMP / "render3")
        with self.assertRaises(ValueError):
            self.correr(TelegramFalso(), {"ruta": str(v), "carpeta": "supelupe"})
        with self.assertRaises(ValueError):
            self.correr(TelegramFalso(), {"ruta": str(v), "carpeta": "otra"})

    def test_grabacion_grande_va_en_partes_con_nombre_mp4(self):
        v = video_de_prueba(TMP / "envivo", ext=".mkv")
        viejo = config.MAX_PIEZA
        config.MAX_PIEZA = v.stat().st_size // 3
        try:
            falso = TelegramFalso()
            t = self.correr(falso, {"ruta": str(v), "carpeta": "chismexpicante", "clave": "envivo:x"})
        finally:
            config.MAX_PIEZA = viejo
        self.assertEqual(t["resultado"]["modo"], "segmentos")
        self.assertTrue(all(s["video"] for s in falso.subidos))
        self.assertRegex(falso.subidos[0]["nombre"], r"^envivo \(parte 1 de \d\)\.mp4$")
        self.assertIn("#disco_pieza", falso.subidos[0]["caption"])
        self.assertEqual(db.por_clave("envivo:x")["nombre"], "envivo.mp4")


if __name__ == "__main__":
    unittest.main()
