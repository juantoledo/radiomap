#!/usr/bin/env python3
"""Páginas estáticas indexables de Chile, generadas en deploy desde data/data.js (no se versionan):

  /repetidoras/            portada con todas las regiones
  /repetidoras/{region}/   tabla de la región
  /estacion/{slug}/        ficha de cada señal
  /sitemap.xml             páginas fijas + las generadas

Cabecera, fuentes, CSP y menú salen de propagacion.html (plantilla única). Sólo Chile: muchas filas de Argentina
son de particulares. De los nodos Echolink no se publican coordenadas (suelen ser domicilios).
El slug es el mismo de `stationPageSlug` en scripts/station-detail-ui.js. Tests: scripts/ci/test_station_pages.py
Uso: python scripts/build-station-pages.py [--out DIR]
"""
from __future__ import annotations

import argparse
import csv
import importlib.util
import json
import math
import re
import shutil
import subprocess
import sys
import unicodedata
from collections import defaultdict
from datetime import date, datetime, timezone
from html import escape
from pathlib import Path
from urllib.parse import quote, urlencode

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "curated_stations.csv"
TEMPLATE = ROOT / "propagacion.html"
COUNTRY = "CL"
NEARBY_MAX_KM = 50  # igual que NEIGHBOR_MAX_KM en map.js
NEARBY_COUNT = 8
EMAIL = "cd3dxz@gmail.com"
CRLF = "\r\n"
JS_SAFE = "!'()*~"  # lo que encodeURIComponent no codifica

_spec = importlib.util.spec_from_file_location("freq_api", ROOT / "scripts" / "build-freq-api.py")
api = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(api)
SITE_URL = api.SITE_URL

# región del CSV → (slug, nombre), de norte a sur
REGIONS = {
    "REGIÓN DE ARICA Y PARINACOTA": ("arica-y-parinacota", "Región de Arica y Parinacota"),
    "REGIÓN DE TARAPACÁ": ("tarapaca", "Región de Tarapacá"),
    "REGIÓN DE ANTOFAGASTA": ("antofagasta", "Región de Antofagasta"),
    "REGIÓN DE ATACAMA": ("atacama", "Región de Atacama"),
    "REGIÓN DE COQUIMBO": ("coquimbo", "Región de Coquimbo"),
    "REGIÓN DE VALPARAÍSO": ("valparaiso", "Región de Valparaíso"),
    "REGIÓN METROPOLITANA DE SANTIAGO": ("metropolitana", "Región Metropolitana de Santiago"),
    "REGIÓN DEL LIBERTADOR GENERAL BERNARDO O'HIGGINS": ("ohiggins", "Región de O'Higgins"),
    "REGIÓN DEL MAULE": ("maule", "Región del Maule"),
    "REGIÓN DE NUBLE": ("nuble", "Región de Ñuble"),
    "REGIÓN DEL BIOBÍO": ("biobio", "Región del Biobío"),
    "REGIÓN DE LA ARAUCANÍA": ("araucania", "Región de La Araucanía"),
    "REGIÓN DE LOS RÍOS": ("los-rios", "Región de Los Ríos"),
    "REGIÓN DE LOS LAGOS": ("los-lagos", "Región de Los Lagos"),
    "REGIÓN DE AYSÉN DEL GENERAL CARLOS IBÁÑEZ DEL CAMPO": ("aysen", "Región de Aysén"),
    "REGIÓN DE MAGALLANES Y DE LA ANTÁRTICA CHILENA": ("magallanes", "Región de Magallanes"),
    "NACIONAL": ("redes-nacionales", "Redes nacionales"),
}
STATIC_PAGES = ("", "lista.html", "estadisticas.html", "propagacion.html")


# ── Datos ────────────────────────────────────────────────────────────────

