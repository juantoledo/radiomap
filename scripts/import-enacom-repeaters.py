#!/usr/bin/env python3
"""
Importa el listado de repetidoras de Argentina (registro público de ENACOM, .xlsx)
y agrega las que falten a data/curated_stations.csv con country=AR.

Uso (requiere openpyxl, sólo en local):
    python scripts/import-enacom-repeaters.py <ruta-al-xlsx>

Privacidad: el listado trae el domicilio de titulares particulares. De ellos se
conservan indicativo, nombre, localidad y provincia; el domicilio se descarta
(salvo que sea un cerro, una ruta o un paraje, sin número) y las coordenadas se
redondean a 2 decimales (~1 km). Los radio clubes quedan completos. Quien no se
reconoce como institución se trata como particular. El script nunca imprime
domicilios ni coordenadas, y el .xlsx no se sube al repo (external_raw_sources/).

Reejecutable: una repetidora ya presente (mismo indicativo, rx, tx y localidad)
no se toca; las nuevas toman la siguiente letra libre (RPT-B, RPT-C…) y las que
ya no figuran en el listado sólo se informan.
"""
from __future__ import annotations

import csv
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

CURATED_PATH = Path(__file__).resolve().parent.parent / "data" / "curated_stations.csv"
COUNTRY = "AR"

COL_RX = "Frecuencia de Salida [MHz]"
COL_TX = "Frecuencia de Entrada [MHz]"
COL_TONE = "Subtono [Hz]"
COL_CALL = "Señal Distintiva"
COL_HOLDER = "Titular"
COL_STREET = "Domicilio"
COL_NUMBER = "Numero"
COL_FLOOR = "Piso"
COL_FLAT = "Dto."
COL_LOCALITY = "Localidad"
COL_PROVINCE = "Provincia"
COL_LON = "Longitud Oeste"
COL_LAT = "Latitud Sur"
SOURCE_COLUMNS = [
    COL_RX, COL_TX, COL_TONE, COL_CALL, COL_HOLDER, COL_STREET, COL_NUMBER,
    COL_FLOOR, COL_FLAT, COL_LOCALITY, COL_PROVINCE, COL_LON, COL_LAT,
]

# Provincia sin acentos y en mayúsculas -> región en data/countries.json.
PROVINCES = {
    "BUENOS AIRES": "BUENOS AIRES",
    "CABA": "CIUDAD AUTÓNOMA DE BUENOS AIRES",
    "CATAMARCA": "CATAMARCA",
    "CHACO": "CHACO",
    "CHUBUT": "CHUBUT",
    "CORDOBA": "CÓRDOBA",
    "CODOBA": "CÓRDOBA",  # errata del listado
    "CORRIENTES": "CORRIENTES",
    "ENTRE RIOS": "ENTRE RÍOS",
    "FORMOSA": "FORMOSA",
    "JUJUY": "JUJUY",
    "LA PAMPA": "LA PAMPA",
    "LA RIOJA": "LA RIOJA",
    "MENDOZA": "MENDOZA",
    "MISIONES": "MISIONES",
    "NEUQUEN": "NEUQUÉN",
    "RIO NEGRO": "RÍO NEGRO",
    "SALTA": "SALTA",
    "SAN JUAN": "SAN JUAN",
    "SAN LUIS": "SAN LUIS",
    "SANTA CRUZ": "SANTA CRUZ",
    "SANTA FE": "SANTA FE",
    "SANTIAGO DEL ESTERO": "SANTIAGO DEL ESTERO",
    "TIERRA DEL FUEGO": "TIERRA DEL FUEGO",
    "TUCUMAN": "TUCUMÁN",
}

# Erratas y variantes de localidad del listado (en mayúsculas).
LOCALITY_FIXES = {
    "BHAÍA BLANCA": "BAHÍA BLANCA",
    "BARILOCHE": "SAN CARLOS DE BARILOCHE",
    "CESEROS": "CASEROS",
    "CHASCOMÚN": "CHASCOMÚS",
    "CÍPOLLETTI": "CIPOLLETTI",
    "GRAL. ROCA": "GENERAL ROCA",
    "SAN NICOLÁS": "SAN NICOLÁS DE LOS ARROYOS",
    "SANTA FÉ": "SANTA FE",
}

