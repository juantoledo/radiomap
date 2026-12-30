/**
 * Shared help modal — map and list views.
 * Injects a single #help-overlay (one DOM for all pages), open/close, focus trap.
 * Auto-opens on the first visit only (localStorage); afterwards it opens from the help button.
 */
var _helpLastFocus = null;

/** Any value = already seen. The name (and the dates stored by older versions) come from a former 10-day reminder. */
var ABOUT_SEEN_KEY = 'radiomap-about-next-at';

function helpPageOk() {
  var b = document.body;
  return b && (b.classList.contains('page-map') || b.classList.contains('page-list'));
}

function aboutAlreadySeen() {
  try {
    return !!window.localStorage.getItem(ABOUT_SEEN_KEY);
  } catch (e) {
    return true; // Sin almacenamiento no se podría recordar: no insistir en cada página.
  }
}

function markAboutSeen() {
  try {
    window.localStorage.setItem(ABOUT_SEEN_KEY, String(Date.now()));
  } catch (e) { /* ignore */ }
}

function scheduleHelpAutoOpen() {
  if (!helpPageOk() || aboutAlreadySeen()) return;
  var reduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(function () {
    if (!helpPageOk() || aboutAlreadySeen()) return;
    var el = document.getElementById('help-overlay');
    if (el && el.classList.contains('open')) return;
    openHelp();
  }, reduced ? 150 : 400);
}

