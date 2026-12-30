#!/usr/bin/env node
/**
 * Tests de favoritas (favorites.js), reporte de errores (station-report.js) y estado del permiso (station-display.js).
 * Uso: node scripts/ci/test_station_actions.js
 */
'use strict';

var path = require('path');
var assert = require('assert');

var store = {};
global.window = global;
global.localStorage = {
  getItem: function (k) { return k in store ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); }
};
['utils', 'station-display', 'station-service-icons', 'dmr-ui'].forEach(function (name) {
  require(path.join(__dirname, '..', name + '.js'));
});
var FAVORITES = path.join(__dirname, '..', 'favorites.js');
var favorites = require(FAVORITES);
var report = require('../station-report.js');
var ui = require('../station-detail-ui.js');

var failures = 0;
function check(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}
function reload() {
  delete require.cache[FAVORITES];
  return require(FAVORITES);
}

var RPT = { signal: 'CE4CVC   RPT-A', nombre: 'Radio Club Ñuble & Cía', comuna: 'CAÑETE', rx: '146.730', tx: '146.130', tono: '', country: 'CL', vence: '01-01-2020' };

check('permiso: vencido, por vencer, vigente y sin fecha', function () {
  var now = new Date(2026, 11, 30, 23, 30);
  assert.strictEqual(permitStatus('29-12-2026', now), 'expired');
  assert.strictEqual(permitStatus('30-12-2026', now), 'soon');
  assert.strictEqual(permitStatus('30-03-2027', now), 'soon');
  assert.strictEqual(permitStatus('31-03-2027', now), '');
  ['', null, undefined, 'indefinido', '2026-01-01'].forEach(function (v) { assert.strictEqual(permitStatus(v, now), ''); });
});
check('favoritas: agregar, quitar y conservar al recargar', function () {
  assert.strictEqual(favorites.toggle(RPT.signal), true);
  assert.strictEqual(reload().has(RPT.signal), true);
  assert.strictEqual(reload().toggle(RPT.signal), false);
  assert.strictEqual(reload().count(), 0);
});
check('favoritas: datos dañados no rompen la página', function () {
  ['{', '{"a":1}', 'null', '[1,null,"CE3AA"]'].forEach(function (v) {
    store['radiomap-favorites'] = v;
    assert.ok(reload().count() <= 1, v);
  });
  assert.strictEqual(reload().has('CE3AA'), true);
});
check('reporte: acentos, & y señal exacta', function () {
  var url = new URL(report.build(RPT).mailto);
  assert.strictEqual(url.pathname, 'cd3dxz@gmail.com');
  assert.strictEqual(url.searchParams.get('subject'), 'Radiomap: corregir CE4CVC   RPT-A');
  var body = url.searchParams.get('body');
  assert.ok(body.indexOf('Club o red: Radio Club Ñuble & Cía\r\n') > 0);
  assert.ok(body.indexOf('?signal=CE4CVC%20%20%20RPT-A') > 0);
  assert.strictEqual(body.indexOf('Tono:'), -1);
});
check('detalle: acciones y permiso sólo donde corresponde', function () {
  var html = ui.buildStationDetailHtml(RPT, 'sidebar');
  assert.ok(html.indexOf('js-favorite') > 0 && html.indexOf('js-report') > 0 && html.indexOf('estacion/ce4cvc-rpt-a/') > 0);
  assert.ok(ui.buildStationBadgesHtml(RPT).indexOf('Permiso figura vencido') > 0);
  assert.strictEqual(ui.buildStationDetailHtml(Object.assign({ _isUser: true }, RPT), 'sidebar').indexOf('sd-action'), -1);
  assert.strictEqual(ui.buildStationDetailHtml(Object.assign({}, RPT, { country: 'AR' }), 'modal').indexOf('estacion/'), -1);
});
check('detalle: una señal con comillas no rompe los atributos', function () {
  var html = ui.buildStationDetailHtml({ signal: '"><img src=x onerror=alert(1)>', rx: '146', country: 'CL' }, 'modal');
  assert.strictEqual(html.indexOf('<img'), -1);
});

if (failures) { console.log(failures + ' fallo(s)'); process.exit(1); }
console.log('Todo OK');
