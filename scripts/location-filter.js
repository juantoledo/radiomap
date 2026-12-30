/**
 * Near-me + multiselect filters (checkbox lists in .filter-checkbox-list).
 * Requires global NODES (data/data.js) for getVisibleNodeIndices / getFilteredNodes, countries.js
 * (radiomapCountry) and conference-colors.js.
 */
const NEAR_ME_RADIUS_MIN_KM = 20;
const NEAR_ME_RADIUS_MAX_KM = 100;
const NEAR_ME_RADIUS_DEFAULT_KM = 100;
const NEAR_ME_RADIUS_STORAGE_KEY = 'ra-nearme-radius-km';

/** Master show/hide switch for serviceType=broadcast (AM/FM) stations; off by default, transversal across map/list via sessionStorage. */
const BROADCAST_VISIBLE_STORAGE_KEY = 'ra-broadcast-visible';

function readBroadcastVisibleFromStorage() {
  try {
    return sessionStorage.getItem(BROADCAST_VISIBLE_STORAGE_KEY) === '1';
  } catch (e) {
    return false;
  }
}

var broadcastVisible = readBroadcastVisibleFromStorage();

function isBroadcastVisible() {
  return broadcastVisible;
}

function syncBroadcastToggleButton() {
  var btn = document.getElementById('btn-broadcast-toggle');
  if (!btn) return;
  btn.setAttribute('aria-pressed', broadcastVisible ? 'true' : 'false');
  // Sin emisoras AM/FM en el país activo, el botón no haría nada.
  btn.hidden = !NODES.some(function (r) {
    return (r.serviceType || '').toLowerCase() === 'broadcast' && radiomapCountry.isInCountryScope(r);
  });
}
window.syncBroadcastToggleButton = syncBroadcastToggleButton;

function clampNearMeRadiusKm(n) {
  var x = parseInt(n, 10);
  if (isNaN(x)) return NEAR_ME_RADIUS_DEFAULT_KM;
  return Math.min(NEAR_ME_RADIUS_MAX_KM, Math.max(NEAR_ME_RADIUS_MIN_KM, x));
}

function getNearMeRadiusKm() {
  try {
    var s = sessionStorage.getItem(NEAR_ME_RADIUS_STORAGE_KEY);
    if (s == null || s === '') return NEAR_ME_RADIUS_DEFAULT_KM;
    return clampNearMeRadiusKm(s);
  } catch (e) {
    return NEAR_ME_RADIUS_DEFAULT_KM;
  }
}

function setNearMeRadiusKm(km) {
  try {
    sessionStorage.setItem(NEAR_ME_RADIUS_STORAGE_KEY, String(clampNearMeRadiusKm(km)));
  } catch (e) { /* ignore */ }
}

window.getNearMeRadiusKm = getNearMeRadiusKm;
window.setNearMeRadiusKm = setNearMeRadiusKm;

const RADIUS_REF_SIGNAL_KEY = 'ra-radius-ref-signal';

function getRadiusRefSignal() {
  try {
    var s = sessionStorage.getItem(RADIUS_REF_SIGNAL_KEY);
    return s ? String(s).trim() : '';
  } catch (e) {
    return '';
  }
}

function setRadiusRefSignal(signal) {
  try {
    var t = signal != null ? String(signal).trim() : '';
    if (t) sessionStorage.setItem(RADIUS_REF_SIGNAL_KEY, t);
    else sessionStorage.removeItem(RADIUS_REF_SIGNAL_KEY);
  } catch (e) { /* ignore */ }
}

function clearRadiusRefSignal() {
  try {
    sessionStorage.removeItem(RADIUS_REF_SIGNAL_KEY);
  } catch (e) { /* ignore */ }
}

window.getRadiusRefSignal = getRadiusRefSignal;
window.setRadiusRefSignal = setRadiusRefSignal;
window.clearRadiusRefSignal = clearRadiusRefSignal;

/**
 * Reference point for distance filter + orden por distancia.
 * Prioridad: GPS (cerca de mí) → selección actual en mapa → señal persistida (p. ej. lista / sesión).
 * @returns {{ lat: number, lon: number, kind: 'gps'|'station', signal?: string }|null}
 */
function getDistanceFilterAnchor() {
  var g = getNearMeLocation();
  if (g && typeof g.lat === 'number' && typeof g.lon === 'number' && !isNaN(g.lat) && !isNaN(g.lon)) {
    return { lat: g.lat, lon: g.lon, kind: 'gps' };
  }
  // Con una ruta calculada, el corredor ya limita la zona: elegir una estación no debe ocultar el resto del camino.
  if (window.__radiomapRouteFilterIdxs instanceof Set) return null;
  if (typeof window.__radiomapRadiusReference === 'function') {
    var live = window.__radiomapRadiusReference();
    if (live && typeof live.lat === 'number' && typeof live.lon === 'number' && !isNaN(live.lat) && !isNaN(live.lon)) {
      return { lat: live.lat, lon: live.lon, kind: 'station', signal: live.signal || '' };
    }
  }
  var sig = getRadiusRefSignal();
  if (sig && typeof NODES !== 'undefined' && NODES.length) {
    for (var i = 0; i < NODES.length; i++) {
      var n = NODES[i];
      if (n.signal === sig && n.lat != null && n.lon != null && typeof n.lat === 'number' && typeof n.lon === 'number') {
        return { lat: n.lat, lon: n.lon, kind: 'station', signal: sig };
      }
    }
  }
  return null;
}
window.getDistanceFilterAnchor = getDistanceFilterAnchor;

function formatNearMeFilterSuffix() {
  var a = getDistanceFilterAnchor();
  if (isFavoritesOnly() && a && a.kind === 'station') return '';
  var km = getNearMeRadiusKm();
  if (!a) {
    var cc = typeof getFilterCriteria === 'function' ? getFilterCriteria().comunaCentroid : null;
    if (cc) return ' · cerca de ' + cc.label + ' (' + km + ' km)';
    return '';
  }
  if (a.kind === 'gps') return ' · cerca de mí (' + km + ' km)';
  var lab = a.signal ? a.signal : 'referencia';
  return ' · cerca de ' + lab + ' (' + km + ' km)';
}
window.formatNearMeFilterSuffix = formatNearMeFilterSuffix;

/**
 * Opciones de Región y Conferencia del país activo (mapa y lista). Con todos los países no hay lista
 * única de regiones y la sección se oculta. Llamar antes de loadFilterState().
 * @returns {{sortedNames: string[], colors: Object<string,string>}} color por conferencia
 */
