#!/usr/bin/env python3
"""Pruebas de los logos de conferencias: registro, archivos y extracción (sin red ni Pillow).
Uso: python scripts/ci/test_conference_logos.py"""
from __future__ import annotations

import csv
import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
_spec = importlib.util.spec_from_file_location("logos", ROOT / "scripts" / "fetch-conference-logos.py")
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)

MAX_KB = 40
PAGE = "https://red.example/inicio/"
HTML = """<head><meta property="og:image" content="https://cdn.example/a=w16383?x=1&amp;y=2"></head>
<img alt="sin src"><img src="/otra.png"><img src="img/logo de la red-01.png"><img src="data:image/png;base64,AAAA">"""


class Registry(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.registry = json.loads(m.REGISTRY.read_text(encoding="utf-8"))

    def test_names_match_the_csv(self):
        with (ROOT / "data" / "curated_stations.csv").open(encoding="utf-8-sig", newline="") as f:
            used = {row["conference"].strip() for row in csv.DictReader(f)}
        self.assertEqual(set(self.registry) - used, set(), "sin estaciones en el CSV: ¿se renombró la conferencia?")

    def test_files(self):
        for name, cfg in self.registry.items():
            data = (m.LOGO_DIR / cfg["logo"]).read_bytes()
            self.assertEqual((data[:4], data[8:12]), (b"RIFF", b"WEBP"), name)
            self.assertLessEqual(len(data), MAX_KB * 1000, name)
            self.assertTrue(0 < cfg["width"] <= m.MAX_WIDTH and 0 < cfg["height"] <= m.MAX_HEIGHT, name)

    def test_no_orphan_files(self):
        self.assertEqual({p.name for p in m.LOGO_DIR.iterdir()}, {c["logo"] for c in self.registry.values()})


class FindImage(unittest.TestCase):
    def test_og_image(self):
        self.assertEqual(m.find_image(HTML, PAGE, "og:image"), "https://cdn.example/a=w16383?x=1&y=2")

    def test_img_fragment_is_resolved_and_encoded(self):
        self.assertEqual(m.find_image(HTML, PAGE, "logo de"), "https://red.example/inicio/img/logo%20de%20la%20red-01.png")
        self.assertEqual(m.find_image(HTML, PAGE, "otra"), "https://red.example/otra.png")

    def test_missing_or_unsupported(self):
        for pick in ("no-existe", "base64"):
            with self.assertRaises(ValueError):
                m.find_image(HTML, PAGE, pick)
        with self.assertRaises(ValueError):
            m.find_image("<p>vacía</p>", PAGE, "og:image")


if __name__ == "__main__":
    unittest.main()
