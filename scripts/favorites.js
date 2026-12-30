/**
 * Estaciones favoritas — lista de `signal` en localStorage, sólo en este navegador.
 * El botón (`.js-favorite`) lo dibuja station-detail-ui.js; el filtro «Solo favoritas» lo aplica location-filter.js.
 * Cargar antes de location-filter.js. Tests: node scripts/ci/test_station_actions.js
 */
(function (root) {
  var STORAGE_KEY = 'radiomap-favorites';

  function read() {
    try {
      var list = JSON.parse(root.localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (s) { return typeof s === 'string' && s; }) : [];
    } catch (e) {
      return [];
    }
  }

  // El filtro consulta cada estación: Set en memoria en vez de leer localStorage miles de veces.
  var favorites = new Set(read());

  function has(signal) { return favorites.has(signal); }
  function count() { return favorites.size; }

  /** @returns {boolean} si quedó como favorita */
  function toggle(signal) {
    favorites = new Set(read()); // otra pestaña pudo cambiar la lista
    if (!favorites.delete(signal)) favorites.add(signal);
    try {
      root.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(favorites)));
    } catch (e) {
      root.radiomapToast('No se pudo guardar: el navegador no permite almacenar datos de este sitio.', { error: true });
      favorites = new Set(read());
    }
    return has(signal);
  }

  function buttonHtml(signal) {
    var on = has(signal);
    return '<button type="button" class="sd-action js-favorite" data-signal="' + root.escapeHtml(signal) + '" aria-pressed="' + on + '">' +
      '<span class="material-symbols-outlined" aria-hidden="true">favorite</span> ' +
      '<span class="js-favorite-text">' + (on ? 'En favoritas' : 'Favorita') + '</span></button>';
  }

  function syncUi() {
    document.querySelectorAll('.js-favorite').forEach(function (btn) {
      var on = has(btn.getAttribute('data-signal'));
      btn.setAttribute('aria-pressed', String(on));
      btn.querySelector('.js-favorite-text').textContent = on ? 'En favoritas' : 'Favorita';
    });
    var counter = document.getElementById('filter-favorites-count');
    if (counter) counter.textContent = count() ? '(' + count() + ')' : '';
  }

  /** Con «Solo favoritas» activo, quitar o agregar una cambia lo que se ve. */
  function refreshResults() {
    var filter = document.getElementById('filter-favorites');
    if (!filter || !filter.checked) return;
    if (typeof root.applyFilters === 'function') root.applyFilters({ skipFitBounds: true });
    if (typeof root.__radiomapListMultiselectChange === 'function') root.__radiomapListMultiselectChange();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('.js-favorite');
      if (!btn) return;
      var signal = btn.getAttribute('data-signal');
      var on = toggle(signal);
      syncUi();
      refreshResults();
      if (typeof root.radiomapGaFavoriteToggle === 'function') root.radiomapGaFavoriteToggle(on ? 'on' : 'off', signal);
    });
    root.addEventListener('storage', function (e) {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      favorites = new Set(read());
      syncUi();
      refreshResults();
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncUi);
    else syncUi();
  }

  var api = { has: has, count: count, toggle: toggle, buttonHtml: buttonHtml };
  root.radiomapFavorites = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
