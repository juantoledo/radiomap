# Datos — Cobertura Radial Chile

Archivos de datos para el mapa y la lista de repetidoras.

---

## Archivos

| Archivo | Descripción |
|---------|-------------|
| `curated_stations.csv` | Fuente de verdad. Listado de repetidoras curado. |
| `countries.json` | Registro de países: regiones con color y orden, etiquetas, límites, zona horaria. Ver [«Países»](#países). |
| `data.js` | Generado desde ambos. Contiene `NODES`, `VERSION` y `COUNTRIES`. |

---

## Origen y curación

Los datos parten de **registros públicos de regulación** del espectro en Chile (SUBTEL) y Argentina (ENACOM) y pueden curarse en `curated_stations.csv` para corregir errores (coordenadas, frecuencias, nombres, etc.).

Adicionalmente, el workflow [`sync-node-sources.yml`](../.github/workflows/sync-node-sources.yml) corre a diario (y manualmente vía `workflow_dispatch`): por cada `name,url,country` listado en [`.github/sync-sources.csv`](../.github/sync-sources.csv) (ej. Red Chile, RCDR), renderiza esa URL, usa Claude ([`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action), prompt en [`.github/prompts/sync-node-sources.md`](../.github/prompts/sync-node-sources.md)) para proponer altas/cambios en las filas de esa red (matching por `nombre`/`conference`), valida la estructura con `scripts/ci/validate-csv.py`, y abre un único **pull request** combinado (nunca hace push directo a `main`). Todo cambio propuesto por el bot requiere revisión humana antes de mergear. **Para agregar una fuente nueva, basta con agregar una fila a `.github/sync-sources.csv`.** Requiere el secret `ANTHROPIC_API_KEY`; el paso pasa `github_token` explícitamente para que `claude-code-action` use el token del propio workflow en vez de requerir la Claude Code GitHub App instalada en el repo.

### Argentina (ENACOM)

Las repetidoras de Argentina vienen del listado del registro público de ENACOM (mayo de 2026, 258 repetidoras). Se importan con `python scripts/import-enacom-repeaters.py <listado.xlsx>` (requiere `openpyxl`, solo en local), que agrega las que falten sin tocar las ya publicadas e informa las correcciones que aplica. El `.xlsx` va en `external_raw_sources/`, que está en `.gitignore`: **no subirlo**, contiene domicilios particulares.

**Privacidad:** de los titulares **particulares** se publican indicativo, nombre, localidad y provincia. No se publica su domicilio (solo cerros, rutas o parajes sin número) y las coordenadas se redondean a 2 decimales (~1 km), con la nota «Ubicación aproximada.». Las filas de radio clubes van completas. Mantener esta regla al editar a mano o al agregar otra fuente.

### Perú

Las repetidoras de Lima (`OA4O R1`, `R2`, `R3` y `UHF`) vienen de la [página del Radio Club Peruano](https://www.oa4o.pe/repetidoras/). El club no publica los emplazamientos: las coordenadas son las de su sede, a 2 decimales, y así lo dicen sus notas. Corregirlas cuando se confirmen.

### Licencia de los datos

Los hechos base (indicativos, frecuencias, coordenadas de registro) provienen de registros públicos de la SUBTEL y de ENACOM y no son propiedad de este proyecto. La **compilación curada y enriquecida** en `curated_stations.csv` (correcciones, notas, campos DMR/Echolink, datos de propagación, etc.) está cubierta por la licencia del repositorio — ver [`LICENSE`](../LICENSE) en la raíz (CC BY-NC-SA 4.0: uso libre con atribución, sin fines comerciales sin permiso previo).

---

## Pipeline

`data.js` se genera automáticamente con:

```bash
python scripts/csv-to-datajs.py
```

El script lee `curated_stations.csv` y produce `data.js`. Se ejecuta en CI antes del deploy. Incrusta metadatos de **mapas de propagación** (`hasPropagation`, `propagationPgw`, `propagationDcf` opcional) cuando existen en `data/propagation/<señal>/`.

Tras editar el CSV en local, conviene regenerar `data.js` antes de probar la app.

---

## Mapas de propagación (`data/propagation/`)

Por estación, carpeta `data/propagation/<señal>/` con **`{señal}.png`** + **`{señal}.pgw`** (WorldFile); opcional **`{señal}.dcf`** (paleta dBm para la leyenda flotante). El generador incrusta `hasPropagation`, `propagationPgw` y `propagationDcf` cuando existen.

- **Motor** — [Signal-Server](https://github.com/juantoledo/Signal-Server) (fork/ajustes del proyecto).
- **Elevación** — Típicamente **SRTM** (NASA SRTM, distribuido por [OpenTopography](https://www.opentopography.org/)); la cita exacta figura en [`propagacion.html`](../propagacion.html).
- **Estado** — Funcionalidad **experimental**: la calidad depende de los datos de TX/antena en el CSV, de los umbrales dBm/colores y de la configuración del motor; puede refinarse con el tiempo.
- **Documentación** — Texto orientado al usuario y limitaciones: [`propagacion.html`](../propagacion.html). Detalle para quien mantiene el repo: [`data/propagation/README.md`](propagation/README.md).

Los `README.md` dentro de cada carpeta de señal documentan corridas concretas (parámetros, fechas); no sustituyen la página anterior.

---

## Formato de curated_stations.csv

### Columnas (orden del encabezado)

| Columna | Descripción |
|---------|-------------|
| `signal` | Indicativo de la estación / repetidor. |
| `nombre` | Club, titular o red (ej. «Radio Club de Concepción», «Red Chile - Temuco»). |
| `comuna` | Comuna. |
| `ubicacion` | Lugar o referencia de emplazamiento. |
| `lat`, `lon` | Latitud y longitud (grados decimales). |
| `potencia`, `ganancia` | Potencia (W) y ganancia de antena según registro (datos; el mapa no deriva de ellos un radio por estación). |
| `banda` | Banda de servicio (ej. `VHF/FM`, `UHF/FM`). |
| `rx`, `tx` | Frecuencias de recepción y transmisión (MHz). |
| `tono` | Tono subaudible / DCS si aplica. |
| `country` | País: código ISO 3166-1 alfa-2 en mayúsculas (`CL`), registrado en `countries.json`. Vacío **sólo** con `region` = `GLOBAL`. |
| `region` | Región, exactamente como figura para ese país en `countries.json`. `NACIONAL` = redes de alcance nacional y estaciones móviles (con país). `GLOBAL` = canales internacionales (CB, FRS, PMR446, frecuencias de encuentro), sin país y visibles en todos; distintos de `ATC — NACIONAL (Chile)`, reservado para frecuencias aeronáuticas ATC de alcance nacional. |
| `otorga`, `vence` | Fechas de otorgamiento y vencimiento de la autorización. |
| `isEcholink` | `1`, `true` o `yes` = nodo Echolink; vacío u otro = no. |
| `conference` | Nombre de la **conferencia o red** (Echolink, DMR u otro): ej. `Red Chile`, `RCDR`, `SUR`, `Zona DMR CL`. Vacío si no aplica. |
| `isDMR` | `1`, `true` o `yes` = estación / repetidor DMR; vacío u otro = no. |
| `serviceType` | Servicio / icono especial en mapa y lista: `atc` (ATC / aeronáutico), `fire` (bomberos), `ambulance` (ambulancia / emergencia médica), `sea` (marítimo / costa), `broadcast` (radiodifusión AM/FM). **Un valor como máximo**; vacío = repetidor genérico. En `data.js` se deriva `isAir === true` cuando `serviceType` es `atc` (compatibilidad con propagación y filtros). Las estaciones `broadcast` se excluyen de toda exportación (CSV genérico y formatos de radio) — ver `scripts/export-csv.js` y `scripts/exporter/`. |
| `color` | Código o etiqueta de **color** (CC) DMR. Vacío si no aplica. Varios valores: **separar con espacio** (ej. `1`). |
| `slot` | **Slot** de tiempo DMR. Varios slots: **solo espacios** (ej. `1 2`), sin «y». |
| `tg` | **Talkgroups** DMR. Varios TG: **solo espacios** (ej. `730 7300444 7301`), sin guiones. Sin filtro dedicado en la app. |
| `website` | URL pública del club o red asociada a esa fila (ver abajo). |
| `notes` | Notas libres de curación (texto). Vacío si no aplica. En la app solo se muestran en el **detalle de estación** (lista) cuando hay contenido; entran en búsqueda y en la exportación CSV. |
| `labels` | Identificadores internos (texto). Varios valores: **solo espacios** entre tokens (ej. `red-a demo`). No son filtros en la UI; entran en **búsqueda** por texto, exportación CSV, y se muestran en detalle de estación (lista) y panel lateral del mapa si hay contenido. |

### `isEcholink` y `conference`

- **`isEcholink`**: valor verdadero con `1`, `true` o `yes` (insensible a mayúsculas).
- **`conference`**: texto libre para agrupar nodos de la misma conferencia o red (no solo Echolink: también DMR, p. ej. red [Zona DMR CL](https://zonadmr.cl/nodos/)).

### Logos de las conferencias

[`conferences.json`](conferences.json) indica de dónde sale el logo de cada conferencia (`page` y `pick`: `og:image` o un fragmento del `src` de la imagen) y qué archivo de [`images/conferences/`](../images/conferences/) lo guarda. La clave es el valor exacto de `conference`. Se ven en el detalle, en las filas de la lista y en las fichas.

- **Actualizar:** `python scripts/fetch-conference-logos.py` (o `--only "RCDR"`; requiere Pillow), revisar las imágenes y correr `python scripts/csv-to-datajs.py`. Si un sitio falla, se conserva el logo anterior.
- **Agregar:** una línea nueva con `logo`, `page` y `pick`, y los mismos pasos.
- **Sin logo:** Sistema Interconectado CE2RPE, porque su única página está en QRZ.com, que no admite acceso automático.

Los logos pertenecen a cada red y se usan sólo para identificarla; no los cubre la licencia de este repositorio. Si una red pide retirar el suyo, se borra su entrada y su archivo.

### `isDMR`, `color`, `slot` y `tg`

- **`isDMR`**: misma convención booleana que `isEcholink`.
- **`color`**, **`slot`** y **`tg`**: texto libre; en la interfaz se muestran como **chips** separando por espacios. Participan en la **búsqueda** y en la exportación CSV. Si `isDMR` está vacío, suelen dejarse vacíos.

### `website` — sitio web del club o red

Columna opcional. Si está vacía, la interfaz no muestra enlace junto a la señal.

**Formato**

- Una sola URL absoluta por celda, preferentemente **HTTPS**.
- Sin espacios; sin comillas en el CSV salvo que el propio CSV las exija por el contenido del campo.
- Ejemplos: `https://www.ce5ja.cl`, `https://www.qrz.com/db/CE4BZI`.

**Criterios de curación**

1. **Titular único** — La URL debe corresponder al **club o red** del campo `nombre` (mismo titular para todas las filas de ese club cuando comparten web).
2. **Fuente oficial o reconocida** — Priorizar el sitio del propio radio club (dominio `.cl` habitual), página institucional o, si no existe web propia, un perfil estable (**p. ej. QRZ**) vinculado al indicativo del club.
3. **Redes Echolink** — Para nodos bajo una red nacional (ej. «Red Chile», «RCDR», «Conferencia Sur»), usar la URL oficial de esa red si está publicada y es mantenida.
4. **Una URL por criterio** — No rellenar con buscadores, agregadores genéricos ni enlaces rotos; si no hay URL fiable, dejar vacío.
5. **Coherencia** — Misma base de datos que el resto del CSV: si cambia el dominio del club, actualizar todas las filas de ese titular.

**Uso en la aplicación**

- En mapa y lista solo se enlazan URLs **`http:`** o **`https:`** validadas en el cliente.
- El campo participa en la **búsqueda por texto** y se incluye en la **exportación CSV** desde la app.
- Los campos DMR (`isDMR`, `color`, `slot`, `tg`): el **tipo** DMR se elige en el mismo desplegable que Echolink/radioclubes; `color`, `slot` y `tg` entran en **búsqueda** y **exportación CSV**, sin filtros dedicados (tampoco en enlaces compartidos). La columna **`conference`** tiene filtro y parámetro de URL `conference` (enlaces antiguos pueden usar `echolinkConference`).

---

## Países

El país es el nivel superior de la app: el visitante ve uno a la vez (o «Todos los países»), más los canales `GLOBAL`. El selector aparece solo cuando hay estaciones de más de un país.

`scripts/ci/validate-csv.py` (corre en el deploy y en el bot) exige: país registrado, región propia de ese país, coordenadas dentro de `bounds` y que una misma `signal` no se repita entre países (es la clave de `?signal=`, de las carpetas de propagación y de la API).

### Agregar un país

1. **Registro** — entrada nueva en `countries.json`, con la misma forma que `CL`:
   - `name`; `regionLabel`, `regionLabelPlural`, `regionAllLabel` («Provincia», «provincias», «Todas las provincias»); `localityLabel` («Localidad»).
   - `timeZone` (IANA; si hay varias, la de la capital): hora local en Onda corta.
   - `view` (encuadre inicial del mapa) y `bounds` (límites de validación y del planificador de ruta), ambos `[[sur, oeste], [norte, este]]`.
   - `regions`: `{ name, color }` en el orden en que deben listarse. Incluir `NACIONAL` si habrá redes nacionales.
   - Bandera del selector: `images/flags/{código en minúsculas}.svg`, proporción 3:2 (los emoji de bandera no se ven en Windows).
2. **Estaciones** — filas en `curated_stations.csv` con ese `country`. Donde el indicativo no sea único (ATC, canales), distinguir la `signal` (p. ej. con el código OACI).
3. **Regenerar y validar** — `python scripts/ci/validate-csv.py` y `python scripts/csv-to-datajs.py`; revisar mapa, lista y estadísticas con el selector.
4. **Opcional** — fuentes del bot en `.github/sync-sources.csv` (columna `country`), y búsqueda por localidad: agregar lugares a `comunas.js` con `country` (sin él se consideran de Chile).
5. **Textos** — nombrar el país nuevo en títulos, descripciones, Open Graph/JSON-LD, `manifest.json` y la ayuda (`help.js`), que hoy dicen «Chile, Argentina y Perú».

---

## Referencia rápida de columnas (una línea)

`signal`, `nombre`, `comuna`, `ubicacion`, `lat`, `lon`, `potencia`, `ganancia`, `banda`, `rx`, `tx`, `tono`, `country`, `region`, `otorga`, `vence`, `isEcholink`, `conference`, `isDMR`, `serviceType`, `color`, `slot`, `tg`, `website`, `notes`.