/** One markup source for index + lista. propagacion.html sin query (CI solo reemplaza __VERSION__ en HTML). */
var HELP_OVERLAY_HTML =
  '<div id="help-overlay" class="help-overlay" aria-hidden="true" tabindex="-1">' +
  '<div class="help-modal" role="dialog" aria-labelledby="help-title" aria-modal="true">' +
  '<div class="help-modal-header">' +
  '<h2 id="help-title" class="help-title">Acerca de Radiomap</h2>' +
  '<button type="button" class="help-close" id="help-close-btn" aria-label="Cerrar">' +
  '<span class="material-symbols-outlined" aria-hidden="true">close</span>' +
  '</button>' +
  '</div>' +
  '<div class="help-modal-body">' +
  '<section class="help-section" id="help-sec-1">' +
  '<h3>1. Qué es Radiomap</h3>' +
  '<p><strong>Mapa + lista</strong> de repetidoras, <strong>Echolink</strong> y <strong>DMR</strong> en Chile, Argentina y Perú. Datos públicos de regulación (SUBTEL y ENACOM), radio clubes y <strong>curación</strong> en el repo. <strong>No reemplaza</strong> autorización ni ficha oficial del titular.</p>' +
  '</section>' +
  '<section class="help-section" id="help-sec-2">' +
  '<h3>2. Radioafición</h3>' +
  '<p>Servicio de aficionado <strong>con licencia</strong>, sin interferir. Radiomap es <strong>apoyo</strong>; el cumplimiento es tuyo.</p>' +
  '</section>' +
  '<section class="help-section" id="help-sec-3">' +
  '<h3>3. Uso rápido</h3>' +
  '<p id="help-tour-row" class="help-tour-row"><button type="button" id="help-tour-btn" class="radiomap-coach-btn radiomap-coach-btn--primary">Ver el tour</button></p>' +
  '<ul>' +
  '<li><strong>País</strong> — elige Chile, Argentina, Perú o todos en la cabecera (en el teléfono, dentro del menú ☰). De Argentina y Perú solo hay repetidoras por ahora; AM/FM, ATC, Echolink y propagación son de Chile. Algunas repetidoras muestran una ubicación aproximada (se indica en sus notas).</li>' +
  '<li><strong>Mapa</strong> — tema ☽, filtros (☰ <span class="material-symbols-outlined help-inline-icon" aria-hidden="true">tune</span> en chico), clic en estación → panel y vecinos. <strong>Cerca de mí</strong> / <span class="material-symbols-outlined help-inline-icon" aria-hidden="true">my_location</span> y radio km; con <strong>Seguir</strong>, las distancias se actualizan mientras te mueves.</li>' +
  '<li><strong>¿Qué llega aquí?</strong> — en el mapa, toca el botón y luego un punto (o mantén presionado el mapa) para ver qué estaciones llegarían ahí. Es una <a href="propagacion.html" target="_blank" rel="noopener noreferrer">estimación</a> y solo incluye estaciones con mapa de propagación.</li>' +
  '<li><strong>¿Qué escuchaste?</strong> — escribe una frecuencia aproximada en el buscador (por ejemplo, 146,735) y abre las estaciones cercanas en frecuencia. También puedes filtrar por tono y por dúplex o símplex.</li>' +
  '<li><strong>Ruta</strong> — <span class="material-symbols-outlined help-inline-icon" aria-hidden="true">route</span> ingresa origen y destino (texto o clic en el mapa) y ajusta el corredor; el panel lista las estaciones en orden de recorrido, según los filtros activos.</li>' +
  '<li><strong>Onda corta</strong> — <span class="material-symbols-outlined help-inline-icon" aria-hidden="true">settings_input_antenna</span> muestra en el mapa mundial las emisoras internacionales probablemente al aire ahora (horarios <a href="http://www.eibispace.de/" target="_blank" rel="noopener">EiBi</a>), con filtros de selección múltiple por zona objetivo («Dirigidas a»), banda e idioma. En la lista, el mismo botón agrega la sección «Onda corta» por banda, con las frecuencias al aire y las que comienzan en la próxima hora, y los mismos filtros (la selección se mantiene entre mapa y lista). Oírlas depende de la propagación.</li>' +
  '<li><strong>Detalle</strong> — toca RX, TX o tono para copiarlo. «Lugar» muestra el locator y, con «Cerca de mí», el rumbo desde donde estás.</li>' +
  '<li><strong>Lista</strong> — misma búsqueda y filtros; tabla por región, provincia o departamento.</li>' +
  '<li><strong>CSV</strong> y <strong>compartir</strong> en la cabecera (enlace con filtros; captura opcional desde el mapa).</li>' +
  '<li><strong>Favoritas</strong> — toca «Favorita» en el detalle de una estación y usa «Solo favoritas» en los filtros, también para exportarlas a tu radio. Se guardan sólo en este navegador.</li>' +
  '<li><strong>Mis Estaciones</strong> — agrega, edita y elimina estaciones propias (ícono <span class="material-symbols-outlined help-inline-icon" aria-hidden="true">star</span> en la cabecera). Se guardan en el navegador; <strong>exporta el CSV</strong> para no perderlas. Los datos son responsabilidad del operador.</li>' +
  '</ul>' +
  '<div class="help-modal-previews">' +
  '<figure class="help-modal-preview">' +
  '<img class="help-modal-preview__img" src="images/web-light.png" alt="Radiomap: mapa en tema claro, filtros y cabecera" loading="lazy" width="668" height="1157">' +
  '<figcaption class="help-modal-preview__cap">Mapa en <strong>tema claro</strong> (búsqueda, filtros, compartir y CSV).</figcaption>' +
  '</figure>' +
  '<figure class="help-modal-preview">' +
  '<img class="help-modal-preview__img" src="images/route-planner.png" alt="Radiomap: planificador de ruta Santiago–Concepción con repetidoras resaltadas en el corredor" loading="lazy" width="668" height="1157">' +
  '<figcaption class="help-modal-preview__cap"><strong>Estaciones en ruta</strong> — ingresá origen y destino, ajustá el corredor y el mapa resalta las estaciones en el camino.</figcaption>' +
  '</figure>' +
  '<figure class="help-modal-preview">' +
  '<img class="help-modal-preview__img" src="images/propagation.png" alt="Ejemplo: mapa con capa de propagación experimental y leyenda dBm" loading="lazy" width="668" height="1157">' +
  '<figcaption class="help-modal-preview__cap">Capa <strong>Propagación</strong> (donde hay datos) — <a href="propagacion.html" target="_blank" rel="noopener noreferrer">detalle y límites</a>. Vista orientativa.</figcaption>' +
  '</figure>' +
  '</div>' +
  '</section>' +
  '<section class="help-section" id="help-sec-4">' +
  '<h3>4. Colaborar</h3>' +
  '<ul>' +
  '<li><a href="mailto:cd3dxz@gmail.com?subject=Radiomap%20-%20colaboraci%C3%B3n">cd3dxz@gmail.com</a> — o toca «Reportar un error» en el detalle de la estación: el correo se abre con los datos ya puestos.</li>' +
  '<li><a href="https://github.com/juantoledo/radiomap" target="_blank" rel="noopener noreferrer">GitHub</a></li>' +
  '</ul>' +
  '</section>' +
  '<p class="help-meta"><span id="help-version-line">Versión <span id="app-version">—</span>. </span>Agénticamente desarrollado por <a href="https://www.qrz.com/db/CA3DXZ" target="_blank" rel="noopener">CA3DXZ</a>.</p>' +
  '<p class="help-meta help-meta-kofi"><a href="https://ko-fi.com/J6F024AKJE" target="_blank" rel="noopener noreferrer" title="Invítame un café en Ko-fi y ayuda a mantener Radiomap" aria-label="Invítame un café en Ko-fi y ayuda a mantener Radiomap" onclick="radiomapGaSupportClick(\'about\')"><img height="36" style="height:36px;border:0" src="https://storage.ko-fi.com/cdn/kofi6.png?v=6" alt="Invítame un café en Ko-fi"></a></p>' +
  '</div>' +
  '</div>' +
  '</div>';

