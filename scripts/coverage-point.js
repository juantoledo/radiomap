/**
 * «¿Qué llega aquí?»: estaciones cuya propagación simulada alcanza un punto del mapa.
 * Datos: data/coverage/ (scripts/build-coverage-tiles.py, se genera en deploy); un cuadro de 0,5° por consulta.
 * Requiere map.js (radiomapStartPick, radiomapShowPointPanel), location-filter.js, station-detail-ui.js, geo-tools.js.
 * Tests de la lógica pura: node scripts/ci/test_coverage_point.js
 */
(function (root) {
  'use strict';

  var NEAR_WITHOUT_MAP_KM = 100;
  var PANEL_TITLE = '¿Qué llega aquí?';

  /** Cuadro y celda de un punto según `index.json`. */
  function locate(index, lat, lon) {
    var row = Math.floor(lat / index.tileDeg);
    var col = Math.floor(lon / index.tileDeg);
    var n = Math.round(index.tileDeg / index.cellDeg);
    var y = Math.min(n - 1, Math.floor(((row + 1) * index.tileDeg - lat) / index.cellDeg));
    var x = Math.min(n - 1, Math.floor((lon - col * index.tileDeg) / index.cellDeg));
    return { tile: row + '_' + col, cell: y * n + x };
  }

  /** Umbral dBm (inferior) de una celda en «A40B3…», o null si no hay señal. */
  function levelAt(runs, cell, levels) {
    var re = /([A-Z])(\d*)/g;
    var m;
    while ((m = re.exec(runs))) {
      cell -= m[2] ? Number(m[2]) : 1;
      if (cell < 0) return m[1] === 'A' ? null : levels[m[1].charCodeAt(0) - 66];
    }
    return null;
  }

  /** Lectura para FM en VHF/UHF con equipo móvil; el ruido y la antena propios pesan tanto como el nivel. */
  function strength(dbm) {
    if (dbm >= -80) return { key: 'strong', label: 'Fuerte' };
    if (dbm >= -100) return { key: 'good', label: 'Buena' };
    return { key: 'weak', label: 'Débil' };
  }

  var api = { locate: locate, levelAt: levelAt, strength: strength };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  var indexPromise = null;
  var tiles = {};
  var current = null; // { lat, lon, dbmBySignal, skipped }
  var marker = null;
  var requestId = 0;

  function fetchJson(name) {
    return fetch('data/coverage/' + name + '.json?v=' + encodeURIComponent(VERSION)).then(function (r) {
      if (!r.ok) throw new Error('data/coverage/' + name + '.json: ' + r.status);
      return r.json();
    });
  }

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetchJson('index');
      indexPromise.catch(function () { indexPromise = null; });
    }
    return indexPromise;
  }

  function loadTile(index, name) {
    if (index.tiles.indexOf(name) < 0) return Promise.resolve({});
    if (!tiles[name]) {
      tiles[name] = fetchJson(name);
      tiles[name].catch(function () { delete tiles[name]; });
    }
    return tiles[name];
  }

  /** Filtros activos sin la distancia: aquí la referencia es el punto tocado. */
  function passesFilters(r, criteria) {
    return nodeMatchesFilterCriteria(r, criteria, null);
  }

  function resultsHtml() {
    var criteria = getFilterCriteria();
    var seen = {};
    var rows = [];
    var hidden = 0;
    var withoutMap = 0;
    NODES.forEach(function (r) {
      if (!radiomapGeo.hasCoords(r)) return;
      var km = haversine(current.lat, current.lon, r.lat, r.lon);
      var ok = passesFilters(r, criteria);
      if (!r.hasPropagation || current.skipped.indexOf(r.signal) >= 0) {
        if (ok && km <= NEAR_WITHOUT_MAP_KM && r.serviceType !== 'broadcast' && r.serviceType !== 'atc') withoutMap++;
        return;
      }
      var dbm = current.dbmBySignal[r.signal];
      if (dbm == null || seen[r.signal]) return;
      if (!ok) { hidden++; return; }
      seen[r.signal] = true;
      rows.push({ node: r, dbm: dbm, km: km });
    });
    rows.sort(function (a, b) { return b.dbm - a.dbm || a.km - b.km; });

    var html = '<p class="coverage-summary">' + (rows.length
      ? '<strong>' + rows.length + (rows.length === 1 ? ' estación llegaría' : ' estaciones llegarían') + '</strong> a este punto.'
      : 'Según la simulación, <strong>ninguna estación</strong> llega a este punto.') +
      (hidden ? ' Los filtros ocultan ' + hidden + ' más.' : '') + '</p>' +
      '<p class="sb-nearme-hint coverage-hint">Estimación experimental según el terreno, en celdas de unos 500 m: no reemplaza probar en el lugar. ' +
      '<a href="propagacion.html" target="_blank" rel="noopener">Cómo se calcula</a>.' +
      (withoutMap ? ' Otras ' + withoutMap + ' a menos de ' + NEAR_WITHOUT_MAP_KM + ' km no tienen simulación y también podrían llegar.' : '') + '</p>';
    return html + rows.map(function (x) {
      var s = strength(x.dbm);
      var deg = radiomapGeo.bearingDeg(current.lat, current.lon, x.node.lat, x.node.lon);
      return buildStationRowHtml(x.node, {
        dist: Math.round(x.km) + ' km',
        note: s.label + ' · al menos ' + String(x.dbm).replace('-', '−') + ' dBm · ' + deg + '° ' + radiomapGeo.compassLabel(deg),
        noteClass: 'coverage-level coverage-level--' + s.key,
        from: 'coverage'
      });
    }).join('');
  }

  function removeMarker() {
    if (marker) marker.remove();
    marker = null;
  }

  function showPanel() {
    radiomapShowPointPanel({
      title: PANEL_TITLE,
      sub: current.lat.toFixed(4) + ', ' + current.lon.toFixed(4) + ' · ' + radiomapGeo.maidenhead(current.lat, current.lon),
      html: resultsHtml(),
      onClose: function () { removeMarker(); current = null; }
    });
  }

  function placeMarker(lat, lon) {
    removeMarker();
    marker = L.marker([lat, lon], {
      icon: L.divIcon({ className: 'coverage-pin', html: '', iconSize: [18, 18], iconAnchor: [9, 9] }),
      zIndexOffset: 900,
      alt: 'Punto consultado'
    }).addTo(window.__radiomapLeafletMap).bindTooltip('Ver qué llega aquí', { direction: 'top' });
    marker.on('click', function () { if (current) showPanel(); });
  }

  function query(lat, lon, source) {
    var id = ++requestId;
    placeMarker(lat, lon);
    if (window.radiomapGaCoveragePoint) radiomapGaCoveragePoint(source);
    loadIndex().then(function (index) {
      var at = locate(index, lat, lon);
      return loadTile(index, at.tile).then(function (tile) {
        if (id !== requestId) return; // se tocó otro punto mientras cargaba
        var dbmBySignal = {};
        Object.keys(tile).forEach(function (signal) {
          var dbm = levelAt(tile[signal], at.cell, index.levels);
          if (dbm !== null) dbmBySignal[signal] = dbm;
        });
        current = { lat: lat, lon: lon, dbmBySignal: dbmBySignal, skipped: index.skipped };
        showPanel();
      });
    }).catch(function (err) {
      if (id !== requestId) return;
      removeMarker();
      if (window.console) console.error(err);
      radiomapToast('No se pudieron cargar los datos de cobertura. Intenta nuevamente.', { error: true });
    });
  }

  var btn = document.getElementById('btn-coverage-point');
  var hint = document.getElementById('coverage-pick-hint');
  var hereBtn = document.getElementById('btn-coverage-here');
  if (!btn || !hint || !hereBtn) return;

  function setPicking(on) {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    hint.hidden = !on;
    hereBtn.hidden = !getNearMeLocation();
  }

  function onPick(lat, lon) {
    radiomapEndPick();
    query(lat, lon, 'tap');
  }

  btn.addEventListener('click', function () {
    if (btn.getAttribute('aria-pressed') === 'true') { radiomapEndPick(); return; }
    // En el teléfono el panel de una estación tapa el mapa que hay que tocar.
    if (window.matchMedia('(max-width: 768px)').matches) closeSidebar();
    radiomapStartPick(onPick, function () { setPicking(false); });
    setPicking(true);
  });
  hereBtn.addEventListener('click', function () {
    var here = getNearMeLocation();
    radiomapEndPick();
    if (here) query(here.lat, here.lon, 'near_me');
  });
  // Clic derecho, o mantener presionado en pantallas táctiles.
  window.__radiomapLeafletMap.on('contextmenu', function (e) {
    radiomapEndPick();
    query(e.latlng.lat, e.latlng.lng, 'long_press');
  });
  window.radiomapFilterListeners.push(function () {
    if (current && radiomapIsPointPanelOpen(PANEL_TITLE)) showPanel();
  });
})(typeof window !== 'undefined' ? window : globalThis);