# Indicativo -> grados de longitud errados en el listado y grados correctos.
# LU2JAL figura en Paraná, pero su longitud cae un grado al oeste, en Santa Fe.
LONGITUDE_DEGREE_FIXES = {"LU2JAL": (61, 60)}

ORGANISATION_RE = re.compile(
    r"\b(CLUB|ASOCIACION|AGRUPACION|CENTRO|CIRCULO|UNION|FEDERACION|LIGA|FUNDACION|"
    r"GRUPO|MUNICIPALIDAD|UNIVERSIDAD|INSTITUTO|BOMBEROS|RADIOAFICIONADOS)\b"
)
# Un particular sólo conserva la ubicación si es un sitio reconocible, no una calle.
SITE_RE = re.compile(
    r"^(RUTA|RN|RP)\b|\b(CERRO|SIERRAS?|PARAJE|PARADOR|VALLE|PREDIO|PARQUE)\b"
)
# Lo que delata una dirección aunque nombre un sitio: calles, esquinas, barrios.
STREET_RE = re.compile(r"\b(AVDA|AV|AVENIDA|CALLE|ESQUINA|BARRIO|MANZANA|LOTE|CASA)\b|\sY\s|B°")
DMS_RE = re.compile(r"^(\d+)\s*°\s*(\d+)\s*[´'’]\s*([\d.,]+)\s*(?:[\"”]|[´'’]{2})?\s*([NSEWO]?)$")
SUFFIX_RE = re.compile(r"^(\S+)(?: RPT-([A-Z]))?$")

CTCSS_HZ = {
    67.0, 69.3, 71.9, 74.4, 77.0, 79.7, 82.5, 85.4, 88.5, 91.5, 94.8, 97.4, 100.0,
    103.5, 107.2, 110.9, 114.8, 118.8, 123.0, 127.3, 131.8, 136.5, 141.3, 146.2,
    151.4, 156.7, 159.8, 162.2, 165.5, 167.9, 171.3, 173.8, 177.3, 179.9, 183.5,
    186.2, 189.9, 192.8, 196.6, 199.5, 203.5, 206.5, 210.7, 218.1, 225.7, 229.1,
    233.6, 241.8, 250.3, 254.1,
}


def clean(value) -> str:
    """Texto sin espacios sobrantes; los números enteros de Excel, sin '.0'."""
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return re.sub(r"\s+", " ", str(value)).strip()


def fold(text: str) -> str:
    """Mayúsculas y sin acentos, para comparar."""
    decomposed = unicodedata.normalize("NFD", text.upper())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def number(value) -> float:
    return round(float(clean(value).replace(",", ".")), 6)


def format_mhz(value) -> str:
    """Al menos 3 decimales, como el resto del CSV: 146.7 -> 146.700; 433.0125 igual."""
    whole, decimals = f"{number(value):.6f}".split(".")
    return f"{whole}.{decimals[:3]}{decimals[3:].rstrip('0')}"


def format_tone(value) -> str:
    """0 o vacío significa sin subtono."""
    hz = number(value) if clean(value) else 0
    return f"{hz:g}" if hz else ""


def band(rx: str) -> str:
    mhz = float(rx)
    return "HF" if mhz < 30 else "VHF/FM" if mhz < 300 else "UHF/FM"


def dms_to_decimal(dms: str, degree_fix: tuple[int, int] | None = None) -> float:
    """64°12´54"W -> -64.215. Argentina está siempre al sur y al oeste."""
    m = DMS_RE.match(clean(dms))
    if not m or m.group(4) in ("N", "E"):
        raise ValueError("coordenada no reconocida")
    degrees, minutes, seconds = int(m[1]), int(m[2]), float(m[3].replace(",", "."))
    if minutes > 60 or seconds > 60:
        raise ValueError("coordenada con minutos o segundos fuera de rango")
    if degree_fix and degrees == degree_fix[0]:
        degrees = degree_fix[1]
    return -(degrees + minutes / 60 + seconds / 3600)


