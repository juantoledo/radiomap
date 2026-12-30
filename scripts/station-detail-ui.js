/**
 * Shared station detail: RX / TX / tone tiles, header badges and grouped sections.
 * Used by the map sidebar (map.js) and the list dialog (list.js); the inline RF line is also used by
 * marker tooltips, nearby nodes, «Mis estaciones» and the route planner.
 * Requires (at call time): utils.js (escapeHtml, radiomapCopyText), station-display.js (hasStationFieldValue,
 * formatStationLabelsHtml), station-service-icons.js (getStationServiceType, stationServiceBadgeHtml),
 * dmr-ui.js (buildDmrDetailHtml), geo-tools.js (locator, rumbo, cómo llegar); optional: favorites.js,
 * station-report.js (action buttons), location-filter.js («Desde ti» con «Cerca de mí»).
 * Tests: node scripts/ci/test_station_rf.js
 */
(function (root) {
  'use strict';

  /** Más caracteres que «147.030» (p. ej. PMR 446.00625): la baldosa usa un cuerpo menor. */
  var LONG_VALUE_CHARS = 7;

  function shown(v) {
    return root.hasStationFieldValue(v);
  }
  function esc(v) {
    return root.escapeHtml(v);
  }
  function text(v) {
    return shown(v) ? String(v).trim() : '';
  }

  function serviceTypeOf(r) {
    return typeof root.getStationServiceType === 'function' ? root.getStationServiceType(r) : '';
  }

  function bandaClass(banda) {
    var b = banda || '';
    if (b.indexOf('ATC') >= 0 || b.indexOf('/AM') >= 0) return 'badge-air';
    if (b === 'HF') return 'badge-hf';
    if (b.indexOf('UHF') >= 0) return 'badge-uhf';
    return 'badge-vhf';
  }

  /** La radiodifusión AM se guarda en kHz; todo lo demás en MHz. */
  function stationFreqUnit(r) {
    return r && text(r.banda).toUpperCase() === 'AM' ? 'kHz' : 'MHz';
  }

  function sameFrequency(a, b) {
    var na = Number(a);
    var nb = Number(b);
    return isNaN(na) || isNaN(nb) ? a === b : na === nb;
  }

  /** TX − RX sin ruido de coma flotante: «+0.6», «−5»; '' si alguno no es numérico. */
  function offsetLabel(rx, tx) {
    var diff = Number(tx) - Number(rx);
    if (isNaN(diff)) return '';
    var abs = String(parseFloat(Math.abs(diff).toFixed(5)));
    if (abs === '0') return '';
    return (diff > 0 ? '+' : '−') + abs;
  }

  /**
   * Qué frecuencias mostrar y cómo rotularlas (lógica pura, sin HTML).
   * @param {object} r node
   * @returns {{kind: ''|'duplex'|'simplex'|'broadcast'|'rx'|'tx', tiles: Array<{key: string, label: string, value: string, unit: string, note: string}>}}
   */
  function stationRfModel(r) {
    var rx = text(r.rx);
    var tx = text(r.tx);
    var tone = text(r.tono);
    var unit = stationFreqUnit(r);
    var service = serviceTypeOf(r);
    var tiles = [];
    var kind = '';

    function add(key, label, value, note) {
      tiles.push({ key: key, label: label, value: value, unit: unit, note: note || '' });
    }

    if (rx && tx && !sameFrequency(rx, tx)) {
      kind = 'duplex';
      add('rx', 'RX', rx);
      add('tx', 'TX', tx, offsetLabel(rx, tx));
    } else if (service === 'broadcast' && (tx || rx)) {
      kind = 'broadcast';
      add('freq', 'Frecuencia', tx || rx);
    } else if (rx && tx) {
      kind = 'simplex';
      add('freq', 'Símplex', rx);
    } else if (rx) {
      kind = 'rx';
      add('rx', 'RX', rx, service === 'atc' ? 'solo escucha' : '');
    } else if (tx) {
      kind = 'tx';
      add('tx', 'TX', tx);
    }

    if (tone) {
      tiles.push({ key: 'tone', label: 'Tono', value: tone, unit: isNaN(Number(tone)) ? '' : 'Hz', note: '' });
    }
    return { kind: kind, tiles: tiles };
  }

  /** Baldosas grandes RX / TX / Tono; '' si la estación no tiene frecuencias. */
  function buildStationRfHtml(r) {
    var tiles = stationRfModel(r).tiles;
    if (!tiles.length) return '';
    var freqCount = tiles.filter(function (t) { return t.key !== 'tone'; }).length;
    var isLong = tiles.some(function (t) { return t.value.length > LONG_VALUE_CHARS; });
    var cls = 'rf-tiles rf-tiles--freqs-' + freqCount +
      (tiles.length > freqCount ? ' rf-tiles--tone' : '') +
      (isLong ? ' rf-tiles--long' : '');
    return '<div class="rf-tiles-wrap"><div class="' + cls + '" role="group" aria-label="Frecuencias">' +
      tiles.map(function (t) {
        var isOffset = t.key === 'tx' && t.note;
        var copyLabel = 'Copiar ' + t.label + ' ' + t.value;
        return '<button type="button" class="rf-tile rf-tile--' + t.key + ' js-copy" data-copy="' + esc(t.value) + '" title="' + esc(copyLabel) + '">' +
          '<span class="rf-tile__label">' + esc(t.label) + '</span>' +
          '<span class="rf-tile__value">' + esc(t.value) + '</span>' +
          (t.unit || t.note
            ? '<span class="rf-tile__foot">' + esc(t.unit) +
              (t.note
                ? ' <span class="rf-tile__note"' + (isOffset ? ' title="Desfase TX respecto de RX"' : '') + '>' + esc(t.note) + '</span>'
                : '') + '</span>'
            : '') +
          '</button>';
      }).join('') + '</div></div>';
  }

  /** Línea compacta «RX 147.030 TX 147.630 Tono 123»; las radiodifusoras muestran la unidad (MHz / kHz). */
  function buildStationRfInlineHtml(r) {
    var model = stationRfModel(r);
    if (!model.tiles.length) return '';
    return '<span class="rf-inline">' + model.tiles.map(function (t) {
      var bare = t.key === 'freq' && model.kind === 'broadcast';
      var suffix = bare || t.key === 'tone' ? t.unit : '';
      return '<span class="rf-inline__item rf-inline__item--' + t.key + '">' +
        (bare || t.key === 'tone' ? '' : '<span class="rf-inline__label">' + esc(t.label) + '</span> ') +
        '<span class="rf-inline__value">' + esc(t.value) + '</span>' +
        (suffix ? ' <span class="rf-inline__label">' + esc(suffix) + '</span>' : '') +
        '</span>';
    }).join(' ') + '</span>';
  }

  /** Señal de la fila: Echolink «e», DMR «d», ícono del servicio o punto, con el color de la región. */
  function rowDotHtml(r) {
    var color = root.radiomapCountry.regionColor(r);
    if (r.isEcholink) return '<div class="neighbor-echolink" style="background:' + color + '" title="Echolink">e</div>';
    if (r.isDMR) return '<div class="neighbor-dmr" style="background:' + color + '" title="DMR"><span class="neighbor-dmr-letter" aria-hidden="true">d</span></div>';
    return root.stationServiceNeighborDotHtml(r, color) || '<div class="neighbor-dot" style="background:' + color + '"></div>';
  }

  /**
   * Fila compacta de estación: nodos cercanos, ruta, cobertura en un punto y «¿Qué escuché?».
   * Quien la usa escucha clics y teclas sobre `.neighbor-row[data-idx]`.
   * @param {object} r node
   * @param {{dist: string, club?: string, note?: string, noteClass?: string, selected?: boolean, from?: string}} opts textos sin
   *   escapar; `from` es la interacción que se informa a GA
   */
  function buildStationRowHtml(r, opts) {
    var name = r.signal + (opts.selected ? ' (este)' : '');
    var meta = [opts.club || r.nombre, r.comuna].map(text).filter(Boolean).join(' · ');
    var rf = buildStationRfInlineHtml(r);
    return '<div class="neighbor-row' + (opts.selected ? ' neighbor-selected' : '') + '" tabindex="0" role="button" data-idx="' + r._idx + '" data-from="' + esc(opts.from || 'neighbor') + '">' +
      rowDotHtml(r) +
      '<div class="neighbor-main"><span class="neighbor-signal">' + esc(name) + '</span>' +
      (meta ? '<div class="neighbor-meta" title="' + esc(meta) + '">' + esc(meta) + '</div>' : '') +
      (rf ? '<div class="neighbor-details">' + rf + '</div>' : '') +
      (opts.note ? '<div class="neighbor-note ' + esc(opts.noteClass || '') + '">' + esc(opts.note) + '</div>' : '') +
      '</div><span class="neighbor-dist">' + esc(opts.dist) + '</span></div>';
  }

  /**
   * Insignias bajo el nombre: banda, modo, servicio, estación propia y distancia.
   * @param {object} r node
   * @param {{distKm?: number|null}} [opts]
   */
  function buildStationBadgesHtml(r, opts) {
    var service = serviceTypeOf(r);
    var html = '';
    if (shown(r.banda)) {
      html += '<span class="badge-banda ' + bandaClass(r.banda) + '">' + esc(text(r.banda).replace('/FM', '')) + '</span>';
    }
    if (r.isEcholink) html += '<span class="badge-echolink">Echolink</span>';
    else if (r.isDMR && text(r.banda).indexOf('DMR') < 0) html += '<span class="badge-dmr">DMR</span>';
    // Radiodifusión y ATC ya se leen en la banda («FM», «VHF/AM (ATC)»).
    if (service && service !== 'broadcast' && service !== 'atc') html += root.stationServiceBadgeHtml(r);
    var permit = root.permitStatus(r.vence);
    if (permit) {
      html += '<span class="badge-permit badge-permit--' + permit + '" title="Fecha del registro: ' + esc(r.vence) + '. Pudo renovarse.">' +
        (permit === 'expired' ? 'Permiso figura vencido' : 'Permiso vence pronto') + '</span>';
    }
    if (r._isUser) html += '<span class="badge-user-station">★ Agregada por mí</span>';
    if (opts && opts.distKm != null) html += '<span class="badge-dist">~' + esc(opts.distKm) + ' km</span>';
    return html;
  }

  /**
   * Logo de la conferencia (CONFERENCE_LOGOS en data.js), o '' si no tiene.
   * @param {object} r node
   * @param {'detail'|'row'} variant en las filas es decorativo: el nombre va en el title
   */
  function conferenceLogoHtml(r, variant) {
    var conf = text(r.conference);
    var logos = typeof CONFERENCE_LOGOS !== 'undefined' ? CONFERENCE_LOGOS : {};
    // hasOwnProperty: en «Mis estaciones» la conferencia es texto libre («constructor»).
    if (!conf || !Object.prototype.hasOwnProperty.call(logos, conf)) return '';
    var logo = logos[conf];
    return '<img class="conf-logo conf-logo--' + variant + '" src="' + esc(logo.src) + '" width="' + logo.width + '" height="' + logo.height +
      '" alt="' + (variant === 'row' ? '' : 'Logo de ' + esc(conf)) + '" title="' + esc(conf) + '" loading="lazy" decoding="async">';
  }

  function item(label, html) {
    return html
      ? '<div class="sd-item"><dt>' + esc(label) + '</dt><dd>' + html + '</dd></div>'
      : '';
  }
  function textItem(label, v, suffix) {
    return shown(v) ? item(label, esc(text(v) + (suffix || ''))) : '';
  }
  function section(key, title, inner) {
    return inner
      ? '<section class="sd-section sd-section--' + key + '"><h3 class="sd-section__title">' + esc(title) + '</h3>' + inner + '</section>'
      : '';
  }
  function listSection(key, title, items) {
    return section(key, title, items ? '<dl class="sd-list">' + items + '</dl>' : '');
  }

  function digitalHtml(r, context) {
    var conf = text(r.conference);
    if (r.isEcholink) {
      return conf ? '<span class="badge-echolink">Echolink</span> ' + esc(conf) : '';
    }
    if (!r.isDMR || !(conf || shown(r.color) || shown(r.slot) || shown(r.tg))) return '';
    return root.buildDmrDetailHtml(r, context);
  }

  function coordsText(r) {
    if (typeof r.lat !== 'number' || typeof r.lon !== 'number' || isNaN(r.lat) || isNaN(r.lon)) return '';
    return r.lat.toFixed(5) + ', ' + r.lon.toFixed(5);
  }

  function locatorText(r) {
    var geo = root.radiomapGeo;
    return geo && geo.hasCoords(r) ? geo.maidenhead(r.lat, r.lon) : '';
  }

  /** «42 km · 135° SE (norte verdadero)» desde «Cerca de mí»; '' si no está activo. */
  function fromHereText(r) {
    var here = typeof root.getNearMeLocation === 'function' ? root.getNearMeLocation() : null;
    var geo = root.radiomapGeo;
    if (!geo || !geo.hasCoords(here) || !geo.hasCoords(r)) return '';
    var deg = geo.bearingDeg(here.lat, here.lon, r.lat, r.lon);
    return Math.round(root.haversine(here.lat, here.lon, r.lat, r.lon)) + ' km · ' + deg + '° ' + geo.compassLabel(deg) + ' (norte verdadero)';
  }

  /** Carpeta de la ficha estática; igual a `slugify` en build-station-pages.py. */
  function stationPageSlug(signal) {
    return String(signal || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  /** Ficha indexable (sólo radioaficionados de Chile; se genera en deploy con build-station-pages.py) o ''. */
  function stationPageUrl(r) {
    if (r._isUser || r.country !== 'CL' || text(r.serviceType)) return '';
    return 'estacion/' + stationPageSlug(r.signal) + '/';
  }

  function actionsHtml(r) {
    if (r._isUser) return '';
    var page = stationPageUrl(r);
    var favorites = root.radiomapFavorites;
    var report = root.radiomapStationReport;
    var directions = root.radiomapGeo ? root.radiomapGeo.directionsUrl(r) : '';
    var buttons = (favorites ? favorites.buttonHtml(r.signal) : '') +
      (directions ? '<a class="sd-action" href="' + esc(directions) + '" target="_blank" rel="noopener noreferrer" title="Abrir la ruta en Google Maps"><span class="material-symbols-outlined" aria-hidden="true">directions</span> Cómo llegar</a>' : '') +
      (page ? '<a class="sd-action" href="' + page + '"><span class="material-symbols-outlined" aria-hidden="true">info</span> Ficha</a>' : '') +
      (report ? report.linkHtml(r) : '');
    return buttons ? '<div class="sd-footer"><div class="sd-actions">' + buttons + '</div>' + (report ? report.hintHtml(r) : '') + '</div>' : '';
  }

  /**
   * Cuerpo del detalle: baldosas RF + secciones. Lo vacío no se dibuja.
   * @param {object} r node
   * @param {'sidebar'|'modal'} context
   */
  function buildStationDetailHtml(r, context) {
    var notes = '';
    if (shown(r.notes)) {
      notes += '<p class="sd-notes">' + String(r.notes).trim().split(/\r?\n/).map(esc).join('<br>') + '</p>';
    }
    if (shown(r.labels)) notes += root.formatStationLabelsHtml(r.labels);

    // Sin countries.js (tests) o con un solo país: etiquetas de Chile y sin la fila País.
    var geo = root.radiomapCountry;
    var labels = geo ? geo.countryConfig(r.country) : { localityLabel: 'Comuna', regionLabel: 'Región' };
    var countryItem = geo && r.country && geo.isMultiCountry() ? textItem('País', geo.countryName(r.country)) : '';

    var sections =
      section('digital', 'Digital', digitalHtml(r, context)) +
      listSection('place', 'Lugar',
        textItem(labels.localityLabel, r.comuna) + textItem('Ubicación', r.ubicacion) +
        textItem(labels.regionLabel, r.region) + countryItem + textItem('Lat / Lon', coordsText(r)) +
        textItem('Locator', locatorText(r)) + textItem('Desde ti', fromHereText(r))) +
      listSection('gear', 'Equipo',
        textItem('Potencia', r.potencia, ' W') + textItem('Ganancia', r.ganancia, ' dBi')) +
      listSection('license', 'Licencia',
        textItem('Otorga', r.otorga) + textItem('Vence', r.vence)) +
      section('notes', shown(r.notes) ? 'Notas' : 'Etiquetas', notes);

    return buildStationRfHtml(r) + (sections ? '<div class="sd-sections">' + sections + '</div>' : '') + actionsHtml(r);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (e) {
      var tile = e.target.closest ? e.target.closest('.js-copy') : null;
      if (!tile) return;
      var value = tile.getAttribute('data-copy');
      root.radiomapCopyText(value, 'Copiado: ' + value);
    });
  }

  var api = {
    bandaClass: bandaClass,
    stationFreqUnit: stationFreqUnit,
    stationRfModel: stationRfModel,
    buildStationRfHtml: buildStationRfHtml,
    buildStationRfInlineHtml: buildStationRfInlineHtml,
    buildStationRowHtml: buildStationRowHtml,
    buildStationBadgesHtml: buildStationBadgesHtml,
    buildStationDetailHtml: buildStationDetailHtml,
    conferenceLogoHtml: conferenceLogoHtml,
    stationPageSlug: stationPageSlug,
    stationPageUrl: stationPageUrl
  };
  Object.keys(api).forEach(function (name) { root[name] = api[name]; });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
