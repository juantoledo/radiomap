/**
 * «Seguir» (mapa): con «Cerca de mí» activo, mantiene la posición al día mientras te mueves y lista lo más cercano.
 * Requiere map.js (radiomapSetUserPosition, radiomapShowPointPanel, radiomapFilterListeners), location-filter.js.
 */
(function () {
  'use strict';

  /** Moverse menos que esto no cambia qué hay cerca, y redibujar gasta batería. */
  var MIN_MOVE_KM = 0.25;
  var MAX_ROWS = 25;
  var PANEL_TITLE = 'Cerca de ti';

  var btn = document.getElementById('btn-follow-me');
  var map = window.__radiomapLeafletMap;
  if (!btn || !map || !navigator.geolocation) return;

  var following = false;
  var watchId = null;
  var recentre = false; // hasta que la persona mueve el mapa
  var warned = false;

  function sync() {
    btn.hidden = !getNearMeLocation();
    btn.setAttribute('aria-pressed', following ? 'true' : 'false');
    btn.querySelector('.map-float-btn__text').textContent = following ? 'Siguiendo' : 'Seguir';
  }

  function panelHtml(here) {
    var nearest = getVisibleNodeIndices().map(function (i) { return NODES[i]; }).filter(radiomapGeo.hasCoords).map(function (r) {
      return { node: r, km: haversine(here.lat, here.lon, r.lat, r.lon) };
    }).sort(function (a, b) { return a.km - b.km; }).slice(0, MAX_ROWS);
    if (!nearest.length) return '<p class="sb-nearme-hint">No hay estaciones cerca con los filtros activos.</p>';
    return nearest.map(function (x) {
      var deg = radiomapGeo.bearingDeg(here.lat, here.lon, x.node.lat, x.node.lon);
      return buildStationRowHtml(x.node, {
        dist: x.km < 10 ? x.km.toFixed(1).replace('.', ',') + ' km' : Math.round(x.km) + ' km',
        note: deg + '° ' + radiomapGeo.compassLabel(deg),
        from: 'near_me'
      });
    }).join('');
  }

  function showPanel() {
    var here = getNearMeLocation();
    radiomapShowPointPanel({
      title: PANEL_TITLE,
      sub: 'Se actualiza mientras te mueves',
      html: panelHtml(here),
      onClose: function () {}
    });
  }

  function onPosition(pos) {
    var lat = pos.coords.latitude;
    var lon = pos.coords.longitude;
    var last = getNearMeLocation();
    if (!following || !last || haversine(last.lat, last.lon, lat, lon) < MIN_MOVE_KM) return;
    radiomapSetUserPosition(lat, lon);
    if (recentre) map.panTo([lat, lon]);
  }

  function onError(err) {
    if (err.code === 3) return; // sin señal por un rato: watchPosition sigue intentando
    if (err.code === 1) stop();
    if (warned) return;
    warned = true;
    if (window.radiomapGaGeolocationError) radiomapGaGeolocationError(err.code === 1 ? 'denied' : 'unavailable');
    radiomapToast(err.code === 1 ? 'Sin permiso para usar tu ubicación.' : 'Se perdió tu ubicación. Se sigue intentando.', { error: true });
  }

  function watch() {
    if (watchId === null) watchId = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  function unwatch() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function start() {
    var here = getNearMeLocation();
    following = recentre = true;
    warned = false;
    watch();
    map.setView([here.lat, here.lon], Math.max(map.getZoom(), 10));
    showPanel();
    sync();
  }
  function stop() {
    following = false;
    unwatch();
    sync();
  }

  btn.addEventListener('click', function () {
    if (following) stop(); else start();
    if (window.radiomapGaFollowToggle) radiomapGaFollowToggle(following ? 'on' : 'off');
  });
  map.on('dragstart', function () { recentre = false; });
  document.addEventListener('visibilitychange', function () {
    if (!following) return;
    if (document.hidden) unwatch(); else watch();
  });
  // Se aplica al activar o quitar «Cerca de mí», al limpiar los filtros y con cada posición nueva.
  window.radiomapFilterListeners.push(function () {
    if (following && !getNearMeLocation()) stop();
    if (following && radiomapIsPointPanelOpen(PANEL_TITLE)) showPanel();
    sync();
  });
  sync();
})();
