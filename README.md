# Radiomap

[![Deploy](https://github.com/juantoledo/radiomap/actions/workflows/deploy.yml/badge.svg)](https://github.com/juantoledo/radiomap/actions/workflows/deploy.yml)
[![Version](https://img.shields.io/github/v/tag/juantoledo/radiomap?label=version&sort=semver)](https://github.com/juantoledo/radiomap/tags)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/license-CC%20BY--NC--SA%204.0-lightgrey.svg)](LICENSE)
[![Leaflet](https://img.shields.io/badge/Leaflet-1.9.4-199900?logo=leaflet&logoColor=white)](https://leafletjs.com/)
[![Python](https://img.shields.io/badge/data%20pipeline-Python-3776AB?logo=python&logoColor=white)](scripts/csv-to-datajs.py)
[![GitHub Pages](https://img.shields.io/badge/hosted-GitHub%20Pages-222?logo=githubpages&logoColor=white)](https://www.radiomap.cl/)

Mapa interactivo de repetidoras, Echolink y DMR en Chile, Argentina y Perú.  
Sitio estático — sin framework, sin bundler. Leaflet + vanilla JS.

🌐 **[radiomap.cl](https://www.radiomap.cl/)**

---

¿Te sirve Radiomap? Invítame un café en Ko-fi y ayuda a mantener el proyecto:  
[![Invítame un café en Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/J6F024AKJE)

## Funcionalidades

| Función | Descripción |
|---|---|
| **Mapa** | Marcadores y círculos de cobertura ilustrativos por banda. Filtros por banda, tipo, conferencia y región. |
| **Lista** | Tabla completa con búsqueda y los mismos filtros. |
| **Cerca de mí** | Filtra por distancia desde tu ubicación o cualquier punto del mapa. |
| **Ruta** | Ingresa origen y destino y ajusta el corredor; el mapa resalta las repetidoras en el trayecto. |
| **Propagación** | Capas de cobertura calculadas con Signal-Server sobre terreno SRTM (donde hay datos). |
| **Favoritas** | «Favorita» en el detalle de cada estación y filtro «Solo favoritas» en mapa y lista, que también limita lo que se exporta. Se guardan en el navegador (`localStorage`). |
| **Reportar un error** | Desde el detalle o la ficha de una estación abre un correo con los datos publicados, listo para corregir. |
| **Mis Estaciones** | Agrega, edita y elimina estaciones propias. Se almacenan en el navegador (`localStorage`); exporta el CSV desde el diálogo de importar/exportar para conservarlas. Las estaciones personalizadas son responsabilidad del operador. |
| **Exportar** | CSV con las estaciones visibles o para radios específicas (CHIRP, Yaesu FT5DR, FTM-150, OpenGD77 — experimental). |
| **Compartir** | URL con los filtros activos codificados en el query string. |
| **Stats** | Distribución por categoría (radioaficionados, broadcast AM/FM, ATC, globales) — filtrable con `?cat=` —, banda, tipo, región y red; estadísticas del horario de onda corta (EiBi). |

## Datos

- Fuente: [`data/curated_stations.csv`](data/curated_stations.csv) — curación manual sobre registros públicos de la SUBTEL (Chile) y de ENACOM (Argentina, listado de mayo de 2026), más las repetidoras que publica el [Radio Club Peruano](https://www.oa4o.pe/repetidoras/).
- Generado: [`data/data.js`](data/data.js) — producido por [`scripts/csv-to-datajs.py`](scripts/csv-to-datajs.py).
- Los datos **no reemplazan** la ficha oficial del titular ni la autorización de la SUBTEL o de ENACOM.

## API por frecuencia

JSON estático, generado en cada deploy por [`scripts/build-freq-api.py`](scripts/build-freq-api.py) (no se versiona). Lo sirve GitHub Pages con `Access-Control-Allow-Origin: *`, así que se puede consultar con `fetch()` desde cualquier sitio.

| URL | Contenido |
|---|---|
| `https://www.radiomap.cl/api/v1/freq/{kHz}.json` | Todo lo que hay en esa frecuencia: `{ kHz, version, stations: […], shortwave: […] }` |
| `https://www.radiomap.cl/api/v1/index.json` | `{ version, generated, units, shortwaveSeason, counts, freqs: [kHz…] }`, para buscar la frecuencia más cercana del lado del cliente |

- **Clave**: kHz **entero**, redondeado al kHz más cercano (mitades hacia arriba). 146,730 MHz → `146730.json` · AM 720 kHz → `720.json` · OC 9580 kHz → `9580.json` · PMR446 446,00625 MHz → `446006.json`.
- **Sin datos** → HTTP **404**: interprétalo como «nada en esta frecuencia».
- **`stations`**: estaciones de `curated_stations.csv`, indexadas por `rx` **y** `tx`. `matchedOn` (`["rx"]`, `["tx"]` o ambos) indica cuál coincidió. En repetidoras, `rx` es la salida que se escucha y `tx` la entrada. Las broadcast solo traen `tx` y las ATC solo `rx`. `rxKHz`/`txKHz` son exactos (pueden tener decimales). `category` ∈ `amateur` · `broadcast` · `atc` · `global`. `dmr: { colorCode, slot, tg }` cuando `isDMR`. `country` es el código ISO 3166-1 (`CL`); se omite en los canales internacionales (`region` = `GLOBAL`), y las redes de alcance nacional llevan `region` = `NACIONAL`. `url` abre la estación en el mapa. Los campos vacíos se omiten.
- **`shortwave`**: horario EiBi **completo** de ese kHz (no solo lo que está al aire), ordenado por inicio: `station`, `country`, `lang`/`langLabel`, `target`/`targetLabel`, `startUTC`/`endUTC` (`HHMM`; si `start > end` cruza medianoche), `days`, `season`, `validFrom`/`validTo` (ISO), `lastHeard` (`MMYY`) y `site { name, itu, lat, lon, precision }`. «Al aire ahora» lo calcula el cliente con las mismas reglas que `isOnAir` en [`scripts/shortwave-live.js`](scripts/shortwave-live.js):
  - `days.t`: `d` diario · `w` máscara de días `m` (bit 0 = lunes) · `n` n-ésimo `wd` del mes · `l` último `wd` del mes · `date` día `d` del mes `m` · `irr` irregular.
  - `season`: `0` todo el año · `4` solo invierno boreal · `5` solo verano boreal (último domingo de marzo → último domingo de octubre).

```bash
curl -s https://www.radiomap.cl/api/v1/freq/146730.json | jq '.stations[].signal'
```

## Desarrollo local

```bash
python scripts/build-station-pages.py   # opcional: páginas por región y por estación
python -m http.server 8080
# Abre http://localhost:8080/
```

> Sirve sobre HTTP (no `file://`) para que localStorage sea compartido entre páginas.

## Colaborar

Correcciones de datos o pull requests:  
📧 [cd3dxz@gmail.com](mailto:cd3dxz@gmail.com) — indicativo, campo a corregir, fuente si la tienes.  
🐙 [github.com/juantoledo/radiomap](https://github.com/juantoledo/radiomap)

## Licencia

Código y datos bajo [Creative Commons Atribución-NoComercial-CompartirIgual 4.0 (CC BY-NC-SA 4.0)](LICENSE) ([resumen en español](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es)).

Uso, copia y modificación libres con atribución, siempre que no sea con fines comerciales; las versiones derivadas deben compartirse bajo la misma licencia. Para uso comercial, solicita permiso previo: 📧 [cd3dxz@gmail.com](mailto:cd3dxz@gmail.com).

Desarrollado por [CA3DXZ](https://www.qrz.com/db/CA3DXZ).
