#!/usr/bin/env python3
"""Índice de cobertura por punto (`data/coverage/`) para «¿Qué llega aquí?» del mapa.

Sobre Santiago se superponen ~80 rasters de propagación (26 MB): el navegador no puede leerlos todos por un toque.
Aquí se remuestrean a celdas de ~500 m y se reparten en cuadros de 0,5°, así cada consulta baja un solo archivo.
Se genera en deploy y no se commitea. Uso: python scripts/build-coverage-tiles.py [--out data/coverage]

Salida:
- `index.json`: `cellDeg`, `tileDeg`, `levels` (umbrales dBm), `tiles` (cuadros existentes) y `skipped` (señales descartadas).
- `{fila}_{col}.json`: señal → 100 × 100 celdas de norte a sur y de oeste a este, comprimidas por repetición
  («A40B3» = 40 celdas «A» y 3 «B»). «A» = sin señal; «B», «C»… = `levels[0]`, `levels[1]`…
  Fila = floor(lat / 0,5) y col = floor(lon / 0,5) del borde sur-oeste.

El color de un píxel es el umbral **inferior** de su tramo (Signal-Server, `DoRxdPwr`: `dBm >= level`).
Lee el navegador: scripts/coverage-point.js. Tests: python scripts/ci/test_coverage_tiles.py
"""
from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import sys
from array import array
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PROPAGATION = ROOT / "data" / "propagation"
TILE_DEG = 0.5
CELLS = 100  # por lado del cuadro
CELL_DEG = TILE_DEG / CELLS
EMPTY = "A"
# Un raster centrado lejos de la estación se calculó con otra ubicación: informaría cobertura falsa.
MAX_OFFSET_KM = 3.0

DCF_LINE = re.compile(r"^\s*([+-]?\d+)\s*:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$", re.M)
RUN = re.compile(r"(.)\1*", re.S)


def load_nodes() -> list[dict]:
    text = (ROOT / "data" / "data.js").read_text(encoding="utf-8")
    start = text.index("[", text.index("const NODES"))
    return json.JSONDecoder().raw_decode(text, start)[0]


def read_palette(path: Path) -> dict[tuple[int, int, int], int]:
    """Color → dBm del .dcf."""
    return {(int(r), int(g), int(b)): int(dbm) for dbm, r, g, b in DCF_LINE.findall(path.read_text(encoding="utf-8"))}


def read_world_file(path: Path) -> tuple[float, float, float, float]:
    """(grados por píxel en x, en y (negativo), lon y lat del centro del primer píxel)."""
    a, _, _, d, e, f = (float(v) for v in path.read_text(encoding="utf-8").split()[:6])
    return a, d, e, f


def offset_km(world: tuple[float, float, float, float], size: tuple[int, int], lat: float, lon: float) -> float:
    """Distancia del centro del raster a la estación."""
    a, d, e, f = world
    dlat = f + d * (size[1] - 1) / 2 - lat
    dlon = (e + a * (size[0] - 1) / 2 - lon) * math.cos(math.radians(lat))
    return math.hypot(dlat, dlon) * 111.2


def compress(cells: str) -> str:
    return "".join(m[1] + (str(len(m[0])) if len(m[0]) > 1 else "") for m in RUN.finditer(cells))


