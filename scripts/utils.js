/**
 * Shared utilities — loaded before all other scripts.
 */
(function () {
  function escapeHtml(s) {
    if (s == null || s === '') return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function escapeAttr(s) {
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  }
  function debounce(fn, wait) {
    var timer;
    return function () {
      var args = arguments;
      var ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, wait);
    };
  }

  var toastTimer = null;
  /** Aviso breve que no bloquea la página (reemplaza a alert). Va dentro del <dialog> abierto: fuera quedaría tapado. */
  function radiomapToast(message, opts) {
    var isError = !!(opts && opts.error);
    var el = document.getElementById('radiomap-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'radiomap-toast';
    }
    var host = document.querySelector('dialog[open]') || document.body;
    if (el.parentNode !== host) host.appendChild(el);
    el.className = 'radiomap-toast' + (isError ? ' radiomap-toast--error' : '');
    el.setAttribute('role', isError ? 'alert' : 'status');
    el.textContent = '';
    clearTimeout(toastTimer);
    // En otro cuadro: el lector de pantalla anuncia el cambio aunque el texto se repita.
    requestAnimationFrame(function () {
      el.textContent = message;
      el.classList.add('radiomap-toast--open');
    });
    toastTimer = setTimeout(function () { el.classList.remove('radiomap-toast--open'); }, isError ? 6000 : 2500);
  }

  /** Copia y avisa; sin portapapeles, muestra el texto para copiarlo a mano. */
  function radiomapCopyText(text, okMessage) {
    function manual() { window.prompt('Copia este texto:', text); }
    if (!navigator.clipboard || !navigator.clipboard.writeText) { manual(); return; }
    navigator.clipboard.writeText(text).then(function () { radiomapToast(okMessage); }, manual);
  }

  window.radiomapToast = radiomapToast;
  window.radiomapCopyText = radiomapCopyText;
  window.escapeHtml = escapeHtml;
  window.escapeAttr = escapeAttr;
  window.debounce = debounce;
})();
