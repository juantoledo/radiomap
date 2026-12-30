#!/usr/bin/env node
/**
 * Tests del nivel país (scripts/countries.js): qué país abre la página, alcance, regiones y compatibilidad
 * con enlaces y datos anteriores. Uso: node scripts/ci/test_countries.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');

var FILE = path.join(__dirname, '..', 'countries.js');
var REGISTRY = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'countries.json'), 'utf8'));
var CL = REGISTRY.CL;
var AR = {
  name: 'Argentina', regionLabel: 'Provincia', regionLabelPlural: 'provincias', regionAllLabel: 'Todas las provincias',
  localityLabel: 'Localidad', timeZone: 'America/Argentina/Buenos_Aires',
  view: [[-55, -73.6], [-21.8, -53.6]], bounds: [[-55.2, -73.6], [-21.7, -53.5]],
  regions: [{ name: 'NACIONAL', color: '#111111' }, { name: 'MENDOZA', color: '#222222' }]
};
var CHILE = [
  { signal: 'CE3AA', country: 'CL', region: 'REGIÓN DE VALPARAÍSO' },
  { signal: 'RECNA', country: 'CL', region: 'NACIONAL' },
  { signal: 'CB 9', country: '', region: 'GLOBAL' }
];
var BOTH = CHILE.concat([{ signal: 'LU1M', country: 'AR', region: 'MENDOZA' }]);

/** Módulo recién cargado, como en una página nueva. */
function load(nodes, search, session, saved) {
  function store(v) {
    var data = v ? { v: v } : {};
    return { getItem: function () { return data.v || null; }, setItem: function (k, x) { data.v = x; } };
  }
  global.COUNTRIES = { CL: CL, AR: AR };
  global.NODES = nodes;
  global.location = { search: search || '' };
  global.sessionStorage = store(session);
  global.localStorage = store(saved);
  delete require.cache[FILE];
  return require(FILE);
}

var failures = 0;
function check(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); }
}
function opens(search, session, saved, nodes) {
  return load(nodes || BOTH, search, session, saved).getActiveCountry();
}

