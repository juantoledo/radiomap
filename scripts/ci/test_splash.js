#!/usr/bin/env node
/**
 * Tests de cuándo se muestra la pantalla de inicio (scripts/splash.js).
 * Uso: node scripts/ci/test_splash.js
 */
'use strict';

var assert = require('assert');
var shouldShow = require('../splash.js').shouldShow;

var ORIGIN = 'https://www.radiomap.cl';
var failures = 0;
function check(name, visit, expected) {
  var v = Object.assign({ search: '', referrer: '', origin: ORIGIN, seen: false }, visit);
  try { assert.strictEqual(shouldShow(v), expected); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}

check('llegada directa', {}, true);
check('desde un buscador', { referrer: 'https://www.google.com/' }, true);
check('sólo parámetros de seguimiento', { search: '?utm_source=club&utm_medium=qr&fbclid=abc&gclid=1' }, true);
check('ya vista en esta visita', { seen: true }, false);
check('enlace a una estación', { search: '?signal=CE3PA%20RPT-D' }, false);
check('enlace a una estación con seguimiento', { search: '?signal=CE3PA%20RPT-D&fbclid=abc' }, false);
check('enlace con filtros', { search: '?region=BIOB%C3%8DO&banda=VHF' }, false);
check('enlace con posición del mapa', { search: '?mlat=-34.9&mlon=-74.6&zoom=7' }, false);
check('enlace con país', { search: '?country=AR' }, false);
check('desde la lista', { referrer: ORIGIN + '/lista.html' }, false);
check('desde la ficha de una estación', { referrer: ORIGIN + '/estacion/ce3pa-rpt-d/' }, false);
check('un sitio con nombre parecido no es éste', { referrer: 'https://www.radiomap.cl.example.com/' }, true);
check('referrer ilegible', { referrer: 'no-es-url' }, true);

console.log(failures ? failures + ' con error' : 'Todo OK');
process.exit(failures ? 1 : 0);
