/**
 * Coincidencia del buscador (#search) contra una estación — lógica pura, sin DOM.
 * No distingue mayúsculas ni acentos («biobio» = «Biobío», «nunoa» = «Ñuñoa»), acepta coma decimal («146,730»)
 * y exige todas las palabras en cualquier orden («vhf temuco»).
 * Requerido por location-filter.js. Tests: node scripts/ci/test_search.js
 */
(function (root) {
  var FIELDS = [
    'signal', 'nombre', 'comuna', 'ubicacion', 'region', 'rx', 'tx', 'tono', 'banda',
    'conference', 'color', 'slot', 'tg', 'website', 'notes', 'labels', 'serviceType'
  ];

  function normalizeSearchText(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/(\d),(?=\d)/g, '$1.')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Palabras de la consulta, ya normalizadas; [] si está vacía. */
  function searchTokens(q) {
    var norm = normalizeSearchText(q);
    return norm ? norm.split(' ') : [];
  }

  // Los NODES no cambian después de cargar la página (Mis estaciones la recarga al guardar).
  var textByNode = new WeakMap();
  function nodeSearchText(node) {
    var text = textByNode.get(node);
    if (text === undefined) {
      text = normalizeSearchText(FIELDS.map(function (f) { return node[f]; }).filter(Boolean).join(' '));
      textByNode.set(node, text);
    }
    return text;
  }

  function nodeMatchesTokens(node, tokens) {
    if (!tokens.length) return true;
    var text = nodeSearchText(node);
    return tokens.every(function (t) { return text.indexOf(t) >= 0; });
  }

  var api = {
    normalizeSearchText: normalizeSearchText,
    searchTokens: searchTokens,
    nodeMatchesTokens: nodeMatchesTokens
  };
  root.radiomapSearch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