def slugify(signal: str) -> str:
    ascii_ = "".join(c for c in unicodedata.normalize("NFD", signal) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", ascii_.lower()).strip("-")


def txt(node: dict, key: str) -> str:
    """Campo como texto; vacío con las mismas reglas de station-display.js."""
    v = node.get(key)
    s = "" if v is None else str(v).strip()
    return "" if s in ("—", "-", "–") else re.sub(r"[ \t]+", " ", s)


def is_published(node: dict) -> bool:
    return node.get("country") == COUNTRY and not txt(node, "serviceType")


def nice_case(s: str) -> str:
    """«SAN JOSÉ DE MAIPO» → «San José de Maipo». Lo que no está todo en mayúsculas queda igual."""
    if s != s.upper():
        return s
    small = {"de", "del", "la", "las", "los", "el", "y", "en"}
    words = s.lower().split()
    # Tras una abreviatura el artículo es parte del nombre: «Loc. El Volcán»
    return " ".join(w if i and w in small and not words[i - 1].endswith(".") else w[:1].upper() + w[1:]
                    for i, w in enumerate(words))


def number(s: str) -> float | None:
    try:
        return float(s.replace(",", "."))
    except ValueError:
        return None


def is_duplex(node: dict) -> bool:
    rx, tx = number(txt(node, "rx")), number(txt(node, "tx"))
    return rx is not None and tx is not None and rx != tx


def offset(node: dict) -> str:
    diff = round(number(txt(node, "tx")) - number(txt(node, "rx")), 5)
    return ("+" if diff > 0 else "−") + f"{abs(diff):g}"


def tone(node: dict) -> str:
    t = txt(node, "tono")
    return f"{t} Hz" if number(t) is not None else t


def band(node: dict) -> str:
    return txt(node, "banda").replace("/FM", "").replace("/DMR", "")


def kind(node: dict) -> str:
    if node.get("region") == "NACIONAL" and not node.get("isEcholink"):
        return "Red nacional"
    if node.get("isDMR"):
        return "Repetidora DMR" if is_duplex(node) else "Nodo DMR"
    if node.get("isEcholink"):
        return "Repetidora Echolink" if is_duplex(node) else "Nodo Echolink"
    return "Repetidora" if is_duplex(node) else "Estación símplex"


def coords(node: dict) -> tuple[float, float] | None:
    lat, lon = node.get("lat"), node.get("lon")
    return (lat, lon) if isinstance(lat, (int, float)) and isinstance(lon, (int, float)) else None


def distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def group_by_slug(nodes: list[dict]) -> dict[str, list[dict]]:
    """Una ficha por señal: las repetidas (o que sólo difieren en espacios) van juntas."""
    groups: dict[str, list[dict]] = defaultdict(list)
    for n in nodes:
        if is_published(n):
            if n["region"] not in REGIONS:
                raise SystemExit(f"Región sin página: {n['region']!r} ({n['signal']}). Agrégala a REGIONS.")
            groups[slugify(n["signal"])].append(n)
    return dict(groups)


def last_changes(csv_path: Path = CSV_PATH) -> dict[tuple, str]:
    """(señal, rx, tx) → fecha del último cambio de esa fila, según git. Vacío sin historial completo."""
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout
    try:
        if git("rev-parse", "--is-shallow-repository").strip() != "false":
            return {}
        blame = git("blame", "--line-porcelain", "--", str(csv_path))
    except (OSError, subprocess.CalledProcessError):
        return {}
    days = [datetime.fromtimestamp(int(t), timezone.utc).date().isoformat()
            for t in re.findall(r"^committer-time (\d+)$", blame, re.M)]
    out: dict[tuple, str] = {}
    with csv_path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        end = 1  # encabezado
        for row in reader:
            start, end = end + 1, reader.line_num  # una nota puede ocupar varias líneas
            if end <= len(days):
                out[(row["signal"].strip(), row["rx"].strip(), row["tx"].strip())] = max(days[start - 1:end])
    return out


# ── HTML ─────────────────────────────────────────────────────────────────

def replace_once(html: str, pattern: str, value: str) -> str:
    out, n = re.subn(pattern, lambda _: value, html, count=1, flags=re.S)
    if n != 1:
        raise SystemExit(f"{TEMPLATE.name} cambió: no se encontró {pattern}")
    return out


class Shell:
    """propagacion.html con rutas absolutas y otro contenido."""

    def __init__(self, template: str):
        t = template.replace("\r\n", "\n")
        t = re.sub(r'((?:href|src)=")(?![a-z]+:|/|#)', r"\1/", t)
        self.html = t.replace('href="/index.html"', 'href="/"')

    def page(self, path: str, title: str, description: str, body: str, crumbs: list[tuple[str, str]], page_class: str) -> str:
        url = SITE_URL + path
        t, d = escape(title), escape(description)
        h = self.html
        h = replace_once(h, r"<title>.*?</title>", f"<title>{t}</title>")
        h = replace_once(h, r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{d}">')
        h = replace_once(h, r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{url}">')
        for prop, value in (("og:title", t), ("og:description", d), ("og:url", url)):
            h = replace_once(h, rf'<meta property="{prop}" content="[^"]*">', f'<meta property="{prop}" content="{value}">')
        for name, value in (("twitter:title", t), ("twitter:description", d)):
            h = replace_once(h, rf'<meta name="{name}" content="[^"]*">', f'<meta name="{name}" content="{value}">')
        ld = {
            "@context": "https://schema.org", "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": i, "name": name, "item": SITE_URL + href}
                for i, (name, href) in enumerate(crumbs + [(title.split(" — ")[0], path)], 1)],
        }
        ld_json = json.dumps(ld, ensure_ascii=False).replace("<", "\\u003c")
        h = replace_once(h, r"</head>", f'<script type="application/ld+json">{ld_json}</script>\n</head>')
        h = replace_once(h, r'<body class="page-propagacion">', f'<body class="page-doc {page_class}">')
        trail = " › ".join(f'<a href="/{href}">{escape(name)}</a>' for name, href in crumbs)
        main = (f'<main class="doc-main doc-main--data" id="main-content">\n<nav class="doc-crumbs" aria-label="Ruta de navegación">{trail}</nav>\n'
                f'<article class="doc-article">\n{body}\n</article>\n</main>')
        return replace_once(h, r"<main .*?</main>", main)


def link_map(**params: str) -> str:
    return escape("/?" + urlencode({"country": COUNTRY, **params}))


def region_url(region: str) -> str:
    return f"repetidoras/{REGIONS[region][0]}/"


def station_url(slug: str) -> str:
    return f"estacion/{slug}/"


def table(rows: list[tuple[str, dict]]) -> str:
    def cell(label: str, value: str, cls: str = "") -> str:
        return f'<td data-label="{label}"{f" class={chr(34)}{cls}{chr(34)}" if cls else ""}>{escape(value)}</td>' if value else '<td class="cell-empty"></td>'
    out = ['<table class="doc-table"><thead><tr><th>Señal</th><th>RX (MHz)</th><th>TX (MHz)</th><th>Tono</th>'
           "<th>Lugar</th><th>Club o red</th></tr></thead><tbody>"]
    for slug, n in rows:
        out.append(
            f'<tr><td class="doc-table__signal"><a href="/{station_url(slug)}">{escape(txt(n, "signal"))}</a></td>'
            + cell("RX", txt(n, "rx"), "doc-table__freq") + cell("TX", txt(n, "tx"), "doc-table__freq") + cell("Tono", txt(n, "tono"))
            + cell("Lugar", nice_case(txt(n, "comuna")) or nice_case(txt(n, "ubicacion")))
            + cell("Club o red", nice_case(txt(n, "nombre"))) + "</tr>")
    return "".join(out) + "</tbody></table>"


def section(title: str, inner: str) -> str:
    return f'<section class="doc-section"><h2>{escape(title)}</h2>{inner}</section>'


def plural(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def main_freq(n: dict) -> str:
    """La frecuencia que se escucha."""
    return txt(n, "rx") or txt(n, "tx")


def freq_summary(n: dict) -> str:
    """«RX 146.970, TX 146.370 MHz, tono 82.5 Hz» / «146.550 MHz símplex» / «7.190 MHz» (HF)."""
    if is_duplex(n):
        s = f"RX {txt(n, 'rx')}, TX {txt(n, 'tx')} MHz"
    else:
        s = f"{main_freq(n)} MHz" + ("" if band(n) == "HF" else " símplex")
    return s + (f", tono {tone(n)}" if tone(n) else "")


def tiles(n: dict) -> str:
    """Mismas baldosas que buildStationRfHtml en station-detail-ui.js."""
    if is_duplex(n):
        items = [("rx", "RX", txt(n, "rx"), "MHz"), ("tx", "TX", txt(n, "tx"), f"MHz {offset(n)}")]
    else:
        items = [("freq", "Frecuencia" if band(n) == "HF" else "Símplex", main_freq(n), "MHz")]
    freqs = len(items)
    if txt(n, "tono"):
        items.append(("tone", "Tono", txt(n, "tono"), "Hz" if number(txt(n, "tono")) is not None else ""))
    cls = f"rf-tiles rf-tiles--freqs-{freqs}" + (" rf-tiles--tone" if len(items) > freqs else "")
    if any(len(v) > 7 for _, _, v, _ in items):
        cls += " rf-tiles--long"
    return f'<div class="rf-tiles-wrap"><div class="{cls}" role="group" aria-label="Frecuencias">' + "".join(
        f'<div class="rf-tile rf-tile--{k}"><span class="rf-tile__label">{label}</span><span class="rf-tile__value">{escape(v)}</span>'
        f'<span class="rf-tile__foot">{escape(foot)}</span></div>' for k, label, v, foot in items) + "</div></div>"


def conference_logo(group: list[dict], logos: dict) -> str:
    """Logo junto al título (como conferenceLogoHtml en station-detail-ui.js), si toda la ficha es de una conferencia."""
    names = {txt(n, "conference") for n in group}
    name = names.pop() if len(names) == 1 else ""
    if name not in logos:
        return ""
    logo = logos[name]
    return (f'<img class="conf-logo conf-logo--detail" src="/{escape(logo["src"])}" width="{logo["width"]}" height="{logo["height"]}" '
            f'alt="Logo de {escape(name)}" title="{escape(name)}" decoding="async">')


def how_to_tune(n: dict) -> str:
    t = tone(n)
    if band(n) == "HF":
        return ""
    if n.get("isDMR"):
        parts = [f"color code {txt(n, 'color')}" if txt(n, "color") else "", f"slot {txt(n, 'slot')}" if txt(n, "slot") else "",
                 f"TG {txt(n, 'tg')}" if txt(n, "tg") else ""]
        extra = ", ".join(p for p in parts if p)
        return f"<p>Es digital (DMR): necesitas un equipo DMR{escape(f' con {extra}' if extra else '')}.</p>"
    if is_duplex(n):
        s = (f"Programa tu equipo para recibir en <strong>{escape(txt(n, 'rx'))} MHz</strong> y transmitir en "
             f"<strong>{escape(txt(n, 'tx'))} MHz</strong> (desfase {offset(n)} MHz)")
    else:
        s = f"Usa <strong>{escape(main_freq(n))} MHz</strong> en símplex: la misma frecuencia para recibir y transmitir"
    s += f", con tono de <strong>{escape(t)}</strong> al transmitir." if t else ". No hay un tono registrado."
    return f"<p>{s}</p>"


def facts(n: dict) -> str:
    rows = [("Tipo", kind(n)), ("Banda", txt(n, "banda")), ("Club o red", nice_case(txt(n, "nombre"))),
            ("Conferencia", txt(n, "conference")), ("Comuna", nice_case(txt(n, "comuna"))),
            ("Ubicación", nice_case(txt(n, "ubicacion")))]
    where = coords(n)
    # Los nodos Echolink suelen estar en domicilios: el mapa ya muestra el sector.
    if where and not n.get("isEcholink") and n.get("region") != "NACIONAL":
        rows.append(("Coordenadas", f"{where[0]:.4f}, {where[1]:.4f}"))
    if txt(n, "potencia"):
        rows.append(("Potencia", f"{txt(n, 'potencia')} W"))
    if txt(n, "ganancia"):
        rows.append(("Ganancia", f"{txt(n, 'ganancia')} dBi"))
    if txt(n, "vence"):
        rows.append(("Permiso SUBTEL", f"{txt(n, 'otorga')} a {txt(n, 'vence')}" if txt(n, "otorga") else f"vence el {txt(n, 'vence')}"))
    if txt(n, "notes"):
        rows.append(("Notas", txt(n, "notes")))
    html = "".join(f'<div class="sd-item"><dt>{k}</dt><dd>{escape(v)}</dd></div>' for k, v in rows if v)
    site = txt(n, "website")
    if re.match(r"https?://", site, re.I):
        label = re.sub(r"^https?://(www\.)?", "", site).rstrip("/")
        html += f'<div class="sd-item"><dt>Sitio web</dt><dd><a href="{escape(site)}" rel="noopener">{escape(label)}</a></dd></div>'
    return f'<dl class="sd-list doc-facts">{html}</dl>'


def report_link(n: dict) -> str:
    """Mismo correo que scripts/station-report.js, para páginas sin JavaScript."""
    lines = ["Qué está mal y cuál es el dato correcto:", "", "", "Cómo lo sabes (club, SUBTEL, lo escuchaste):", "", "", "--- Datos publicados ---"]
    for label, key in (("Señal", "signal"), ("Club o red", "nombre"), ("Comuna", "comuna"), ("Ubicación", "ubicacion"), ("Región", "region"),
                       ("Banda", "banda"), ("RX", "rx"), ("TX", "tx"), ("Tono", "tono"), ("Conferencia", "conference"), ("Permiso vence", "vence")):
        if str(n.get(key) or "").strip():
            lines.append(f"{label}: {str(n[key]).strip()}")
    lines.append(f"{SITE_URL}?signal={quote(str(n['signal']), safe=JS_SAFE)}")
    query = f"subject={quote('Radiomap: corregir ' + str(n['signal']).strip(), safe=JS_SAFE)}&body={quote(CRLF.join(lines), safe=JS_SAFE)}"
    return f"mailto:{EMAIL}?{query}"


def nearby(slug: str, group: list[dict], groups: dict[str, list[dict]]) -> list[tuple[str, dict, int]]:
    here = coords(group[0])
    if not here or group[0]["region"] == "NACIONAL":
        return []
    found = []
    for other, nodes in groups.items():
        if other == slug:
            continue
        for n in nodes:
            if coords(n) and n["region"] != "NACIONAL":
                d = distance_km(here, coords(n))
                if d < NEARBY_MAX_KM:
                    found.append((d, other, n))
    found.sort(key=lambda x: (x[0], x[1]))
    return [(s, n, round(d)) for d, s, n in found[:NEARBY_COUNT]]


def station_page(shell: Shell, slug: str, group: list[dict], groups: dict[str, list[dict]], logos: dict) -> str:
    n = group[0]
    signal = txt(n, "signal")
    net = n["region"] == "NACIONAL"
    region_name = REGIONS[n["region"]][1]
    comuna = nice_case(txt(n, "comuna"))
    what = kind(n)[0].lower() + kind(n)[1:]
    where = f" en {comuna}" if comuna else ""
    heading = f"{signal}: {what}{where}"
    title = f"{signal}: {what} {main_freq(n)} MHz{where} — Radiomap"
    place = "de alcance nacional en Chile" if net else ", ".join(p for p in (comuna, region_name) if p)
    owner = nice_case(txt(n, "nombre"))
    description = f"{kind(n)} {band(n)} {signal}. {freq_summary(n)}. " + (f"{owner}. " if owner and owner != signal else "") + \
                  f"{place[0].upper() + place[1:]}. Mapa, datos y cómo programarla."

    logo = conference_logo(group, logos)
    h1 = f'<h1 class="doc-title">{escape(heading)}</h1>'
    out = [f'<div class="doc-head">{h1}{logo}</div>' if logo else h1]
    for i, e in enumerate(group):
        if len(group) > 1:
            label = ", ".join(p for p in (nice_case(txt(e, "comuna")), band(e), nice_case(txt(e, "nombre"))) if p)
            out.append(f'<h2 class="doc-entry">{escape(f"{i + 1}. {label}")}</h2>')
        out += [tiles(e), how_to_tune(e), facts(e)]
    links = [f'<a class="doc-btn doc-btn--primary" href="{link_map(signal=str(n["signal"]), sb="1")}">Ver en el mapa</a>']
    if n.get("hasPropagation"):
        links.append(f'<a class="doc-btn" href="{link_map(signal=str(n["signal"]), prop="1")}">Ver cobertura estimada</a>')
    links.append(f'<a class="doc-btn" href="/{region_url(n["region"])}">{"Todas las redes nacionales" if net else f"Más en la {escape(region_name)}"}</a>')
    out.append(f'<p class="doc-actions">{"".join(links)}</p>')
    near = nearby(slug, group, groups)
    if near:
        out.append(section("Estaciones cercanas", '<ul class="doc-near">' + "".join(
            f'<li><a href="/{station_url(s)}">{escape(txt(m, "signal"))}</a> <span>a {km} km · {escape(freq_summary(m))}</span></li>'
            for s, m, km in near) + "</ul>"))
    out.append(f'<p>¿Hay un dato malo? <a class="doc-report" href="{escape(report_link(n))}">Repórtalo por correo</a> a {EMAIL}.</p>')
    out.append('<p class="doc-citation">Datos de registros públicos de SUBTEL y de radio clubes. No reemplazan la autorización ni la ficha '
               'oficial del titular. Para transmitir necesitas licencia de radioaficionado.</p>')
    return shell.page(station_url(slug), title, description, "\n".join(out),
                      [("Repetidoras", "repetidoras/"), (region_name, region_url(n["region"]))], "page-station")


def region_page(shell: Shell, region: str, rows: list[tuple[str, dict]]) -> str:
    name = REGIONS[region][1]
    if region == "NACIONAL":
        title = "Redes nacionales de radioaficionados en Chile: frecuencias — Radiomap"
        heading = "Redes nacionales de radioaficionados en Chile"
        desc = "Frecuencias de las redes nacionales y de emergencia de radioaficionados en Chile, en HF y VHF: " + \
               ", ".join(txt(n, "signal") for _, n in rows[:4]) + " y más."
        lead = f"{plural(len(rows), 'red', 'redes')} de alcance nacional, incluidas las de emergencia. En HF se usan en todo el país, sin repetidora."
        parts = [table(rows)]
    else:
        short = name.replace("Región de ", "").replace("Región del ", "").replace("Región ", "")
        duplex = [r for r in rows if is_duplex(r[1])]
        simplex = [r for r in rows if not is_duplex(r[1])]
        title = f"Repetidoras de radioaficionados en la {name}: frecuencias y tonos — Radiomap"
        heading = f"Repetidoras de radioaficionados en la {name}"
        places = sorted({nice_case(txt(n, "comuna")) for _, n in rows if txt(n, "comuna")})
        desc = f"{plural(len(duplex), 'repetidora', 'repetidoras')} y {plural(len(simplex), 'nodo símplex', 'nodos símplex')} de radioaficionados en la {name}: " \
               f"frecuencias RX y TX, tonos y mapa. {', '.join(places[:5])}."
        lead = f"{plural(len(duplex), 'repetidora', 'repetidoras')} y {plural(len(simplex), 'nodo símplex', 'nodos símplex')} en {short}, " \
               "con frecuencias, tono y lugar. RX es la frecuencia que escuchas; TX, la que usas para transmitir."
        parts = []
        if duplex:
            parts.append(section("Repetidoras", table(duplex)))
        if simplex:
            parts.append(section("Nodos Echolink, DMR y símplex", table(simplex)))
    body = [f'<h1 class="doc-title">{escape(heading)}</h1>', f'<p class="doc-lead">{escape(lead)}</p>',
            f'<p class="doc-actions"><a class="doc-btn doc-btn--primary" href="{link_map(region=region)}">Ver en el mapa</a>'
            f'<a class="doc-btn" href="{escape("/lista.html?" + urlencode({"country": COUNTRY, "region": region}))}">Abrir en la lista y exportar a tu radio</a></p>',
            *parts]
    return shell.page(region_url(region), title, desc, "\n".join(body), [("Repetidoras", "repetidoras/")], "page-region")


def home_page(shell: Shell, by_region: dict[str, list[tuple[str, dict]]]) -> str:
    regions = [r for r in REGIONS if by_region.get(r)]
    total = sum(1 for r in regions for _, n in by_region[r] if is_duplex(n))
    items = "".join(
        f'<li><a href="/{region_url(r)}">{escape(REGIONS[r][1])}</a> <span>{plural(len(by_region[r]), "estación", "estaciones")}</span></li>'
        for r in regions)
    body = (f'<h1 class="doc-title">Repetidoras de radioaficionados en Chile</h1>'
            f'<p class="doc-lead">{total} repetidoras y los nodos Echolink y DMR del país, de norte a sur. Elige una región para ver frecuencias, tonos y lugares.</p>'
            f'<p class="doc-actions"><a class="doc-btn doc-btn--primary" href="{link_map()}">Abrir el mapa</a></p>'
            + section("Por región", f'<ul class="doc-regions">{items}</ul>')
            + section("Cómo usar una repetidora",
                      "<p>Una repetidora recibe tu señal en una frecuencia y la retransmite en otra desde un cerro, para que llegues más lejos. "
                      "En tu equipo configuras tres datos: la frecuencia que escuchas (RX), la que usas para transmitir (TX) y el tono (CTCSS). "
                      "Sin el tono correcto, la repetidora no te abre.</p>"
                      "<p>Escuchar es libre. Para transmitir necesitas licencia de radioaficionado de SUBTEL.</p>"))
    return shell.page("repetidoras/", "Repetidoras de radioaficionados en Chile por región — Radiomap",
                      f"{total} repetidoras VHF y UHF de radioaficionados en Chile, por región: frecuencias RX y TX, tonos, clubes y mapa. Incluye nodos Echolink y DMR.",
                      body, [("Mapa", "")], "page-region")


def sitemap(entries: list[tuple[str, str]]) -> str:
    urls = "".join(f"  <url><loc>{escape(SITE_URL + p)}</loc>{f'<lastmod>{d}</lastmod>' if d else ''}</url>\n" for p, d in entries)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{urls}</urlset>\n'


def build(nodes: list[dict], template: str, out: Path, changes: dict[tuple, str], logos: dict) -> dict[str, int]:
    shell = Shell(template)
    groups = group_by_slug(nodes)
    by_region: dict[str, list[tuple[str, dict]]] = defaultdict(list)
    for slug, group in groups.items():
        for n in group:
            by_region[n["region"]].append((slug, n))
    for rows in by_region.values():
        rows.sort(key=lambda r: (slugify(txt(r[1], "comuna")), r[0], txt(r[1], "rx")))

    for folder in ("repetidoras", "estacion"):
        if (out / folder).exists():
            shutil.rmtree(out / folder)

    def write(path: str, html: str) -> None:
        target = out / path / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(html, encoding="utf-8", newline="\n")

    def changed(rows: list[dict]) -> str:
        return max((changes.get((txt(n, "signal"), txt(n, "rx"), txt(n, "tx")), "") for n in rows), default="")

    entries = [(p, "") for p in STATIC_PAGES]
    write("repetidoras/", home_page(shell, by_region))
    entries.append(("repetidoras/", changed([n for g in groups.values() for n in g])))
    for region in REGIONS:
        if by_region.get(region):
            write(region_url(region), region_page(shell, region, by_region[region]))
            entries.append((region_url(region), changed([n for _, n in by_region[region]])))
    for slug, group in sorted(groups.items()):
        write(station_url(slug), station_page(shell, slug, group, groups, logos))
        entries.append((station_url(slug), changed(group)))
    (out / "sitemap.xml").write_text(sitemap(entries), encoding="utf-8", newline="\n")
    return {"regions": len(by_region), "stations": len(groups), "dated": sum(1 for _, d in entries if d)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=api.DATA_JS)
    ap.add_argument("--out", type=Path, default=ROOT)
    args = ap.parse_args()
    changes = last_changes()
    if not changes:
        print("Aviso: sin historial de git completo; sitemap sin lastmod", file=sys.stderr)
    c = build(api.load_js_json(args.data, "NODES"), TEMPLATE.read_text(encoding="utf-8"), args.out, changes,
              api.load_js_json(args.data, "CONFERENCE_LOGOS"))
    print(f"Páginas: {c['regions']} regiones, {c['stations']} estaciones, {c['dated']} con fecha en el sitemap")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    main()
