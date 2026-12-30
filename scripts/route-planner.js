/**
 * Route Planner — "Repetidores en ruta"
 * Uses OSRM (open-source routing, no API key) and Nominatim (geocoding).
 * Depends on globals: NODES, radiomapCountry, haversine, escapeHtml, radiomapToast, buildStationRfInlineHtml, buildStationRowHtml.
 * Hooks into map.js via window.__radiomapLeafletMap, __radiomapPickHandler (elegir un punto),
 * __radiomapRouteFilterIdxs (estaciones del corredor) y __radiomapOnFiltersApplied (redibujar la lista).
 */
(function () {
  'use strict';

  /** «fuera de Chile», o el texto genérico con todos los países. */
  function outsideText() {
    var name = radiomapCountry.activeCountryName();
    return name ? 'fuera de ' + name : 'fuera de los países disponibles';
  }

  // ── State ──────────────────────────────────────────────────────
  var pickMode    = null;   // 'from' | 'to' | null
  var fromPoint   = null;   // { lat, lon, name }
  var toPoint     = null;   // { lat, lon, name }
  var routeCoords = null;   // [[lon, lat], ...] from OSRM
  var routeDistM  = 0;      // route length in metres
  var routeDurS   = 0;      // driving time in seconds
  var routeNodes  = null;   // [{ node, distKm, posKm }, ...] hasta MAX_CORRIDOR_KM, en orden de recorrido
  var corridorKm  = 30;
  var routeLayers = null;   // Leaflet LayerGroup: trazado, inicio y fin
  var stationLayer = null;  // Leaflet LayerGroup: estaciones del corredor que pasan los filtros
  var fromPin     = null;   // standalone Leaflet marker for the from point
  var toPin       = null;   // standalone Leaflet marker for the to point
  var loading     = false;

  var MAX_CORRIDOR_KM = 80; // máximo de #route-corridor

  // ── Geometry ───────────────────────────────────────────────────

  /** Distance (km) to the polyline and cumulative km along it to the nearest projection of the point. */
  function projectOnRoute(lat, lon, coords, cumKm) {
    var best = Infinity, bestPos = 0;
    // Grados → km aproximados: buscar el tramo más cercano sin trigonometría y medir con haversine sólo ése.
    var kx = Math.cos(lat * Math.PI / 180);
    var bestSeg = 0, bestT = 0;
    for (var i = 0; i < coords.length - 1; i++) {
      var ax = (coords[i][0] - lon) * kx, ay = coords[i][1] - lat;
      var dx = (coords[i + 1][0] - coords[i][0]) * kx, dy = coords[i + 1][1] - coords[i][1];
      var lenSq = dx * dx + dy * dy;
      var t = lenSq < 1e-14 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
      var px = ax + t * dx, py = ay + t * dy;
      var d = px * px + py * py;
      if (d < best) { best = d; bestSeg = i; bestT = t; }
    }
    var a = coords[bestSeg], b = coords[bestSeg + 1];
    bestPos = cumKm[bestSeg] + bestT * (cumKm[bestSeg + 1] - cumKm[bestSeg]);
    return { distKm: haversine(lat, lon, a[1] + bestT * (b[1] - a[1]), a[0] + bestT * (b[0] - a[0])), posKm: bestPos };
  }

  /** Km acumulados en cada vértice del trazado. */
  function cumulativeKm(coords) {
    var cum = [0];
    for (var i = 1; i < coords.length; i++) {
      cum.push(cum[i - 1] + haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
    }
    return cum;
  }

  // ── API ────────────────────────────────────────────────────────

  function geocode(query, callback) {
    var url = 'https://nominatim.openstreetmap.org/search?format=json&q='
      + encodeURIComponent(query)
      + '&countrycodes=' + radiomapCountry.countriesInScope().join(',').toLowerCase() + '&limit=1';
    fetch(url, { headers: { 'Accept-Language': 'es' } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.length) { callback(new Error('No encontrado')); return; }
        var d = data[0];
        callback(null, {
          lat: parseFloat(d.lat),
          lon: parseFloat(d.lon),
          name: d.display_name.split(',')[0].trim(),
        });
      })
      .catch(callback);
  }

  function reverseGeocode(lat, lon, callback) {
    var url = 'https://nominatim.openstreetmap.org/reverse?format=json&lat=' + lat + '&lon=' + lon;
    fetch(url, { headers: { 'Accept-Language': 'es' } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data) { callback(null, null); return; }
        var addr = data.address || {};
        var name = addr.city || addr.town || addr.village || addr.county
          || (data.display_name || '').split(',')[0].trim();
        callback(null, name || null);
      })
      .catch(function () { callback(null, null); });
  }

  function fetchRoute(from, to, callback) {
    // steps=true gives per-step geometry (dense, follows every curve).
    // overview=false avoids the coarse simplified overview that misses nearby stations.
    var url = 'https://router.project-osrm.org/route/v1/driving/'
      + from.lon + ',' + from.lat + ';'
      + to.lon + ',' + to.lat
      + '?steps=true&overview=false&geometries=geojson';
    fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data.code !== 'Ok' || !data.routes || !data.routes.length) {
          callback(new Error('No se encontró ruta entre esos puntos.')); return;
        }
        var route = data.routes[0];

        // Concatenate all step coordinates into one dense polyline.
        // Each step's last point equals the next step's first point — skip duplicates.
        var coords = [];
        (route.legs || []).forEach(function (leg) {
          (leg.steps || []).forEach(function (step) {
            var pts = (step.geometry && step.geometry.coordinates) || [];
            var start = coords.length > 0 ? 1 : 0; // skip first point if continuing
            for (var i = start; i < pts.length; i++) coords.push(pts[i]);
          });
        });

        if (!coords.length) {
          callback(new Error('La ruta no tiene geometría detallada.')); return;
        }

        callback(null, {
          coords: coords,          // [[lon, lat], ...] dense step-level polyline
          distanceM: route.distance,
          durationS: route.duration,
        });
      })
      .catch(function (e) { callback(e || new Error('Error al consultar la ruta.')); });
  }

  // ── Filter ────────────────────────────────────────────────────

  /** Una vez por ruta: el control de corredor sólo filtra este resultado. */
  function stationsAlongRoute(coords) {
    var cum = cumulativeKm(coords);
    var results = [];
    NODES.forEach(function (node) {
      if (typeof node.lat !== 'number' || typeof node.lon !== 'number') return;
      if (node.serviceType === 'broadcast' || !radiomapCountry.isInCountryScope(node)) return;
      var p = projectOnRoute(node.lat, node.lon, coords, cum);
      if (p.distKm <= MAX_CORRIDOR_KM) results.push({ node: node, distKm: p.distKm, posKm: p.posKm });
    });
    return results.sort(function (a, b) { return a.posKm - b.posKm; });
  }

  /** Limita el mapa a las estaciones del corredor; applyFilters llama luego a renderStations. */
  function applyCorridor() {
    if (!routeNodes) return;
    window.__radiomapRouteFilterIdxs = new Set(routeNodes.filter(function (s) {
      return s.distKm <= corridorKm;
    }).map(function (s) { return s.node._idx; }));
    window.applyFilters({ skipFitBounds: true });
  }

  function durationText(seconds) {
    var min = Math.round(seconds / 60);
    var h = Math.floor(min / 60);
    return h ? h + ' h ' + (min % 60) + ' min' : min + ' min';
  }

  /** Lista y círculos del corredor que además pasan los filtros activos, en orden de recorrido. */
  function renderStations(visibleSet) {
    var m = getLeafletMap();
    if (stationLayer && m) m.removeLayer(stationLayer);
    stationLayer = null;
    var box = document.getElementById('route-results');
    if (!box || !m || !routeNodes) return;
    var shown = routeNodes.filter(function (s) { return visibleSet.has(s.node._idx); });
    var inCorridor = window.__radiomapRouteFilterIdxs.size;
    var hidden = inCorridor - shown.length;

    stationLayer = L.layerGroup(shown.map(function (s) {
      return L.circleMarker([s.node.lat, s.node.lon], {
        radius: 8, color: '#00d4ff', weight: 2, fillColor: '#00d4ff', fillOpacity: 0.25, interactive: true
      }).bindTooltip(
        '<div class="rpt-tooltip-inner">' + escapeHtml(s.node.signal) + '<br>' + buildStationRfInlineHtml(s.node) +
        '<br><span class="rpt-tooltip-meta">' + Math.round(s.posKm) + ' km desde inicio</span></div>',
        { sticky: true, className: 'rpt-tooltip' }
      ).on('click', function () { window.selectRepeater(s.node._idx, 'route_planner'); });
    })).addTo(m);

    var html = '<p class="route-results__summary"><strong>' + Math.round(routeDistM / 1000) + ' km · ' + durationText(routeDurS) + '</strong> · ' +
      shown.length + (shown.length === 1 ? ' estación' : ' estaciones') +
      (hidden ? ' <span class="route-results__hidden">(' + hidden + ' más sin los filtros)</span>' : '') + '</p>';
    if (!inCorridor) {
      html += '<p class="route-results__empty">No hay estaciones a menos de ' + corridorKm + ' km de la ruta. Amplía el corredor.</p>';
    } else if (!shown.length) {
      html += '<p class="route-results__empty">Los filtros activos ocultan todas las estaciones de la ruta.</p>';
    }
    box.innerHTML = html + shown.map(function (s) {
      var d = s.distKm < 10 ? s.distKm.toFixed(1).replace('.', ',') : String(Math.round(s.distKm));
      return buildStationRowHtml(s.node, { dist: 'km ' + Math.round(s.posKm), note: 'a ' + d + ' km de la ruta', from: 'route_planner' });
    }).join('');
    box.hidden = false;
  }

  // ── Map layers ─────────────────────────────────────────────────

  function getLeafletMap() { return window.__radiomapLeafletMap || null; }

  function clearPins() {
    var m = getLeafletMap();
    if (fromPin && m) { m.removeLayer(fromPin); fromPin = null; }
    if (toPin   && m) { m.removeLayer(toPin);   toPin   = null; }
  }

  function clearLayers() {
    var m = getLeafletMap();
    if (routeLayers && m) m.removeLayer(routeLayers);
    routeLayers = null;
    clearPins();
  }

  function placePin(which, lat, lon, name) {
    var m = getLeafletMap();
    if (!m || !window.L) return;
    if (which === 'from') {
      if (fromPin) m.removeLayer(fromPin);
      fromPin = L.marker([lat, lon], {
        icon: buildPinIcon('route-pin--from', 'location_on'),
        title: name || '',
        zIndexOffset: 500,
      }).addTo(m);
    } else {
      if (toPin) m.removeLayer(toPin);
      toPin = L.marker([lat, lon], {
        icon: buildPinIcon('route-pin--to', 'location_on'),
        title: name || '',
        zIndexOffset: 500,
      }).addTo(m);
    }
  }

  function buildPinIcon(cls, symbol) {
    return window.L && L.divIcon({
      className: 'route-pin ' + cls,
      html: '<span class="material-symbols-outlined" aria-hidden="true">' + symbol + '</span>',
      iconSize: [28, 28],
      iconAnchor: [14, 24],
    });
  }

  function drawRoute() {
    clearLayers();
    var m = getLeafletMap();
    if (!m || !window.L || !routeCoords) return;

    var latlngs = routeCoords.map(function (c) { return [c[1], c[0]]; });
    var polyline = L.polyline(latlngs, { color: '#00d4ff', weight: 5, opacity: 0.80 });

    var fromMarker = L.marker([fromPoint.lat, fromPoint.lon], {
      icon: buildPinIcon('route-pin--from', 'location_on'),
      title: fromPoint.name,
      zIndexOffset: 500,
    });
    fromPin = fromMarker;
    var toMarker = L.marker([toPoint.lat, toPoint.lon], {
      icon: buildPinIcon('route-pin--to', 'location_on'),
      title: toPoint.name,
      zIndexOffset: 500,
    });
    toPin = toMarker;

    routeLayers = L.layerGroup([polyline, fromMarker, toMarker]).addTo(m);
    fitRoute(polyline.getBounds());
  }

  /** Encuadra la ruta en la parte del mapa que no tapan la barra ni el panel (abajo en el teléfono, a la izquierda si no). */
  function fitRoute(bounds) {
    var m = getLeafletMap();
    var panel = document.getElementById('route-panel');
    var narrow = window.innerWidth <= 768;
    m.fitBounds(bounds, {
      paddingTopLeft: [narrow ? 16 : panel.offsetWidth + 16, getToolbarHeight() + 16],
      paddingBottomRight: [16, narrow ? panel.offsetHeight + 16 : 16],
      maxZoom: 13
    });
  }

  // ── Pick mode ──────────────────────────────────────────────────

  function setPickMode(mode) {
    pickMode = mode;
    if (mode) window.__radiomapPickHandler = handleMapClick;
    else if (window.__radiomapPickHandler === handleMapClick) window.__radiomapPickHandler = null;
    var mapEl = document.getElementById('map');
    if (mapEl) mapEl.classList.toggle('route-pick-cursor', !!mode);
    var hint = document.getElementById('route-pick-hint');
    if (hint) {
      if (mode) {
        hint.textContent = mode === 'from'
          ? 'Haz clic en el mapa para indicar el punto de inicio'
          : 'Haz clic en el mapa para indicar el punto de destino';
        hint.removeAttribute('hidden');
      } else {
        hint.setAttribute('hidden', '');
      }
    }
    var btnFrom = document.getElementById('btn-route-pick-from');
    var btnTo   = document.getElementById('btn-route-pick-to');
    if (btnFrom) btnFrom.setAttribute('aria-pressed', mode === 'from' ? 'true' : 'false');
    if (btnTo)   btnTo.setAttribute('aria-pressed', mode === 'to'   ? 'true' : 'false');
  }

  /** map.js lo llama con el punto tocado mientras se elige inicio o destino. */
  function handleMapClick(lat, lon) {
    if (!pickMode) return;
    if (!radiomapCountry.isPointInScope(lat, lon)) {
      var hint = document.getElementById('route-pick-hint');
      if (hint) {
        var prev = hint.textContent;
        hint.textContent = 'Punto ' + outsideText() + '.';
        hint.removeAttribute('hidden');
        setTimeout(function () { hint.textContent = prev; }, 2000);
      }
      return; // keep pick mode active
    }
    var mode = pickMode;
    setPickMode(null);

    var nameDefault = lat.toFixed(3) + ', ' + lon.toFixed(3);
    var pt = { lat: lat, lon: lon, name: nameDefault };
    var inputId = mode === 'from' ? 'route-from' : 'route-to';
    var inputEl = document.getElementById(inputId);
    if (inputEl) inputEl.value = nameDefault;

    if (mode === 'from') {
      fromPoint = pt;
      placePin('from', lat, lon, nameDefault);
      if (!toPoint) setPickMode('to');
    } else {
      toPoint = pt;
      placePin('to', lat, lon, nameDefault);
    }

    // Best-effort reverse geocode to update the place name on the pin and input
    reverseGeocode(lat, lon, function (err, name) {
      if (!name) return;
      pt.name = name;
      var el = document.getElementById(inputId);
      if (el && el.value === nameDefault) el.value = name;
      var pin = mode === 'from' ? fromPin : toPin;
      if (pin) pin.setTooltipContent(name);
    });
  }

  // ── Resolve points (geocode if text only) ─────────────────────

  function resolvePoint(which, callback) {
    var inputId = which === 'from' ? 'route-from' : 'route-to';
    var stored  = which === 'from' ? fromPoint : toPoint;
    var inputEl = document.getElementById(inputId);
    var text    = inputEl ? inputEl.value.trim() : '';

    if (stored) { callback(null, stored); return; }
    if (!text)  { callback(new Error('Ingresa o selecciona el punto de ' + (which === 'from' ? 'inicio' : 'destino') + '.')); return; }

    geocode(text, function (err, pt) {
      var country = radiomapCountry.activeCountryName();
      if (err || !pt) { callback(new Error('No se encontró «' + text + '»' + (country ? ' en ' + country : '') + '.')); return; }
      if (!radiomapCountry.isPointInScope(pt.lat, pt.lon)) { callback(new Error('«' + text + '» está ' + outsideText() + '.')); return; }
      if (which === 'from') { fromPoint = pt; } else { toPoint = pt; }
      if (inputEl) inputEl.value = pt.name;
      placePin(which, pt.lat, pt.lon, pt.name);
      callback(null, pt);
    });
  }

  // ── Calculate ─────────────────────────────────────────────────

  function setLoading(on) {
    loading = on;
    var btn = document.getElementById('btn-route-calculate');
    if (!btn) return;
    btn.disabled = on;
    btn.textContent = on ? 'Calculando…' : 'Calcular ruta';
  }

  function fail(err) {
    setLoading(false);
    radiomapToast(err.message, { error: true });
  }

  function calculate() {
    if (loading) return;
    setLoading(true);

    resolvePoint('from', function (err, from) {
      if (err) { fail(err); return; }
      resolvePoint('to', function (err2, to) {
        if (err2) { fail(err2); return; }
        fetchRoute(from, to, function (err3, result) {
          if (err3) { fail(err3); return; }
          setLoading(false);
          routeCoords = result.coords;
          routeDistM  = result.distanceM;
          routeDurS   = result.durationS;
          routeNodes  = stationsAlongRoute(routeCoords);
          applyCorridor(); // antes de encuadrar: la lista cambia el alto del panel
          drawRoute();
        });
      });
    });
  }

  // ── Clear ────────────────────────────────────────────────────

  function clearAll() {
    fromPoint = toPoint = routeCoords = routeNodes = null;
    routeDistM = routeDurS = 0;
    setPickMode(null);
    clearLayers();
    var m = getLeafletMap();
    if (stationLayer && m) m.removeLayer(stationLayer);
    stationLayer = null;
    var box = document.getElementById('route-results');
    if (box) { box.innerHTML = ''; box.hidden = true; }
    // Restore all map markers
    if (window.__radiomapRouteFilterIdxs) {
      window.__radiomapRouteFilterIdxs = null;
      window.applyFilters();
    }
    var ids = ['route-from', 'route-to'];
    ids.forEach(function (id) { var el = document.getElementById(id); if (el) el.value = ''; });
    var corridorEl = document.getElementById('route-corridor');
    var corridorValEl = document.getElementById('route-corridor-value');
    if (corridorEl) corridorEl.value = 30;
    if (corridorValEl) corridorValEl.textContent = '30 km';
    corridorKm = 30;
  }

  // ── Panel open / close ────────────────────────────────────────

  function getToolbarHeight() {
    var host = document.querySelector('.radiomap-toolbar-host');
    return host ? host.offsetHeight : 0;
  }

  function openPanel() {
    var panel = document.getElementById('route-panel');
    if (!panel) return;
    // On desktop: slide in from left below the toolbar; on mobile: CSS handles it as a bottom sheet
    if (window.innerWidth > 768) {
      panel.style.top = getToolbarHeight() + 'px';
    } else {
      panel.style.top = '';
    }
    panel.removeAttribute('hidden');
    panel.setAttribute('aria-hidden', 'false');
    window.__radiomapRoutePanelOpen = true;
    if (typeof window.closeSidebar === 'function') window.closeSidebar();
    var btn = document.getElementById('btn-route-toggle');
    if (btn) btn.setAttribute('aria-pressed', 'true');
    var fromInput = document.getElementById('route-from');
    if (fromInput) fromInput.focus();
  }

  function closePanel() {
    var panel = document.getElementById('route-panel');
    if (!panel) return;
    panel.setAttribute('hidden', '');
    panel.setAttribute('aria-hidden', 'true');
    window.__radiomapRoutePanelOpen = false;
    var btn = document.getElementById('btn-route-toggle');
    if (btn) btn.setAttribute('aria-pressed', 'false');
    clearAll();
  }

  // ── Wire ──────────────────────────────────────────────────────

  function wire() {
    var applyCorridorSoon = debounce(applyCorridor, 80);
    window.__radiomapOnFiltersApplied = renderStations;
    var btnToggle = document.getElementById('btn-route-toggle');
    if (btnToggle) {
      btnToggle.addEventListener('click', function () {
        var panel = document.getElementById('route-panel');
        if (!panel || panel.hidden) {
          openPanel();
        } else {
          closePanel();
        }
      });
    }

    var btnClose = document.getElementById('btn-route-panel-close');
    if (btnClose) btnClose.addEventListener('click', closePanel);

    var btnFrom = document.getElementById('btn-route-pick-from');
    if (btnFrom) {
      btnFrom.addEventListener('click', function () {
        setPickMode(pickMode === 'from' ? null : 'from');
      });
    }

    var btnTo = document.getElementById('btn-route-pick-to');
    if (btnTo) {
      btnTo.addEventListener('click', function () {
        setPickMode(pickMode === 'to' ? null : 'to');
      });
    }

    var corridorEl = document.getElementById('route-corridor');
    var corridorValEl = document.getElementById('route-corridor-value');
    if (corridorEl) {
      corridorEl.addEventListener('input', function () {
        corridorKm = parseInt(this.value, 10);
        if (corridorValEl) corridorValEl.textContent = corridorKm + ' km';
        applyCorridorSoon();
      });
    }

    var btnCalc = document.getElementById('btn-route-calculate');
    if (btnCalc) btnCalc.addEventListener('click', calculate);

    var btnClear = document.getElementById('btn-route-clear');
    if (btnClear) btnClear.addEventListener('click', clearAll);

    // Enter in text inputs triggers calculate; typing clears the saved geocoded point
    ['route-from', 'route-to'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); calculate(); return; }
        if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete') {
          if (id === 'route-from') fromPoint = null; else toPoint = null;
        }
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }
})();