def is_organisation(holder: str) -> bool:
    return bool(ORGANISATION_RE.search(fold(holder)))


def location(row: dict, organisation: bool) -> str:
    street, num = clean(row[COL_STREET]).upper(), clean(row[COL_NUMBER]).upper()
    if not organisation:
        if num and not num.startswith("KM"):
            return ""
        if STREET_RE.search(street) or not SITE_RE.search(fold(street)):
            return ""
        return f"{street} {num}".strip()
    floor, flat = clean(row[COL_FLOOR]).upper(), clean(row[COL_FLAT]).upper()
    parts = [f"{street} {num}".strip()]
    if floor:
        parts.append(f"PISO {floor}" if floor.isdigit() else floor)
    if flat:
        parts.append(f"DTO. {flat}")
    return ", ".join(p for p in parts if p)


def convert_row(row: dict) -> dict:
    """Fila del listado -> columnas del CSV curado, con el indicativo aún sin sufijo."""
    callsign = clean(row[COL_CALL]).upper()
    if not re.fullmatch(r"[A-Z0-9]+", callsign):
        raise ValueError("señal distintiva no reconocida")
    holder = clean(row[COL_HOLDER]).upper()
    organisation = is_organisation(holder)
    province = PROVINCES.get(fold(clean(row[COL_PROVINCE])))
    if not province:
        raise ValueError(f"provincia no reconocida: {clean(row[COL_PROVINCE])!r}")
    locality = clean(row[COL_LOCALITY]).upper()
    rx = format_mhz(row[COL_RX])
    lat = dms_to_decimal(row[COL_LAT])
    lon = dms_to_decimal(row[COL_LON], LONGITUDE_DEGREE_FIXES.get(callsign))
    decimals = 6 if organisation else 2
    return {
        "signal": callsign,
        "nombre": holder,
        "comuna": LOCALITY_FIXES.get(locality, locality),
        "ubicacion": location(row, organisation),
        "lat": f"{lat:.{decimals}f}",
        "lon": f"{lon:.{decimals}f}",
        "banda": band(rx),
        "rx": rx,
        "tx": format_mhz(row[COL_TX]),
        "tono": format_tone(row[COL_TONE]),
        "country": COUNTRY,
        "region": province,
        "notes": "" if organisation else "Ubicación aproximada.",
    }


def split_signal(signal: str) -> tuple[str, str]:
    """'LU4HH RPT-B' -> ('LU4HH', 'B'); 'LU1XX' -> ('LU1XX', '')."""
    m = SUFFIX_RE.match(signal)
    return (m[1], m[2] or "") if m else (signal, "")


def identity(row: dict) -> tuple:
    return (split_signal(row["signal"])[0], float(row["rx"]), float(row["tx"]), fold(row["comuna"]))


def is_imported(row: dict) -> bool:
    return row["country"] == COUNTRY and not row["serviceType"] and bool(row["rx"]) and bool(row["tx"])


