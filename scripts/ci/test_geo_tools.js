#!/usr/bin/env node
/** Tests de rumbo, locator y «Cómo llegar» (scripts/geo-tools.js). Uso: node scripts/ci/test_geo_tools.js */
'use strict';

var path = require('path');
var assert = require('assert');
var geo = require(path.join(__dirname, '..', 'geo-tools.js'));

var failures = 0;
function check(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}

check('rumbo: puntos cardinales y Santiago–Valparaíso', function () {
  assert.strictEqual(geo.bearingDeg(0, 0, 1, 0), 0);
  assert.strictEqual(geo.bearingDeg(0, 0, 0, 1), 90);
  assert.strictEqual(geo.bearingDeg(0, 0, -1, 0), 180);
  assert.strictEqual(geo.bearingDeg(0, 0, 0, -1), 270);
  var b = geo.bearingDeg(-33.45, -70.66, -33.04, -71.6);
  assert.ok(b >= 295 && b <= 300, String(b));
  assert.strictEqual(geo.compassLabel(b), 'ONO');
});
check('rumbo: nunca 360', function () {
  assert.strictEqual(geo.bearingDeg(0, 0, 1, -0.001), 0);
});
check('rosa de los vientos en español', function () {
  assert.deepStrictEqual([0, 11, 12, 90, 225, 270, 315, 349, 359].map(geo.compassLabel), ['N', 'N', 'NNE', 'E', 'SO', 'O', 'NO', 'N', 'N']);
});
check('locator: referencias conocidas y extremos', function () {
  assert.strictEqual(geo.maidenhead(48.14666, 11.60833), 'JN58td'); // Múnich
  assert.strictEqual(geo.maidenhead(-34.91, -56.21166), 'GF15vc'); // Montevideo
  assert.strictEqual(geo.maidenhead(90, 180), 'RR99xx');
  assert.strictEqual(geo.maidenhead(-90, -180), 'AA00aa');
  assert.strictEqual(geo.maidenhead(NaN, 1), '');
  assert.strictEqual(geo.maidenhead(null, null), '');
});
check('cómo llegar: nunca a nodos Echolink ni ubicaciones aproximadas', function () {
  var r = { lat: -33.4, lon: -70.5, notes: '' };
  assert.ok(geo.directionsUrl(r).indexOf('destination=-33.40000,-70.50000') > 0);
  assert.strictEqual(geo.directionsUrl(Object.assign({}, r, { isEcholink: true })), '');
  assert.strictEqual(geo.directionsUrl(Object.assign({}, r, { notes: 'Titular: particular. Ubicación aproximada.' })), '');
  assert.strictEqual(geo.directionsUrl(Object.assign({}, r, { rx: '146.520', tx: '146.52' })), '');
  assert.strictEqual(geo.directionsUrl({ lat: null, lon: null }), '');
});
check('datos publicados: ninguna estación aproximada ofrece cómo llegar', function () {
  var src = require('fs').readFileSync(path.join(__dirname, '..', '..', 'data', 'data.js'), 'utf8');
  var nodes = new Function(src + ';return NODES;')();
  var approx = nodes.filter(function (n) { return /aproximad/i.test(n.notes || ''); });
  assert.ok(approx.length > 0);
  approx.forEach(function (n) { assert.strictEqual(geo.directionsUrl(n), '', n.signal); });
});

process.exit(failures ? 1 : 0);
