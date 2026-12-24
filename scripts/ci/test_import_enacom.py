#!/usr/bin/env python3
"""Pruebas de scripts/import-enacom-repeaters.py con filas inventadas (no usa el listado real ni openpyxl).
Sin dependencias: python scripts/ci/test_import_enacom.py"""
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
spec = importlib.util.spec_from_file_location("import_enacom", ROOT / "scripts" / "import-enacom-repeaters.py")
imp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(imp)

HEADER = (ROOT / "data" / "curated_stations.csv").read_text(encoding="utf-8").splitlines()[0]
STREET = "Calle Inventada"


def source(**changes) -> dict:
    row = {
        imp.COL_RX: 146.7, imp.COL_TX: 146.1, imp.COL_TONE: 123, imp.COL_CALL: "LU0AAA",
        imp.COL_HOLDER: "RADIO CLUB DE PRUEBA ", imp.COL_STREET: STREET, imp.COL_NUMBER: 742,
        imp.COL_FLOOR: None, imp.COL_FLAT: None, imp.COL_LOCALITY: "Ciudad  Ejemplo ",
        imp.COL_PROVINCE: "Mendoza", imp.COL_LON: '68°50´24"W', imp.COL_LAT: '32°53´24"S',
    }
    row.update({getattr(imp, k): v for k, v in changes.items()})
    return row


def person(**changes) -> dict:
    return source(**{"COL_HOLDER": "NOMBRE APELLIDO", "COL_CALL": "LU0BBB", **changes})


class Convert(unittest.TestCase):
    def test_club_row_is_complete(self):
        r = imp.convert_row(source(COL_FLOOR=3, COL_FLAT="b"))
        self.assertEqual(r["ubicacion"], "CALLE INVENTADA 742, PISO 3, DTO. B")
        self.assertEqual((r["lat"], r["lon"]), ("-32.890000", "-68.840000"))
        self.assertEqual((r["nombre"], r["comuna"], r["region"]), ("RADIO CLUB DE PRUEBA", "CIUDAD EJEMPLO", "MENDOZA"))
        self.assertEqual((r["rx"], r["tx"], r["tono"], r["banda"], r["notes"]), ("146.700", "146.100", "123", "VHF/FM", ""))

    def test_person_has_no_address_and_a_rounded_position(self):
        r = imp.convert_row(person(COL_LAT='32°53´51"S', COL_FLOOR=3))
        self.assertEqual(r["ubicacion"], "")
        self.assertEqual((r["lat"], r["lon"]), ("-32.90", "-68.84"))
        self.assertEqual(r["notes"], "Ubicación aproximada.")
        self.assertNotIn("INVENTADA", json.dumps(r).upper())

    def test_person_keeps_only_sites_without_number(self):
        def place(street, num=None):
            return imp.convert_row(person(COL_STREET=street, COL_NUMBER=num))["ubicacion"]
        self.assertEqual(place("Cerro Ejemplo"), "CERRO EJEMPLO")
        self.assertEqual(place("Ruta Nacional 999", "KM 5"), "RUTA NACIONAL 999 KM 5")
        for street, num in (
            ("Cerro Ejemplo", 12), ("Cerro Ejemplo", "S/N"), ("Uno esquina Dos", None), ("Avda. Uno y Dos", None),
            ("Barrio Cerro Ejemplo", None), ("Ruta 9 y Uno", None), ("Prócer Inventado", None),
        ):
            self.assertEqual(place(street, num), "", street)

    def test_unknown_holder_is_treated_as_a_person(self):
        self.assertTrue(imp.is_organisation("Círculo de Prueba"))
        self.assertTrue(imp.is_organisation("UNIÓN DE PRUEBA"))
        for name in ("EMPRESA DESCONOCIDA", "ANA CLUBINI", "JUAN CENTRONE"):
            self.assertFalse(imp.is_organisation(name))

    def test_values(self):
        self.assertEqual([imp.format_mhz(v) for v in (146.7, 433.0125, "145,31", 145)], ["146.700", "433.0125", "145.310", "145.000"])
        self.assertEqual([imp.format_tone(v) for v in (0, None, "0", 88.5, 100.0)], ["", "", "", "88.5", "100"])
        self.assertEqual([imp.band(v) for v in ("29.670", "53.010", "224.100", "433.500")], ["HF", "VHF/FM", "VHF/FM", "UHF/FM"])

    def test_province_and_locality_spelling(self):
        r = imp.convert_row(source(COL_PROVINCE="Santa Fé", COL_LOCALITY="Santa Fé"))
        self.assertEqual((r["region"], r["comuna"]), ("SANTA FE", "SANTA FE"))
        self.assertEqual(imp.convert_row(source(COL_PROVINCE="CABA"))["region"], "CIUDAD AUTÓNOMA DE BUENOS AIRES")

    def test_provinces_are_the_registered_ones(self):
        registry = json.loads((ROOT / "data" / "countries.json").read_text(encoding="utf-8"))["AR"]
        self.assertEqual(set(imp.PROVINCES.values()), {r["name"] for r in registry["regions"]})

    def test_unreadable_values_are_rejected_without_echoing_the_position(self):
        for bad in ("sin dato", '32°53´24"N', '32°75´24"S'):
            with self.assertRaises(ValueError) as e:
                imp.convert_row(person(COL_LAT=bad))
            self.assertNotIn(bad, str(e.exception))
        with self.assertRaises(ValueError):
            imp.convert_row(source(COL_PROVINCE="Atlántida"))

    def test_longitude_fix_applies_only_to_the_wrong_degree(self):
        self.assertAlmostEqual(imp.dms_to_decimal('61°30´0"W', (61, 60)), -60.5)
        self.assertAlmostEqual(imp.dms_to_decimal('60°30´0"W', (61, 60)), -60.5)