def assign_signals(new: list[dict], existing: list[dict]) -> None:
    """Letras por frecuencia. Las ya publicadas no cambian; una sin sufijo ocupa la A."""
    used = defaultdict(set)
    for row in existing:
        callsign, letter = split_signal(row["signal"])
        used[callsign].add(letter or "A")
    groups = defaultdict(list)
    for row in new:
        groups[row["signal"]].append(row)
    for callsign, rows in groups.items():
        if len(rows) == 1 and callsign not in used:
            continue
        rows.sort(key=lambda r: (float(r["rx"]), float(r["tx"]), r["comuna"]))
        free = (c for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ" if c not in used[callsign])
        for row in rows:
            row["signal"] = f"{callsign} RPT-{next(free)}"


def merge(source: list[dict], existing: list[dict]) -> tuple[list[dict], list[dict]]:
    """(filas nuevas con su sufijo, filas ya publicadas que no están en el listado)."""
    published = [r for r in existing if is_imported(r)]
    pending = Counter(identity(r) for r in published)
    new = []
    for row in source:
        key = identity(row)
        if pending[key]:
            pending[key] -= 1
        else:
            new.append(row)
    missing = []
    for row in published:
        key = identity(row)
        if pending[key]:
            pending[key] -= 1
            missing.append(row)
    assign_signals(new, [r for r in existing if r["country"] == COUNTRY])
    new.sort(key=lambda r: r["signal"])
    return new, missing


def read_source(path: Path) -> list[dict]:
    import openpyxl  # sólo hace falta para leer el archivo real

    sheet = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    rows = sheet.iter_rows(values_only=True)
    header = [clean(c) for c in next(rows)]
    absent = [c for c in SOURCE_COLUMNS if c not in header]
    if absent:
        raise ValueError(f"faltan columnas en el listado: {', '.join(absent)}")
    return [dict(zip(header, r)) for r in rows if any(clean(c) for c in r)]


def report_corrections(source: list[dict]) -> None:
    fixes = Counter()
    for row in source:
        callsign = clean(row[COL_CALL]).upper()
        province = clean(row[COL_PROVINCE])
        region = PROVINCES[fold(province)]
        if province != "CABA" and province.upper() != region:
            fixes[f"provincia {province} -> {region}"] += 1
        locality = clean(row[COL_LOCALITY]).upper()
        if locality in LOCALITY_FIXES:
            fixes[f"localidad {locality} -> {LOCALITY_FIXES[locality]}"] += 1
        wrong = LONGITUDE_DEGREE_FIXES.get(callsign)
        if wrong and clean(row[COL_LON]).startswith(f"{wrong[0]}°"):
            fixes[f"{callsign}: longitud corregida en {abs(wrong[0] - wrong[1])}°"] += 1
    print("Correcciones al listado:")
    for text, count in sorted(fixes.items()):
        print(f"  - {text} ({count})")


def main(argv: list[str], curated_path: Path = CURATED_PATH) -> int:
    if len(argv) != 1:
        print("Uso: python scripts/import-enacom-repeaters.py <ruta-al-xlsx>")
        return 1
    path = Path(argv[0])
    if not path.exists():
        print(f"No encontrado: {path}")
        return 1
    try:
        source = read_source(path)
    except ValueError as e:
        print(e)
        return 1

    converted, errors = [], []
    for lineno, row in enumerate(source, start=2):
        try:
            converted.append(convert_row(row))
        except ValueError as e:
            errors.append(f"fila {lineno} ({clean(row[COL_CALL])}): {e}")
    if errors:
        print(f"{len(errors)} error(es) de conversión, abortando sin escribir:")
        for e in errors:
            print(f"  - {e}")
        return 1

    with open(curated_path, encoding="utf-8", newline="") as f:
        text = f.read()
    reader = csv.DictReader(text.splitlines())
    existing, header = list(reader), reader.fieldnames
    new, missing = merge(converted, existing)

    if new:
        eol = "\r\n" if "\r\n" in text else "\n"
        with open(curated_path, "a", encoding="utf-8", newline="") as f:
            if not text.endswith("\n"):
                f.write(eol)
            csv.DictWriter(f, header, restval="", lineterminator=eol).writerows(new)

    report_corrections(source)
    odd = [r for r in converted if r["tono"] and float(r["tono"]) not in CTCSS_HZ]
    if odd:
        print("Subtonos no estándar (se conservan):")
        for r in odd:
            print(f"  - {r['signal']} {r['rx']}: {r['tono']}")
    if missing:
        print("Publicadas que no están en el listado (no se borran):")
        for r in missing:
            print(f"  - {r['signal']} {r['rx']}")
    people = sum(1 for r in converted if not is_organisation(r["nombre"]))
    print(f"Listado: {len(converted)} repetidoras, {people} de particulares (sin domicilio, ubicación aproximada).")
    print(f"Agregadas: {len(new)}. Ya presentes: {len(converted) - len(new)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
