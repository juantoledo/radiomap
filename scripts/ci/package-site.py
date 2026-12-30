#!/usr/bin/env python3
"""Arma `_site/` con lo único que se publica en GitHub Pages (lista de permitidos, no de excluidos).

El repo tiene ~4,3 GB de rasters .ppm de Signal-Server que el sitio no usa, y Pages admite hasta 1 GB. Además,
un archivo que entre al repo por error no se publica si no está en `ALLOWED`.
Correr después de generar los datos, la API y de reemplazar __VERSION__. Falla si falta un archivo enlazado
o si el resultado pasa de MAX_MB. Uso: python scripts/ci/package-site.py [--out _site]
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent.parent
MAX_MB = 900

ALLOWED = (
    "*.html", "manifest.json", "robots.txt", "sitemap.xml", "CNAME", "LICENSE",
    "css/**/*.css", "images/**/*", "scripts/*.js", "scripts/exporter/**/*.js",
    "data/data.js", "data/comunas.js", "data/shortwave.js",
    "data/coverage/*.json",
    "data/propagation/*/*.png", "data/propagation/*/*.pgw", "data/propagation/*/*.dcf",
    "api/v1/**/*.json", "repetidoras/**/*.html", "estacion/**/*.html",
)
# Archivos que pide el JavaScript (el control de enlaces sólo lee HTML y CSS)
REQUIRED = ("data/shortwave.js", "api/v1/index.json", "data/coverage/index.json", "robots.txt", "sitemap.xml", "CNAME")

HTML_REF = re.compile(r"""\s(?:href|src)=["']([^"']+)["']""")
CSS_REF = re.compile(r"""url\(\s*["']?([^"')]+)["']?\s*\)""")


def collect(root: Path) -> list[Path]:
    files = {p for pattern in ALLOWED for p in root.glob(pattern) if p.is_file()}
    return sorted(files)


def missing_refs(site: Path) -> list[str]:
    """Referencias locales de los HTML y CSS publicados que no existen en `site`."""
    errors = []
    for page in sorted([*site.rglob("*.html"), *site.rglob("*.css")]):
        text = page.read_text(encoding="utf-8")
        for ref in (HTML_REF if page.suffix == ".html" else CSS_REF).findall(text):
            url = urlsplit(ref.replace("&amp;", "&"))
            if url.scheme or url.netloc or not url.path:
                continue
            path = unquote(url.path)
            target = site / path.lstrip("/") if path.startswith("/") else page.parent / path
            if target.is_dir():
                target = target / "index.html"
            if not target.is_file():
                errors.append(f"{page.relative_to(site).as_posix()}: no existe {ref}")
    return errors


def package(root: Path, out: Path) -> tuple[int, int]:
    """Copia los archivos permitidos; devuelve (cantidad, bytes)."""
    if out.exists():
        shutil.rmtree(out)
    files = collect(root)
    size = 0
    for src in files:
        dst = out / src.relative_to(root)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        size += src.stat().st_size
    return len(files), size


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=ROOT / "_site")
    out = ap.parse_args().out.resolve()
    if out == ROOT or out in ROOT.parents:
        raise SystemExit(f"--out no puede ser {out}: se borra antes de copiar")

    count, size = package(ROOT, out)
    mb = size / 1e6
    errors = [f"falta {name}" for name in REQUIRED if not (out / name).is_file()] + missing_refs(out)
    if mb > MAX_MB:
        errors.append(f"{mb:.0f} MB, el máximo es {MAX_MB} MB")
    for e in errors:
        print("FAIL", e, file=sys.stderr)
    print(f"{out.name}/: {count} archivos, {mb:.0f} MB")
    return 1 if errors else 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    raise SystemExit(main())
