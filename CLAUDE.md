# Radiomap

Static site for Chile, Argentina and Peru ham repeaters (map + list). **No bundler**; Leaflet + vanilla JS; data ships as [`data/data.js`](data/data.js).

Scopes: `scripts/*.js`, `data/*`, `css/theme.css`, `*.html`, `.github/workflows/*.yml`

## Before you change things

1. **Data** — Source of truth is [`data/curated_stations.csv`](data/curated_stations.csv). After CSV edits run **`./scripts/sync-data.sh`** (or `python scripts/csv-to-datajs.py` from repo root). Do not hand-edit `data.js` long term. **`signal` must not use `/`** (it breaks paths, e.g. propagation); the pipeline maps each `/` to a space — run **`python scripts/csv-to-datajs.py --normalize-signal-slashes`** once to rewrite the CSV, or rely on **`parse_row`** normalization when generating `data.js`.
2. **Propagation raster (mapa)** — Optional per station under `data/propagation/{signal}/`: **`{signal}.png`**, **`{signal}.pgw`**, and optionally **`{signal}.dcf`** (dBm palette for the floating legend). **Engine:** [Signal-Server](https://github.com/juantoledo/Signal-Server). **Terrain:** typically **SRTM** (dataset citation in [`propagacion.html`](propagacion.html) and [`data/propagation/README.md`](data/propagation/README.md)). Run **`csv-to-datajs.py`** after changes: sets **`hasPropagation`**, inlines **`propagationPgw`** and **`propagationDcf`** when those files exist. On the map, the **Propagación** toggle sits in the controls row beside **`filter-count-wrap`**; the **dBm legend** is a thin floating panel at mid-height on the left (`index.html` + `propagation-map.js` + `map.js`). Overlay is **`L.imageOverlay`**. Serve over HTTP (e.g. `./scripts/serve.sh`), not `file://`.
3. **Station UI** — Visible fields and empties: [`scripts/station-display.js`](scripts/station-display.js) (`hasStationFieldValue`, `stationFieldEmptyClass`). The detail body (RX/TX/tone tiles, badges, sections) is built once in [`scripts/station-detail-ui.js`](scripts/station-detail-ui.js) for the map sidebar **and** the list dialog: add or reorder detail fields there, not in `map.js` / `list.js`. It decides the tiles (duplex with offset, «Símplex», «Frecuencia» for broadcast, RX only for ATC) and the unit (**AM is stored in kHz**, everything else in MHz). Tests: `node scripts/ci/test_station_rf.js` (run on deploy). Keep **map + list + DMR** aligned: [`scripts/map.js`](scripts/map.js), [`scripts/list.js`](scripts/list.js), [`scripts/dmr-ui.js`](scripts/dmr-ui.js).
4. **Share URLs / filters** — Query parsing and state: [`scripts/share-view.js`](scripts/share-view.js), [`scripts/location-filter.js`](scripts/location-filter.js). New params need both encoding and decoding paths. See [`.claude/radiomap-reference.md`](.claude/radiomap-reference.md) for param list.
5. **Map / conferencias** — Colores estables por nombre en [`scripts/conference-colors.js`](scripts/conference-colors.js) (`buildConferenceColorMap`); el desplegable de conferencia muestra un círculo de color junto a cada opción. Con filtros explícitos (no «Todas»), marcadores y círculos usan ese color en [`scripts/map.js`](scripts/map.js). No hay polilíneas por conferencia.
6. **Deploy** — Push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): regenerates `data.js`, bumps `VERSION`, replaces `__VERSION__` in HTML. Conventional commits drive semver (`feat` → minor, breaking → major). To publish **an existing tag** to Pages (no version bump), run [`.github/workflows/deploy-tag.yml`](.github/workflows/deploy-tag.yml) manually (**Actions** → **Deploy tag to Pages** → **Run workflow**) and enter the tag (e.g. `v1.2.3`). [`.github/workflows/sync-node-sources.yml`](.github/workflows/sync-node-sources.yml) runs daily (and via manual dispatch): for each `name,url,country` row in [`.github/sync-sources.csv`](.github/sync-sources.csv) it renders that source, has Claude propose `curated_stations.csv` updates for that network only, validates structure with `scripts/ci/validate-csv.py`, and opens one combined PR (never pushes to `main` directly) — review bot PRs like any other CSV change. To add a source, add a row to `.github/sync-sources.csv`. Requires the `ANTHROPIC_API_KEY` secret; the step passes `github_token` explicitly so `claude-code-action` uses this workflow's own token instead of requiring the Claude Code GitHub App to be installed.
7. **Security (CSP / SRI)** — [`index.html`](index.html) and [`lista.html`](lista.html) set a **Content-Security-Policy** (meta) and `referrer`. GA4 bootstraps from [`scripts/gtag-init.js`](scripts/gtag-init.js) (not inline). **Leaflet** and dynamically loaded **html2canvas** use **SRI** (`integrity` + `crossorigin`) against fixed cdnjs versions. `script-src` still includes **`'unsafe-inline'`** because of legacy **`onclick=`** attributes in HTML; removing those would allow tightening CSP. If GA or cdnjs change endpoints or file bytes, update CSP **`connect-src`** / **`script-src`** or SRI hashes accordingly.