function populateScopedFilterOptions() {
  function addOption(listEl, value, color) {
    var label = document.createElement('label');
    label.className = 'filter-checkbox-row';
    var inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.setAttribute('data-filter-value', value);
    label.appendChild(inp);
    if (color) {
      var swatch = document.createElement('span');
      swatch.className = 'filter-conference-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.background = color;
      label.appendChild(swatch);
    }
    label.appendChild(document.createTextNode(' ' + value));
    listEl.appendChild(label);
  }

  var regionList = document.getElementById('filter-region');
  if (regionList) {
    radiomapCountry.regionKeys().forEach(function (reg) { addOption(regionList, reg); });
    var section = regionList.closest('.filter-section');
    if (section) section.hidden = radiomapCountry.isAllCountries();
  }
  // Sólo conferencias en alcance: agregar un país no cambia los colores de otro.
  var conferences = buildConferenceColorMap(NODES.filter(radiomapCountry.isInCountryScope));
  var confList = document.getElementById('filter-conference');
  if (confList) {
    conferences.sortedNames.forEach(function (c) { addOption(confList, c, conferences.colors[c] || '#888888'); });
  }
  var toneList = document.getElementById('filter-tone');
  if (toneList) {
    var tones = {};
    NODES.forEach(function (r) {
      var t = radiomapCountry.isInCountryScope(r) ? toneFilterValue(r) : '';
      if (t && t !== TONE_NONE) tones[t] = true;
    });
    Object.keys(tones).sort(function (a, b) {
      return isNaN(a) || isNaN(b) ? (isNaN(a) ? 1 : 0) - (isNaN(b) ? 1 : 0) || a.localeCompare(b) : a - b;
    }).forEach(function (t) { addOption(toneList, t); });
  }
  return conferences;
}
window.populateScopedFilterOptions = populateScopedFilterOptions;

const FILTER_LIST_IDS = ['filter-banda', 'filter-region', 'filter-type', 'filter-conference', 'filter-duplex', 'filter-tone'];

/** Valor de «Sin tono» en #filter-tone y en la URL (tone=none). */
const TONE_NONE = 'none';

/**
 * Valor de una estación para el filtro Tono: «77.0» y «77» son el mismo; TONE_NONE sin tono; '' si no aplica
 * (AM/FM y ATC no usan subtono).
 */
function toneFilterValue(r) {
  if (r.serviceType === 'broadcast' || r.serviceType === 'atc') return '';
  if (!hasStationFieldValue(r.tono)) return TONE_NONE;
  var t = String(r.tono).trim().replace(',', '.');
  return isNaN(Number(t)) ? t.toUpperCase() : String(Number(t));
}

/** ¿Hay algún criterio que justifique abrir los grupos plegados? (la región ya es un grupo) */
function criteriaNarrowsList(c) {
  return !!(c.q || c.bandas.length || c.types.length || c.conferences.length || c.duplex.length || c.tones.length);
}
window.criteriaNarrowsList = criteriaNarrowsList;

