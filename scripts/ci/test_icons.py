#!/usr/bin/env python3
"""Las páginas piden a Google Fonts sólo los íconos en uso (`icon_names=` de Material Symbols: ~5 KB en vez de 325 KB).

Un ícono que no esté en esa lista se ve como texto («favorite»), así que esta prueba compara la lista de cada
página con los íconos del código. `--fix` reescribe las listas. Uso: python scripts/ci/test_icons.py [--fix]
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PAGES = ("index.html", "lista.html", "estadisticas.html", "propagacion.html")
CLASS = "material-symbols-outlined"
LITERAL = re.compile(CLASS + r"[^<>]*>([a-z0-9_]+)<")
FONT_URL = re.compile(r"(family=Material\+Symbols\+Outlined:[^&\"]+)(?:&icon_names=([a-z0-9_,]*))?(&display=swap)")

# Íconos cuyo nombre no va escrito dentro del <span>: archivo → (cuántos usos así tiene, íconos)
DYNAMIC = {
    "scripts/theme.js": (1, {"light_mode", "dark_mode"}),
    "scripts/route-planner.js": (1, {"location_on"}),
    "scripts/countries.js": (2, {"public", "expand_more"}),  # el globo lo pone theme.css (::before)
}


def icons_in_use() -> tuple[set[str], list[str]]:
    used: set[str] = set()
    errors: list[str] = []
    files = [ROOT / p for p in PAGES] + sorted((ROOT / "scripts").glob("*.js"))
    for path in files:
        rel = path.relative_to(ROOT).as_posix()
        text = path.read_text(encoding="utf-8")
        literals = LITERAL.findall(text)
        used.update(literals)
        # Selectores («.material-symbols-outlined») no dibujan nada
        uses = len(re.findall(r"(?<!\.)" + CLASS, text))
        count, names = DYNAMIC.get(rel, (0, set()))
        used |= names
        if uses - len(literals) != count:
            errors.append(f"{rel}: {uses - len(literals)} íconos con nombre dinámico, se esperaban {count}; actualiza DYNAMIC")
    return used, errors


def main() -> int:
    used, errors = icons_in_use()
    expected = ",".join(sorted(used))  # Google exige orden alfabético
    for page in PAGES:
        path = ROOT / page
        raw = path.read_bytes().decode("utf-8")
        m = FONT_URL.search(raw)
        if not m:
            errors.append(f"{page}: no se encontró el enlace a Material Symbols")
        elif m.group(2) != expected:
            if "--fix" in sys.argv:
                raw = FONT_URL.sub(lambda x: f"{x.group(1)}&icon_names={expected}{x.group(3)}", raw)
                path.write_bytes(raw.encode("utf-8"))
                print(f"{page}: lista actualizada")
            else:
                diff = set((m.group(2) or "").split(",")) ^ used
                errors.append(f"{page}: icon_names no coincide ({', '.join(sorted(diff - {''}))}); ejecuta con --fix")
    for e in errors:
        print("FAIL", e)
    if not errors:
        print(f"ok   {len(used)} íconos en las {len(PAGES)} páginas")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