class Import(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.csv = Path(tmp.name) / "stations.csv"
        self.csv.write_text(HEADER + "\n", encoding="utf-8", newline="")
        self.addCleanup(setattr, imp, "read_source", imp.read_source)

    def run_import(self, *rows: dict) -> tuple[list[dict], str]:
        imp.read_source = lambda _path: list(rows)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(imp.main([str(self.csv)], self.csv), 0)
        with open(self.csv, encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f)), out.getvalue()

    def signals(self, rows):
        return {r["rx"]: r["signal"] for r in rows}

    def test_suffixes_by_frequency_and_none_for_a_single_repeater(self):
        rows, _ = self.run_import(source(COL_RX=433.5), source(COL_RX=145.3), person(COL_RX=147))
        self.assertEqual(self.signals(rows), {"145.300": "LU0AAA RPT-A", "433.500": "LU0AAA RPT-B", "147.000": "LU0BBB"})

    def test_second_run_changes_nothing(self):
        data = (source(), source(COL_RX=433.5), person(COL_LOCALITY="Santa Fé", COL_PROVINCE="Santa Fé"))
        self.run_import(*data)
        before = self.csv.read_bytes()
        self.run_import(*data)
        self.assertEqual(self.csv.read_bytes(), before)

    def test_later_import_keeps_published_letters(self):
        self.run_import(source(COL_RX=146.7), source(COL_RX=433.5), person(COL_RX=147))
        rows, out = self.run_import(source(COL_RX=145.1), source(COL_RX=146.7), person(COL_RX=147), person(COL_RX=145.5))
        self.assertEqual(self.signals(rows), {
            "146.700": "LU0AAA RPT-A", "433.500": "LU0AAA RPT-B", "145.100": "LU0AAA RPT-C",
            "147.000": "LU0BBB", "145.500": "LU0BBB RPT-B",
        })
        self.assertIn("no están en el listado", out)
        self.assertIn("LU0AAA RPT-B 433.500", out)

    def test_output_never_shows_addresses(self):
        _, out = self.run_import(person(COL_TONE=74))
        self.assertIn("LU0BBB", out)
        for private in (STREET, "742", "68.84", "32.89", "68°", "32°"):
            self.assertNotIn(private.lower(), out.lower())


if __name__ == "__main__":
    unittest.main()
