# Radiomap — reference

Companion to [`CLAUDE.md`](../CLAUDE.md). URL/query details, globals, script roles.

## `data/data.js` globals

| Symbol | Role |
|--------|------|
| `VERSION` | String; CI bumps on push to `main`; HTML uses `__VERSION__` for cache bust |
| `NODES` | Array of station objects consumed by map, list, export, share |
| `COUNTRIES` | `data/countries.json` inlined: ISO code → `name`, labels, `timeZone`, `view`, `bounds`, ordered `regions` (`{name, color}`). Read it through `radiomapCountry` (`countries.js`), not directly |
| `CONFERENCE_LOGOS` | `data/conferences.json` inlined: conference name → `{src, width, height}`. Read it through `conferenceLogoHtml` (`station-detail-ui.js`) |

Node objects follow CSV-derived fields (see `data/README.md`); the generator may add normalized booleans or extra keys — inspect `csv-to-datajs.py` / sample `NODES[0]` when in doubt.

## `data/shortwave.js` global (onda corta, separado de `NODES`)

| Symbol | Role |
|--------|------|
| `SHORTWAVE` | Horario EiBi de onda corta (solo radiodifusión 1711–30000 kHz), generado por `scripts/eibi-to-shortwavejs.py` desde `data/shortwave/source/`. Diccionarios `sites`, `stations`, `days`, `langs`, `targets`, `countries` + `entries` compactas (formato en la cabecera del archivo). **No** se carga con la página: `shortwave-loader.js` lo inyecta al activar el botón Onda corta (mapa o lista). |

## CSV column order (one line)

`signal`, `nombre`, `comuna`, `ubicacion`, `lat`, `lon`, `potencia`, `ganancia`, `banda`, `rx`, `tx`, `tono`, `country`, `region`, `otorga`, `vence`, `isEcholink`, `conference`, `isDMR`, `serviceType`, `color`, `slot`, `tg`, `website`, `notes`, `labels`

(Confirm against `data/README.md` if the pipeline adds columns.)

## Share / URL query parameters

Implemented in [`scripts/share-view.js`](../scripts/share-view.js) (build) and [`scripts/location-filter.js`](../scripts/location-filter.js) (`loadFilterState`, `urlHasShareParams`).