function haversine(la1, lo1, la2, lo2) {
  const R = 6371;
  const dLa = (la2 - la1) * Math.PI / 180;
  const dLo = (lo2 - lo1) * Math.PI / 180;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * Math.PI / 180) * Math.cos(la2 * Math.PI / 180) * Math.sin(dLo / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Mismo texto normalizado que usa el buscador (search-match.js). */
function normalizeComunaText(s) {
  return radiomapSearch.normalizeSearchText(s);
}

var __comunaCentroidsCache = null;

/**
 * Comuna centroids from the bundled place list (data/comunas.js; entries without `country` are Chilean),
 * limited to the countries in scope, so every comuna
 * resolves to a coordinate even if it currently has zero stations of its own.
 * Cached in memory for the page's lifetime since COMUNAS doesn't change at runtime.
 * @returns {Object<string, {lat:number, lon:number, label:string}>} keyed by normalizeComunaText(nombre)
 */
function getComunaCentroids() {
  if (__comunaCentroidsCache) return __comunaCentroidsCache;
  var out = {};
  var scope = radiomapCountry.countriesInScope();
  if (typeof COMUNAS !== 'undefined' && COMUNAS.length) {
    for (var i = 0; i < COMUNAS.length; i++) {
      var c = COMUNAS[i];
      if (scope.indexOf(c.country || 'CL') < 0) continue;
      var key = normalizeComunaText(c.nombre);
      if (!key) continue;
      out[key] = { lat: c.lat, lon: c.lon, label: c.nombre };
    }
  }
  __comunaCentroidsCache = out;
  return out;
}

/**
 * Resolves a search query to a single unambiguous comuna centroid, or null.
 * Requires an exact match, or a unique prefix match, so ambiguous input (e.g. "san")
 * doesn't silently widen the result set to an unpredictable set of comunas.
 * @returns {{lat:number, lon:number, label:string}|null}
 */
function findMatchingComunaCentroid(q) {
  var norm = normalizeComunaText(q);
  if (!norm || norm.length < 3) return null;
  var centroids = getComunaCentroids();
  if (centroids[norm]) return centroids[norm];
  var keys = Object.keys(centroids).filter(function (k) { return k.indexOf(norm) === 0; });
  if (keys.length === 1) return centroids[keys[0]];
  return null;
}

window.findMatchingComunaCentroid = findMatchingComunaCentroid;

function getNearMeLocation() {
  try {
    const s = sessionStorage.getItem('ra-nearme-location');
    return s ? JSON.parse(s) : null;
  } catch (e) {
    return null;
  }
}

function setNearMeLocation(lat, lon) {
  sessionStorage.setItem('ra-nearme-location', JSON.stringify({ lat, lon }));
}

function stripNearShareParamsFromCurrentURL() {
  try {
    var u = new URL(window.location.href);
    var changed = false;
    if (u.searchParams.has('near')) {
      u.searchParams.delete('near');
      changed = true;
    }
    if (u.searchParams.has('nearRadius')) {
      u.searchParams.delete('nearRadius');
      changed = true;
    }
    if (!changed) return;
    var qs = u.searchParams.toString();
    window.history.replaceState(null, '', u.pathname + (qs ? '?' + qs : '') + (u.hash || ''));
  } catch (e) { /* ignore */ }
}

function clearNearMeLocation() {
  sessionStorage.removeItem('ra-nearme-location');
  stripNearShareParamsFromCurrentURL();
}

function updateNearMeButtonState() {
  const loc = getNearMeLocation();
  document.querySelectorAll('.location-btn, #btn-nearme').forEach(function (btn) {
    if (btn) btn.classList.toggle('active', !!loc);
  });
}

function requestNearMeLocation(onSuccess, onError) {
  if (!navigator.geolocation) {
    if (onError) onError();
    return;
  }
  navigator.geolocation.getCurrentPosition(
    function (pos) {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      setNearMeLocation(lat, lon);
      if (onSuccess) onSuccess(lat, lon);
    },
    function (err) {
      if (typeof window.radiomapGaGeolocationError === 'function') {
        const codes = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };
        window.radiomapGaGeolocationError(codes[err && err.code] || 'unknown');
      }
      if (onError) onError();
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

function getFilterCheckboxListEl(id) {
  return document.getElementById(id);
}

/** @returns {string[]} empty = no filter (equivalent to «Todas») */
function getCheckedFilterValues(listEl) {
  if (!listEl) return [];
  const allInput = listEl.querySelector('input[data-filter-all="1"]');
  if (allInput && allInput.checked) return [];
  const out = [];
  listEl.querySelectorAll('input[data-filter-value]').forEach(function (inp) {
    if (inp.checked) out.push(inp.getAttribute('data-filter-value') || '');
  });
  return out;
}

function setCheckedFilterValues(listId, values) {
  const list = document.getElementById(listId);
  if (!list) return;
  const allInput = list.querySelector('input[data-filter-all="1"]');
  const valueInputs = list.querySelectorAll('input[data-filter-value]');
  // Valores que este país no tiene (enlace o sesión de otro) no dejan «Todas» desmarcada sin nada elegido.
  const known = Array.from(valueInputs, function (inp) { return inp.getAttribute('data-filter-value'); });
  values = (values || []).filter(function (v) { return known.indexOf(v) >= 0; });
  if (!values || !values.length) {
    if (allInput) allInput.checked = true;
    valueInputs.forEach(function (inp) {
      inp.checked = false;
    });
    return;
  }
  if (allInput) allInput.checked = false;
  valueInputs.forEach(function (inp) {
    const v = inp.getAttribute('data-filter-value');
    inp.checked = values.indexOf(v) >= 0;
  });
}

/** CSV `serviceType` filters — hide row when no station has that type (e.g. no Bomberos → hide Bomberos). */
var FILTER_TYPE_SERVICE_IDS = ['atc', 'fire', 'ambulance', 'sea', 'broadcast'];

/**
 * Hide tipo rows for service icons (ATC, bomberos, ambulancia, marítimo) when no station matches.
 * Echolink / DMR / Radioclubes stay visible. Call after loadFilterState() so URLs/session are cleaned.
 */
function syncFilterTypeOptionsAvailability() {
  var listEl = document.getElementById('filter-type');
  if (!listEl || typeof NODES === 'undefined' || !NODES.length) return;

  var getSvc =
    typeof getStationServiceType === 'function'
      ? getStationServiceType
      : function (r) {
          if (!r) return '';
          var t = String(r.serviceType || '')
            .trim()
            .toLowerCase();
          if (FILTER_TYPE_SERVICE_IDS.indexOf(t) >= 0) return t;
          return r.isAir ? 'atc' : '';
        };

  var counts = {};
  FILTER_TYPE_SERVICE_IDS.forEach(function (id) { counts[id] = 0; });

  for (var i = 0; i < NODES.length; i++) {
    var r = NODES[i];
    if (!radiomapCountry.isInCountryScope(r)) continue;
    var svc = getSvc(r) || '';
    if (Object.prototype.hasOwnProperty.call(counts, svc)) counts[svc]++;
  }

  listEl.querySelectorAll('label.filter-checkbox-row:not(.filter-checkbox-row--all)').forEach(function (label) {
    var inp = label.querySelector('input[data-filter-value]');
    if (!inp) return;
    var v = inp.getAttribute('data-filter-value') || '';
    if (FILTER_TYPE_SERVICE_IDS.indexOf(v) < 0) {
      label.hidden = false;
      return;
    }
    var show = counts[v] > 0;
    label.hidden = !show;
    if (!show) inp.checked = false;
  });

  var allInput = listEl.querySelector('input[data-filter-all="1"]');
  var valueInputs = listEl.querySelectorAll('input[data-filter-value]');
  var anyChecked = false;
  valueInputs.forEach(function (inp) {
    if (inp.checked) anyChecked = true;
  });
  if (!anyChecked && allInput) allInput.checked = true;

  if (typeof updateFilterMultiselectSummaries === 'function') updateFilterMultiselectSummaries();
  if (typeof saveFilterState === 'function') saveFilterState();
}

window.syncFilterTypeOptionsAvailability = syncFilterTypeOptionsAvailability;

function syncCheckboxGroup(listEl, changedInput) {
  const allInput = listEl.querySelector('input[data-filter-all="1"]');
  const valueInputs = listEl.querySelectorAll('input[data-filter-value]');
  if (changedInput.hasAttribute('data-filter-all')) {
    if (changedInput.checked) {
      valueInputs.forEach(function (inp) {
        inp.checked = false;
      });
    } else {
      changedInput.checked = true;
    }
  } else {
    if (changedInput.checked && allInput) allInput.checked = false;
    if (!changedInput.checked) {
      let any = false;
      valueInputs.forEach(function (inp) {
        if (inp.checked) any = true;
      });
      if (!any && allInput) allInput.checked = true;
    }
  }
}

/** Filtro «Solo favoritas» (personal: se guarda en la sesión, no va en los enlaces compartidos). */
function isFavoritesOnly() {
  var input = document.getElementById('filter-favorites');
  return !!(input && input.checked);
}

function setFavoritesOnly(on) {
  var input = document.getElementById('filter-favorites');
  if (input) input.checked = !!on;
}

function buildUnifiedFilterSummaryText() {
  function part(listId, multiWord) {
    var listEl = document.getElementById(listId);
    if (!listEl) return '';
    var vals = getCheckedFilterValues(listEl);
    if (!vals.length) return '';
    if (vals.length === 1) {
      var v = vals[0];
      if (listId === 'filter-type') {
        if (v === 'echolink') return 'Echolink';
        if (v === 'dmr') return 'DMR';
        if (v === 'atc') return 'ATC / aéreo';
        if (v === 'fire') return 'Bomberos';
        if (v === 'ambulance') return 'Ambulancia';
        if (v === 'sea') return 'Marítimo';
        if (v === 'broadcast') return 'AM/FM Broadcast';
        if (v === 'radioclub') return 'Radioclubes';
      }
      if (listId === 'filter-duplex') return v === 'simplex' ? 'Símplex' : 'Dúplex';
      if (listId === 'filter-tone') return v === TONE_NONE ? 'Sin tono' : 'Tono ' + v;
      return v;
    }
    return vals.length + ' ' + multiWord;
  }
  var bits = [];
  if (isFavoritesOnly()) bits.push('Favoritas');
  var b = part('filter-banda', 'bandas');
  if (b) bits.push(b);
  var r = part('filter-region', radiomapCountry.countryConfig().regionLabelPlural);
  if (r) bits.push(r);
  var t = part('filter-type', 'tipos');
  if (t) bits.push(t);
  var c = part('filter-conference', 'conferencias');
  if (c) bits.push(c);
  var d = part('filter-duplex', 'modos');
  if (d) bits.push(d);
  var tone = part('filter-tone', 'tonos');
  if (tone) bits.push(tone);
  if (!bits.length) return 'Sin Filtros';
  if (bits.length <= 2) return bits.join(' · ');
  return bits.length + ' criterios activos';
}

function setUnifiedFilterSummaryUi() {
  var t = buildUnifiedFilterSummaryText();
  var u = document.getElementById('filter-unified-summary');
  if (u) u.textContent = t;
  var sheet = document.getElementById('filter-unified-summary-sheet');
  if (sheet) sheet.textContent = t === 'Sin Filtros' ? '' : t;
}

function updateFilterMultiselectSummaries() {
  function setSummary(listId, summaryId, allLabel, labelForValue) {
    const sumEl = document.getElementById(summaryId);
    const listEl = document.getElementById(listId);
    if (!sumEl || !listEl) return;
    const vals = getCheckedFilterValues(listEl);
    if (!vals.length) {
      sumEl.textContent = allLabel;
      return;
    }
    if (vals.length === 1) {
      sumEl.textContent = labelForValue(vals[0]);
      return;
    }
    sumEl.textContent = vals.length + (listId === 'filter-banda' ? ' bandas' : listId === 'filter-region' ? ' ' + radiomapCountry.countryConfig().regionLabelPlural : listId === 'filter-type' ? ' tipos' : ' conferencias');
  }

  setSummary('filter-banda', 'filter-banda-summary', 'Todas las bandas', function (v) {
    return v;
  });
  setSummary('filter-region', 'filter-region-summary', radiomapCountry.countryConfig().regionAllLabel, function (v) {
    return v;
  });
  setSummary('filter-type', 'filter-type-summary', 'Todos los tipos', function (v) {
    if (v === 'echolink') return 'Echolink';
    if (v === 'dmr') return 'DMR';
    if (v === 'atc') return 'ATC / aéreo';
    if (v === 'fire') return 'Bomberos';
    if (v === 'ambulance') return 'Ambulancia';
    if (v === 'sea') return 'Marítimo';
    if (v === 'broadcast') return 'AM/FM Broadcast';
    if (v === 'radioclub') return 'Radioclubes';
    return v;
  });
  setSummary('filter-conference', 'filter-conference-summary', 'Todas las conferencias', function (v) {
    return v;
  });
  setUnifiedFilterSummaryUi();
}

function parseMultiParam(params, key) {
  const all = params.getAll(key);
  if (all.length > 1) return all.map(function (s) { return String(s).trim(); }).filter(Boolean);
  const single = params.get(key);
  if (!single) return [];
  return String(single).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
}

function urlHasShareParams() {
  const params = new URLSearchParams(window.location.search);
  return radiomapCountry.SHARE_PARAM_KEYS.some(function (k) { return params.has(k); });
}

function saveFilterState() {
  try {
    const search = document.getElementById('search');
    const state = {
      v: 7,
      country: radiomapCountry.getActiveCountry(),
      search: search ? search.value || '' : '',
      bandas: getCheckedFilterValues(getFilterCheckboxListEl('filter-banda')),
      regions: getCheckedFilterValues(getFilterCheckboxListEl('filter-region')),
      types: getCheckedFilterValues(getFilterCheckboxListEl('filter-type')),
      conferences: getCheckedFilterValues(getFilterCheckboxListEl('filter-conference')),
      duplex: getCheckedFilterValues(getFilterCheckboxListEl('filter-duplex')),
      tones: getCheckedFilterValues(getFilterCheckboxListEl('filter-tone')),
      favoritesOnly: isFavoritesOnly(),
      nearMe: !!getNearMeLocation(),
      nearMeRadiusKm: getNearMeRadiusKm(),
      radiusRefSignal: getRadiusRefSignal() || null
    };
    sessionStorage.setItem('ra-filter-state', JSON.stringify(state));
  } catch (e) { /* ignore */ }
}

function loadFilterState() {
  try {
    syncBroadcastToggleButton();
    const params = new URLSearchParams(window.location.search);
    const useUrl = urlHasShareParams();
    const searchEl = document.getElementById('search');

    if (useUrl) {
      if (searchEl && params.has('search')) searchEl.value = params.get('search') || '';

      setCheckedFilterValues('filter-banda', parseMultiParam(params, 'banda'));
      var urlRegions = parseMultiParam(params, 'region');
      if (!params.has('country')) urlRegions = radiomapCountry.upgradeLegacyRegions(urlRegions);
      setCheckedFilterValues('filter-region', urlRegions);

      var types = parseMultiParam(params, 'type');
      if (!types.length) {
        var ech = params.get('echolink');
        if (ech === 'only') types = ['echolink'];
        else if (ech === 'no') types = ['dmr', 'radioclub'];
      }
      setCheckedFilterValues('filter-type', types);

      var conferences = parseMultiParam(params, 'conference');
      if (!conferences.length) {
        var ecLegacy = params.get('echolinkConference');
        if (ecLegacy) conferences = [ecLegacy];
      }
      setCheckedFilterValues('filter-conference', conferences);
      setCheckedFilterValues('filter-duplex', parseMultiParam(params, 'duplex'));
      setCheckedFilterValues('filter-tone', parseMultiParam(params, 'tone'));

      if (params.has('near')) {
        var near = params.get('near');
        var parts = String(near).split(',');
        var la = parseFloat(parts[0], 10);
        var lo = parseFloat(parts[1], 10);
        if (!isNaN(la) && !isNaN(lo)) {
          // Los enlaces llevan `near` redondeado (share-view.js): al volver del enlace propio, conservar la posición exacta.
          var own = getNearMeLocation();
          var sameSpot = own && Math.abs(own.lat - la) <= 0.00501 && Math.abs(own.lon - lo) <= 0.00501;
          if (!sameSpot) setNearMeLocation(la, lo);
          if (params.has('nearRadius')) {
            setNearMeRadiusKm(params.get('nearRadius'));
          } else {
            setNearMeRadiusKm(NEAR_ME_RADIUS_DEFAULT_KM);
          }
        }
      } else {
        clearNearMeLocation();
      }
      if (params.has('nearRadius') && !params.has('near')) {
        setNearMeRadiusKm(params.get('nearRadius'));
      } else if (params.has('signal') && !params.has('near') && !params.has('nearRadius')) {
        setNearMeRadiusKm(NEAR_ME_RADIUS_DEFAULT_KM);
      }
      if (params.has('signal')) {
        setRadiusRefSignal(params.get('signal') || '');
      } else {
        clearRadiusRefSignal();
      }
    } else {
      var s = sessionStorage.getItem('ra-filter-state');
      if (!s) return;
      var parsed = JSON.parse(s);
      if (!(parsed.v >= 2 && parsed.v <= 7)) return;
      if (parsed.v < 6) {
        // Antes de los países todo era Chile, y las redes nacionales estaban en GLOBAL.
        parsed.country = 'CL';
        parsed.regions = radiomapCountry.upgradeLegacyRegions(parsed.regions || []);
      }
      if (parsed.country !== radiomapCountry.getActiveCountry()) {
        // Cambió el país: región, conferencia y distancia eran de otro; el resto se conserva.
        parsed.regions = [];
        parsed.conferences = [];
        parsed.tones = [];
        parsed.nearMe = false;
        parsed.radiusRefSignal = null;
      }
      if (searchEl) searchEl.value = parsed.search || '';
      setCheckedFilterValues('filter-banda', parsed.bandas || []);
      setCheckedFilterValues('filter-region', parsed.regions || []);
      setCheckedFilterValues('filter-type', parsed.types || []);
      setCheckedFilterValues('filter-conference', parsed.conferences || []);
      setCheckedFilterValues('filter-duplex', parsed.duplex || []);
      setCheckedFilterValues('filter-tone', parsed.tones || []);
      setFavoritesOnly(parsed.favoritesOnly);
      if (parsed.v >= 3 && parsed.nearMe === false) {
        clearNearMeLocation();
      }
      if (parsed.nearMeRadiusKm != null && parsed.v >= 4) {
        setNearMeRadiusKm(parsed.nearMeRadiusKm);
      }
      if (parsed.v >= 5 && Object.prototype.hasOwnProperty.call(parsed, 'radiusRefSignal')) {
        if (parsed.radiusRefSignal) setRadiusRefSignal(parsed.radiusRefSignal);
        else clearRadiusRefSignal();
      }
    }
    updateFilterMultiselectSummaries();
  } catch (e) { /* ignore */ }
}

function clearAllFilters() {
  try {
    var searchEl = document.getElementById('search');
    if (searchEl) searchEl.value = '';
    FILTER_LIST_IDS.forEach(function (id) {
      setCheckedFilterValues(id, []);
    });
    setFavoritesOnly(false);
    clearNearMeLocation();
    clearRadiusRefSignal();
    setNearMeRadiusKm(NEAR_ME_RADIUS_DEFAULT_KM);
    updateNearMeButtonState();
    saveFilterState();
    updateFilterMultiselectSummaries();
    document.dispatchEvent(new CustomEvent('radiomap:filters-cleared'));
    try {
      if (window.location.search) {
        var path = window.location.pathname || '/';
        var hash = window.location.hash || '';
        window.history.replaceState(null, '', path + hash);
      }
    } catch (e2) { /* ignore */ }
    if (typeof window.__radiomapAfterClearFilters === 'function') {
      window.__radiomapAfterClearFilters();
    }
    if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
  } catch (e) { /* ignore */ }
}

window.clearAllFilters = clearAllFilters;

function getFilterCriteria() {
  try {
    var search = document.getElementById('search');
    var q = search && search.value.trim() ? search.value.trim().toLowerCase() : '';
    return {
      q: q,
      tokens: radiomapSearch.searchTokens(q),
      comunaCentroid: q ? findMatchingComunaCentroid(q) : null,
      bandas: getCheckedFilterValues(getFilterCheckboxListEl('filter-banda')),
      regions: getCheckedFilterValues(getFilterCheckboxListEl('filter-region')),
      types: getCheckedFilterValues(getFilterCheckboxListEl('filter-type')),
      conferences: getCheckedFilterValues(getFilterCheckboxListEl('filter-conference')),
      duplex: getCheckedFilterValues(getFilterCheckboxListEl('filter-duplex')),
      tones: getCheckedFilterValues(getFilterCheckboxListEl('filter-tone')),
      favoritesOnly: isFavoritesOnly()
    };
  } catch (e) {
    return { q: '', tokens: [], comunaCentroid: null, bandas: [], regions: [], types: [], conferences: [], duplex: [], tones: [], favoritesOnly: false };
  }
}

function nodeMatchesFilterCriteria(r, c, distAnchor) {
  if (!radiomapCountry.isInCountryScope(r)) return false;
  var svc = typeof getStationServiceType === 'function' ? (getStationServiceType(r) || '') : (r.isAir ? 'atc' : '');
  if (c.favoritesOnly) {
    // Todas las favoritas: también las AM/FM ocultas y las lejanas a la estación elegida (sí respeta «Cerca de mí»).
    if (!radiomapFavorites.has(r.signal)) return false;
    if (distAnchor && distAnchor.kind === 'station') distAnchor = null;
  } else if (svc === 'broadcast' && !broadcastVisible) {
    return false;
  }
  if (c.regions && c.regions.length) {
    var okReg = c.regions.some(function (reg) {
      return r.region === reg;
    });
    if (!okReg) return false;
  }
  if (c.bandas && c.bandas.length) {
    var b = r.banda || '';
    if (!c.bandas.some(function (x) { return x === 'HF' ? b === 'HF' : b.indexOf(x) >= 0; })) return false;
  }
  if (c.types && c.types.length) {
    var okType = c.types.some(function (t) {
      if (t === 'echolink') return !!r.isEcholink;
      if (t === 'dmr') return !!r.isDMR;
      if (t === 'atc') return svc === 'atc';
      if (t === 'fire') return svc === 'fire';
      if (t === 'ambulance') return svc === 'ambulance';
      if (t === 'sea') return svc === 'sea';
      if (t === 'broadcast') return svc === 'broadcast';
      if (t === 'radioclub') return !r.isEcholink && !r.isDMR && !svc;
      return false;
    });
    if (!okType) return false;
  }
  if (c.conferences && c.conferences.length) {
    var conf = (r.conference || '').trim();
    if (!conf || c.conferences.indexOf(conf) < 0) return false;
  }
  if (c.duplex && c.duplex.length && c.duplex.indexOf(stationRfModel(r).kind) < 0) return false;
  if (c.tones && c.tones.length && c.tones.indexOf(toneFilterValue(r)) < 0) return false;
  if (c.q) {
    if (!radiomapSearch.nodeMatchesTokens(r, c.tokens || radiomapSearch.searchTokens(c.q))) {
      var cc = c.comunaCentroid;
      var nearComuna = cc && typeof r.lat === 'number' && typeof r.lon === 'number' &&
        !isNaN(r.lat) && !isNaN(r.lon) && haversine(cc.lat, cc.lon, r.lat, r.lon) <= getNearMeRadiusKm();
      if (!nearComuna) return false;
    }
  }
  if (distAnchor && (r.lat == null || r.lon == null || haversine(distAnchor.lat, distAnchor.lon, r.lat, r.lon) > getNearMeRadiusKm())) {
    return false;
  }
  return true;
}

function getVisibleNodeIndices() {
  if (typeof NODES === 'undefined' || !NODES.length) return [];
  var c = getFilterCriteria();
  var anchor = getDistanceFilterAnchor();
  var indices = [];
  for (var i = 0; i < NODES.length; i++) {
    if (nodeMatchesFilterCriteria(NODES[i], c, anchor)) indices.push(i);
  }
  return indices;
}

function getFilteredNodes(opts) {
  opts = opts || {};
  var indices = getVisibleNodeIndices();
  var result = indices.map(function (i) { return NODES[i]; });
  var anchor = getDistanceFilterAnchor();
  if (opts.sortByDistance && anchor && result.length > 0) {
    result = result.map(function (r) {
      return Object.assign({}, r, {
        _dist: (r.lat != null && r.lon != null) ? Math.round(haversine(anchor.lat, anchor.lon, r.lat, r.lon)) : null
      });
    });
    result.sort(function (a, b) { return (a._dist ?? 9999) - (b._dist ?? 9999); });
  }
  return result;
}

window.getFilterCriteria = getFilterCriteria;
window.nodeMatchesFilterCriteria = nodeMatchesFilterCriteria;
window.getVisibleNodeIndices = getVisibleNodeIndices;
window.getFilteredNodes = getFilteredNodes;

/** For CSV filename + criteria blob */
function getExportFilterCriteria() {
  var c = getFilterCriteria();
  var searchEl = document.getElementById('search');
  var rawSearch = searchEl && searchEl.value.trim() ? searchEl.value.trim() : '';
  return {
    search: rawSearch,
    nearMe: getActiveFilterFlags().hasNear,
    bandas: c.bandas,
    regions: c.regions,
    types: c.types,
    conferences: c.conferences,
    duplex: c.duplex,
    tones: c.tones,
    favoritesOnly: c.favoritesOnly
  };
}
window.getExportFilterCriteria = getExportFilterCriteria;

function getActiveFilterFlags() {
  try {
    var c = getFilterCriteria();
    var anchor = typeof getDistanceFilterAnchor === 'function' ? getDistanceFilterAnchor() : null;
    return {
      hasSearch: !!c.q,
      hasFilters: !!(c.bandas.length || c.regions.length || c.types.length || c.conferences.length || c.duplex.length || c.tones.length),
      favoritesOnly: c.favoritesOnly,
      // «Solo favoritas» no aplica la distancia a la estación elegida, sólo «Cerca de mí».
      hasNear: !!anchor && !(c.favoritesOnly && anchor.kind === 'station')
    };
  } catch (e) {
    return { hasSearch: false, hasFilters: false, hasNear: false };
  }
}

function buildGuidedEmptyStateHtml() {
  var f = getActiveFilterFlags();
  var hints = [];
  if (f.hasSearch) hints.push('Borra o acorta el texto en el campo de búsqueda.');
  if (f.favoritesOnly && !radiomapFavorites.count()) hints.push('Aún no tienes favoritas: abre una estación y toca «Favorita».');
  else if (f.favoritesOnly) hints.push('Desactiva «Solo favoritas» en los filtros, o cambia de país si tus favoritas son de otro.');
  if (f.hasFilters) hints.push('Relaja los filtros: banda, región, tipo (Echolink / DMR / radioclub), modo, conferencia o tono.');
  if (f.hasNear) hints.push('Desactiva el filtro por distancia (ubicación o estación de referencia), o amplía el radio (hasta ' + NEAR_ME_RADIUS_MAX_KM + ' km).');
  if (hints.length === 0) hints.push('Amplía la búsqueda o quita filtros.');
  var items = hints.map(function (h) { return '<li>' + h + '</li>'; }).join('');
  return '<div class="no-results no-results--guided" role="status">' +
    '<p class="no-results-title">Sin resultados</p>' +
    '<p class="no-results-lead">Ninguna estación coincide con estos criterios.</p>' +
    (typeof window.radiomapFreqOfferButtonHtml === 'function' ? window.radiomapFreqOfferButtonHtml() : '') +
    '<ul class="no-results-list">' + items + '</ul>' +
    '<button type="button" class="btn-clear-filters no-results-cta" onclick="clearAllFilters()">' +
    '<span class="material-symbols-outlined" aria-hidden="true">filter_alt_off</span> Limpiar filtros</button>' +
    '</div>';
}

window.getActiveFilterFlags = getActiveFilterFlags;
window.buildGuidedEmptyStateHtml = buildGuidedEmptyStateHtml;

function onFilterCheckboxChange(ev) {
  var input = ev.target;
  if (!input || input.type !== 'checkbox') return;
  if (input.id === 'filter-favorites') {
    updateFilterMultiselectSummaries();
    saveFilterState();
    // Al activarlo, encuadrar las favoritas: pueden estar fuera de la vista.
    if (typeof window.applyFilters === 'function') window.applyFilters({ skipFitBounds: !input.checked });
    if (typeof window.__radiomapListMultiselectChange === 'function') window.__radiomapListMultiselectChange();
    if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
    return;
  }
  var list = input.closest('.filter-checkbox-list');
  if (!list || !list.id || FILTER_LIST_IDS.indexOf(list.id) < 0) return;
  syncCheckboxGroup(list, input);
  updateFilterMultiselectSummaries();
  saveFilterState();
  if (typeof window.applyFilters === 'function') window.applyFilters({ skipFitBounds: true });
  if (typeof window.__radiomapListMultiselectChange === 'function') window.__radiomapListMultiselectChange();
  if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
}

function toggleBroadcastVisibility() {
  broadcastVisible = !broadcastVisible;
  try { sessionStorage.setItem(BROADCAST_VISIBLE_STORAGE_KEY, broadcastVisible ? '1' : '0'); } catch (e) { /* ignore */ }
  syncBroadcastToggleButton();
  if (typeof window.applyFilters === 'function') window.applyFilters({ skipFitBounds: true });
  if (typeof window.__radiomapListMultiselectChange === 'function') window.__radiomapListMultiselectChange();
  if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
}

window.isBroadcastVisible = isBroadcastVisible;
window.toggleBroadcastVisibility = toggleBroadcastVisibility;

function onDocumentClickCloseDropdowns(ev) {
  if (!ev.target.closest) return;
  if (ev.target.closest('details.filter-dropdown')) return;
  document.querySelectorAll('details.filter-dropdown[open]').forEach(function (d) {
    d.open = false;
  });
}

/** Visual viewport (mobile URL bar / keyboard); fallback to layout viewport. */
function getFilterDropdownViewportRect() {
  var vv = window.visualViewport;
  if (vv) {
    return {
      left: vv.offsetLeft,
      top: vv.offsetTop,
      width: vv.width,
      height: vv.height
    };
  }
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

function clearFilterDropdownPanelFixed(panel) {
  if (!panel) return;
  panel.classList.remove('radiomap-filter-panel--fixed');
  panel.style.position = '';
  panel.style.top = '';
  panel.style.left = '';
  panel.style.width = '';
  panel.style.maxWidth = '';
  panel.style.maxHeight = '';
  panel.style.zIndex = '';
}

/**
 * Map unified filters live inside #map-filter-sheet-panel. On desktop the sheet is display:contents
 * and the floating panel should use the same fixed positioning as lista. On narrow viewports the
 * sheet is a real flex panel — the filter panel must stay in-flow (no position:fixed).
 */
function mapUnifiedFilterInBottomSheet(details) {
  if (!details) return false;
  if (details.id !== 'map-filters-details' && details.id !== 'list-filters-details') return false;
  var sheet = document.getElementById('map-filter-sheet-panel');
  if (!sheet) return false;
  return window.getComputedStyle(sheet).display !== 'contents';
}

var __radiomapOpenFilterDetails = null;
var __radiomapFilterRepositionScheduled = false;

function positionFilterDropdownPanel(details) {
  var panel = details.querySelector('.filter-dropdown__panel');
  var summary = details.querySelector('.filter-dropdown__summary');
  if (!panel || !summary) return;

  var tr = summary.getBoundingClientRect();
  var vp = getFilterDropdownViewportRect();
  var unified = panel.classList.contains('filter-dropdown__panel--unified');
  var narrowSheet = vp.width <= 560;
  var gap = unified && narrowSheet ? 6 : 4;
  var edge = 8;
  if (unified && narrowSheet) {
    edge = vp.width <= 360 ? 5 : vp.width <= 480 ? 7 : 8;
  }
  edge = Math.max(edge, 0);

  var maxWCap = unified ? 520 : 360;
  var minWFloor = unified ? (narrowSheet ? 0 : 280) : 252;

  var maxPanelW = narrowSheet ? (vp.width - 2 * edge) : Math.min(maxWCap, vp.width - 2 * edge);
  var w = narrowSheet
    ? Math.floor(Math.max(0, maxPanelW))
    : Math.min(Math.max(Math.max(tr.width, Math.min(panel.scrollWidth, maxPanelW)), minWFloor), maxPanelW);

  var availV = Math.max(0, Math.floor(vp.height - 2 * edge));
  var belowTop = tr.bottom + gap;
  var spaceBelow = Math.floor(vp.top + vp.height - belowTop - edge);
  var spaceAbove = Math.floor(tr.top - vp.top - gap - edge);

  var openBelow = spaceBelow >= spaceAbove;
  if (spaceBelow < 88 && spaceAbove > spaceBelow) openBelow = false;
  else if (spaceAbove < 88 && spaceBelow > spaceAbove) openBelow = true;

  /* Objetivo de alto: listas largas deben poder hacer scroll dentro del viewport */
  var preferH = Math.min(
    Math.floor(availV * (unified && narrowSheet ? 0.86 : 0.72)),
    unified && narrowSheet ? 640 : 520,
    availV
  );
  if (!narrowSheet) preferH = Math.min(preferH, unified ? 480 : 420);

  var primary = openBelow ? spaceBelow : spaceAbove;
  var maxH = Math.floor(Math.min(preferH, primary, availV));

  if (narrowSheet && maxH < Math.min(200, preferH)) {
    var alt = openBelow ? spaceAbove : spaceBelow;
    if (alt > primary + 12) {
      openBelow = !openBelow;
      primary = openBelow ? spaceBelow : spaceAbove;
      maxH = Math.floor(Math.min(preferH, primary, availV));
    }
  }

  primary = openBelow ? spaceBelow : spaceAbove;
  maxH = Math.floor(Math.min(maxH, primary, availV));

  var top = openBelow ? belowTop : (tr.top - gap - maxH);
  top = Math.max(vp.top + edge, Math.min(top, vp.top + vp.height - maxH - edge));

  var left = narrowSheet ? (vp.left + edge) : tr.left;
  if (!narrowSheet) {
    left = Math.min(Math.max(left, vp.left + edge), vp.left + vp.width - w - edge);
  }

  panel.classList.add('radiomap-filter-panel--fixed');
  panel.style.position = 'fixed';
  panel.style.left = Math.round(left) + 'px';
  panel.style.top = Math.round(top) + 'px';
  panel.style.width = Math.round(w) + 'px';
  if (unified) {
    panel.style.maxWidth = Math.round(w) + 'px';
  } else {
    panel.style.maxWidth = '';
  }
  panel.style.maxHeight = maxH + 'px';
  panel.style.zIndex = '13000';
}

function scheduleRepositionOpenFilterDropdown() {
  var d = __radiomapOpenFilterDetails;
  if (!d || !d.open) {
    d = document.getElementById('map-filters-details');
    if (!d || !d.open) d = document.getElementById('list-filters-details');
    if (!d || !d.open) return;
    if (mapUnifiedFilterInBottomSheet(d)) return;
    __radiomapOpenFilterDetails = d;
  } else if (mapUnifiedFilterInBottomSheet(d)) {
    clearFilterDropdownPanelFixed(d.querySelector('.filter-dropdown__panel'));
    __radiomapOpenFilterDetails = null;
    return;
  }
  if (__radiomapFilterRepositionScheduled) return;
  __radiomapFilterRepositionScheduled = true;
  requestAnimationFrame(function () {
    __radiomapFilterRepositionScheduled = false;
    d = __radiomapOpenFilterDetails;
    if (!d || !d.open) return;
    if (mapUnifiedFilterInBottomSheet(d)) {
      clearFilterDropdownPanelFixed(d.querySelector('.filter-dropdown__panel'));
      __radiomapOpenFilterDetails = null;
      return;
    }
    positionFilterDropdownPanel(d);
  });
}

function bindFilterDropdownViewportListeners() {
  if (window.__radiomapFilterViewportListenersBound) return;
  window.__radiomapFilterViewportListenersBound = true;
  window.addEventListener('resize', scheduleRepositionOpenFilterDropdown, true);
  document.addEventListener('scroll', scheduleRepositionOpenFilterDropdown, true);
  var vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', scheduleRepositionOpenFilterDropdown);
    vv.addEventListener('scroll', scheduleRepositionOpenFilterDropdown);
  }
}

function onFilterDropdownToggle(ev) {
  var details = ev.currentTarget;
  if (!details || details.nodeName !== 'DETAILS' || !details.classList.contains('filter-dropdown')) return;

  if (details.open) {
    document.querySelectorAll('details.filter-dropdown[open]').forEach(function (other) {
      if (other !== details) other.open = false;
    });
    var panelEl = details.querySelector('.filter-dropdown__panel');
    if (mapUnifiedFilterInBottomSheet(details)) {
      clearFilterDropdownPanelFixed(panelEl);
      __radiomapOpenFilterDetails = null;
      return;
    }
    bindFilterDropdownViewportListeners();
    __radiomapOpenFilterDetails = details;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (details.open) positionFilterDropdownPanel(details);
      });
    });
  } else {
    clearFilterDropdownPanelFixed(details.querySelector('.filter-dropdown__panel'));
    if (__radiomapOpenFilterDetails === details) __radiomapOpenFilterDetails = null;
  }
}

