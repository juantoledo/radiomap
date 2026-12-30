#!/usr/bin/env python3
"""Pruebas de las páginas estáticas (scripts/build-station-pages.py). Requiere node (compara el slug con el del
navegador) y data/data.js ya generado. Uso: python scripts/ci/test_station_pages.py"""
from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
_spec = importlib.util.spec_from_file_location("pages", ROOT / "scripts" / "build-station-pages.py")
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)

TEMPLATE = m.TEMPLATE.read_text(encoding="utf-8")
LOGOS = {"RCDR": {"src": "images/conferences/rcdr.webp", "width": 168, "height": 168}}
NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


def node(**kw):
    base = {"signal": "CE3TST RPT-A", "nombre": "RADIO CLUB DE PRUEBA", "comuna": "SAN JOSÉ DE MAIPO", "ubicacion": "",
            "lat": -33.5, "lon": -70.5, "banda": "VHF/FM", "rx": "146.970", "tx": "146.370", "tono": "82.5",
            "country": "CL", "region": "REGIÓN METROPOLITANA DE SANTIAGO", "serviceType": "", "isEcholink": False,
            "isDMR": False, "website": "", "notes": ""}
    base.update(kw)
    return base


class Built(unittest.TestCase):
    """Construye en una carpeta temporal y lee el resultado."""

    def build(self, nodes, changes=None):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        out = Path(tmp.name)
        m.build(nodes, TEMPLATE, out, changes or {}, LOGOS)
        return out

    def read(self, out, path):
        return (out / path / "index.html").read_text(encoding="utf-8")


class SmallCases(Built):
    def test_station_page(self):
        html = self.read(self.build([node()]), "estacion/ce3tst-rpt-a")
        self.assertIn("<title>CE3TST RPT-A: repetidora 146.970 MHz en San José de Maipo — Radiomap</title>", html)
        self.assertIn('<link rel="canonical" href="https://www.radiomap.cl/estacion/ce3tst-rpt-a/">', html)
        self.assertIn("recibir en <strong>146.970 MHz</strong> y transmitir en <strong>146.370 MHz</strong> (desfase −0.6 MHz)", html)
        self.assertNotIn("propagacion.html</", html)
        self.assertEqual(html.count("<h1"), 1)

    def test_only_chilean_amateur_stations(self):
        out = self.build([
            node(), node(signal="LU1AAA", country="AR", region="MENDOZA", nombre="PERSONA PARTICULAR"),
            node(signal="OA4O R1", country="PE", region="LIMA"), node(signal="CB 9", country="", region="GLOBAL"),
            node(signal="XQA-1", serviceType="broadcast"), node(signal="SCEL", serviceType="atc")])
        self.assertEqual([p.name for p in (out / "estacion").iterdir()], ["ce3tst-rpt-a"])
        self.assertFalse([p for p in out.rglob("*.html") if "PARTICULAR" in p.read_text(encoding="utf-8").upper()])

    def test_same_signal_shares_a_page(self):
        out = self.build([node(signal="CE4CVC RPT-A", rx="146.730"), node(signal="CE4CVC   RPT-A", rx="433.475", tx="438.475")])
        html = self.read(out, "estacion/ce4cvc-rpt-a")
        self.assertIn("146.730", html)
        self.assertIn("433.475", html)

    def test_escaping(self):
        evil = '</script><img src=x onerror=alert(1)>"\''
        out = self.build([node(signal="CE1 " + evil, nombre=evil, comuna=evil, ubicacion=evil, notes=evil, tono=evil,
                               website='https://x.cl/"><script>alert(1)</script>'),
                          node(signal="CE2", website="javascript:alert(1)")])
        for page in out.rglob("*.html"):
            html = page.read_text(encoding="utf-8")
            self.assertNotIn("<img src=x", html)
            self.assertNotIn("<script>alert", html)
            self.assertNotIn("javascript:", html)
            for ld in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S):
                json.loads(ld)

    def test_conference_logo(self):
        out = self.build([
            node(signal="CE1AAA", conference="RCDR"), node(signal="CE2AAA", conference="Sin logo"), node(signal="CE3AAA"),
            node(signal="CE4AAA", conference="RCDR"), node(signal="CE4AAA", conference="Otra")])
        page = self.read(out, "estacion/ce1aaa")
        self.assertIn('src="/images/conferences/rcdr.webp" width="168" height="168" alt="Logo de RCDR"', page)
        self.assertEqual(page.count("<h1"), 1)
        for slug in ("ce2aaa", "ce3aaa", "ce4aaa"):
            self.assertNotIn("conf-logo", self.read(out, f"estacion/{slug}"), slug)

    def test_echolink_nodes_hide_coordinates(self):
        out = self.build([node(), node(signal="CE3XYZ-L", isEcholink=True, tx="146.970")])
        self.assertIn("-33.5000, -70.5000", self.read(out, "estacion/ce3tst-rpt-a"))
        self.assertNotIn("-33.5", self.read(out, "estacion/ce3xyz-l"))

    def test_unknown_region_stops_the_build(self):
        with self.assertRaises(SystemExit):
            self.build([node(region="REGIÓN NUEVA")])

    def test_sitemap_dates(self):
        out = self.build([node()], {("CE3TST RPT-A", "146.970", "146.370"): "2026-12-27"})
        dates = {u.find(NS + "loc").text: u.findtext(NS + "lastmod") for u in ET.parse(out / "sitemap.xml").getroot()}
        self.assertEqual(dates["https://www.radiomap.cl/estacion/ce3tst-rpt-a/"], "2026-12-27")
        self.assertIsNone(dates["https://www.radiomap.cl/lista.html"])


