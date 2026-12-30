/**
 * List view — table by region, filters, share
 * Requires: conference-colors.js (buildConferenceColorMap), utils.js (escapeHtml, escapeAttr), data/data.js (NODES, COUNTRIES, VERSION), countries.js (radiomapCountry), location-filter.js (getFilteredNodes), share-view.js (buildShareViewURL), export-csv.js, theme.js, help.js, station-display.js (hasStationFieldValue), station-detail-ui.js (buildStationDetailHtml, buildStationBadgesHtml, bandaClass, stationFreqUnit), station-service-icons.js, global-groups.js (GLOBAL_GROUPS, classifyGlobalStation — shared with map.js)
 */
(function() {
  if (typeof NODES === 'undefined' || !NODES.length) return;

  /** Stable id for lista (map.js also sets this when the map loads). Needed when several rows share the same `signal`. */
  NODES.forEach(function (r, i) {
    r._idx = i;
  });

  if (typeof setRadiomapVersionDisplays === 'function') {
    setRadiomapVersionDisplays(typeof VERSION !== 'undefined' ? VERSION : null);
  } else if (typeof VERSION !== 'undefined') {
    var _av = document.getElementById('app-version');
    if (_av) _av.textContent = VERSION;
  }
  populateScopedFilterOptions();
  if (typeof loadFilterState === 'function') loadFilterState();
  if (typeof syncFilterTypeOptionsAvailability === 'function') syncFilterTypeOptionsAvailability();

  let sortCol = null;
  let sortDir = 'asc';

  function cmpStr(a, b) {
    const sa = (a == null || a === '') ? null : String(a);
    const sb = (b == null || b === '') ? null : String(b);
    if (sa === null && sb === null) return 0;
    if (sa === null) return 1;
    if (sb === null) return -1;
    return sa.localeCompare(sb, 'es', { sensitivity: 'base' });
  }
  function cmpNum(a, b) {
    const na = (a == null || a === '') ? null : parseFloat(a);
    const nb = (b == null || b === '') ? null : parseFloat(b);
    if (na === null && nb === null) return 0;
    if (na === null || isNaN(na)) return 1;
    if (nb === null || isNaN(nb)) return -1;
    return na - nb;
  }
  const SORT_COMPARATORS = {
    signal:    (a, b) => cmpStr(a.signal, b.signal),
    banda:     (a, b) => cmpStr(a.banda, b.banda),
    rx:        (a, b) => cmpNum(a.rx, b.rx),
    tx:        (a, b) => cmpNum(a.tx, b.tx),
    tono:      (a, b) => cmpNum(a.tono, b.tono),
    potencia:  (a, b) => cmpNum(a.potencia, b.potencia),
    nombre:    (a, b) => cmpStr(a.nombre, b.nombre),
    comuna:    (a, b) => cmpStr(a.comuna, b.comuna),
    ubicacion: (a, b) => cmpStr(a.ubicacion, b.ubicacion),
    _dist:     (a, b) => cmpNum(a._dist, b._dist),
  };

  function safeWebsiteUrl(w) {
    w = (w || '').trim();
    if (!/^https?:\/\//i.test(w)) return '';
    try {
      const u = new URL(w);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.href;
    } catch (e) {
      return '';
    }
  }
  function websiteLinkHtml(r) {
    const wurl = safeWebsiteUrl(r.website);
    if (!wurl) return '';
    return (
      ' <a href="' +
      escapeAttr(wurl) +
      '" class="station-website-link" target="_blank" rel="noopener noreferrer" aria-label="Sitio web" title="Sitio web"><span class="material-symbols-outlined" aria-hidden="true">language</span></a>'
    );
  }

  let stationDetailLastFocus = null;
  let stationDetailCurrentSignal = null;
  let stationDetailCurrentNodeIdx = null;

  function fieldShown(v) {
    if (typeof hasStationFieldValue === 'function') return hasStationFieldValue(v);
    return v != null && String(v).trim() !== '';
  }

  function cellEmptyClass(v) {
    if (typeof stationFieldEmptyClass === 'function') return stationFieldEmptyClass(v);
    return fieldShown(v) ? '' : ' cell-empty';
  }

  /** `data-svc` en la fila (CSV `serviceType`) para que las tarjetas móviles adapten su encabezado. */
  function svcDataAttr(r) {
    const t = r && r.serviceType != null ? String(r.serviceType).trim().toLowerCase() : '';
    return t ? ' data-svc="' + escapeAttr(t) + '"' : '';
  }

  /** Emisoras y ATC: el nombre es más útil que el indicativo como titular de la tarjeta móvil. */
  function isNameFirstRow(r) {
    const t = r && r.serviceType != null ? String(r.serviceType).trim().toLowerCase() : '';
    return (t === 'broadcast' || t === 'atc') && fieldShown(r.nombre);
  }

  function openStationDetail(signal, nodeIdxOpt, gaInteraction) {
    let r = null;
    if (nodeIdxOpt != null && nodeIdxOpt !== '') {
      const ni = parseInt(nodeIdxOpt, 10);
      if (!isNaN(ni) && NODES[ni]) r = NODES[ni];
    }
    if (!r && signal) r = NODES.find(n => n.signal === signal);
    if (!r) return;
    signal = r.signal;

    const overlay = document.getElementById('station-detail-overlay');
    const dialog = document.getElementById('station-detail-dialog');
    const titleEl = document.getElementById('station-detail-title');
    const subEl = document.getElementById('station-detail-sub');
    const badgesEl = document.getElementById('station-detail-badges');
    const bodyEl = document.getElementById('station-detail-body');
    const mapLink = document.getElementById('station-detail-map-link');
    const shareBtn = document.getElementById('station-detail-share');
    if (!overlay || !dialog || !titleEl || !subEl || !badgesEl || !bodyEl || !mapLink || !shareBtn) return;

    stationDetailCurrentSignal = signal;
    stationDetailCurrentNodeIdx = typeof r._idx === 'number' ? r._idx : NODES.indexOf(r);
    stationDetailLastFocus = document.activeElement;

    const distAnchor = typeof getDistanceFilterAnchor === 'function' ? getDistanceFilterAnchor() : null;
    let distKm = null;
    if (distAnchor && r.lat != null && r.lon != null && typeof haversine === 'function') {
      distKm = Math.round(haversine(distAnchor.lat, distAnchor.lon, r.lat, r.lon));
    }

    const hasSvc = typeof hasStationServiceType === 'function' ? hasStationServiceType(r) : !!r.isAir;
    titleEl.classList.toggle('station-detail-signal--with-service', hasSvc);
    const wurl = safeWebsiteUrl(r.website);
    const svcIcon = typeof stationServiceIconInlineHtml === 'function' ? stationServiceIconInlineHtml(r, '') : '';
    const sigHtml = svcIcon + escapeHtml(r.signal || '—');
    if (wurl) {
      titleEl.classList.add('station-detail-signal--with-web');
      titleEl.innerHTML = sigHtml + websiteLinkHtml(r);
    } else if (hasSvc) {
      titleEl.classList.remove('station-detail-signal--with-web');
      titleEl.innerHTML = sigHtml;
    } else {
      titleEl.classList.remove('station-detail-signal--with-web');
      titleEl.textContent = r.signal || '—';
    }
    subEl.textContent = fieldShown(r.nombre) ? String(r.nombre).trim() : '';
    badgesEl.innerHTML = buildStationBadgesHtml(r, { distKm: distKm });
    bodyEl.innerHTML = buildStationDetailHtml(r, 'modal');
    bodyEl.scrollTop = 0;

    if (r._isUser) {
      var userActionsWrap = document.createElement('div');
      userActionsWrap.className = 'station-detail-user-actions';

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'station-detail-edit-btn';
      editBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">edit</span> Editar';
      editBtn.addEventListener('click', function () {
        if (typeof window.myStations !== 'undefined') window.myStations.openEditStation(r.signal);
      });

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'station-detail-delete-btn';
      delBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">delete</span> Eliminar';
      delBtn.addEventListener('click', function () {
        if (confirm('¿Eliminar la estación "' + (r.signal || '') + '" de tus estaciones?')) {
          if (typeof window.myStations !== 'undefined') window.myStations.removeStation(r.signal);
        }
      });

      userActionsWrap.appendChild(editBtn);
      userActionsWrap.appendChild(delBtn);
      bodyEl.appendChild(userActionsWrap);
    }

    try {
      mapLink.href = typeof buildMapViewURLForStation === 'function'
        ? buildMapViewURLForStation(signal)
        : (function () {
            const u = new URL('index.html', window.location.href);
            u.searchParams.set('signal', signal);
            u.searchParams.set('sb', '0');
            return u.pathname + u.search + (u.hash || '');
          })();
    } catch (e) {
      mapLink.href =
        'index.html?signal=' + encodeURIComponent(signal) + '&sb=0';
    }

    mapLink.setAttribute('aria-label', 'Ver ' + (r.signal || 'estación') + ' en el mapa');

    updateStationDetailNav();

    if (typeof window.radiomapGaStationSelect === 'function') {
      var gaTag = gaInteraction != null && String(gaInteraction).trim() !== '' ? String(gaInteraction).trim() : 'list_row';
      window.radiomapGaStationSelect(signal, gaTag);
    }

    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    requestAnimationFrame(function () {
      try {
        dialog.focus();
      } catch (e2) { /* ignore */ }
    });
  }

  function closeStationDetail() {
    const overlay = document.getElementById('station-detail-overlay');
    const bodyEl = document.getElementById('station-detail-body');
    const titleEl = document.getElementById('station-detail-title');
    if (!overlay) return;
    if (titleEl) {
      titleEl.classList.remove('station-detail-signal--with-web', 'station-detail-signal--with-service');
      titleEl.textContent = '—';
    }
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    stationDetailCurrentSignal = null;
    stationDetailCurrentNodeIdx = null;
    if (bodyEl) bodyEl.innerHTML = '';
    const badgesEl = document.getElementById('station-detail-badges');
    if (badgesEl) badgesEl.innerHTML = '';
    try {
      if (stationDetailLastFocus && typeof stationDetailLastFocus.focus === 'function') {
        stationDetailLastFocus.focus();
      }
    } catch (e) { /* ignore */ }
    stationDetailLastFocus = null;
  }

  /**
   * Same grouping and row order as the list table: by country and region in administrative order (GLOBAL
   * first, unknown regions last), regions by min distance when there is a reference point, then optional
   * column sort within each region. A single country yields one block of regions; «todos» yields one per country.
   * @returns {Array<{ country: string, region: string, rows: Array }>}
   */
  function buildListRegionGroups(filtered) {
    const byKey = new Map();
    filtered.forEach(r => {
      const country = r.country || '';
      const region = r.region || '';
      const key = country + '|' + region;
      if (!byKey.has(key)) {
        const at = radiomapCountry.regionKeys(country || undefined).indexOf(region);
        byKey.set(key, { country, region, rows: [], known: at >= 0 || region === 'GLOBAL', rank: at });
      }
      byKey.get(key).rows.push(r);
    });

    const distAnchor = typeof getDistanceFilterAnchor === 'function' ? getDistanceFilterAnchor() : null;
    const minDist = rows => Math.min(...rows.map(r => r._dist ?? 9999));
    const countryOrder = [''].concat(radiomapCountry.countriesInScope());
    const countryDist = {};
    byKey.forEach(g => {
      g.dist = distAnchor ? minDist(g.rows) : 0;
      countryDist[g.country] = Math.min(countryDist[g.country] ?? Infinity, g.dist);
    });
    const groups = [...byKey.values()].sort((a, b) =>
      countryDist[a.country] - countryDist[b.country] ||
      countryOrder.indexOf(a.country) - countryOrder.indexOf(b.country) ||
      (a.known ? 0 : 1) - (b.known ? 0 : 1) ||
      (a.known ? a.dist - b.dist || a.rank - b.rank : 0));

    if (sortCol && SORT_COMPARATORS[sortCol]) {
      const cmp = SORT_COMPARATORS[sortCol];
      groups.forEach(g => { g.rows = g.rows.slice().sort((a, b) => sortDir === 'asc' ? cmp(a, b) : cmp(b, a)); });
    }
    return groups;
  }

  function updateStationDetailNav() {
    const prevBtn = document.getElementById('station-detail-prev');
    const nextBtn = document.getElementById('station-detail-next');
    const posEl = document.getElementById('station-detail-nav-position');
    if (!prevBtn || !nextBtn) return;

    const groups = buildListRegionGroups(getFiltered());
    const ordered = groups.flatMap(function (g) {
      return g.rows;
    });
    const idx = ordered.findIndex(function (row) {
      return row._idx === stationDetailCurrentNodeIdx;
    });
    const total = ordered.length;
    const atStart = idx <= 0;
    const atEnd = idx < 0 || idx >= total - 1;

    prevBtn.disabled = total === 0 || atStart || idx < 0;
    nextBtn.disabled = total === 0 || atEnd || idx < 0;

    if (posEl) {
      if (idx >= 0 && total > 0) {
        posEl.textContent = (idx + 1) + ' / ' + total;
        posEl.removeAttribute('hidden');
      } else {
        posEl.textContent = '';
        posEl.setAttribute('hidden', 'hidden');
      }
    }
  }

  function navigateStationDetail(delta) {
    if (stationDetailCurrentNodeIdx == null) return;
    const groups = buildListRegionGroups(getFiltered());
    const ordered = groups.flatMap(function (g) {
      return g.rows;
    });
    const idx = ordered.findIndex(function (row) {
      return row._idx === stationDetailCurrentNodeIdx;
    });
    if (idx < 0) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= ordered.length) return;
    const nextRow = ordered[nextIdx];
    openStationDetail(nextRow.signal, nextRow._idx, 'list_nav');
  }

  /** Las columnas dicen «MHz»; la radiodifusión AM va en kHz y lo indica en la celda. */
  function freqCellHtml(r, v) {
    if (!fieldShown(v)) return '';
    const unit = stationFreqUnit(r);
    return escapeHtml(String(v)) + (unit === 'MHz' ? '' : ' <span class="cell-freq-unit">' + unit + '</span>');
  }

  function sortBySignal(rows) {
    return rows.slice().sort(function (a, b) {
      return String(a.signal || '').localeCompare(String(b.signal || ''), 'es', { sensitivity: 'base' });
    });
  }

  /** Tabla de redes y canales (con notas: modo, uso) en vez de la tabla de región. */
  function buildNetsTableHtml(rows) {
    function cell(cls, label, v) {
      var text = fieldShown(v) ? escapeHtml(String(v)) : '';
      var titleAttr = text ? ' title="' + text + '"' : '';
      return '<td class="' + cls + cellEmptyClass(v) + '" data-label="' + label + '"' + titleAttr + '>' + text + '</td>';
    }
    var html = '<div class="global-panel-table-wrap"><table class="rpt-table"><thead><tr>' +
      '<th class="col-signal">Señal</th><th class="col-club">Red / Club</th><th class="col-banda">Banda</th>' +
      '<th class="col-rx">RX (MHz)</th><th class="col-tx">TX (MHz)</th><th class="col-tono">Tono</th><th class="col-notes">Notas</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var sigAttr = (r.signal || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      var shareBtn = '<span class="cell-signal-share"><button type="button" class="share-btn" data-signal="' + sigAttr + '" aria-label="Compartir ' + sigAttr + '" title="Compartir detalles"><span class="material-symbols-outlined" aria-hidden="true">share</span></button></span>';
      html += '<tr class="rpt-row" tabindex="0" data-signal="' + sigAttr + '" data-node-idx="' + r._idx + '"' + svcDataAttr(r) + '>' +
        '<td class="cell-signal" data-label="Señal"><span class="cell-signal-left"><span class="cell-signal-main">' + escapeHtml(r.signal || '—') + '</span></span>' + shareBtn + '</td>' +
        cell('cell-club', 'Red / Club', r.nombre) +
        cell('cell-banda', 'Banda', r.banda) +
        cell('cell-freq freq-rx', 'RX (MHz)', r.rx) +
        cell('cell-freq freq-tx', 'TX (MHz)', r.tx) +
        cell('cell-tone', 'Tono', r.tono) +
        cell('cell-notes', 'Notas', r.notes) +
        '</tr>';
    });
    return html + '</tbody></table></div>';
  }

  /** GLOBAL zone (CB, FRS, international channels): grouped/collapsible instead of the standard region table, mirroring scripts/map.js's Global panel. */
  function buildGlobalZoneHtml(rows) {
    var c = typeof getFilterCriteria === 'function' ? getFilterCriteria() : { q: '', bandas: [], types: [], conferences: [] };
    var isFiltering = !!c.q || (c.bandas && c.bandas.length) || (c.types && c.types.length) || (c.conferences && c.conferences.length);
    var byGroup = {};
    sortBySignal(rows).forEach(function (r) {
      var g = classifyGlobalStation(r);
      (byGroup[g.key] = byGroup[g.key] || []).push(r);
    });
    var html = '';
    GLOBAL_GROUPS.forEach(function (g) {
      var groupRows = byGroup[g.key];
      if (!groupRows || !groupRows.length) return;
      var openAttr = shouldGroupBeOpen(g.key, isFiltering) ? ' open' : '';
      html += '<details class="global-group global-subgroup" data-group-key="' + g.key + '"' + openAttr + '>' +
        '<summary class="global-group__summary"><span class="global-group__title">' + escapeHtml(g.title) + '</span>' +
        '<span class="global-group__count">' + groupRows.length + '</span></summary>' +
        buildNetsTableHtml(groupRows) + '</details>';
    });
    return html;
  }

  function render(filtered) {
    if (typeof syncNearRadiusControl === 'function') syncNearRadiusControl();
    const main = document.getElementById('main-content');
    document.getElementById('shown-count').textContent = filtered.length;
    document.getElementById('total-count').textContent = radiomapCountry.countStationsInScope();
    document.getElementById('regions-count').textContent = radiomapCountry.countRegions(filtered);
    document.getElementById('clubs-count').textContent = filtered.length ? new Set(filtered.map(r => r.nombre).filter(Boolean)).size : 0;
    document.getElementById('filter-nearme').textContent =
      typeof formatNearMeFilterSuffix === 'function' ? formatNearMeFilterSuffix() : (getNearMeLocation() ? ' · cerca de mí' : '');

    // Zona «ONDA CORTA» (shortwave-list.js): va al final; si no hay repetidoras pero sí emisoras que coinciden, se muestra sola.
    const swHtml = window.radiomapShortwave && typeof window.radiomapShortwave.zoneHtml === 'function'
      ? window.radiomapShortwave.zoneHtml()
      : '';

    if (filtered.length === 0) {
      if (swHtml) {
        main.innerHTML = swHtml;
        window.radiomapShortwave.hydrate();
        return;
      }
      main.innerHTML = typeof buildGuidedEmptyStateHtml === 'function'
        ? buildGuidedEmptyStateHtml()
        : '<div class="no-results">No se encontraron resultados para la búsqueda actual.</div>';
      return;
    }

    const distAnchor = typeof getDistanceFilterAnchor === 'function' ? getDistanceFilterAnchor() : null;
    const showDistance = !!distAnchor;
    const regionGroups = buildListRegionGroups(filtered);

    function thSort(col, label) {
      const active = sortCol === col;
      const ariaSortAttr = active ? ` aria-sort="${sortDir === 'asc' ? 'ascending' : 'descending'}"` : ' aria-sort="none"';
      return `<th data-sort-col="${col}"${ariaSortAttr}>${label}<span class="sort-arrow" aria-hidden="true"></span></th>`;
    }

    /** Region header as a <details> summary (badge + count), reused for every zone so the whole list is collapsible, same as the map's Global panel. */
    function buildZoneSummaryHtml(grp) {
      const reg = grp.region;
      const count = grp.rows.length;
      if (!reg) return '';
      const color = radiomapCountry.regionColor(grp);
      return `<summary class="global-group__summary"><span class="zone-badge" style="border-color: ${color}; color: ${color}">${escapeHtml(reg)}</span><span class="zone-count"><span>${count}</span> estaci${count !== 1 ? 'ones' : 'ón'}</span></summary>`;
    }

    const regionFilterCriteria = typeof getFilterCriteria === 'function' ? getFilterCriteria() : { q: '', bandas: [], types: [], conferences: [] };
    const regionIsFiltering = !!regionFilterCriteria.q || (regionFilterCriteria.bandas && regionFilterCriteria.bandas.length) || (regionFilterCriteria.types && regionFilterCriteria.types.length) || (regionFilterCriteria.conferences && regionFilterCriteria.conferences.length);

    /** Con todos los países, cada bloque de regiones lleva el nombre de su país. */
    const showCountryHeads = radiomapCountry.isAllCountries();
    let headCountry = null;

    let html = '';
    regionGroups.forEach(function (grp) {
      if (showCountryHeads && grp.country !== headCountry) {
        headCountry = grp.country;
        const n = regionGroups.reduce((sum, g) => sum + (g.country === headCountry ? g.rows.length : 0), 0);
        html += `<h2 class="country-zone-head">${escapeHtml(radiomapCountry.countryName(headCountry))} <span class="country-zone-head__count">${n}</span></h2>`;
      }
      const reg = grp.region;
      const rows = grp.rows;
      const summary = buildZoneSummaryHtml(grp);
      const localityLabel = escapeHtml(radiomapCountry.countryConfig(grp.country).localityLabel);
      // Chile conserva la clave sin país: es la que ya está guardada en los navegadores.
      const regionGroupKey = 'region:' + (grp.country && grp.country !== 'CL' ? grp.country + ':' : '') + reg;
      const regionOpenAttr = (typeof shouldGroupBeOpen === 'function' ? shouldGroupBeOpen(regionGroupKey, regionIsFiltering) : true) ? ' open' : '';

      if (reg === 'GLOBAL' && typeof classifyGlobalStation === 'function') {
        html += `<div class="zone-group" data-region="${reg}"><details class="global-group" data-group-key="${regionGroupKey}"${regionOpenAttr}>${summary}${buildGlobalZoneHtml(rows)}</details></div>`;
        return;
      }

      if (radiomapCountry.isNationalOrGlobal(grp)) {
        html += `<div class="zone-group" data-region="${reg}"><details class="global-group" data-group-key="${regionGroupKey}"${regionOpenAttr}>${summary}${buildNetsTableHtml(sortBySignal(rows))}</details></div>`;
        return;
      }

      html += `<div class="zone-group" data-region="${reg}"><details class="global-group" data-group-key="${regionGroupKey}"${regionOpenAttr}>${summary}
        <table class="rpt-table">
          <thead><tr>
            ${thSort('signal','Señal')}
            ${showDistance ? thSort('_dist','Distancia') : ''}
            ${thSort('rx','RX (MHz)')}${thSort('tx','TX (MHz)')}${thSort('tono','Tono')}${thSort('potencia','Pot. W')}
            ${thSort('nombre','Club / Titular')}${thSort('comuna', localityLabel)}${thSort('ubicacion','Ubicación')}
          </tr></thead>
          <tbody>`;

      rows.forEach(r => {
        const bc = bandaClass(r.banda);
        const bandaShort = (r.banda || '').replace('/FM','');
        const confEsc = escapeAttr(r.conference || '');
        const echolinkBadge = r.isEcholink ? `<span class="badge-echolink" title="${confEsc}">Echolink</span>` : '';
        const dmrBadge = r.isDMR && !r.isEcholink ? `<span class="badge-dmr" title="${confEsc}">DMR</span>` : '';
        const svcBadge = typeof stationServiceBadgeHtml === 'function' ? stationServiceBadgeHtml(r) : '';
        const userBadge = r._isUser ? '<span class="badge-user-station">★ Agregada por mí</span>' : '';
        const userRowClass = r._isUser ? ' rpt-row--user' : '';
        const distHasVal = showDistance && r._dist != null && typeof r._dist === 'number' && !isNaN(r._dist);
        const distCell = showDistance
          ? `<td class="cell-dist${distHasVal ? '' : ' cell-empty'}" data-label="Distancia">${distHasVal ? r._dist + ' km' : ''}</td>`
          : '';
        const sigAttr = (r.signal || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        const webLink = websiteLinkHtml(r);
        const sigLead = typeof stationServiceIconInlineHtml === 'function' ? stationServiceIconInlineHtml(r, '') : '';
        const clubStrong = fieldShown(r.nombre) ? `<strong>${escapeHtml(r.nombre)}</strong>` : '';
        const clubSmall = fieldShown(r.region) ? `<small>${escapeHtml(r.region)}</small>` : '';
        const clubEmpty = !fieldShown(r.nombre) && !fieldShown(r.region);
        const shareBtn = `<span class="cell-signal-share"><button type="button" class="share-btn" data-signal="${(r.signal || '').replace(/"/g, '&quot;')}" aria-label="Compartir ${(r.signal || '').replace(/"/g, '&quot;')}" title="Compartir detalles"><span class="material-symbols-outlined" aria-hidden="true">share</span></button></span>`;
        const bandaBadge = fieldShown(r.banda)
          ? `<span class="cell-signal-banda"><span class="badge-banda ${bc}">${escapeHtml(bandaShort)}</span></span>`
          : '';
        // Tarjetas móviles: emisoras/ATC encabezan con el nombre (oculto en la tabla de escritorio vía CSS).
        const nameTitle = isNameFirstRow(r) ? `<span class="cell-signal-title">${escapeHtml(r.nombre)}</span>` : '';
        html += `<tr class="rpt-row${userRowClass}" tabindex="0" data-signal="${sigAttr}" data-node-idx="${r._idx}"${svcDataAttr(r)}>
          <td class="cell-signal" data-label="Señal"><span class="cell-signal-left">${nameTitle}<span class="cell-signal-main">${sigLead}<span class="cell-signal-call">${escapeHtml(r.signal || '—')}</span>${webLink} ${echolinkBadge}${dmrBadge}${svcBadge}${userBadge}</span>${bandaBadge}</span>${shareBtn}</td>
          ${distCell}
          <td class="cell-freq freq-rx${cellEmptyClass(r.rx)}" data-label="RX (MHz)">${freqCellHtml(r, r.rx)}</td>
          <td class="cell-freq freq-tx${cellEmptyClass(r.tx)}" data-label="TX (MHz)">${freqCellHtml(r, r.tx)}</td>
          <td class="cell-tone${cellEmptyClass(r.tono)}" data-label="Tono">${fieldShown(r.tono) ? escapeHtml(String(r.tono)) : ''}</td>
          <td class="cell-pot${cellEmptyClass(r.potencia)}" data-label="Pot. W">${fieldShown(r.potencia) ? r.potencia + ' W' : ''}</td>
          <td class="cell-club${clubEmpty ? ' cell-empty' : ''}" data-label="Club / Titular">${clubStrong}${clubSmall}</td>
          <td class="cell-comuna${cellEmptyClass(r.comuna)}" data-label="${localityLabel}">${fieldShown(r.comuna) ? escapeHtml(r.comuna) : ''}</td>
          <td class="cell-ub${cellEmptyClass(r.ubicacion)}" data-label="Ubicación">${fieldShown(r.ubicacion) ? escapeHtml(r.ubicacion) : ''}</td>
        </tr>`;
      });

      html += `</tbody></table></details></div>`;
    });

    main.innerHTML = html + swHtml;
    if (swHtml) window.radiomapShortwave.hydrate();
    highlightSharedSignalRow(main);
  }

  function highlightSharedSignalRow(main) {
    try {
      const sig = new URLSearchParams(window.location.search).get('signal');
      if (!sig || !main) return;
      const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(sig) : sig.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const tr = main.querySelector('tr[data-signal="' + esc + '"]');
      if (!tr) return;
      tr.classList.add('row-shared-highlight');
      requestAnimationFrame(function () {
        tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    } catch (e) { /* ignore */ }
  }

  function toggleNearMe() {
    const loc = getNearMeLocation();
    if (loc) {
      clearNearMeLocation();
      updateNearMeButtonState();
      if (typeof saveFilterState === 'function') saveFilterState();
      render(getFiltered());
      if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
      return;
    }
    if (!navigator.geolocation) {
      radiomapToast('Tu navegador no soporta geolocalización.', { error: true });
      return;
    }
    const btn = document.getElementById('btn-nearme');
    if (btn) btn.disabled = true;
    requestNearMeLocation(
      function () {
        updateNearMeButtonState();
        if (typeof saveFilterState === 'function') saveFilterState();
        render(getFiltered());
        if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
        if (btn) btn.disabled = false;
      },
      function () {
        if (btn) btn.disabled = false;
        radiomapToast('No se pudo obtener tu ubicación. Verifica que el permiso esté concedido.', { error: true });
      }
    );
  }
  window.toggleNearMe = toggleNearMe;

  function getFiltered() {
    return typeof getFilteredNodes === 'function'
      ? getFilteredNodes({ sortByDistance: true })
      : [];
  }

  /**
   * Share link to lista view with current filters / cerca de mí + signal (opens station dialog on open).
   * Uses buildShareViewURL from share-view.js when available.
   */
  function buildStationShareLink(signal) {
    let urlStr = typeof buildShareViewURL === 'function' ? buildShareViewURL() : window.location.href;
    try {
      const u = new URL(urlStr);
      u.hash = '';
      if (signal) u.searchParams.set('signal', signal);
      urlStr = u.toString();
    } catch (e) {
      const sep = String(urlStr).indexOf('?') >= 0 ? '&' : '?';
      urlStr = String(urlStr).split('#')[0] + sep + 'signal=' + encodeURIComponent(signal || '');
    }
    return urlStr;
  }

  function shareStation(signal) {
    const r = NODES.find(n => n.signal === signal);
    if (!r) return;
    const urlStr = buildStationShareLink(signal);
    if (typeof radiomapPerformShare === 'function') {
      radiomapPerformShare({ urlOverride: urlStr, withScreenshot: false, title: r.signal || 'Radiomap' });
      return;
    }
    const title = r.signal || 'Radiomap';
    const text = '¡Hola! Te comparto este mapa de estaciones de radio: ' + urlStr;
    if (navigator.share) {
      navigator.share({ title, text, url: urlStr }).catch(function () {
        if (typeof fallbackCopyShareUrl === 'function') fallbackCopyShareUrl(urlStr);
      });
    } else if (typeof fallbackCopyShareUrl === 'function') {
      fallbackCopyShareUrl(urlStr);
    } else {
      window.prompt('Copia este enlace:', urlStr);
    }
  }

  document.getElementById('main-content').addEventListener('click', function (e) {
    const th = e.target.closest('th[data-sort-col]');
    if (th) {
      const col = th.getAttribute('data-sort-col');
      if (sortCol === col) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortCol = col;
        sortDir = 'asc';
      }
      render(getFiltered());
      return;
    }
    const btn = e.target.closest('.share-btn');
    if (btn && btn.dataset.signal !== undefined) {
      e.stopPropagation();
      shareStation(btn.dataset.signal);
      return;
    }
    const tr = e.target.closest('tr.rpt-row');
    if (tr) openRowDetail(tr);
  });

  // Filas enfocables (tabindex=0): Enter / Espacio abren el detalle igual que un clic.
  document.getElementById('main-content').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tr = e.target.closest('tr.rpt-row');
    if (!tr || e.target !== tr) return;
    e.preventDefault();
    e.stopPropagation();
    openRowDetail(tr);
  });

  function openRowDetail(tr) {
    const idxStr = tr.getAttribute('data-node-idx');
    const ni = idxStr != null && idxStr !== '' ? parseInt(idxStr, 10) : NaN;
    if (!isNaN(ni) && NODES[ni]) {
      openStationDetail(NODES[ni].signal, ni);
      return;
    }
    const sig = tr.getAttribute('data-signal');
    if (sig) openStationDetail(sig);
  }

  // Encabezados de región pegajosos: quedan justo bajo .sticky-top (su alto cambia con la barra / hoja de filtros).
  (function syncStickyTopOffset() {
    const top = document.querySelector('.sticky-top');
    if (!top) return;
    function apply() {
      document.documentElement.style.setProperty('--list-sticky-top', Math.round(top.getBoundingClientRect().height) + 'px');
    }
    apply();
    if (typeof ResizeObserver === 'function') new ResizeObserver(apply).observe(top);
    else window.addEventListener('resize', apply);
  })();

  (function initStationDetailDialog() {
    const overlay = document.getElementById('station-detail-overlay');
    const closeBtn = document.getElementById('station-detail-close');
    const shareBtn = document.getElementById('station-detail-share');
    const prevBtn = document.getElementById('station-detail-prev');
    const nextBtn = document.getElementById('station-detail-next');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) closeStationDetail();
      });
    }
    if (closeBtn) closeBtn.addEventListener('click', closeStationDetail);
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        if (stationDetailCurrentSignal) shareStation(stationDetailCurrentSignal);
      });
    }
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        navigateStationDetail(-1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        navigateStationDetail(1);
      });
    }
    document.addEventListener('keydown', function (e) {
      const ov = document.getElementById('station-detail-overlay');
      const open = ov && ov.classList.contains('open');
      if (open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        e.stopPropagation();
        navigateStationDetail(e.key === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if (e.key !== 'Escape') return;
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        closeStationDetail();
      }
    }, true);
  })();

  const searchEl = document.getElementById('search');
  if (searchEl) {
    const debouncedSearch = typeof debounce === 'function'
      ? debounce(function () {
          if (typeof saveFilterState === 'function') saveFilterState();
          render(getFiltered());
          if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
        }, 200)
      : function () {
          if (typeof saveFilterState === 'function') saveFilterState();
          render(getFiltered());
          if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
        };
    searchEl.addEventListener('input', debouncedSearch);
    searchEl.addEventListener('change', function () {
      if (typeof saveFilterState === 'function') saveFilterState();
      render(getFiltered());
      if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
    });

    function isListOverlayOpen() {
      const help = document.getElementById('help-overlay');
      if (help && help.classList.contains('open')) return true;
      const station = document.getElementById('station-detail-overlay');
      if (station && station.classList.contains('open')) return true;
      return false;
    }

    function activeElementIsEditable() {
      const el = document.activeElement;
      if (!el || el.nodeType !== 1) return false;
      const tag = el.nodeName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable) return true;
      return false;
    }

    document.addEventListener('keydown', function focusSearchOnPrintableKey(e) {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1) return;
      if (activeElementIsEditable()) return;
      if (isListOverlayOpen()) return;
      if (e.key === ' ' && document.activeElement && document.activeElement.matches &&
          document.activeElement.matches('button, [role="button"], a[href], summary')) return;

      e.preventDefault();
      searchEl.focus();
      const start = searchEl.selectionStart != null ? searchEl.selectionStart : searchEl.value.length;
      const end = searchEl.selectionEnd != null ? searchEl.selectionEnd : searchEl.value.length;
      const val = searchEl.value;
      searchEl.value = val.slice(0, start) + e.key + val.slice(end);
      searchEl.setSelectionRange(start + 1, start + 1);
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Ctrl/⌘+F → buscador. Si ya está enfocado, se deja pasar la búsqueda nativa del navegador.
    searchEl.setAttribute('aria-keyshortcuts', 'Control+F Meta+F');
    document.addEventListener('keydown', function focusSearchOnCtrlF(e) {
      if (e.defaultPrevented) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key !== 'f' && e.key !== 'F') return;
      if (document.activeElement === searchEl) return;
      e.preventDefault();
      searchEl.focus();
      searchEl.select();
    });
  }
  window.__radiomapListMultiselectChange = function () {
    render(getFiltered());
  };
  window.__radiomapListRadiusChange = function () {
    render(getFiltered());
  };

  updateNearMeButtonState();

  function closeMenu() {
    const menu = document.getElementById('header-menu');
    const toggle = document.getElementById('menu-toggle');
    if (menu) menu.classList.remove('open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }

  if (typeof window.radiomapWireFilterBottomSheet === 'function') {
    window.radiomapWireFilterBottomSheet({
      detailsId: 'list-filters-details',
      closeMenu: closeMenu
    });
  }

  var menuToggleList = document.getElementById('menu-toggle');
  if (menuToggleList) {
    menuToggleList.addEventListener('click', function() {
      const menu = document.getElementById('header-menu');
      if (!menu) return;
      const open = menu.classList.toggle('open');
      this.setAttribute('aria-expanded', open);
    });
  }

  function getExportCriteria() {
    return typeof getExportFilterCriteria === 'function' ? getExportFilterCriteria() : { search: '', nearMe: !!(typeof getDistanceFilterAnchor === 'function' && getDistanceFilterAnchor()), bandas: [], regions: [], types: [], conferences: [] };
  }
  function openExportDialog() {
    const dialog = document.getElementById('export-dialog');
    if (!dialog) return;
    const exportRows = getFiltered().filter(r => r.serviceType !== 'broadcast');
    const criteria = getExportCriteria();

    document.getElementById('export-dialog-csv').onclick = function() {
      if (typeof window.radiomapGaEvent === 'function') window.radiomapGaEvent('radiomap_csv_download', { page_type: 'list' });
      exportRepeatersCSV(exportRows, criteria);
      if (window.myStations) window.myStations.clearPendingExport();
      dialog.close();
    };

    const radioList = document.getElementById('export-dialog-radios');
    radioList.innerHTML = '';
    (window.RADIOMAP_EXPORTERS || []).forEach(function(exp) {
      const btn = document.createElement('button');
      btn.className = 'export-dialog__option';
      btn.appendChild(document.createTextNode(exp.label));
      const badge = document.createElement('span');
      badge.className = 'export-dialog__badge';
      badge.textContent = exportRows.length;
      btn.appendChild(badge);
      btn.onclick = function() {
        if (typeof window.radiomapGaEvent === 'function') window.radiomapGaEvent('radiomap_exporter_download', { page_type: 'list', exporter: exp.id });
        if (typeof window[exp.fn] === 'function') window[exp.fn](exportRows, criteria);
        dialog.close();
      };
      const row = document.createElement('div');
      row.className = 'export-dialog__option-row';
      row.appendChild(btn);
      if (exp.url) {
        const link = document.createElement('a');
        link.className = 'export-dialog__option-link';
        try { link.textContent = new URL(exp.url).hostname; } catch(_) { link.textContent = exp.url; }
        link.href = exp.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        row.appendChild(link);
      }
      radioList.appendChild(row);
    });

    var visibleCountEl = document.getElementById('export-dialog-visible-count');
    if (visibleCountEl) visibleCountEl.textContent = exportRows.length;

    var importFileEl  = document.getElementById('export-dialog-import-file');
    var importNameEl  = document.getElementById('export-dialog-import-filename');
    var importBtnEl   = document.getElementById('export-dialog-import-btn');
    var importResultEl = document.getElementById('export-dialog-import-result');
    if (importFileEl) importFileEl.value = '';
    if (importNameEl) importNameEl.textContent = 'Seleccionar archivo...';
    if (importBtnEl)  importBtnEl.disabled = true;
    if (importResultEl) { importResultEl.hidden = true; importResultEl.innerHTML = ''; }
    if (importFileEl && importNameEl && importBtnEl) {
      importFileEl.onchange = function() {
        var hasFile = !!(this.files && this.files.length);
        importNameEl.textContent = hasFile ? this.files[0].name : 'Seleccionar archivo...';
        importBtnEl.disabled = !hasFile;
      };
    }
    if (importBtnEl && importFileEl && importResultEl) {
      importBtnEl.onclick = function() {
        var file = importFileEl.files && importFileEl.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function(ev) {
          var escStr = function(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); };
          if (typeof window.myStations === 'undefined') {
            importResultEl.innerHTML = 'Error interno.';
            importResultEl.className = 'export-dialog__import-result export-dialog__import-result--err';
            importResultEl.hidden = false;
            return;
          }
          var r = window.myStations.importCSV(ev.target.result);
          var msg = '';
          if (r.errors.length) msg += '<strong>Errores (' + r.errors.length + '):</strong> ' + escStr(r.errors.slice(0,3).join('; ')) + '. ';
          if (r.skipped > 0) msg += r.skipped + ' fila' + (r.skipped !== 1 ? 's' : '') + ' omitida' + (r.skipped !== 1 ? 's' : '') + ' (señal ya existe). ';
          if (r.added > 0) msg += '<strong>' + r.added + ' estación' + (r.added !== 1 ? 'es' : '') + ' agregada' + (r.added !== 1 ? 's' : '') + '.</strong>';
          if (!msg) msg = 'No se agregó ninguna estación.';
          importResultEl.innerHTML = msg;
          importResultEl.className = 'export-dialog__import-result export-dialog__import-result--' + (r.added > 0 ? 'ok' : r.errors.length ? 'err' : 'warn');
          importResultEl.hidden = false;
          if (r.added > 0) setTimeout(function() { dialog.close(); if (window.myStations) window.myStations.releaseBeforeUnload(); location.reload(); }, 1200);
        };
        reader.readAsText(file, 'UTF-8');
      };
    }

    document.getElementById('export-dialog-cancel').onclick = function() { dialog.close(); };
    dialog.showModal();
  }

  document.querySelectorAll('#btn-download-csv, #btn-download-csv-menu').forEach(btn => {
    btn.addEventListener('click', function(e) {
      e.preventDefault();
      closeMenu();
      openExportDialog();
    });
  });

  const _exportDlg = document.getElementById('export-dialog');
  if (_exportDlg) _exportDlg.addEventListener('click', function(e) {
    if (e.target === this) this.close();
  });

  document.addEventListener('click', function(e) {
    const menu = document.getElementById('header-menu');
    const toggle = document.getElementById('menu-toggle');
    if (menu && toggle && menu.classList.contains('open') && !menu.contains(e.target) && !toggle.contains(e.target)) {
      closeMenu();
    }
  });

  window.__radiomapAfterClearFilters = function () {
    render(getFiltered());
  };

  /** Re-render completo con los filtros actuales (lo usa shortwave-list.js al activar/desactivar onda corta). */
  window.radiomapListRender = function () {
    render(getFiltered());
  };

  render(getFiltered());

  (function maybeOpenStationDetailFromUrl() {
    try {
      const sig = new URLSearchParams(window.location.search).get('signal');
      if (!sig || !NODES.some(n => n.signal === sig)) return;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          openStationDetail(sig, undefined, 'url_signal');
        });
      });
    } catch (e) { /* ignore */ }
  })();
})();
