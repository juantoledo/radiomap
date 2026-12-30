#!/usr/bin/env node
/** Tests de «¿Qué escuché?» (scripts/freq-match.js). Uso: node scripts/ci/test_freq_match.js */
'use strict';

var path = require('path');
var assert = require('assert');
var fm = require(path.join(__dirname, '..', 'freq-match.js'));

var failures = 0;
function check(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}
function none() { return null; }

check('frecuencia escrita: coma, punto y unidades', function () {
  var cases = {
    '146,735': 146735, '146.735': 146735, ' 146.735 MHz ': 146735, '7200': 7200, '7.2': 7200, '7220.5': 7220.5, '9730 khz': 9730,
    '95.3': 95300, '95.3 FM': 95300, '95 fm': 95000, '760': 760, '760 AM': 760, '1296.5': 1296500, '446.00625': 446006.25
  };
  Object.keys(cases).forEach(function (k) { assert.strictEqual(fm.parseKhz(k), cases[k], k); });
});
check('no son frecuencias: a medio escribir, señales y texto', function () {
  ['', '146', '88', 'CE3AA', '146.735 santiago', '0.1', '99999999', '12:30', null].forEach(function (v) {
    assert.strictEqual(fm.parseKhz(v), null, String(v));
  });
});
check('formato', function () {
  assert.deepStrictEqual([146735, 145500, 95300, 7200, 760, 446006.25].map(fm.formatKhz),
    ['146.735 MHz', '145.500 MHz', '95.3 MHz', '7200 kHz', '760 kHz', '446.00625 MHz']);
});
check('coincidencias: RX o TX, tolerancia y orden por diferencia y distancia', function () {
  var nodes = [
    { signal: 'LEJOS', rx: '146.730', tx: '146.130', km: 300 },
    { signal: 'CERCA', rx: '146.730', tx: '146.130', km: 5 },
    { signal: 'EXACTA', rx: '147.335', tx: '146.735', km: 900 },
    { signal: 'BORDE', rx: '146.760', tx: '', km: 1 },
    { signal: 'FUERA', rx: '146.761', tx: '', km: 1 },
    { signal: 'SIN', rx: '', tx: '-' }
  ];
  var got = fm.matches(nodes, 146735, function (n) { return n.km; });
  assert.deepStrictEqual(got.map(function (m) { return m.node.signal + ':' + m.side + ':' + m.diffKhz; }),
    ['EXACTA:tx:0', 'CERCA:rx:-5', 'LEJOS:rx:-5', 'BORDE:rx:25']);
});
check('unidades: AM guardada en kHz, FM con más tolerancia', function () {
  var am = { signal: 'AM', banda: 'AM', tx: '760' };
  var fmNode = { signal: 'FM', banda: 'FM', tx: '95.3' };
  assert.strictEqual(fm.matches([am, fmNode], 762, none).length, 1);
  assert.strictEqual(fm.matches([am, fmNode], 95400, none)[0].node.signal, 'FM');
  assert.strictEqual(fm.matches([am, fmNode], 95450, none).length, 0);
});
check('sin ubicación: orden alfabético estable', function () {
  var nodes = [{ signal: 'B', rx: '145.5' }, { signal: 'A', rx: '145.5' }];
  assert.deepStrictEqual(fm.matches(nodes, 145500, none).map(function (m) { return m.node.signal; }), ['A', 'B']);
});

process.exit(failures ? 1 : 0);