class RealData(Built):
    @classmethod
    def setUpClass(cls):
        cls.nodes = m.api.load_js_json(m.api.DATA_JS, "NODES")

    def test_pages_sitemap_and_links(self):
        out = self.build(self.nodes)
        urls = [u.find(NS + "loc").text for u in ET.parse(out / "sitemap.xml").getroot()]
        self.assertEqual(len(urls), len(set(urls)))
        pages = {"https://www.radiomap.cl/" + p.parent.relative_to(out).as_posix() + "/" for p in out.rglob("index.html")}
        self.assertEqual(pages, set(urls) - {m.SITE_URL + p for p in m.STATIC_PAGES})

        titles, linked = [], set()
        for page in out.rglob("index.html"):
            html = page.read_text(encoding="utf-8")
            titles.append(unescape(re.search(r"<title>(.*?)</title>", html).group(1)))
            linked |= {m.SITE_URL + h for h in re.findall(r'href="/((?:estacion|repetidoras)/[^"]*)"', html)}
        self.assertEqual(len(titles), len(set(titles)), "títulos repetidos")
        self.assertEqual(linked, pages, "páginas sin enlaces o enlaces sin página")

    def test_slug_matches_the_browser(self):
        signals = sorted({n["signal"] for n in self.nodes})
        js = ("const ui=require('./scripts/station-detail-ui.js');const s=JSON.parse(require('fs').readFileSync(0,'utf8'));"
              "process.stdout.write(JSON.stringify(s.map(ui.stationPageSlug)))")
        res = subprocess.run(["node", "-e", js], cwd=ROOT, input=json.dumps(signals), capture_output=True, text=True,
                             encoding="utf-8", check=True)
        self.assertEqual(json.loads(res.stdout), [m.slugify(s) for s in signals])

    def test_report_email_matches_the_app(self):
        nodes = [n for n in self.nodes if m.is_published(n)]
        js = ("const {build}=require('./scripts/station-report.js');const s=JSON.parse(require('fs').readFileSync(0,'utf8'));"
              "process.stdout.write(JSON.stringify(s.map(n=>build(n).mailto)))")
        res = subprocess.run(["node", "-e", js], cwd=ROOT, input=json.dumps(nodes), capture_output=True, text=True,
                             encoding="utf-8", check=True)
        self.assertEqual(json.loads(res.stdout), [m.report_link(n) for n in nodes])


if __name__ == "__main__":
    unittest.main()
