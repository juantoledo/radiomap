/**
 * «Reportar un error»: correo con los datos publicados de la estación, listo para corregir.
 * Los botones los dibuja station-detail-ui.js (mapa y lista); las fichas estáticas arman el mismo correo en
 * build-station-pages.py. Tests: node scripts/ci/test_station_actions.js
 */
(function (root) {
  var EMAIL = 'cd3dxz@gmail.com';
  var FIELDS = [
    ['Señal', 'signal'], ['Club o red', 'nombre'], ['Comuna', 'comuna'], ['Ubicación', 'ubicacion'], ['Región', 'region'],
    ['Banda', 'banda'], ['RX', 'rx'], ['TX', 'tx'], ['Tono', 'tono'], ['Conferencia', 'conference'], ['Permiso vence', 'vence']
  ];

  /** @returns {{subject: string, body: string, mailto: string}} */
  function build(r) {
    var signal = String(r.signal || '').trim();
    var lines = ['Qué está mal y cuál es el dato correcto:', '', '', 'Cómo lo sabes (club, SUBTEL, lo escuchaste):', '', '', '--- Datos publicados ---'];
    FIELDS.forEach(function (f) {
      var v = r[f[1]] == null ? '' : String(r[f[1]]).trim();
      if (v) lines.push(f[0] + ': ' + v);
    });
    lines.push('https://www.radiomap.cl/?signal=' + encodeURIComponent(r.signal || ''));
    var subject = 'Radiomap: corregir ' + signal;
    var body = lines.join('\r\n');
    return {
      subject: subject,
      body: body,
      mailto: 'mailto:' + EMAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body)
    };
  }

  function linkHtml(r) {
    return '<a class="sd-action js-report" data-signal="' + root.escapeHtml(r.signal) + '" href="' + root.escapeHtml(build(r).mailto) + '">' +
      '<span class="material-symbols-outlined" aria-hidden="true">flag</span> Reportar un error</a>';
  }

  /** Oculta hasta que se toca el botón: en muchos computadores no hay programa de correo y no pasa nada. */
  function hintHtml(r) {
    return '<p class="sd-report-hint" hidden>¿No se abrió tu correo? Escribe a <strong>' + EMAIL + '</strong> ' +
      '<button type="button" class="sd-action js-report-copy" data-report="' + root.escapeHtml(build(r).body) + '">Copiar datos</button></p>';
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      var link = e.target.closest('.js-report');
      if (link) {
        var hint = link.parentNode.parentNode.querySelector('.sd-report-hint');
        if (hint) hint.hidden = false;
        if (typeof root.radiomapGaReportClick === 'function') root.radiomapGaReportClick(link.getAttribute('data-signal'));
        return;
      }
      var copy = e.target.closest('.js-report-copy');
      if (!copy) return;
      var text = copy.getAttribute('data-report');
      var done = function () { copy.textContent = 'Copiado'; };
      var manual = function () { root.prompt('Copia estos datos:', text); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, manual);
      else manual();
    });
  }

  var api = { build: build, linkHtml: linkHtml, hintHtml: hintHtml };
  root.radiomapStationReport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
