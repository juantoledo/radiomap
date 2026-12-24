#!/usr/bin/env python3
"""
Valida la estructura de data/curated_stations.csv (no la reescribe).
Falla (exit 1) ante filas con conteo de columnas incorrecto u otros errores
de esquema conocidos, para detectar el tipo de error de coma-de-menos que
csv-to-datajs.py absorbe en silencio como null/"".
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"
CSV_PATH = DATA_DIR / "curated_stations.csv"
COUNTRIES_PATH = DATA_DIR / "countries.json"

SERVICE_TYPE_ALLOWED = {"", "atc", "fire", "ambulance", "sea", "broadcast"}
BOOL_ALLOWED = {"", "1", "true", "yes"}


def country_errors(countries: dict, country: str, region: str, lat: str, lon: str) -> list[str]:
    """Reglas de país: código registrado, región propia del país y coordenadas dentro de sus límites."""
    if region == "GLOBAL":
        return [f"region=GLOBAL no lleva país (country={country!r})"] if country else []
    if not country:
        return ["country vacío (sólo se admite con region=GLOBAL)"]
    if country not in countries:
        return [f"country={country!r} no está en countries.json ({', '.join(sorted(countries))})"]
    cfg = countries[country]
    out = []
    if region not in {r["name"] for r in cfg["regions"]}:
        out.append(f"region={region!r} no pertenece a {country} (ver countries.json)")
    try:
        la, lo = float(lat), float(lon)
    except ValueError:
        return out  # vacías o no numéricas: lo segundo ya se informa aparte
    (south, west), (north, east) = cfg["bounds"]
    if not (south <= la <= north and west <= lo <= east):
        out.append(f"coordenadas {la}, {lo} fuera de los límites de {country}")
    return out


def main(csv_path: Path = CSV_PATH, countries_path: Path = COUNTRIES_PATH) -> int:
    if not csv_path.exists():
        print(f"CSV no encontrado: {csv_path}")
        return 1
    countries = json.loads(countries_path.read_text(encoding="utf-8"))
    signal_country: dict[str, str] = {}

    errors: list[str] = []

    with open(csv_path, encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        try:
            header = next(reader)
        except StopIteration:
            print("CSV vacío / sin cabecera")
            return 1

        ncols = len(header)
        col_index = {name: i for i, name in enumerate(header)}
        if "country" not in col_index:
            print("Falta la columna 'country' en la cabecera")
            return 1

        for lineno, row in enumerate(reader, start=2):
            if not row or (len(row) == 1 and row[0].strip() == ""):
                continue  # línea en blanco al final del archivo

            signal = row[col_index.get("signal", 0)] if row else ""

            if len(row) != ncols:
                errors.append(
                    f"línea {lineno} (signal={signal!r}): {len(row)} columnas, "
                    f"se esperaban {ncols} (revisar comas faltantes/sobrantes)"
                )
                continue

            def field(name: str) -> str:
                return row[col_index[name]].strip()

            lat, lon = field("lat"), field("lon")
            for name, v in (("lat", lat), ("lon", lon)):
                if v == "":
                    continue
                try:
                    float(v)
                except ValueError:
                    errors.append(f"línea {lineno} (signal={signal!r}): {name}={v!r} no es numérico")

            errors.extend(
                f"línea {lineno} (signal={signal!r}): {e}"
                for e in country_errors(countries, field("country"), field("region"), lat, lon)
            )
            seen = signal_country.setdefault(field("signal"), field("country"))
            if seen != field("country"):
                errors.append(
                    f"línea {lineno}: signal={signal!r} ya existe en otro país "
                    f"({seen or 'GLOBAL'}); debe ser única entre países"
                )

            service_type = field("serviceType").lower()
            if service_type not in SERVICE_TYPE_ALLOWED:
                errors.append(
                    f"línea {lineno} (signal={signal!r}): serviceType={service_type!r} "
                    f"no está en {sorted(SERVICE_TYPE_ALLOWED)}"
                )

            for name in ("isEcholink", "isDMR"):
                v = field(name).lower()
                if v not in BOOL_ALLOWED:
                    errors.append(
                        f"línea {lineno} (signal={signal!r}): {name}={v!r} "
                        f"no está en {sorted(BOOL_ALLOWED)}"
                    )

            if "/" in field("signal"):
                errors.append(f"línea {lineno}: signal={signal!r} contiene '/' (no permitido)")

    if errors:
        print(f"{len(errors)} error(es) de validación en {csv_path}:")
        for e in errors:
            print(f"  - {e}")
        return 1

    print(f"OK: {csv_path} válido ({ncols} columnas).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
