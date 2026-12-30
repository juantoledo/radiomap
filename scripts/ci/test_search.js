#!/usr/bin/env node
/**
 * Tests del buscador (scripts/search-match.js) con casos sueltos y con data/data.js.
 * Uso: node scripts/ci/test_search.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');
var assert = require('assert');
var search = require('../search-match.js');

var ctx = vm.createContext({});
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'data.js'), 'utf8') + '\nthis.NODES = NODES;', ctx);
var NODES = ctx.NODES;

var failures = 0;
function check(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}
function matches(node, q) { return search.nodeMatchesTokens(node, search.searchTokens(q)); }
function count(q) {
  var tokens = search.searchTokens(q);
  return NODES.filter(function (n) { return search.nodeMatchesTokens(n, tokens); }).length;
}

var RPT = {
  signal: 'CE6TC RPT-B', nombre: 'Radio Club Ñielol', comuna: 'TEMUCO', region: 'REGIÓN DE LA ARAUCANÍA',
  banda: 'VHF/FM', rx: '146.730', tx: '146.130', tono: '88.5'
};

check('acentos, ñ y mayúsculas', function () {
  ['ñielol', 'nielol', 'NIELOL', 'araucania', 'Araucanía'].forEach(function (q) { assert.ok(matches(RPT, q), q); });
});
check('coma o punto decimal', function () {
  assert.ok(matches(RPT, '146,730'));
  assert.ok(matches(RPT, '146.73'));
  assert.ok(matches(RPT, '88,5'));
  assert.ok(!matches(RPT, '146,740'));
});
check('la coma entre palabras no se vuelve punto', function () {
  assert.strictEqual(search.normalizeSearchText('Temuco, Cautín 1, 2'), 'temuco, cautin 1, 2');
});
check('varias palabras en cualquier orden, todas obligatorias', function () {
  assert.ok(matches(RPT, 'vhf temuco'));
  assert.ok(matches(RPT, '  temuco   vhf '));
  assert.ok(!matches(RPT, 'uhf temuco'));
});
check('vacío y sólo espacios no filtran', function () {
  assert.ok(matches(RPT, ''));
  assert.ok(matches(RPT, '   '));
  assert.ok(matches({}, null));
});
check('datos reales: escribir con o sin acento da lo mismo', function () {
  [['biobio', 'biobío'], ['valparaiso', 'valparaíso'], ['146,730', '146.730'], ['nunoa', 'ñuñoa']].forEach(function (p) {
    assert.ok(count(p[1]) > 0, 'sin resultados: ' + p[1]);
    assert.strictEqual(count(p[0]), count(p[1]), p.join(' / '));
  });
  assert.ok(count('vhf temuco') > 0);
  assert.ok(count('echolink temuco') > 0);
});

if (failures) { console.log(failures + ' fallo(s)'); process.exit(1); }
console.log('Todo OK');