check('sólo Chile: siempre CL, sin importar la URL ni lo guardado', function () {
  assert.strictEqual(opens('?country=all', 'AR', 'all', CHILE), 'CL');
  assert.strictEqual(load(CHILE).isMultiCountry(), false);
});
check('prioridad: URL → señal → enlace antiguo → sesión → guardado → CL', function () {
  assert.strictEqual(opens('?country=ar', 'CL', 'CL'), 'AR');
  assert.strictEqual(opens('?country=ALL', 'CL', 'CL'), 'all');
  assert.strictEqual(opens('?country=CL&signal=LU1M'), 'CL');
  assert.strictEqual(opens('?tone=123', 'AR', 'AR'), 'CL');
  assert.strictEqual(opens('?duplex=simplex', 'AR', 'AR'), 'CL');
  assert.strictEqual(opens('?signal=LU1M', 'CL', 'CL'), 'AR');
  assert.strictEqual(opens('?signal=CB%209', 'AR', 'AR'), 'CL');
  assert.strictEqual(opens('?banda=VHF', 'AR', 'AR'), 'CL');
  assert.strictEqual(opens('?utm_source=x', 'AR', 'CL'), 'AR');
  assert.strictEqual(opens('', null, 'AR'), 'AR');
  assert.strictEqual(opens(''), 'CL');
});
check('país desconocido o sin estaciones se ignora', function () {
  assert.strictEqual(opens('?country=ZZ', 'ZZ', 'AR'), 'AR');
});
check('un enlace cambia la sesión, no la elección guardada', function () {
  opens('?country=AR', null, 'CL');
  assert.strictEqual(sessionStorage.getItem(), 'AR');
  assert.strictEqual(localStorage.getItem(), 'CL');
});
check('alcance: país activo + internacionales', function () {
  function signals(search) {
    var c = load(BOTH, search);
    return BOTH.filter(c.isInCountryScope).map(function (r) { return r.signal; }).join(' | ');
  }
  assert.strictEqual(signals('?country=CL'), 'CE3AA | RECNA | CB 9');
  assert.strictEqual(signals('?country=AR'), 'CB 9 | LU1M');
  assert.strictEqual(signals('?country=all'), 'CE3AA | RECNA | CB 9 | LU1M');
  assert.strictEqual(load(BOTH, '?country=AR').countStationsInScope(), 2);
});
check('regiones: GLOBAL primero, luego el orden del registro; ninguna con todos los países', function () {
  var keys = load(CHILE).regionKeys();
  assert.deepStrictEqual(keys.slice(0, 3), ['GLOBAL', 'NACIONAL', 'REGIÓN DE ARICA Y PARINACOTA']);
  assert.strictEqual(keys[keys.length - 1], 'ATC — NACIONAL (Chile)');
  assert.strictEqual(keys.length, 19);
  assert.deepStrictEqual(load(BOTH, '?country=AR').regionKeys(), ['GLOBAL', 'NACIONAL', 'MENDOZA']);
  assert.deepStrictEqual(load(BOTH, '?country=all').regionKeys(), []);
});
check('color por país: regiones homónimas no se mezclan', function () {
  var c = load(BOTH);
  assert.strictEqual(c.regionColor({ country: 'AR', region: 'NACIONAL' }), '#111111');
  assert.strictEqual(c.regionColor({ country: 'CL', region: 'REGIÓN DE VALPARAÍSO' }), '#00bcd4');
  assert.strictEqual(c.regionColor({ country: '', region: 'GLOBAL' }), '#795548');
  assert.strictEqual(c.regionColor({ country: 'CL', region: '' }), '#5e35b1');
});
check('conteo de regiones: nacional e internacional cuentan como una', function () {
  assert.strictEqual(load(BOTH).countRegions(BOTH), 3);
});
check('filtro antiguo region=GLOBAL incluye las redes nacionales', function () {
  var c = load(CHILE);
  assert.deepStrictEqual(c.upgradeLegacyRegions(['GLOBAL']), ['GLOBAL', 'NACIONAL']);
  assert.deepStrictEqual(c.upgradeLegacyRegions(['REGIÓN DEL MAULE']), ['REGIÓN DEL MAULE']);
});
check('estaciones propias sin país → CL; GLOBAL → sin país; nombre o código', function () {
  var c = load(BOTH);
  assert.strictEqual(c.normalizeStationCountry(undefined, 'REGIÓN DEL MAULE'), 'CL');
  assert.strictEqual(c.normalizeStationCountry('AR', 'GLOBAL'), '');
  assert.strictEqual(c.normalizeStationCountry('ar', ''), 'AR');
  assert.strictEqual(c.normalizeStationCountry('Argentina', ''), 'AR');
  assert.strictEqual(c.normalizeStationCountry('ZZ', ''), 'CL');
});
check('límites y vista: por país, unidos con todos', function () {
  assert.strictEqual(load(BOTH, '?country=CL').isPointInScope(-27.1, -109.4), true); // Rapa Nui
  assert.strictEqual(load(BOTH, '?country=AR').isPointInScope(-27.1, -109.4), false);
  assert.deepStrictEqual(load(BOTH, '?country=CL').scopeBounds('view'), CL.view);
  assert.deepStrictEqual(load(BOTH, '?country=all').scopeBounds('view'), [[-55, -76], [-17, -53.6]]);
});
check('?country= acompaña a otros parámetros, nunca solo', function () {
  var c = load(BOTH, '?country=AR');
  var p = new URLSearchParams('signal=LU1M');
  c.syncCountryParam(p);
  assert.strictEqual(p.toString(), 'signal=LU1M&country=AR');
  p.delete('signal');
  c.syncCountryParam(p);
  assert.strictEqual(p.toString(), '');
});
check('cada país registrado tiene su bandera', function () {
  Object.keys(REGISTRY).forEach(function (code) {
    var file = path.join(__dirname, '..', '..', 'images', 'flags', code.toLowerCase() + '.svg');
    assert.ok(fs.existsSync(file), 'falta images/flags/' + code.toLowerCase() + '.svg');
  });
});

if (failures) { console.log(failures + ' fallo(s)'); process.exit(1); }
console.log('Todo bien');
