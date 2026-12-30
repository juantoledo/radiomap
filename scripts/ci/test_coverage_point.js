#!/usr/bin/env node
/** Tests de la lectura de los cuadros de cobertura (scripts/coverage-point.js). Uso: node scripts/ci/test_coverage_point.js */
'use strict';

var path = require('path');
var assert = require('assert');
var cov = require(path.join(__dirname, '..', 'coverage-point.js'));

var INDEX = { tileDeg: 0.5, cellDeg: 0.005 };
var LEVELS = [0, -10, -20];
var failures = 0;
function check(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}

check('cuadro y celda: Santiago, esquinas y hemisferio norte', function () {
  // -33.4525 está en [-33.5, -33.0): fila -67; 90 celdas bajo el borde norte. -70.6625 en [-71, -70.5): col -142.
  assert.deepStrictEqual(cov.locate(INDEX, -33.4525, -70.6625), { tile: '-67_-142', cell: 90 * 100 + 67 });
  assert.deepStrictEqual(cov.locate(INDEX, -33.4999, -71), { tile: '-67_-142', cell: 9900 });
  assert.deepStrictEqual(cov.locate(INDEX, -33.5, -71), { tile: '-67_-142', cell: 9900 });
  assert.deepStrictEqual(cov.locate(INDEX, 0.4999, 0.4999), { tile: '0_0', cell: 99 });
});
check('repeticiones: primera y última celda de cada tramo', function () {
  var runs = 'A3BC2A10D';
  assert.deepStrictEqual([0, 2, 3, 4, 5, 6, 15, 16, 17].map(function (i) { return cov.levelAt(runs, i, LEVELS); }),
    [null, null, 0, -10, -10, null, null, -20, null]);
});
check('niveles en palabras', function () {
  assert.deepStrictEqual([-40, -80, -90, -100, -110].map(function (d) { return cov.strength(d).label; }), ['Fuerte', 'Fuerte', 'Buena', 'Buena', 'Débil']);
});

process.exit(failures ? 1 : 0);