function wireFilterDropdownPanelPositioning() {
  document.querySelectorAll('details.filter-dropdown').forEach(function (d) {
    if (d.dataset.radiomapPanelBound) return;
    d.dataset.radiomapPanelBound = '1';
    d.addEventListener('toggle', onFilterDropdownToggle);
  });
}

if (!window.__radiomapFilterDelegationDone) {
  window.__radiomapFilterDelegationDone = true;
  document.addEventListener('change', onFilterCheckboxChange, false);
  document.addEventListener('click', onDocumentClickCloseDropdowns, false);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireFilterDropdownPanelPositioning);
  } else {
    wireFilterDropdownPanelPositioning();
  }
}

function syncNearRadiusControl() {
  var wrap = document.getElementById('near-radius-floater');
  var sl = document.getElementById('near-radius-slider');
  var valEl = document.getElementById('near-radius-value');
  if (!wrap || !sl || !valEl) return;
  var on = typeof getDistanceFilterAnchor === 'function' && !!getDistanceFilterAnchor();
  wrap.hidden = !on;
  wrap.setAttribute('aria-hidden', on ? 'false' : 'true');
  if (on) {
    var r = typeof getNearMeRadiusKm === 'function' ? getNearMeRadiusKm() : 100;
    sl.value = String(r);
    valEl.textContent = r + ' km';
    sl.setAttribute('aria-valuenow', String(r));
  }
}
window.syncNearRadiusControl = syncNearRadiusControl;

