/**
 * País: nivel superior de la app. Resuelve el país activo (o «all» = todos), define qué estaciones están
 * en alcance y entrega lo que depende del país: regiones y colores, etiquetas, vista, límites y zona horaria.
 * Requires: data/data.js (NODES, COUNTRIES — este último generado desde data/countries.json).
 * Se carga justo después de data.js. Tests: node scripts/ci/test_countries.js
 *
 * `node.country` = ISO 3166-1 alfa-2, vacío sólo en region=GLOBAL (canales internacionales, visibles en
 * todos los países). El selector aparece cuando hay estaciones de más de un país.
 */
(function (root) {
  'use strict';

  var ALL = 'all';
  var DEFAULT_COUNTRY = 'CL';
  /** País de la sesión (incluye el que trajo un enlace) y última elección explícita en el selector. */
  var SESSION_KEY = 'ra-country';
  var SAVED_KEY = 'radiomap-country';
  var GLOBAL_REGION = 'GLOBAL';
  var NATIONAL_REGION = 'NACIONAL';
  var GLOBAL_REGION_COLOR = '#795548';
  var FALLBACK_COLOR = '#5e35b1';

  /** Parámetros que hacen de una URL un enlace compartido (`country` aparte: por sí solo no toca los filtros). */
  var SHARE_PARAM_KEYS = ['search', 'banda', 'region', 'echolink', 'echolinkConference', 'type', 'conference', 'duplex', 'tone', 'near', 'nearRadius', 'mlat', 'mlon', 'zoom', 'mode', 'signal', 'sb', 'prop', 'nosb', 'sw'];

  function registry() {
    return typeof COUNTRIES !== 'undefined' && COUNTRIES ? COUNTRIES : {};
  }
  function allNodes() {
    return typeof NODES !== 'undefined' && Array.isArray(NODES) ? NODES : [];
  }

  /** Países registrados con al menos una estación, en el orden del registro. */
  function countriesWithStations(nodes) {
    var seen = {};
    nodes.forEach(function (n) { if (n.country) seen[n.country] = true; });
    return Object.keys(registry()).filter(function (c) { return seen[c]; });
  }

  /**
   * Qué país abre la página: ?country= → país de ?signal= → CL si es un enlace compartido sin país
   * (anteriores a esta función) → sesión → última elección → CL.
   */
  function resolveCountry(params, session, saved, nodes) {
    var available = countriesWithStations(nodes);
    if (available.length < 2) return available[0] || DEFAULT_COUNTRY;
    function valid(c) { return c === ALL || available.indexOf(c) >= 0; }

    var fromUrl = String(params.get('country') || '').trim();
    fromUrl = fromUrl.toLowerCase() === ALL ? ALL : fromUrl.toUpperCase();
    if (valid(fromUrl)) return fromUrl;

    var signal = params.get('signal');
    if (signal) {
      var node = nodes.find(function (n) { return n.signal === signal; });
      if (node && valid(node.country)) return node.country;
    }
    var fallback = valid(DEFAULT_COUNTRY) ? DEFAULT_COUNTRY : available[0];
    if (SHARE_PARAM_KEYS.some(function (k) { return params.has(k); })) return fallback;
    if (valid(session)) return session;
    if (valid(saved)) return saved;
    return fallback;
  }

  function readStorage(kind, key) {
    try { return root[kind].getItem(key); } catch (e) { return null; }
  }
  function writeStorage(kind, key, value) {
    try { root[kind].setItem(key, value); } catch (e) { /* ignore */ }
  }

  var active = null;
  var available = null;

  /** Se evalúa en la primera consulta: my-stations.js ya agregó las estaciones propias a NODES. */
  function availableCountries() {
    if (!available) available = countriesWithStations(allNodes());
    return available;
  }
  function getActiveCountry() {
    if (active) return active;
    active = resolveCountry(
      new URLSearchParams(root.location ? root.location.search : ''),
      readStorage('sessionStorage', SESSION_KEY),
      readStorage('localStorage', SAVED_KEY),
      allNodes()
    );
    writeStorage('sessionStorage', SESSION_KEY, active);
    return active;
  }

  /**
   * Cambio desde el selector: recarga la página, que se reconstruye entera con el país nuevo.
   * loadFilterState descarta región, conferencia y distancia guardadas para otro país; aquí se quita la
   * query (sólo sobrevive ?cat= de estadísticas) para que un enlace anterior no se imponga.
   */
  function setActiveCountry(code) {
    writeStorage('sessionStorage', SESSION_KEY, code);
    writeStorage('localStorage', SAVED_KEY, code);
    if (typeof root.radiomapGaCountrySelect === 'function') root.radiomapGaCountrySelect(code);
    if (root.myStations && typeof root.myStations.releaseBeforeUnload === 'function') root.myStations.releaseBeforeUnload();
    var cat = new URLSearchParams(root.location.search).get('cat');
    root.history.replaceState(null, '', root.location.pathname + (cat ? '?cat=' + encodeURIComponent(cat) : ''));
    root.location.reload();
  }

  function isAllCountries() { return getActiveCountry() === ALL; }
  function isMultiCountry() { return availableCountries().length > 1; }

  function isInCountryScope(r) {
    return !r.country || isAllCountries() || r.country === getActiveCountry();
  }

  var scopeCount = null;
  function countStationsInScope() {
    if (scopeCount === null) scopeCount = allNodes().filter(isInCountryScope).length;
    return scopeCount;
  }

  /** Países en alcance: el activo, o todos los que tienen estaciones. */
  function countriesInScope() {
    return isAllCountries() ? availableCountries() : [getActiveCountry()];
  }

  /** Configuración de un país; sin argumento, la del activo (con «todos», la del país por defecto). */
  function countryConfig(code) {
    var reg = registry();
    return reg[code || getActiveCountry()] || reg[DEFAULT_COUNTRY] || {};
  }
  function countryName(code) {
    var cfg = registry()[code];
    return cfg ? cfg.name : code || 'Internacional';
  }
  /** «Chile», o '' con todos los países (para textos como «estaciones de radio en Chile»). */
  function activeCountryName() {
    return isAllCountries() ? '' : countryName(getActiveCountry());
  }

  /** Regiones de un país en orden administrativo, con GLOBAL primero. Con «todos» no hay lista única. */
  function regionKeys(code) {
    code = code || getActiveCountry();
    if (code === ALL) return [];
    return [GLOBAL_REGION].concat((countryConfig(code).regions || []).map(function (r) { return r.name; }));
  }

  var colorCache = {};
  /** Color por país y región: dos países pueden tener regiones con el mismo nombre. */
  function regionColor(r) {
    if (!r) return FALLBACK_COLOR;
    if (r.region === GLOBAL_REGION) return GLOBAL_REGION_COLOR;
    var code = r.country || DEFAULT_COUNTRY;
    if (!colorCache[code]) {
      colorCache[code] = {};
      ((registry()[code] || {}).regions || []).forEach(function (x) { colorCache[code][x.name] = x.color; });
    }
    return colorCache[code][r.region] || FALLBACK_COLOR;
  }

  /** Canales internacionales y redes de alcance nacional: la vista «Global» reúne ambos. */
  function isNationalOrGlobal(r) {
    return r.region === GLOBAL_REGION || r.region === NATIONAL_REGION;
  }

  /** Regiones distintas en una lista de estaciones; lo nacional y lo internacional cuentan como una. */
  function countRegions(rows) {
    var seen = {};
    rows.forEach(function (r) {
      seen[isNationalOrGlobal(r) ? GLOBAL_REGION : (r.country || '') + '|' + (r.region || '')] = true;
    });
    return Object.keys(seen).length;
  }

  /** Antes las redes nacionales estaban en GLOBAL: un filtro guardado sin país debe seguir incluyéndolas. */
  function upgradeLegacyRegions(regions) {
    return regions.indexOf(GLOBAL_REGION) >= 0 && regions.indexOf(NATIONAL_REGION) < 0
      ? regions.concat(NATIONAL_REGION)
      : regions;
  }

  /** País de una estación propia: código o nombre conocido; si falta, CL (datos anteriores a esta función). */
  function normalizeStationCountry(value, region) {
    if (region === GLOBAL_REGION) return '';
    var v = String(value || '').trim();
    var reg = registry();
    if (reg[v.toUpperCase()]) return v.toUpperCase();
    var byName = Object.keys(reg).find(function (c) { return reg[c].name.toLowerCase() === v.toLowerCase(); });
    return byName || DEFAULT_COUNTRY;
  }

  /** Unión de rectángulos [[sur, oeste], [norte, este]] de los países en alcance (`key`: view | bounds). */
  function scopeBounds(key) {
    return countriesInScope().map(function (c) { return countryConfig(c)[key]; }).filter(Boolean)
      .reduce(function (acc, b) {
        if (!acc) return b;
        return [
          [Math.min(acc[0][0], b[0][0]), Math.min(acc[0][1], b[0][1])],
          [Math.max(acc[1][0], b[1][0]), Math.max(acc[1][1], b[1][1])]
        ];
      }, null);
  }
  function isPointInScope(lat, lon) {
    return countriesInScope().some(function (c) {
      var b = countryConfig(c).bounds;
      return b && lat >= b[0][0] && lat <= b[1][0] && lon >= b[0][1] && lon <= b[1][1];
    });
  }

  /** Mantiene ?country= junto a los demás parámetros de la barra de direcciones; solo, no hace falta. */
  function syncCountryParam(params) {
    params.delete('country');
    if (params.toString()) params.set('country', getActiveCountry());
  }

  // ── Interfaz ───────────────────────────────────────────────────────────────

  /** Bandera (images/flags/{código}.svg) o, para «todos», un globo. Los emoji de bandera no se ven en Windows. */
  function flagElement(code) {
    if (code === ALL) {
      var globe = document.createElement('span');
      globe.className = 'material-symbols-outlined country-flag country-flag--all';
      globe.setAttribute('aria-hidden', 'true');
      return globe;
    }
    var img = document.createElement('img');
    img.className = 'country-flag';
    img.alt = '';
    img.width = 21;
    img.height = 14;
    img.onerror = function () { img.remove(); };
    img.src = 'images/flags/' + code.toLowerCase() + '.svg';
    return img;
  }

  function buildSwitch() {
    var host = document.querySelector('.header-map-tools');
    if (!host || !isMultiCountry() || document.getElementById('country-select')) return;
    var current = getActiveCountry();
    var wrap = document.createElement('label');
    wrap.className = 'country-switch';
    wrap.title = 'País';
    function part(cls, value) {
      var el = document.createElement('span');
      el.className = cls;
      el.setAttribute('aria-hidden', 'true');
      el.textContent = value;
      wrap.appendChild(el);
    }
    wrap.appendChild(flagElement(current));
    part('country-switch__name', current === ALL ? 'Todos' : countryName(current));
    if (current !== ALL) part('country-switch__code', current);
    part('material-symbols-outlined country-switch__arrow', 'expand_more');

    var select = document.createElement('select');
    select.id = 'country-select';
    select.setAttribute('aria-label', 'País');
    availableCountries().map(function (c) { return [c, countryName(c)]; })
      .concat([[ALL, 'Todos los países']])
      .forEach(function (o) {
        var option = new Option(o[1], o[0], false, o[0] === current);
        // La bandera sólo se dibuja donde el <select> admite estilos (base-select, ver theme.css).
        if (root.CSS && CSS.supports && CSS.supports('appearance', 'base-select')) option.prepend(flagElement(o[0]));
        select.add(option);
      });
    select.addEventListener('change', function () { setActiveCountry(select.value); });
    wrap.appendChild(select);

    // En teléfonos la cabecera ya está completa: el selector va al principio del menú ☰.
    var menu = document.getElementById('header-menu');
    var group = document.createElement('div');
    group.className = 'header-menu-group';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'País');
    group.innerHTML = '<div class="header-menu-group__label" aria-hidden="true">País</div>';
    var phone = root.matchMedia('(max-width: 480px)');
    function place() {
      if (phone.matches && menu) {
        group.appendChild(wrap);
        menu.insertBefore(group, menu.firstChild);
      } else {
        host.insertBefore(wrap, host.firstChild);
        group.remove();
      }
    }
    place();
    phone.addEventListener('change', place);
  }

  /** Textos fijos del HTML que dependen del país («Región», «regiones»). */
  function applyLabels() {
    var cfg = countryConfig();
    [['filter-heading-region', cfg.regionLabel], ['regions-label', cfg.regionLabelPlural]].forEach(function (p) {
      var el = document.getElementById(p[0]);
      if (el && p[1]) el.textContent = p[1];
    });
  }

  if (typeof document !== 'undefined') {
    var init = function () { buildSwitch(); applyLabels(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  var api = {
    SHARE_PARAM_KEYS: SHARE_PARAM_KEYS,
    resolveCountry: resolveCountry,
    getActiveCountry: getActiveCountry,
    setActiveCountry: setActiveCountry,
    isAllCountries: isAllCountries,
    isMultiCountry: isMultiCountry,
    isInCountryScope: isInCountryScope,
    countStationsInScope: countStationsInScope,
    countriesInScope: countriesInScope,
    countryConfig: countryConfig,
    countryName: countryName,
    activeCountryName: activeCountryName,
    regionKeys: regionKeys,
    regionColor: regionColor,
    isNationalOrGlobal: isNationalOrGlobal,
    countRegions: countRegions,
    upgradeLegacyRegions: upgradeLegacyRegions,
    normalizeStationCountry: normalizeStationCountry,
    scopeBounds: scopeBounds,
    isPointInScope: isPointInScope,
    syncCountryParam: syncCountryParam
  };
  root.radiomapCountry = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
