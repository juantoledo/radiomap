/**
 * «¿Qué escuché?»: interpreta una frecuencia escrita y busca las estaciones más próximas a ella — lógica pura, sin DOM.
 * Usado por freq-lookup.js. Tests: node scripts/ci/test_freq_match.js
 */
(function (root) {
  'use strict';

  var AM_MAX_KHZ = 1710;
  var HF_MAX_KHZ = 30000;

  /**
   * Texto completo → kHz, o null si no es una frecuencia. «146,735» y «146.735 MHz» = 146735; «7200» = 7200 kHz.
   * Un entero sin unidad sólo vale como kHz (onda media y corta): «146» puede ser una frecuencia a medio escribir.
   */
  function parseKhz(text) {
    var m = /^(\d{1,5})(?:[.,](\d{1,5}))?\s*(khz|mhz|am|fm)?$/i.exec(String(text || '').trim());
    if (!m) return null;
    var value = Number(m[1] + '.' + (m[2] || '0'));
    var unit = (m[3] || '').toLowerCase();
    var inKhz = unit === 'khz' || unit === 'am' || (!unit && (value > 3000 || (!m[2] && value >= 520)));
    if (!unit && !m[2] && !inKhz) return null;
    var khz = Math.round((inKhz ? value : value * 1000) * 100) / 100;
    return khz >= 520 && khz <= 3000000 ? khz : null;
  }

  function isShortwave(khz) {
    return khz > AM_MAX_KHZ && khz <= HF_MAX_KHZ;
  }

  /** Cuánto puede diferir lo que muestra el receptor: paso de canal y error de lectura de cada banda. */
  function toleranceKhz(khz) {
    if (khz <= HF_MAX_KHZ) return 5;
    return khz >= 87500 && khz <= 108000 ? 100 : 25;
  }

  /** «146.735 MHz», «7200 kHz». */
  function formatKhz(khz) {
    if (khz <= HF_MAX_KHZ) return khz + ' kHz';
    var mhz = String(khz / 1000);
    var decimals = (mhz.split('.')[1] || '').length;
    return (decimals < 3 && !(khz >= 87500 && khz <= 108000) ? (khz / 1000).toFixed(3) : mhz) + ' MHz';
  }

  /** La radiodifusión AM se guarda en kHz; todo lo demás en MHz. */
  function nodeKhz(node, key) {
    var v = Number(String(node[key] == null ? '' : node[key]).trim().replace(',', '.'));
    if (!v) return null;
    return String(node.banda || '').trim().toUpperCase() === 'AM' ? v : v * 1000;
  }

  /**
   * Estaciones dentro de la tolerancia, primero la frecuencia más parecida y luego la más cercana.
   * @param {object[]} nodes
   * @param {number} khz
   * @param {function(object): (number|null)} distanceKm
   * @returns {Array<{node: object, side: 'rx'|'tx', diffKhz: number, km: number|null}>} diffKhz = estación − buscada
   */
  function matches(nodes, khz, distanceKm) {
    var tol = toleranceKhz(khz);
    var out = [];
    nodes.forEach(function (node) {
      var best = null;
      ['rx', 'tx'].forEach(function (side) {
        var v = nodeKhz(node, side);
        if (v === null) return;
        var diff = Math.round((v - khz) * 100) / 100;
        if (Math.abs(diff) <= tol && (!best || Math.abs(diff) < Math.abs(best.diffKhz))) {
          best = { node: node, side: side, diffKhz: diff, km: distanceKm(node) };
        }
      });
      if (best) out.push(best);
    });
    return out.sort(function (a, b) {
      return Math.abs(a.diffKhz) - Math.abs(b.diffKhz) ||
        (a.km === null ? Infinity : a.km) - (b.km === null ? Infinity : b.km) ||
        String(a.node.signal).localeCompare(String(b.node.signal), 'es') || 0;
    });
  }

  var api = {
    parseKhz: parseKhz,
    isShortwave: isShortwave,
    toleranceKhz: toleranceKhz,
    formatKhz: formatKhz,
    matches: matches
  };
  root.radiomapFreqMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