8. **Onda corta (EiBi)** — Datos **separados** de `curated_stations.csv`: horario EiBi en [`data/shortwave/source/`](data/shortwave/source/) (**un solo** `sked-*.csv` + `README.TXT` crudos, Latin-1, sin editar) → [`scripts/eibi-to-shortwavejs.py`](scripts/eibi-to-shortwavejs.py) → `data/shortwave.js` (global **`SHORTWAVE`**; no editar a mano). Columnas mapeadas **por nombre de cabecera** (`COLUMN_ALIASES`); coordenadas de transmisores desde el README de EiBi, correcciones en `data/shortwave/site_overrides.csv`, exclusión de utilitarias en `data/shortwave/utility_patterns.txt`. Tests: `python scripts/ci/test_eibi_mapper.py` (corren en deploy antes de `--strict`). [`.github/workflows/sync-shortwave.yml`](.github/workflows/sync-shortwave.yml) descarga semanalmente la temporada vigente por **http** y abre PR. UI en mapa y lista con el mismo botón `#btn-shortwave-toggle` (estado compartido: `sw=1` + sessionStorage `ra-shortwave-visible`): mapa → [`scripts/shortwave-map.js`](scripts/shortwave-map.js) (pasa a vista mundial y al desactivar vuelve a la vista anterior); lista → [`scripts/shortwave-list.js`](scripts/shortwave-list.js) (zona «ONDA CORTA» al final, una subsección por banda + «Comienzan en la próxima hora»; `list.js` la inserta en `render` y llama `hydrate()`; filtros y refresco la actualizan en su lugar). Filtros **Dirigidas a** / **Banda** / **Idioma** compartidos por ambas vistas en [`scripts/shortwave-filters.js`](scripts/shortwave-filters.js) (eventos delegados; selección guardada en sessionStorage `ra-shortwave-filters`, la URL tiene prioridad). Carga diferida y `?swnow=` en [`scripts/shortwave-loader.js`](scripts/shortwave-loader.js); lógica pura y formatos (horarios, bandas, idiomas, próximas) en [`scripts/shortwave-live.js`](scripts/shortwave-live.js). El panel del mapa y la zona de la lista filtran lo que está al aire por **Dirigidas a** / **Banda** / **Idioma** (multiselección con casillas, conteos por faceta; URL `swtgt` / `swband` / `swlang` separados por coma); tests: `node scripts/ci/test_shortwave_live.js`. Detalle: [`data/shortwave/README.md`](data/shortwave/README.md).
9. **API por frecuencia** — [`scripts/build-freq-api.py`](scripts/build-freq-api.py) genera `api/v1/freq/{kHz}.json` + `api/v1/index.json` desde `data.js` y `shortwave.js` **solo en deploy** (ambos workflows); `api/` está en `.gitignore`, no lo commitees. Clave = kHz entero redondeado; banda `AM` en kHz, el resto en MHz (rangos validados por banda: el build falla si un valor no calza). Los campos de NODE publicados son una **lista blanca** (`STATION_FIELDS`): una columna nueva del CSV no aparece en la API hasta agregarla ahí. El contrato es público (`v1`); cambios incompatibles → `v2`. Tests: `python scripts/ci/test_freq_api.py`. Contrato: [`README.md`](README.md) → «API por frecuencia».

