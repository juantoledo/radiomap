#!/usr/bin/env python3
"""Descarga el logo de cada conferencia desde su sitio y lo deja optimizado en images/conferences/.

Se corre a mano (nunca en deploy: depende de sitios ajenos) y hay que mirar el resultado antes de commitear.
Lee data/conferences.json, donde la clave es el valor exacto de `conference` en el CSV:
  page  página de la que se extrae
  pick  «og:image» o un fragmento del `src` del <img>
  logo  archivo en images/conferences/ (.webp)
y escribe ahí `width` y `height`. Después: python scripts/csv-to-datajs.py
Si un sitio falla se conserva su logo actual y el código de salida es 1.
Requiere Pillow. Uso: python scripts/fetch-conference-logos.py [--only NOMBRE] [--dry-run]
"""
from __future__ import annotations

import argparse
import io
import json
import sys
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parent.parent
REGISTRY = ROOT / "data" / "conferences.json"
LOGO_DIR = ROOT / "images" / "conferences"

# Tres veces los 56 px a los que se ve en el detalle
MAX_WIDTH, MAX_HEIGHT = 480, 168
MAX_BYTES = 8_000_000
TRIM_TOLERANCE = 16
USER_AGENT = "Mozilla/5.0 (compatible; logo-fetcher)"


class ImageFinder(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.og = ""
        self.images: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k: v or "" for k, v in attrs}
        if tag == "meta" and a.get("property") == "og:image" and not self.og:
            self.og = a.get("content", "")
        elif tag == "img" and a.get("src"):
            self.images.append(a["src"])


def find_image(html: str, page: str, pick: str) -> str:
    """URL absoluta de la imagen elegida; ValueError si la página ya no la tiene."""
    finder = ImageFinder()
    finder.feed(html)
    found = finder.og if pick == "og:image" else next((s for s in finder.images if pick in s), "")
    if not found:
        raise ValueError(f"{page} no tiene {pick!r}")
    url = quote(urljoin(page, found.strip()), safe=":/?&=%#,;+@!$'()*~")
    if urlsplit(url).scheme not in ("http", "https"):
        raise ValueError(f"dirección no admitida: {url[:80]}")
    return url


def download(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError(f"más de {MAX_BYTES // 1_000_000} MB: {url[:80]}")
    return data


def optimize(data: bytes) -> tuple[bytes, int, int]:
    """Recorta el margen vacío, reduce y convierte a WebP; devuelve (bytes, ancho, alto)."""
    from PIL import Image, ImageChops

    image = Image.open(io.BytesIO(data), formats=("PNG", "JPEG", "WEBP", "GIF")).convert("RGBA")
    if image.getchannel("A").getextrema()[0] < 255:
        box = image.getchannel("A").point(lambda v: 255 if v > TRIM_TOLERANCE else 0).getbbox()
    else:
        rgb = image.convert("RGB")
        margin = Image.new("RGB", rgb.size, rgb.getpixel((0, 0)))
        box = ImageChops.difference(rgb, margin).convert("L").point(lambda v: 255 if v > TRIM_TOLERANCE else 0).getbbox()
    if not box:
        raise ValueError("la imagen está vacía")
    image = image.crop(box)
    image.thumbnail((MAX_WIDTH, MAX_HEIGHT), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, "WEBP", quality=85, method=6)
    return out.getvalue(), image.width, image.height


def write_registry(registry: dict) -> None:
    """Una conferencia por línea, para que los cambios se lean bien en el diff."""
    lines = [f"  {json.dumps(name, ensure_ascii=False)}: {json.dumps(cfg, ensure_ascii=False)}" for name, cfg in sorted(registry.items())]
    REGISTRY.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", metavar="NOMBRE", help="sólo esta conferencia")
    ap.add_argument("--dry-run", action="store_true", help="descarga y procesa sin escribir")
    args = ap.parse_args()

    registry = json.loads(REGISTRY.read_text(encoding="utf-8"))
    if args.only and args.only not in registry:
        ap.error(f"{args.only!r} no está en {REGISTRY.name}")
    failed = 0
    for name in [args.only] if args.only else list(registry):
        cfg = registry[name]
        try:
            html = download(cfg["page"]).decode("utf-8", "replace")
            data, width, height = optimize(download(find_image(html, cfg["page"], cfg["pick"])))
        except (OSError, ValueError) as e:  # URLError y UnidentifiedImageError son OSError
            print(f"FAIL {name}: {e}", file=sys.stderr)
            failed += 1
            continue
        print(f"ok   {name}: {width}×{height}, {len(data) / 1000:.1f} KB")
        if not args.dry_run:
            LOGO_DIR.mkdir(parents=True, exist_ok=True)
            (LOGO_DIR / cfg["logo"]).write_bytes(data)
            cfg["width"], cfg["height"] = width, height
    if not args.dry_run:
        write_registry(registry)
    return 1 if failed else 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    raise SystemExit(main())
