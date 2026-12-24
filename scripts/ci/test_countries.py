#!/usr/bin/env python3
"""Pruebas del nivel país en los datos: reglas de validate-csv.py y salida de csv-to-datajs.py.
Sin dependencias: python scripts/ci/test_countries.py"""
from __future__ import annotations

import contextlib
import csv
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


gen = load("csv_to_datajs", ROOT / "scripts" / "csv-to-datajs.py")
val = load("validate_csv", ROOT / "scripts" / "ci" / "validate-csv.py")

HEADER = next(csv.reader(io.StringIO((ROOT / "data" / "curated_stations.csv").read_text(encoding="utf-8"))))
COUNTRIES = {
    "CL": {"name": "Chile", "bounds": [[-56, -110], [-17, -65.5]], "regions": [{"name": "MAULE", "color": "#111111"}]},
    "AR": {"name": "Argentina", "bounds": [[-55.2, -73.6], [-21.7, -53.5]], "regions": [{"name": "MENDOZA", "color": "#222222"}]},
}
CHILE = {"signal": "CE4A", "country": "CL", "region": "MAULE", "lat": "-35.4", "lon": "-71.6"}
ARGENTINA = {"signal": "LU1M", "country": "AR", "region": "MENDOZA", "lat": "-32.9", "lon": "-68.8"}


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.countries = self.dir / "countries.json"
        self.countries.write_text(json.dumps(COUNTRIES), encoding="utf-8")

    def write(self, *rows: dict) -> Path:
        path = self.dir / "stations.csv"
        with open(path, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, HEADER, restval="")
            w.writeheader()
            w.writerows(rows)
        return path

    def validate(self, *rows: dict) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = val.main(self.write(*rows), self.countries)
        return code, out.getvalue()


class Validator(Base):
    def assertRejects(self, text: str, *rows: dict):
        code, out = self.validate(*rows)
        self.assertEqual(code, 1)
        self.assertIn(text, out)
        self.assertIn("1 error(es)", out)

    def test_valid_rows(self):
        code, out = self.validate(CHILE, ARGENTINA, {"signal": "CB 9", "region": "GLOBAL"}, {**CHILE, "signal": "SIN COORD", "lat": "", "lon": ""})
        self.assertEqual(code, 0, out)

    def test_same_signal_twice_in_one_country_is_allowed(self):
        self.assertEqual(self.validate(CHILE, CHILE)[0], 0)

    def test_rejections(self):
        self.assertRejects("no está en countries.json", {**CHILE, "country": "ZZ"})
        self.assertRejects("no está en countries.json", {**CHILE, "country": "cl"})
        self.assertRejects("country vacío", {**CHILE, "country": ""})
        self.assertRejects("no pertenece a CL", {**CHILE, "region": "MENDOZA"})
        self.assertRejects("GLOBAL no lleva país", {"signal": "CB 9", "country": "CL", "region": "GLOBAL"})
        self.assertRejects("fuera de los límites de CL", {**CHILE, "lat": "0", "lon": "0"})
        self.assertRejects("ya existe en otro país", CHILE, {**ARGENTINA, "signal": "CE4A"})


class Generator(Base):
    def generate(self, *rows: dict) -> str:
        out = self.dir / "data.js"
        with contextlib.redirect_stdout(io.StringIO()):
            gen.main(self.write(*rows), self.countries, out)
        return out.read_text(encoding="utf-8")

    @staticmethod
    def const(text: str, name: str):
        marker = f"const {name} = "
        return json.JSONDecoder().raw_decode(text, text.index(marker) + len(marker))[0]

    def test_country_reaches_nodes_and_registry_is_embedded(self):
        text = self.generate(CHILE, {**ARGENTINA, "country": " ar "})
        self.assertEqual([n["country"] for n in self.const(text, "NODES")], ["CL", "AR"])
        self.assertEqual(self.const(text, "COUNTRIES"), COUNTRIES)

    def test_version_is_kept(self):
        self.assertIn("const VERSION = '1.0.0'", self.generate(CHILE))
        path = self.dir / "data.js"
        path.write_text("const VERSION = '9.8.7';", encoding="utf-8")
        self.assertIn("const VERSION = '9.8.7'", self.generate(CHILE))


class RealData(unittest.TestCase):
    def test_registry_is_complete(self):
        countries = json.loads((ROOT / "data" / "countries.json").read_text(encoding="utf-8"))
        for code, cfg in countries.items():
            self.assertRegex(code, r"^[A-Z]{2}$")
            for key in ("name", "regionLabel", "regionLabelPlural", "regionAllLabel", "localityLabel", "timeZone", "view", "bounds"):
                self.assertTrue(cfg.get(key), f"{code}: falta {key}")
            names = [r["name"] for r in cfg["regions"]]
            self.assertEqual(len(names), len(set(names)), code)
            self.assertNotIn("GLOBAL", names)
            for r in cfg["regions"]:
                self.assertRegex(r["color"], r"^#[0-9a-f]{6}$", f"{code}: {r['name']}")


if __name__ == "__main__":
    unittest.main(verbosity=1)