10. **País (nivel superior)** — Columna `country` (ISO, vacía solo con `region=GLOBAL`) + registro [`data/countries.json`](data/countries.json) (regiones con orden y color, etiquetas, `view`, `bounds`, zona horaria), incrustado en `data.js` como `COUNTRIES`. Toda la lógica está en [`scripts/countries.js`](scripts/countries.js) (`radiomapCountry`): no escribir regiones, límites ni «Chile» en otros scripts, y no comparar `region === 'GLOBAL'` a mano (`isNationalOrGlobal`). El alcance se aplica en `nodeMatchesFilterCriteria`; quien recorra `NODES` sin pasar por ahí debe usar `isInCountryScope`. Cambiar de país recarga la página. El selector solo aparece con estaciones de 2+ países. Reglas en [`scripts/ci/validate-csv.py`](scripts/ci/validate-csv.py). Tests: `node scripts/ci/test_countries.js`, `python scripts/ci/test_countries.py` (corren en deploy). Agregar un país: [`data/README.md`](data/README.md) → «Países».
11. **Argentina (ENACOM) y privacidad** — Las filas `AR` se importan con [`scripts/import-enacom-repeaters.py`](scripts/import-enacom-repeaters.py) (reejecutable; tests: `python scripts/ci/test_import_enacom.py`, corren en deploy). De titulares **particulares** nunca publicar domicilio ni coordenadas exactas: van a 2 decimales con la nota «Ubicación aproximada.»; no «corregirlas». Los listados crudos van en `external_raw_sources/` (ignorado por git): no commitearlos ni copiar sus domicilios a código, tests, commits o PR. Detalle: [`data/README.md`](data/README.md) → «Argentina (ENACOM)».
12. **Publicación (`_site/`)** — Pages sirve sólo lo que copia [`scripts/ci/package-site.py`](scripts/ci/package-site.py) (lista de permitidos `ALLOWED`; falla sobre 900 MB o si un enlace local no existe). Un tipo de archivo o carpeta nueva **no se publica** hasta agregarlo ahí. Los `.ppm` de propagación quedan en el repo, no en el sitio.
13. **Buscador** — La coincidencia de texto está en [`scripts/search-match.js`](scripts/search-match.js) (sin acentos, coma decimal, todas las palabras en cualquier orden). Tests: `node scripts/ci/test_search.js`.
14. **Íconos** — Material Symbols se pide sólo con los íconos en uso (`icon_names=` en las 4 páginas). Al usar uno nuevo: `python scripts/ci/test_icons.py --fix`; si no, se ve como texto.
15. **Fichas y regiones (SEO)** — [`scripts/build-station-pages.py`](scripts/build-station-pages.py) genera en deploy `/repetidoras/`, `/repetidoras/{region}/`, `/estacion/{slug}/` y `sitemap.xml` (todo en `.gitignore`; correrlo en local para que funcionen esos enlaces). La cabecera y el `<head>` salen de `propagacion.html`: si cambia su estructura, el build falla. **Sólo Chile**: no publicar fichas de Argentina sin resolver las de particulares. Los nodos Echolink van sin coordenadas. Una región nueva se agrega a `REGIONS`. El slug está duplicado en `stationPageSlug` (`station-detail-ui.js`); `python scripts/ci/test_station_pages.py` comprueba que coincidan.
16. **Favoritas, reportes y permisos** — [`scripts/favorites.js`](scripts/favorites.js) guarda favoritas por `signal` en `localStorage` (`radiomap-favorites`); no van en la URL compartida. El filtro «Solo favoritas» vive en `location-filter.js` e ignora el interruptor AM/FM y la distancia a la estación elegida, pero respeta «Cerca de mí». El correo de «Reportar un error» está duplicado en [`scripts/station-report.js`](scripts/station-report.js) y `report_link` (`build-station-pages.py`); `test_station_pages.py` comprueba que coincidan. La insignia de permiso sale de `permitStatus` (`station-display.js`) y dice «figura» vencido porque puede haberse renovado. Tests: `node scripts/ci/test_station_actions.js`.
17. **Pantalla de inicio** — [`scripts/splash.js`](scripts/splash.js), sólo en el mapa y **sin `defer`** en el `<head>` (decide antes del primer pintado). Sale una vez por visita (sessionStorage `ra-splash-seen`) y sólo en llegadas directas: con cualquier parámetro que no sea de seguimiento, o viniendo del propio sitio, no aparece. Lo que se abra solo al cargar (ayuda, tour) debe esperar con `radiomapAfterSplash(fn)`. El dibujo es `#splash` + `images/splash-map.webp` (mapa sin texto); repite el diseño de `images/og-map.jpg`, así que cambiar ambos a la vez. Tests: `node scripts/ci/test_splash.js`.
18. **Cobertura en un punto («¿Qué llega aquí?»)** — [`scripts/build-coverage-tiles.py`](scripts/build-coverage-tiles.py) convierte los rasters de propagación en `data/coverage/*.json` (celdas de ~500 m) **solo en deploy** (requiere Pillow; en `.gitignore`: correrlo en local para probar). Omite y avisa los rasters centrados a más de 3 km de su estación. UI en [`scripts/coverage-point.js`](scripts/coverage-point.js) (solo mapa). El color es el borde **inferior** de su banda de 10 dB: decir «al menos −X dBm», siempre como estimación, e informar cuántas cercanas no tienen mapa. El punto elegido no va en la URL compartida ni en analítica (puede ser la casa de alguien). Tests: `python scripts/ci/test_coverage_tiles.py`, `node scripts/ci/test_coverage_point.js`.
19. **«¿Qué escuché?»** — Si el texto de `#search` parece una frecuencia, [`scripts/freq-lookup.js`](scripts/freq-lookup.js) ofrece las estaciones cercanas en frecuencia (mapa y lista; onda corta se carga al abrir el diálogo). Lectura, unidades y tolerancias en [`scripts/freq-match.js`](scripts/freq-match.js). Elegir por `_idx`, no por `signal` (se repite). Tests: `node scripts/ci/test_freq_match.js`.
20. **Herramientas de terreno** — [`scripts/geo-tools.js`](scripts/geo-tools.js): rumbo, locator y «Cómo llegar», que **no** se ofrece para Echolink, «Ubicación aproximada» ni símplex (pueden ser domicilios). Avisos con `radiomapToast` (`utils.js`), no `alert()`. Ruta: distancias calculadas una vez por ruta en [`scripts/route-planner.js`](scripts/route-planner.js); el corredor solo filtra. **Seguir** ([`scripts/follow-me.js`](scripts/follow-me.js)): `watchPosition` con umbral de 250 m, nunca reencuadra. Tests: `node scripts/ci/test_geo_tools.js`.
21. **Tour** — Pasos en [`scripts/coach-marks.js`](scripts/coach-marks.js) (mapa y lista; `bodyList` si el texto cambia en la lista). Los controles ocultos o tapados se omiten y no cuentan. Se repite con «Ver el tour» en la ayuda. Al agregar un control importante, sumar un paso; subir la versión de `radiomapCoachMarksV2` solo si **todos** deben verlo de nuevo.
22. **Logos de conferencias** — Registro [`data/conferences.json`](data/conferences.json) (clave = `conference` **exacto** del CSV: si se renombra, renombrar ahí), incrustado en `data.js` como `CONFERENCE_LOGOS`; imágenes en `images/conferences/`. [`scripts/fetch-conference-logos.py`](scripts/fetch-conference-logos.py) las extrae del sitio de cada red: se corre **a mano** (requiere Pillow), nunca en deploy, y hay que mirar el resultado. HTML en `conferenceLogoHtml` (`station-detail-ui.js`) para mapa y lista, y `conference_logo` (`build-station-pages.py`) para las fichas. Lo que reutilice el panel lateral debe vaciar `#sb-logo`. Sin entrada no se dibuja nada (CE2RPE: QRZ rechaza el acceso automático; no eludirlo). Tests: `python scripts/ci/test_conference_logos.py`.

