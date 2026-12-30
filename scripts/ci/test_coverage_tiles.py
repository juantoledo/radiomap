#!/usr/bin/env python3
"""Pruebas del índice de cobertura (scripts/build-coverage-tiles.py). Requiere Pillow: python scripts/ci/test_coverage_tiles.py"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import math
import random
import re
import unittest

from pathlib import Path

from PIL import Image

_PATH = Path(__file__).resolve().parent.parent / "build-coverage-tiles.py"
_spec = importlib.util.spec_from_file_location("coverage_tiles", _PATH)
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)

SAMPLE = 3  # estaciones reales a comparar


def expand(runs: str) -> str:
    return "".join(c * int(n or 1) for c, n in re.findall(r"([A-Z])(\d*)", runs))


def quiet_build(nodes):
    with contextlib.redirect_stderr(io.StringIO()):
        return m.build(nodes)


class TestCoverageTiles(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        nodes = [n for n in m.load_nodes() if n.get("hasPropagation") and n.get("lat") is not None]
        cls.rng = random.Random(7)
        cls.nodes = cls.rng.sample(sorted(nodes, key=lambda n: n["signal"]), 12)
        cls.index, cls.tiles = quiet_build(cls.nodes)

    def test_compress(self):
        self.assertEqual(m.compress("AAABCCA"), "A3BC2A")
        self.assertEqual(expand(m.compress("AAABCCA")), "AAABCCA")

    def test_tiles_are_complete(self):
        for name, tile in self.tiles.items():
            for signal, runs in tile.items():
                self.assertEqual(len(expand(runs)), m.CELLS ** 2, f"{name} {signal}")

    def test_values_match_the_source_raster(self):
        """Lee el .png directamente en puntos al azar y compara con el cuadro."""
        signals = sorted({s for t in self.tiles.values() for s in t})[:SAMPLE]
        self.assertEqual(len(signals), SAMPLE)
        with_signal = 0
        for signal in signals:
            base = m.PROPAGATION / signal
            a, d, e, f = m.read_world_file(base / f"{signal}.pgw")
            palette = m.read_palette(base / f"{signal}.dcf")
            im = Image.open(base / f"{signal}.png").convert("RGBA")
            for _ in range(4000):
                # Centro de una celda al azar dentro del raster
                lat = (math.floor((f + d * self.rng.random() * (im.height - 1)) / m.CELL_DEG) + 0.5) * m.CELL_DEG
                lon = (math.floor((e + a * self.rng.random() * (im.width - 1)) / m.CELL_DEG) + 0.5) * m.CELL_DEG
                px, py = (lon - e) / a, (lat - f) / d
                if abs(px % 1 - 0.5) < 0.02 or abs(py % 1 - 0.5) < 0.02:
                    continue  # justo entre dos píxeles: el redondeo puede elegir cualquiera
                x, y = round(px), round(py)
                if not (0 <= x < im.width and 0 <= y < im.height):
                    continue
                r, g, b, alpha = im.getpixel((x, y))
                want = palette[r, g, b] if alpha else None
                row, col = math.floor(lat / m.TILE_DEG), math.floor(lon / m.TILE_DEG)
                cell = int(((row + 1) * m.TILE_DEG - lat) / m.CELL_DEG) * m.CELLS + int((lon - col * m.TILE_DEG) / m.CELL_DEG)
                runs = self.tiles.get(f"{row}_{col}", {}).get(signal)
                char = expand(runs)[cell] if runs else m.EMPTY
                got = None if char == m.EMPTY else self.index["levels"][ord(char) - ord("B")]
                self.assertEqual(got, want, f"{signal} {lat:.4f},{lon:.4f}")
                with_signal += want is not None
        self.assertGreater(with_signal, 100)

    def test_off_centre_raster_is_skipped(self):
        node = dict(self.nodes[0], lat=self.nodes[0]["lat"] + 0.5)
        index, tiles = quiet_build([node])
        self.assertEqual(index["skipped"], [node["signal"]])
        self.assertEqual(tiles, {})


if __name__ == "__main__":
    unittest.main()