function injectHelpOverlay() {
  if (document.getElementById('help-overlay')) return;
  var wrap = document.createElement('div');
  wrap.innerHTML = HELP_OVERLAY_HTML;
  var el = wrap.firstElementChild;
  if (!el) return;
  document.body.appendChild(el);
  var closeBtn = document.getElementById('help-close-btn');
  if (closeBtn) closeBtn.addEventListener('click', closeHelp);
  document.getElementById('help-tour-btn').addEventListener('click', function () {
    closeHelp();
    window.radiomapReplayCoachMarks();
  });
}

function openHelp() {
  injectHelpOverlay();
  var el = document.getElementById('help-overlay');
  if (!el) return;
  _helpLastFocus = document.activeElement;
  // El tour sólo existe en el mapa y la lista (coach-marks.js).
  document.getElementById('help-tour-row').hidden = !window.radiomapReplayCoachMarks;
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  el.focus();
}

function closeHelp() {
  var el = document.getElementById('help-overlay');
  if (el) {
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }
  markAboutSeen();
  if (_helpLastFocus && typeof _helpLastFocus.focus === 'function') {
    _helpLastFocus.focus();
  }
  _helpLastFocus = null;
}

window.openHelp = openHelp;
window.closeHelp = closeHelp;

(function initHelp() {
  injectHelpOverlay();
  var overlay = document.getElementById('help-overlay');
  if (overlay) {
    overlay.addEventListener('click', function (e) {
      if (e.target === this) closeHelp();
    });
  }

  document.addEventListener('keydown', function (e) {
    var el = document.getElementById('help-overlay');
    if (!el || !el.classList.contains('open')) return;

    if (e.key === 'Escape') {
      closeHelp();
      return;
    }

    if (e.key === 'Tab') {
      var focusable = el.querySelectorAll(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (!focusable.length) {
        e.preventDefault();
        return;
      }
      if (e.shiftKey) {
        if (document.activeElement === first || document.activeElement === el) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || document.activeElement === el) {
          e.preventDefault();
          first.focus();
        }
      }
    }
  });

  window.addEventListener('load', function () {
    if (window.radiomapAfterSplash) window.radiomapAfterSplash(scheduleHelpAutoOpen);
    else scheduleHelpAutoOpen();
  });
})();