## Stack and layout

- **Static site**: no app bundler. Entry pages are [`index.html`](index.html) (mapa) and [`lista.html`](lista.html) (lista).
- **Map**: Leaflet from CDN; global `NODES` and related constants come from [`data/data.js`](data/data.js). Basemap tiles are CARTO raster tiles (`basemaps.cartocdn.com`), which require an API key — the `CARTO_API_KEY` constant near the top of [`scripts/map.js`](scripts/map.js) (free key from https://carto.com/basemaps/apikey/, fair-use ~5M tiles/month). Keep it when editing that block.
- **Cache bust**: script/link tags use `?v=__VERSION__`; GitHub Actions replaces `__VERSION__` on deploy.
- **Local dev**: serve over HTTP (e.g. `./scripts/serve.sh 8080`) — not `file://` — so theme and storage behave correctly.

## Data pipeline

- **Source of truth**: [`data/curated_stations.csv`](data/curated_stations.csv). Column order and semantics: [`data/README.md`](data/README.md).
- **Generated file**: [`data/data.js`](data/data.js) is produced by [`scripts/csv-to-datajs.py`](scripts/csv-to-datajs.py). Do not treat hand-edits to `data.js` as the long-term source; regenerate after CSV changes.
- **Map circles**: fixed illustrative radius in [`scripts/map.js`](scripts/map.js) (not per-station from CSV). **Propagation** overlays come from `data/propagation/` when present; see [`data/propagation/README.md`](data/propagation/README.md) and [`data/README.md`](data/README.md).
- **Regenerate locally**: `python scripts/csv-to-datajs.py` from repo root before manual testing after CSV edits.

## UI surfaces (keep in sync)

Station behavior should stay consistent across:

- [`scripts/map.js`](scripts/map.js) — map, markers, sidebar, tooltips, neighbors
- [`scripts/list.js`](scripts/list.js) — tabla / detalle / móvil
- [`scripts/dmr-ui.js`](scripts/dmr-ui.js) — bloques DMR y chips
- [`scripts/station-detail-ui.js`](scripts/station-detail-ui.js) — detalle compartido y línea RF compacta (tooltips, nodos cercanos, Mis estaciones, ruta)

Shared URL / filtros / "cerca de mí" / export: [`scripts/share-view.js`](scripts/share-view.js), [`scripts/location-filter.js`](scripts/location-filter.js), [`scripts/export-csv.js`](scripts/export-csv.js). Help overlay: [`scripts/help.js`](scripts/help.js).

## Station fields and empty values

- Central logic lives in [`scripts/station-display.js`](scripts/station-display.js): **`hasStationFieldValue`**, **`stationFieldEmptyClass`**, and the same rules any `fieldShown`-style checks use.
- Do not show placeholder text or extra UI for fields that are empty for that station type; apply `cell-empty` (or equivalent) on lista where rows use table cells.
- If you add user-visible strings built from station data (including share/copy flows), align with the same rules — see [`scripts/share-view.js`](scripts/share-view.js) if it builds text from nodes.

## Styling

- Global styles: [`css/theme.css`](css/theme.css). Lista/mapa share tokens.
- **Brand lettering** (header): `--font-display` 800 with `--brand-text` (white / near-black by theme). At ≤768px a container query hides the word where it does not fit beside the nav and leaves the logo; check 320–480px when adding header buttons.
- **Frequencies** (RX/TX/tone, shortwave kHz) use `--font-freq` (Goldman, Google Fonts) and `--rf-value` for colour. Goldman is wide and has no tabular figures: check for wrapping at 360px when changing `--rf-tile-*` or `--card-freq`.
- **Lista cards (≤900px)** — one block («Tarjetas ≤900px») styles region rows, GLOBAL sub-tables (lista + panel Global del mapa) and Onda corta: rows are **flex-wrap + `order`** (0 titular · 1 RF · 2 club · 3 lugar · 4 notas/horario · 5 distancia) with `--card-*` tokens — never fixed grid columns; empty cells must stay `.cell-empty` → `display:none` so they take no space. Broadcast/ATC rows lead with the name (`.cell-signal-title`, hidden on desktop). Region summaries are sticky under `.sticky-top` (`--list-sticky-top` set by `list.js`); zones use `overflow: clip`, not `hidden`.

## Commits and deploy

- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs `csv-to-datajs.py`, bumps **`VERSION`** in `data/data.js`, replaces `__VERSION__` in HTML, and deploys to GitHub Pages.
- **Conventional commits affect semver**: `feat(...)` → minor bump; breaking / `BREAKING CHANGE` → major; otherwise patch (see workflow `grep` logic).

## GA4 analytics

Measurement ID is in [`index.html`](index.html) / [`lista.html`](lista.html) / [`propagacion.html`](propagacion.html) / [`estadisticas.html`](estadisticas.html). Custom events are sent from [`scripts/analytics.js`](scripts/analytics.js). `page_type` is derived from the `<body>` class: `page-map`→`map`, `page-list`→`list`, `page-propagacion`→`propagacion`, `page-stats`→`stats`, `page-station`→`station` and `page-region`→`region` (generated pages), anything else→`other`.

**Reports to pin or bookmark** (built-in dimensions, no code): Page path and query string, engagement rate, average engagement time, session default channel group, country/region, device category.

**Custom dimensions** (GA4 Admin → Data display → Custom definitions): register these as **event-scoped** parameters on the events below (parameter name must match):

| Event | Parameters |
|-------|------------|
| `radiomap_station_select` | `page_type`, `interaction`, `callsign` |
| `radiomap_filter_apply` | `page_type`, `filter_mode`, `conference` |
| `radiomap_share` | `page_type`, `share_method` |
| `radiomap_csv_download` | `page_type` |
| `radiomap_exporter_download` | `page_type`, `exporter` |
| `radiomap_support_click` | `page_type`, `source` |
| `radiomap_propagation_toggle` | `page_type`, `state`, `signal` |
| `radiomap_shortwave_toggle` | `page_type`, `state` |
| `radiomap_country_select` | `page_type`, `country` |
| `radiomap_favorite_toggle` | `page_type`, `state`, `callsign` |
| `radiomap_report_click` | `page_type`, `callsign` |
| `radiomap_geolocation_error` | `page_type`, `error_code` |
| `radiomap_coverage_point` | `page_type`, `source` |
| `radiomap_freq_lookup` | `page_type`, `khz` |
| `radiomap_follow_toggle` | `page_type`, `state` |

`radiomap_station_select`'s `interaction` uses a fixed set of values — reuse one of these rather than inventing a new one: `select` (default), `map_marker`, `list_row` (default on lista), `list_nav`, `neighbor`, `near_me`, `url_signal`, `route_planner`, `coverage`, `freq_lookup`.

`radiomap_propagation_toggle`'s, `radiomap_shortwave_toggle`'s, `radiomap_follow_toggle`'s and `radiomap_favorite_toggle`'s `state` is `on`/`off`; `signal` is only present when `state` is `on`. `radiomap_geolocation_error`'s `error_code` is `denied`, `unavailable`, `timeout`, or `unknown`. `radiomap_coverage_point`'s `source` is `tap`, `long_press` or `near_me`. Never send coordinates in an event.

**Key events (conversions)** — mark in GA4 only for the events you care about (e.g. `radiomap_station_select`, `radiomap_share`); avoid marking every micro-event.

## Local preview

```bash
./scripts/serve.sh 8080
```

Open `http://localhost:8080/` (map) or `/lista.html` (not `file://`).

## Quick checklist

1. CSV-only data change → edit `curated_stations.csv` → run `validate-csv.py` and `csv-to-datajs.py` → verify map + lista + DMR.
2. UI change that shows a station field → update `station-display.js` if needed, then map + list + `dmr-ui.js` as applicable.
3. New URL parameter or filter → `share-view.js` + any filter UI in both pages.
4. If you change circle radius or neighbor distance, keep [`scripts/map.js`](scripts/map.js) consistent (constants at top of the map IIFE).

## Reference

Tables for URL query parameters, `data/data.js` globals, CSV column order, and script roles: [`.claude/radiomap-reference.md`](.claude/radiomap-reference.md).
