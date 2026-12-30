/**
 * «¿Qué escuché?» (mapa y lista): al escribir una frecuencia en #search ofrece las estaciones próximas a ella, sin
 * importar los filtros ni que el dial marque unos kHz de más. Con onda corta suma las emisoras al aire ahora.
 * Requiere freq-match.js, station-detail-ui.js, location-filter.js; onda corta: shortwave-live.js, shortwave-loader.js.
 */
(function () {
  'use strict';

  var MAX_ROWS = 40;
  var search = document.getElementById('search');
  var controls = document.querySelector('.radiomap-toolbar-host .controls');
  if (!search || !controls) return;
  var fm = window.radiomapFreqMatch;

  var chip = document.createElement('button');
  chip.type = 'button';
  chip.id = 'freq-lookup-chip';
  chip.className = 'freq-lookup-chip js-freq-lookup';
  chip.hidden = true;
  controls.appendChild(chip);

  var dialog = document.createElement('dialog');
  dialog.id = 'freq-lookup-dialog';
  dialog.setAttribute('aria-labelledby', 'freq-lookup-title');
  document.body.appendChild(dialog);

  function distanceFromHere(node) {
    var here = getNearMeLocation();
    return here && radiomapGeo.hasCoords(node) ? haversine(here.lat, here.lon, node.lat, node.lon) : null;
  }

  function findMatches(khz) {
    return fm.matches(NODES.filter(radiomapCountry.isInCountryScope), khz, distanceFromHere);
  }

  /** Texto de la oferta para lo escrito en el buscador, o '' si no es una frecuencia con algo que mostrar. */
  function offerHtml() {
    var khz = fm.parseKhz(search.value);
    if (khz === null) return '';
    var count = findMatches(khz).length;
    if (!count && !fm.isShortwave(khz)) return '';
    return '<strong>¿Escuchaste ' + fm.formatKhz(khz) + '?</strong> ' +
      (count ? count + (count === 1 ? ' estación' : ' estaciones') + ' a ±' + fm.toleranceKhz(khz) + ' kHz' : 'Ver emisoras de onda corta al aire');
  }

  function syncChip() {
    var html = offerHtml();
    chip.hidden = !html;
    chip.innerHTML = html;
  }

  /** Para «Sin resultados»: con 146.735 no hay coincidencia exacta y ese aviso tapa el buscador del mapa. */
  window.radiomapFreqOfferButtonHtml = function () {
    var html = offerHtml();
    return html ? '<button type="button" class="freq-lookup-chip freq-lookup-chip--empty js-freq-lookup">' + html + '</button>' : '';
  };

  function diffText(diff) {
    return diff === 0 ? 'frecuencia exacta' : (diff > 0 ? '+' : '−') + Math.abs(diff) + ' kHz';
  }

  function stationsHtml(khz) {
    var found = findMatches(khz);
    if (!found.length) return '';
    var hasLocation = !!getNearMeLocation();
    return '<h3 class="sb-section-title">Estaciones</h3>' +
      '<p class="freq-lookup__hint">' +
      (found.length > MAX_ROWS ? 'Las ' + MAX_ROWS + ' más parecidas de ' + found.length + '. ' : '') +
      (hasLocation ? 'A igual frecuencia, primero las más cercanas a ti.' : 'Activa «Cerca de mí» para ver primero las más cercanas.') + '</p>' +
      found.slice(0, MAX_ROWS).map(function (m) {
        var both = Number(m.node.rx) === Number(m.node.tx) || !m.node.rx || !m.node.tx;
        return buildStationRowHtml(m.node, {
          dist: m.km === null ? '' : Math.round(m.km) + ' km',
          note: (both ? '' : 'Coincide ' + m.side.toUpperCase() + ' · ') + diffText(m.diffKhz),
          from: 'freq_lookup'
        });
      }).join('');
  }

  function shortwaveHtml(khz, sw) {
    var live = window.radiomapShortwaveLive;
    var F = live.FIELDS;
    var now = window.radiomapShortwaveLoader.now();
    var items = live.liveEntries(sw, now).filter(function (it) {
      return Math.abs(it.entry[F.KHZ] - khz) <= fm.toleranceKhz(khz);
    }).sort(function (a, b) {
      return Math.abs(a.entry[F.KHZ] - khz) - Math.abs(b.entry[F.KHZ] - khz);
    });
    return '<h3 class="sb-section-title">Onda corta al aire ahora</h3>' + (items.length
      ? items.map(function (it) {
        var en = it.entry;
        return '<div class="freq-lookup__sw"><strong>' + escapeHtml(sw.stations[en[F.STATION]][0]) + '</strong> ' +
          '<span class="rf-inline__value">' + en[F.KHZ] + '</span> <span class="rf-inline__label">kHz</span><br>' +
          '<span class="freq-lookup__hint">' + escapeHtml([live.langLabel(sw, en[F.LANG]), live.slotLabel(en, now), sw.sites[en[F.SITE]][2]].filter(Boolean).join(' · ')) + '</span></div>';
      }).join('')
      : '<p class="freq-lookup__hint">Ninguna emisora programada en esta frecuencia a esta hora (horarios EiBi).</p>');
  }

  function open() {
    var khz = fm.parseKhz(search.value);
    if (khz === null) return;
    var wantsShortwave = fm.isShortwave(khz);
    dialog.innerHTML = '<div class="freq-lookup__head"><h2 id="freq-lookup-title">¿Qué escuché en ' + fm.formatKhz(khz) + '?</h2>' +
      '<button type="button" class="sidebar-close js-close" aria-label="Cerrar"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div>' +
      '<div class="freq-lookup__body">' + stationsHtml(khz) +
      (wantsShortwave ? '<div class="js-shortwave" aria-live="polite"><p class="freq-lookup__hint">Buscando emisoras de onda corta…</p></div>' : '') + '</div>';
    dialog.showModal();
    if (window.radiomapGaFreqLookup) radiomapGaFreqLookup(khz);
    if (!wantsShortwave) return;
    var box = dialog.querySelector('.js-shortwave');
    window.radiomapShortwaveLoader.ensureData().then(function (sw) {
      box.innerHTML = shortwaveHtml(khz, sw);
    }).catch(function () {
      box.innerHTML = '<p class="freq-lookup__hint">No se pudieron cargar los datos de onda corta.</p>';
    });
  }

  /** En el mapa sólo se puede elegir una estación visible: quitar lo que la oculte. */
  function showOnMap(node) {
    search.value = '';
    syncChip();
    if (node.serviceType === 'broadcast' && !isBroadcastVisible()) toggleBroadcastVisibility();
    clearRadiusRefSignal();
    var near = getNearMeLocation();
    if (!nodeMatchesFilterCriteria(node, getFilterCriteria(), near ? { lat: near.lat, lon: near.lon, kind: 'gps' } : null)) {
      clearAllFilters();
      radiomapToast('Se quitaron los filtros para mostrar ' + node.signal + '.');
    }
    window.selectRepeater(node._idx, 'freq_lookup');
    if (radiomapGeo.hasCoords(node)) window.__radiomapLeafletMap.setView([node.lat, node.lon], Math.max(window.__radiomapLeafletMap.getZoom(), 9));
  }

  function onRow(e) {
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (e.type === 'click' && (e.target === dialog || e.target.closest('.js-close'))) { dialog.close(); return; }
    var row = e.target.closest('.neighbor-row');
    if (!row) return;
    e.preventDefault();
    var node = NODES[Number(row.getAttribute('data-idx'))];
    dialog.close();
    if (typeof window.selectRepeater === 'function') showOnMap(node);
    else window.radiomapOpenStationDetail(node.signal, node._idx, 'freq_lookup');
  }

  dialog.addEventListener('click', onRow);
  dialog.addEventListener('keydown', onRow);
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.js-freq-lookup')) open();
  });
  search.addEventListener('input', debounce(syncChip, 200));
  search.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !offerHtml()) return;
    e.preventDefault(); // si no, el mismo Enter activa «Cerrar», que recibe el foco al abrir
    open();
  });
  document.addEventListener('radiomap:filters-cleared', syncChip);
  // map.js y list.js llenan el buscador desde la URL o la sesión.
  window.addEventListener('load', syncChip);
})();