| Param | Notes |
|-------|--------|
| `search` | Free-text search |
| `banda` | Repeatable or comma-separated → band filters |
| `country` | Active country (`CL`, …) or `all`. Always written by share links; alone, it does not reset filters. Missing: country of `signal`, else `CL` if any other share param is present, else session / saved choice. Resolved in `countries.js` (`resolveCountry`) |
| `region` | Repeatable or comma-separated → region filters (of the active country). Without `country`, `GLOBAL` also selects `NACIONAL` (older links) |
| `type` | Repeatable or comma-separated; filter types (e.g. echolink, dmr, radioclub) |
| `conference` | Repeatable or comma-separated |
| `duplex` | Repeatable or comma-separated: `duplex`, `simplex` |
| `tone` | Repeatable or comma-separated tones in Hz, compared as numbers (`77` = `77.0`); `none` = no tone |
| `echolink` | Legacy: `only` / `no` maps to type filters if `type` absent |
| `echolinkConference` | Legacy single conference if `conference` absent |
| `near` | `lat,lon` (decimal) for "cerca de mí" anchor. Shared links round it to 2 decimals (~1 km) for privacy |
| `nearRadius` | Radius km when distance semantics apply (near, signal anchor, etc.) |
| `signal` | Reference station for distance filter / map focus |
| `mlat`, `mlon`, `zoom` | Map center and zoom (map page) |
| `mode` | Map display mode (when shared from map) |
| `sb` | `1` = panel lateral (#sidebar) abierto, `0` = cerrado (con `signal` seleccionado) |
| `prop` | `1` = mapa de propagación activo para esa señal (si hay datos) |
| `nosb` | Legado: equivalente a `sb=0` al abrir desde lista (sigue soportado) |
| `sw` | `1` = Onda corta activa: en el mapa, capa con vista mundial (`shortwave-map.js`); en la lista, zona «ONDA CORTA» (`shortwave-list.js`) |
| `swlang` | Con `sw=1` (mapa y lista): idiomas de los filtros de Onda corta, lista separada por comas (códigos EiBi, p. ej. `S,P`) |
| `swband` | Con `sw=1`: bandas, lista separada por comas (`120m` … `11m`, u `oob` = fuera de banda; p. ej. `49m,31m`) |
| `swtgt` | Con `sw=1`: «Dirigidas a», lista separada por comas de grupos de zonas (`am`, `eu`, `af`, `me`, `as`, `oc`, `otros`) |
| `swnow` | Solo depuración: instante ISO UTC para evaluar «al aire» (p. ej. `2026-09-25T00:00Z`); no se comparte |
| `cat` | Solo `estadisticas.html`: categoría que filtra los gráficos de estaciones (`amateur`, `broadcast`, `atc`, `global`; sin parámetro = todas). Lo lee y escribe `stats-page.js` |

## Static frequency API (`api/v1/`)

Generated at deploy by `scripts/build-freq-api.py`, never committed. Contract (schema, rounding, 404 semantics, `days`/`season` codes) in [`README.md`](../README.md) → «API por frecuencia».

| Path | Content |
|------|---------|
| `api/v1/index.json` | `version`, `generated`, `units` (`kHz`), `shortwaveSeason`, `counts`, `freqs` (sorted int kHz) |
| `api/v1/freq/{kHz}.json` | `kHz`, `version`, `stations` (NODES matched on rx or tx, whitelist `STATION_FIELDS`), `shortwave` (expanded EiBi entries) |

## Generated pages

| Path | Content |
|------|---------|
| `/repetidoras/` | Chile overview: all regions with counts |
| `/repetidoras/{region}/` | Region table (`redes-nacionales` for `NACIONAL`) |
| `/estacion/{slug}/` | One page per `signal`; rows with the same slug share it |
| `/sitemap.xml` | Fixed + generated pages; `lastmod` from `git blame` of the CSV (omitted in shallow clones) |

Built at deploy by `scripts/build-station-pages.py`, never committed.

## Propagation docs

- **User-facing:** [`propagacion.html`](../propagacion.html) (deployed as `/propagacion.html`). **Contributors:** [`data/propagation/README.md`](../data/propagation/README.md) (Signal-Server, SRTM/OpenTopography citation pointer, experimental note).

## Script map (repo root: `scripts/`)

| File | Role |
|------|------|
| `map.js` | Leaflet map, sidebar, neighbors, tooltips |
| `list.js` | Lista table, detail, mobile cards |
| `route-planner.js` | Route panel: geocoding, corridor, ordered station list (`stationsAlongRoute`); `window.__radiomapRouteFilterIdxs` limits the map to the corridor |
| `coverage-point.js` | «¿Qué llega aquí?» (map): pick a point, read `data/coverage/`, list the stations that reach it |
| `follow-me.js` | «Seguir» (map): live position while «Cerca de mí» is active |
| `freq-match.js` | Pure: read a frequency from text and find the closest stations / shortwave entries |
| `freq-lookup.js` | «¿Escuchaste …?» chip under `#search` and its dialog (map and list) |
| `geo-tools.js` | Pure `window.radiomapGeo`: bearing, compass label, Maidenhead locator, directions URL |
| `dmr-ui.js` | DMR chips / blocks in shared UI |
| `station-display.js` | Field visibility / empty helpers |
| `station-detail-ui.js` | Shared station detail (map sidebar + list dialog): RX/TX/tone tiles (`stationRfModel`, `buildStationRfHtml`), compact RF line (`buildStationRfInlineHtml`), badges and sections; AM in kHz |
| `countries.js` | `window.radiomapCountry`: active country, scope (`isInCountryScope`), regions and colours, labels, bounds, header selector |
| `location-filter.js` | Near me, filters, URL/session restore |
| `favorites.js` | `window.radiomapFavorites`: favorite stations by `signal` in `localStorage` (`radiomap-favorites`), button and cross-tab sync; the «Solo favoritas» filter is in `location-filter.js` |
| `station-report.js` | `window.radiomapStationReport`: prefilled «Reportar un error» email and «Copiar datos» |
| `search-match.js` | Pure text matching for `#search` (accents, decimal comma, word order); used by `location-filter.js` |
| `share-view.js` | Build share URLs, copy/share handlers |
| `export-csv.js` | Generic CSV download (Spanish headers, all fields) |
| `exporter/registry.js` | Auto-generated list of radio/software exporters; read by the download dialog |
| `exporter/chirp/mapper.js` | Auto-generated CHIRP exporter; do not edit directly |
| `help.js` | Help overlay, focus trap |
| `splash.js` | Start screen of the map, once per visit; blocking in `<head>`; `radiomapAfterSplash(fn)` for anything that opens on load |
| `theme.js` | Theme toggle / persistence |
| `utils.js` | Shared helpers; `radiomapToast`, `radiomapCopyText` |
| `csv-to-datajs.py` | CSV → `data/data.js` |
| `shortwave-live.js` | Onda corta: lógica pura «al aire ahora» (horario, días, temporada, validez) sobre `SHORTWAVE`, emisiones de la próxima hora (`upcomingEntries`), bandas (`bandOf`, `bandLabel`), grupos de zona objetivo (`targetGroupOf`) y formatos (`slotLabel`, `langLabel`, `clockLabel`); exporta `window.radiomapShortwaveLive` (y `module.exports` para Node) |
| `shortwave-loader.js` | Onda corta: carga diferida de `data/shortwave.js` y hora de evaluación (`?swnow=`); `window.radiomapShortwaveLoader`, compartido por mapa y lista |
| `shortwave-filters.js` | Onda corta: filtros multiselección «Dirigidas a» / «Banda» / «Idioma» compartidos por mapa y lista (estado, conteos por faceta, desplegables, URL `swtgt`/`swband`/`swlang`, sesión `ra-shortwave-filters`); `window.radiomapShortwaveFilters` |
| `shortwave-map.js` | Onda corta (mapa): botón, capa por sitio de transmisión, panel con filtros y popup; vista mundial al activar y restaura la vista previa al desactivar |
| `shortwave-list.js` | Onda corta (lista): botón y zona «ONDA CORTA» (subsecciones por banda + próxima hora) que `list.js` agrega al final (luego `hydrate()`); filtra con `#search` y la barra de shortwave-filters.js; refresco cada minuto en su lugar |
| `eibi-to-shortwavejs.py` | EiBi `sked-*.csv` + `README.TXT` → `data/shortwave.js` (mapeo de columnas por nombre de cabecera) |
| `build-freq-api.py` | `data/data.js` + `data/shortwave.js` → API estática `api/v1/freq/{kHz}.json` + `api/v1/index.json` (solo en deploy; `api/` está en `.gitignore`) |

## Helper scripts

| Script | Command |
|--------|---------|
| Regenerate `data.js` + `shortwave.js` | `./scripts/sync-data.sh` |
| Test EiBi mapper | `python scripts/ci/test_eibi_mapper.py` |
| Build / test frequency API | `python scripts/build-freq-api.py` (→ `api/v1/`) · `python scripts/ci/test_freq_api.py` |
| Build / test coverage tiles | `python scripts/build-coverage-tiles.py` (→ `data/coverage/`) · `python scripts/ci/test_coverage_tiles.py` (need Pillow) · `node scripts/ci/test_coverage_point.js` |
| Test frequency lookup | `node scripts/ci/test_freq_match.js` |
| Test bearing, locator, directions | `node scripts/ci/test_geo_tools.js` |
| Test search | `node scripts/ci/test_search.js` |
| Test favorites, report email, permit badge | `node scripts/ci/test_station_actions.js` |
| Test when the start screen shows | `node scripts/ci/test_splash.js` |
| Icon list of the pages | `python scripts/ci/test_icons.py [--fix]` |
| Build / test region and station pages | `python scripts/build-station-pages.py` · `python scripts/ci/test_station_pages.py` |
| Build the published folder | `python scripts/ci/package-site.py` (→ `_site/`, run after `build-freq-api.py`, `build-coverage-tiles.py` and `build-station-pages.py`) |
| Local HTTP server | `./scripts/serve.sh [PORT]` (default `8080`) |
| Regenerate exporters | `python scripts/generate-exporter-mapper.py` — rewrites `exporter/*/mapper.js` and `exporter/registry.js` from each format's `reference.csv`; see [`scripts/exporter/README.md`](../scripts/exporter/README.md) for how to add a new format |