function wireNearRadiusSliderOnce() {
  var nrSlider = document.getElementById('near-radius-slider');
  if (!nrSlider || nrSlider.dataset.radiomapNearRadiusBound) return;
  nrSlider.dataset.radiomapNearRadiusBound = '1';
  nrSlider.addEventListener('input', function () {
    if (typeof setNearMeRadiusKm === 'function') setNearMeRadiusKm(nrSlider.value);
    var valEl = document.getElementById('near-radius-value');
    var r = typeof getNearMeRadiusKm === 'function' ? getNearMeRadiusKm() : parseInt(nrSlider.value, 10);
    if (valEl) valEl.textContent = r + ' km';
    nrSlider.setAttribute('aria-valuenow', String(r));
    if (typeof saveFilterState === 'function') saveFilterState();
    if (typeof window.applyFilters === 'function') {
      window.applyFilters({ skipFitBounds: true });
    } else if (typeof window.__radiomapListRadiusChange === 'function') {
      window.__radiomapListRadiusChange();
    }
    if (typeof window.radiomapGaScheduleFilterApply === 'function') window.radiomapGaScheduleFilterApply();
  });
}

if (!window.__radiomapNearRadiusSliderWired) {
  window.__radiomapNearRadiusSliderWired = true;
  function runNearRadiusWire() {
    wireNearRadiusSliderOnce();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runNearRadiusWire);
  } else {
    runNearRadiusWire();
  }
}

