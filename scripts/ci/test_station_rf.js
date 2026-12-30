#!/usr/bin/env node
/**
 * Tests del detalle de estación compartido (scripts/station-detail-ui.js): qué baldosas RX/TX/Tono se
 * muestran, unidades (AM en kHz), desfase y escape de valores ingresados por el usuario.
 * Uso: node scripts/ci/test_station_rf.js
 */
'use strict';

var path = require('path');
var assert = require('assert');

global.window = global;
['utils', 'station-display', 'station-service-icons', 'dmr-ui'].forEach(function (name) {
  require(path.join(__dirname, '..', name + '.js'));
});
var ui = require(path.join(__dirname, '..', 'station-detail-ui.js'));

var failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log('ok   ' + name);
  } catch (e) {
    failures++;
    console.log('FAIL ' + name + ': ' + e.message);
  }
}

/** «kind | label=value unit note | …» para comparar de un vistazo. */
function summary(r) {
  var m = ui.stationRfModel(r);
  return [m.kind].concat(m.tiles.map(function (t) {
    return (t.label + '=' + t.value + ' ' + t.unit + ' ' + t.note).trim();
  })).join(' | ');
}

check('repetidor: RX, TX con desfase y tono', function () {
  assert.strictEqual(
    summary({ banda: 'VHF/FM', rx: '147.030', tx: '147.630', tono: '123' }),
    'duplex | RX=147.030 MHz | TX=147.630 MHz +0.6 | Tono=123 Hz');
});

check('desfase: negativo, UHF y valor irregular sin ruido decimal', function () {
  assert.strictEqual(summary({ rx: '146.640', tx: '146.040' }), 'duplex | RX=146.640 MHz | TX=146.040 MHz −0.6');
  assert.strictEqual(summary({ rx: '433.525', tx: '438.525' }), 'duplex | RX=433.525 MHz | TX=438.525 MHz +5');
  assert.strictEqual(summary({ rx: '433.120', tx: '438.000' }), 'duplex | RX=433.120 MHz | TX=438.000 MHz +4.88');
});

check('símplex: una sola baldosa, comparación numérica', function () {
  assert.strictEqual(summary({ banda: 'HF', rx: '7.100', tx: '7.1' }), 'simplex | Símplex=7.100 MHz');
  assert.strictEqual(summary({ rx: '77', tx: '77.0', tono: '77.0' }), 'simplex | Símplex=77 MHz | Tono=77.0 Hz');
});

check('radiodifusión: FM en MHz, AM en kHz', function () {
  assert.strictEqual(summary({ banda: 'FM', serviceType: 'broadcast', rx: '', tx: '93.5' }), 'broadcast | Frecuencia=93.5 MHz');
  assert.strictEqual(summary({ banda: 'AM', serviceType: 'broadcast', rx: '', tx: '720' }), 'broadcast | Frecuencia=720 kHz');
});

check('ATC: solo RX, en MHz aunque la banda contenga «AM»', function () {
  assert.strictEqual(
    summary({ banda: 'VHF/AM (ATC)', serviceType: 'atc', rx: '121.500', tx: '' }),
    'rx | RX=121.500 MHz solo escucha');
});

check('solo RX o solo TX sin servicio: no se afirma «solo escucha»', function () {
  assert.strictEqual(summary({ rx: '145.000', tx: '' }), 'rx | RX=145.000 MHz');
  assert.strictEqual(summary({ rx: '—', tx: '145.000' }), 'tx | TX=145.000 MHz');
});

check('sin frecuencias: no hay bloque RF', function () {
  assert.strictEqual(summary({ rx: '', tx: '', tono: '' }), '');
  assert.strictEqual(ui.buildStationRfHtml({ rx: '', tx: '', tono: '' }), '');
  assert.strictEqual(ui.buildStationRfInlineHtml({}), '');
});

check('tono no numérico (DCS): sin «Hz»', function () {
  assert.strictEqual(summary({ rx: '145.000', tx: '145.000', tono: 'D023' }), 'simplex | Símplex=145.000 MHz | Tono=D023');
});

check('valores largos (PMR) usan la variante --long', function () {
  assert.ok(ui.buildStationRfHtml({ rx: '446.00625', tx: '446.00625' }).indexOf('rf-tiles--long') > 0);
  assert.ok(ui.buildStationRfHtml({ rx: '147.030', tx: '147.630' }).indexOf('rf-tiles--long') < 0);
});

check('valores ingresados por el usuario se escapan en todas las vistas', function () {
  var evil = '<img src=x onerror=alert(1)>';
  var r = {
    _isUser: true, isDMR: true, rx: evil, tx: evil + '2', tono: evil, banda: evil, comuna: evil, ubicacion: evil,
    region: evil, potencia: evil, ganancia: evil, otorga: evil, vence: evil, notes: evil, labels: evil,
    conference: evil, color: evil, slot: evil, tg: evil
  };
  var html = ui.buildStationDetailHtml(r, 'modal') + ui.buildStationRfInlineHtml(r) + ui.buildStationBadgesHtml(r, { distKm: evil });
  assert.ok(html.indexOf('<img') < 0);
});

check('detalle: las secciones vacías no se dibujan', function () {
  var html = ui.buildStationDetailHtml({ rx: '145.000', tx: '145.000', comuna: 'Renca', notes: '-' }, 'sidebar');
  assert.ok(html.indexOf('sd-section--place') > 0);
  ['digital', 'gear', 'license', 'notes'].forEach(function (key) {
    assert.ok(html.indexOf('sd-section--' + key) < 0, key);
  });
});

check('logo de la conferencia: solo si está registrada, y con valores escapados', function () {
  global.CONFERENCE_LOGOS = {
    'RCDR': { src: 'images/conferences/rcdr.webp', width: 168, height: 168 },
    'A"<b>': { src: 'images/conferences/a.webp', width: 10, height: 10 }
  };
  var detail = ui.conferenceLogoHtml({ conference: ' RCDR ' }, 'detail');
  assert.ok(detail.indexOf('src="images/conferences/rcdr.webp" width="168" height="168" alt="Logo de RCDR"') > 0, detail);
  assert.ok(ui.conferenceLogoHtml({ conference: 'RCDR' }, 'row').indexOf('alt="" title="RCDR"') > 0);
  var escaped = ui.conferenceLogoHtml({ conference: 'A"<b>' }, 'detail');
  assert.ok(escaped && escaped.indexOf('<b>') < 0 && escaped.indexOf('A"') < 0, escaped);
  ['', undefined, 'Sistema Interconectado CE2RPE', 'constructor', '__proto__'].forEach(function (name) {
    assert.strictEqual(ui.conferenceLogoHtml({ conference: name }, 'detail'), '', String(name));
  });
  delete global.CONFERENCE_LOGOS;
  assert.strictEqual(ui.conferenceLogoHtml({ conference: 'RCDR' }, 'detail'), '');
});

if (failures) {
  console.log(failures + ' test(s) fallidos');
  process.exit(1);
}
console.log('Todos los tests OK');