def raster_tiles(png: Path, world: tuple[float, float, float, float], color_char: dict[tuple[int, int, int], str]):
    """Cede (fila, col, celdas sin comprimir) de cada cuadro con señal."""
    a, d, e, f = world
    with Image.open(png) as src:
        im = src.convert("RGBA")
    west, north = e - a / 2, f - d / 2
    row0, row1 = math.floor((north + d * im.height) / TILE_DEG), math.floor(north / TILE_DEG)
    col0, col1 = math.floor(west / TILE_DEG), math.floor((west + a * im.width) / TILE_DEG)
    width, height = (col1 - col0 + 1) * CELLS, (row1 - row0 + 1) * CELLS
    top, left = (row1 + 1) * TILE_DEG, col0 * TILE_DEG
    grid = im.transform(
        (width, height), Image.Transform.AFFINE,
        (CELL_DEG / a, 0, (left - west) / a, 0, -CELL_DEG / d, (top - north) / d),
        Image.Resampling.NEAREST, fillcolor=(0, 0, 0, 0),
    )
    chars: dict[int, str] = {}
    for _, (r, g, b, alpha) in grid.getcolors(width * height):
        key = array("I", bytes((r, g, b, alpha)))[0]
        if not alpha:
            chars[key] = EMPTY
        elif (r, g, b) in color_char:
            chars[key] = color_char[r, g, b]
        else:
            raise ValueError(f"{png.name}: el color {(r, g, b)} no está en su .dcf")
    cells = "".join(map(chars.__getitem__, array("I", grid.tobytes())))
    for i in range(row1 - row0 + 1):
        for j in range(col1 - col0 + 1):
            start = i * CELLS * width + j * CELLS
            tile = "".join(cells[start + y * width:start + y * width + CELLS] for y in range(CELLS))
            if tile.strip(EMPTY):
                yield row1 - i, col0 + j, tile


def build(nodes: list[dict], propagation: Path = PROPAGATION) -> tuple[dict, dict[str, dict[str, str]]]:
    """(index, cuadros). `nodes`: estaciones de data.js."""
    places: dict[str, list[tuple[float, float]]] = {}
    for n in nodes:
        if n.get("hasPropagation") and isinstance(n.get("lat"), (int, float)) and isinstance(n.get("lon"), (int, float)):
            places.setdefault(n["signal"], []).append((n["lat"], n["lon"]))

    usable, skipped = [], []
    for signal, coords in sorted(places.items()):
        base = propagation / signal / signal
        paths = [base.with_name(signal + ext) for ext in (".png", ".pgw", ".dcf")]
        if not all(p.is_file() for p in paths):
            skipped.append((signal, "sin .png, .pgw o .dcf"))
            continue
        world = read_world_file(paths[1])
        with Image.open(paths[0]) as im:
            km = min(offset_km(world, im.size, lat, lon) for lat, lon in coords)
        if km > MAX_OFFSET_KM:
            skipped.append((signal, f"raster centrado a {km:.0f} km de la estación"))
            continue
        usable.append((signal, paths[0], world, read_palette(paths[2])))

    levels = sorted({dbm for *_, palette in usable for dbm in palette.values()}, reverse=True)
    if len(levels) > 25:
        raise ValueError(f"{len(levels)} umbrales dBm distintos: no caben en B–Z")
    char = {dbm: chr(ord(EMPTY) + 1 + i) for i, dbm in enumerate(levels)}

    tiles: dict[str, dict[str, str]] = {}
    for signal, png, world, palette in usable:
        for row, col, cells in raster_tiles(png, world, {rgb: char[dbm] for rgb, dbm in palette.items()}):
            tiles.setdefault(f"{row}_{col}", {})[signal] = compress(cells)
    for signal, why in skipped:
        print(f"AVISO {signal}: {why}; no entra al índice de cobertura", file=sys.stderr)
    index = {"cellDeg": CELL_DEG, "tileDeg": TILE_DEG, "levels": levels, "tiles": sorted(tiles), "skipped": [s for s, _ in skipped]}
    return index, tiles


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "coverage")
    out = ap.parse_args().out
    index, tiles = build(load_nodes())
    if not tiles:
        raise SystemExit("Ningún raster utilizable")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    size = 0
    for name, data in [("index", index), *tiles.items()]:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        (out / f"{name}.json").write_text(text, encoding="utf-8")
        size += len(text.encode("utf-8"))
    stations = len({s for t in tiles.values() for s in t})
    print(f"{out.name}/: {len(tiles)} cuadros, {stations} estaciones, {size / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    raise SystemExit(main())