/**
 * Narrow-viewport filter bottom sheet (map + lista). Pass detailsId for the page's <details> unified filter.
 */
window.radiomapWireFilterBottomSheet = function (opts) {
  opts = opts || {};
  if (window.__radiomapFilterBottomSheetWired) return;
  var detailsId = opts.detailsId || 'map-filters-details';
  var onLayout = typeof opts.onLayout === 'function' ? opts.onLayout : function () {};
  var closeMenu = typeof opts.closeMenu === 'function' ? opts.closeMenu : function () {};

  var mq = window.matchMedia('(max-width: 768px)');
  var trigger = document.getElementById('btn-map-filter-sheet');
  var closeBtn = document.getElementById('btn-map-filter-sheet-close');
  var panel = document.getElementById('map-filter-sheet-panel');
  var backdrop = document.getElementById('map-filter-sheet-backdrop');
  if (!trigger || !panel || !backdrop) return;

  window.__radiomapFilterBottomSheetWired = true;

  function isNarrow() {
    return mq.matches;
  }
  function syncFiltersDetailsOpen(open) {
    var d = document.getElementById(detailsId);
    if (d) d.open = !!open;
  }
  function closeSheet() {
    panel.classList.remove('map-filter-sheet-panel--open');
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    trigger.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('map-filter-sheet-open');
    syncFiltersDetailsOpen(false);
    onLayout();
  }
  function openSheet() {
    if (!isNarrow()) return;
    closeMenu();
    panel.classList.add('map-filter-sheet-panel--open');
    backdrop.hidden = false;
    backdrop.setAttribute('aria-hidden', 'false');
    trigger.setAttribute('aria-expanded', 'true');
    document.body.classList.add('map-filter-sheet-open');
    syncFiltersDetailsOpen(true);
    onLayout();
  }
  function toggleSheet() {
    if (panel.classList.contains('map-filter-sheet-panel--open')) closeSheet();
    else openSheet();
  }
  trigger.addEventListener('click', function (e) {
    e.stopPropagation();
    if (!isNarrow()) return;
    toggleSheet();
  });
  if (closeBtn) {
    closeBtn.addEventListener('click', function (e) {
      e.preventDefault();
      closeSheet();
    });
  }
  backdrop.addEventListener('click', function () {
    closeSheet();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!isNarrow() || !panel.classList.contains('map-filter-sheet-panel--open')) return;
    var help = document.getElementById('help-overlay');
    if (help && help.classList.contains('open')) return;
    e.preventDefault();
    closeSheet();
  });
  function onMqChange() {
    if (!mq.matches) closeSheet();
  }
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMqChange);
  else mq.addListener(onMqChange);

  window.__radiomapCloseMapFilterSheet = closeSheet;
};
