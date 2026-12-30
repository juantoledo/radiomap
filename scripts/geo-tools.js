/**
 * Rumbo, rosa de los vientos, locator Maidenhead y enlace «Cómo llegar» — lógica pura, sin DOM.
 * Usado por station-detail-ui.js (detalle) y coverage-point.js. Tests: node scripts/ci/test_geo_tools.js
 */
(function (root) {
  'use strict';

  var COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];

  function hasCoords(p) {
    return !!p && typeof p.lat === 'number' && typeof p.lon === 'number' && !isNaN(p.lat) && !isNaN(p.lon);
  }

  /** Rumbo inicial de A a B en grados enteros (0–359) respecto del norte verdadero, no del magnético. */
  function bearingDeg(aLat, aLon, bLat, bLon) {
    var rad = Math.PI / 180;
    var dLon = (bLon - aLon) * rad;
    var y = Math.sin(dLon) * Math.cos(bLat * rad);
    var x = Math.cos(aLat * rad) * Math.sin(bLat * rad) - Math.sin(aLat * rad) * Math.cos(bLat * rad) * Math.cos(dLon);
    return Math.round(Math.atan2(y, x) / rad + 360) % 360;
  }

  function compassLabel(deg) {
    return COMPASS[Math.round(deg / 22.5) % 16];
  }

  /** Locator Maidenhead de 6 caracteres («FF46pn»); '' si las coordenadas no son válidas. */
  function maidenhead(lat, lon) {
    if (!hasCoords({ lat: lat, lon: lon }) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return '';
    var x = Math.min(lon + 180, 359.999999);
    var y = Math.min(lat + 90, 179.999999);
    var A = 65, a = 97;
    return String.fromCharCode(A + Math.floor(x / 20), A + Math.floor(y / 10)) +
      Math.floor((x % 20) / 2) + Math.floor(y % 10) +
      String.fromCharCode(a + Math.floor((x % 2) * 12), a + Math.floor((y % 1) * 24));
  }

  /**
   * Google Maps hasta la estación, o ''. Los nodos Echolink y las ubicaciones aproximadas pueden ser la casa de
   * una persona, y un canal símplex no tiene un sitio al que ir: no se ofrece cómo llegar.
   */
  function directionsUrl(r) {
    if (r.rx && Number(r.rx) === Number(r.tx)) return '';
    if (!hasCoords(r) || r.isEcholink || /ubicaci[oó]n aproximada/i.test(r.notes || '')) return '';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + r.lat.toFixed(5) + ',' + r.lon.toFixed(5);
  }

  var api = {
    hasCoords: hasCoords,
    bearingDeg: bearingDeg,
    compassLabel: compassLabel,
    maidenhead: maidenhead,
    directionsUrl: directionsUrl
  };
  root.radiomapGeo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
