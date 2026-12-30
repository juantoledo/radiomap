#!/usr/bin/env python3
"""
Convierte data/curated_stations.csv a data/data.js (NODES, VERSION, COUNTRIES, CONFERENCE_LOGOS).
Se ejecuta en CI antes del deploy para generar data.js desde el CSV fuente.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path

CSV_PATH = Path(__file__).resolve().parent.parent / "data" / "curated_stations.csv"
COUNTRIES_PATH = Path(__file__).resolve().parent.parent / "data" / "countries.json"
CONFERENCES_PATH = Path(__file__).resolve().parent.parent / "data" / "conferences.json"
OUT_PATH = Path(__file__).resolve().parent.parent / "data" / "data.js"
PROPAGATION_ROOT = Path(__file__).resolve().parent.parent / "data" / "propagation"

NUMERIC_KEYS = ("lat", "lon")

# Servicios / iconos especiales (CSV `serviceType`); vacío = repetidor genérico
SERVICE_TYPE_ALLOWED = frozenset({"atc", "fire", "ambulance", "sea", "broadcast"})


def normalize_signal_field(d: dict) -> None:
    """Cada «/» en la señal → un espacio (las barras rompen rutas URL/carpetas p. ej. propagación)."""
    v = d.get("signal")
    if v is None or not isinstance(v, str):
        return
    d["signal"] = v.strip().replace("/", " ")


def normalize_rx_tx_mhz_fields(d: dict) -> None:
    """Format rx/tx to at least three decimal places for VHF/UHF bands (MHz).
    Most Chilean repeaters use 12.5/25 kHz channel steps (3 decimals is exact), but some
    GLOBAL channel plans (e.g. PMR446 sub-channels) use 6.25 kHz steps that need 5 decimals —
    never round away precision actually present in the source CSV value."""
    banda = str(d.get("banda", ""))
    u = banda.upper()
    if "VHF" not in u and "UHF" not in u:
        return
    for key in ("rx", "tx"):
        v = d.get(key, "")
        if v == "" or v is None:
            continue
        if not isinstance(v, str):
            v = str(v)
        v = v.strip()
        if not v:
            continue
        try:
            normalized = v.replace(",", ".")
            mhz = float(normalized)
            decimals_in_source = len(normalized.split(".")[1]) if "." in normalized else 0
            precision = max(3, decimals_in_source)
            d[key] = f"{mhz:.{precision}f}"
        except ValueError:
            pass


def parse_row(row: dict) -> dict:
    """Convierte fila CSV a objeto NODE."""
    row = {k: v for k, v in row.items()}
    normalize_signal_field(row)
    normalize_rx_tx_mhz_fields(row)
    node = {}
    for k, v in row.items():
        if k is None:
            continue
        if not isinstance(v, str):
            v = ""
        else:
            v = v.strip()
        if k in NUMERIC_KEYS:
            if v:
                try:
                    node[k] = float(v)
                except ValueError:
                    node[k] = None
            else:
                node[k] = None
        elif k in ("isEcholink", "isDMR"):
            node[k] = v.lower() in ("1", "true", "yes")
        elif k == "country":
            node[k] = v.upper()
        elif k == "serviceType":
            st = v.lower() if v else ""
            node[k] = st if st in SERVICE_TYPE_ALLOWED else ""
        else:
            node[k] = v
    # Compat: propagación y lógica JS que aún usa `isAir` para ATC
    node["isAir"] = node.get("serviceType") == "atc"
    return node


def rewrite_csv_signal_slashes() -> None:
    """Reescribe curated_stations.csv reemplazando «/» por espacio en la columna signal."""
    if not CSV_PATH.exists():
        raise SystemExit(f"CSV no encontrado: {CSV_PATH}")
    with open(CSV_PATH, encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames
        if not fieldnames:
            raise SystemExit("CSV sin cabecera")
        rows = []
        for row in reader:
            normalize_signal_field(row)
            rows.append(row)
    with open(CSV_PATH, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Actualizado {CSV_PATH} (signal: / → espacio)")


def rewrite_csv_rx_tx_normalized() -> None:
    """Reescribe curated_stations.csv con rx/tx normalizados (3 decimales VHF/UHF)."""
    if not CSV_PATH.exists():
        raise SystemExit(f"CSV no encontrado: {CSV_PATH}")
    with open(CSV_PATH, encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames
        if not fieldnames:
            raise SystemExit("CSV sin cabecera")
        rows = []
        for row in reader:
            normalize_rx_tx_mhz_fields(row)
            rows.append(row)
    with open(CSV_PATH, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Actualizado {CSV_PATH} (rx/tx MHz con 3 decimales donde aplica)")


def propagation_signals_with_overlay() -> set[str]:
    """Señales con PNG + .pgw (world file); sin PGW el overlay no puede georreferenciarse."""
    out: set[str] = set()
    if not PROPAGATION_ROOT.is_dir():
        return out
    for d in PROPAGATION_ROOT.iterdir():
        if not d.is_dir():
            continue
        name = d.name
        if (d / f"{name}.png").is_file() and (d / f"{name}.pgw").is_file():
            out.add(name)
    return out


def read_version(path: Path) -> str:
    """VERSION del data.js existente (la incrementa CI, no este script)."""
    if path.exists():
        m = re.search(r"const VERSION = '([^']+)'", path.read_text(encoding="utf-8"))
        if m:
            return m.group(1)
    return "1.0.0"


def load_countries(path: Path) -> dict:
    """Registro de países (nombre, regiones con color, límites, zona horaria…); ver data/README.md."""
    return json.loads(path.read_text(encoding="utf-8"))


def load_conference_logos(path: Path = CONFERENCES_PATH) -> dict:
    """Conferencia → logo (ruta desde la raíz del sitio y tamaño real); ver scripts/fetch-conference-logos.py."""
    return {name: {"src": f"images/conferences/{c['logo']}", "width": c["width"], "height": c["height"]}
            for name, c in json.loads(path.read_text(encoding="utf-8")).items()}


def main(csv_path: Path = CSV_PATH, countries_path: Path = COUNTRIES_PATH, out_path: Path = OUT_PATH) -> None:
    if not csv_path.exists():
        raise SystemExit(f"CSV no encontrado: {csv_path}")

    with open(csv_path, encoding="utf-8", newline="") as f:
        nodes = [parse_row(row) for row in csv.DictReader(f)]

    prop_signals = propagation_signals_with_overlay()
    for node in nodes:
        sig = str(node.get("signal", "")).strip()
        node["hasPropagation"] = sig in prop_signals
        if sig in prop_signals:
            pgw_path = PROPAGATION_ROOT / sig / f"{sig}.pgw"
            if pgw_path.is_file():
                # Inline world file so the map need not fetch() .pgw (avoids CORS/file:// issues).
                node["propagationPgw"] = pgw_path.read_text(encoding="utf-8")
            dcf_path = PROPAGATION_ROOT / sig / f"{sig}.dcf"
            if dcf_path.is_file():
                node["propagationDcf"] = dcf_path.read_text(encoding="utf-8")

    out = f"""// Radiomap — datos centralizados (generado desde curated_stations.csv, countries.json y conferences.json)
const VERSION = '{read_version(out_path)}';

const NODES = {json.dumps(nodes, ensure_ascii=False)};

const COUNTRIES = {json.dumps(load_countries(countries_path), ensure_ascii=False)};

const CONFERENCE_LOGOS = {json.dumps(load_conference_logos(), ensure_ascii=False)};
"""

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(out, encoding="utf-8")
    print(f"Generado {out_path} ({len(nodes)} nodos)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Genera data/data.js desde el CSV curado.")
    parser.add_argument("--normalize-csv-freqs", action="store_true", help="reescribe rx/tx del CSV con 3 decimales")
    parser.add_argument("--normalize-signal-slashes", action="store_true", help="reescribe signal del CSV sin «/»")
    parser.add_argument("--csv", type=Path, default=CSV_PATH)
    parser.add_argument("--countries", type=Path, default=COUNTRIES_PATH)
    parser.add_argument("--out", type=Path, default=OUT_PATH)
    args = parser.parse_args()
    if args.normalize_csv_freqs:
        rewrite_csv_rx_tx_normalized()
    elif args.normalize_signal_slashes:
        rewrite_csv_signal_slashes()
    else:
        main(args.csv, args.countries, args.out)
