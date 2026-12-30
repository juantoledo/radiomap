/**
 * Coach marks: tour por controles clave en mapa y lista. Se muestra una vez por navegador.
 * localStorage radiomapCoachMarksV2 = '1' al terminar u omitir; subir la versión sólo si todos deben verlo de nuevo.
 * window.radiomapReplayCoachMarks() — volver a mostrar el tour («Ver el tour» en la ayuda, help.js).
 */
(function () {
  var STORAGE_KEY = 'radiomapCoachMarksV2';
  var OLD_STORAGE_KEY = 'radiomapCoachMarksV1';

  /**
   * selector: si calza con varios elementos, se resaltan juntos los visibles.
   * bodyList: texto para la lista, cuando no es el mismo que en el mapa.
   * Un paso cuyo control no está a la vista se omite (y no cuenta en «Paso X de N»).
   */
  var allSteps = [
    {
      selector: '.header-nav.header-view-switch',
      title: 'Mapa, Lista y Stats',
      body:
        'Las mismas estaciones, vistas en el mapa o en un listado por región. Stats muestra los totales en gráficos.',
    },
    {
      selector: '.country-switch',
      title: 'País',
      body: 'Elige Chile, Argentina, Perú o todos los países.',
    },
    {
      // En escritorio la fila es display: contents (sin caja propia): buscador y barra de filtros.
      selector: '.map-controls-search-row, .search-wrap, .filter-dropdown__summary--unified',
      title: 'Búsqueda y filtros',
      body:
        'Busca por señal, club o comuna. ¿Escuchaste algo y no sabes qué es? Escribe la frecuencia aproximada, por ejemplo 146,735, y verás las estaciones más cercanas en frecuencia. En los filtros también puedes elegir tono y dúplex o símplex.',
    },
    {
      selector: '#btn-nearme',
      title: 'Cerca de mí',
      body:
        'Muestra las estaciones a tu alrededor, en el radio que elijas. Al activarlo aparece «Seguir», que actualiza las distancias mientras te mueves.',
      bodyList: 'Muestra las estaciones a tu alrededor, en el radio que elijas, con su distancia.',
    },
    {
      selector: '#btn-route-toggle',
      title: 'Ruta',
      body:
        'Indica origen y destino para ver las estaciones en el orden en que las encontrarás. Ajusta el corredor para incluir estaciones más lejos del camino.',
    },
    {
      selector: '#btn-coverage-point',
      title: '¿Qué llega aquí?',
      body:
        'Toca este botón y luego un punto del mapa para ver qué estaciones llegarían ahí. Es una estimación, y solo incluye estaciones con mapa de propagación.',
    },
    {
      selector: '#btn-global-toggle, #btn-broadcast-toggle, #btn-shortwave-toggle',
      title: 'Más para escuchar',
      body:
        'Agrega frecuencias globales (HF, banda ciudadana y encuentro internacional), radios AM/FM y emisoras de onda corta que estarían al aire ahora.',
      bodyList: 'Agrega a la lista radios AM/FM y emisoras de onda corta que estarían al aire ahora.',
    },
    {
      selector: '.header-map-tools',
      title: 'Compartir, CSV y Mis Estaciones',
      body:
        'Comparte un enlace con tus filtros, importa o exporta en CSV y agrega tus propias estaciones. Se guardan solo en este navegador: expórtalas para no perderlas. Puedes repetir este tour desde la ayuda; en pantallas chicas está en el menú ☰.',
    },
  ];
  /** Los pasos disponibles al empezar el tour. */
  var steps = [];

  function pageOk() {
    var b = document.body;
    return b && (b.classList.contains('page-map') || b.classList.contains('page-list'));
  }

  function shouldSkipStorage() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch (e) {
      return true;
    }
  }

  function markDone() {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch (e) { /* ignore */ }
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  var root = null;
  var shades = null;
  var ring = null;
  var tooltip = null;
  var stepIndex = 0;
  var prevFocus = null;
  var resizeHandler = null;
  var keyHandler = null;

  function teardown() {
    if (resizeHandler) {
      window.removeEventListener('resize', resizeHandler);
      window.removeEventListener('scroll', resizeHandler, true);
      resizeHandler = null;
    }
    if (keyHandler) {
      document.removeEventListener('keydown', keyHandler, true);
      keyHandler = null;
    }
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null;
    shades = null;
    ring = null;
    tooltip = null;
    document.body.classList.remove('radiomap-coach-active');
    if (prevFocus && typeof prevFocus.focus === 'function') {
      try {
        prevFocus.focus();
      } catch (e) { /* ignore */ }
    }
    prevFocus = null;
  }

  function isTargetVisible(el) {
    var rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    return window.getComputedStyle(el).visibility !== 'hidden';
  }

  /** Hay un panel abierto encima (p. ej. el de la estación sobre los botones del mapa). */
  function isCovered(el) {
    var rect = el.getBoundingClientRect();
    var top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!top || top.closest('#help-overlay, #splash')) return false; // la ayuda y el inicio aún se están desvaneciendo
    return !top.contains(el) && !el.contains(top);
  }

  function targets(step) {
    return Array.prototype.filter.call(document.querySelectorAll(step.selector), isTargetVisible);
  }

  /** Rectángulo que contiene todos los controles del paso; null si ninguno está a la vista. */
  function targetRect(step) {
    var rects = targets(step).map(function (el) { return el.getBoundingClientRect(); });
    if (!rects.length) return null;
    return {
      top: Math.min.apply(null, rects.map(function (r) { return r.top; })),
      left: Math.min.apply(null, rects.map(function (r) { return r.left; })),
      right: Math.max.apply(null, rects.map(function (r) { return r.right; })),
      bottom: Math.max.apply(null, rects.map(function (r) { return r.bottom; })),
    };
  }

  function availableSteps() {
    return allSteps.filter(function (step) {
      var els = targets(step);
      return els.length > 0 && !els.every(isCovered);
    });
  }

  function layoutStep() {
    var step = steps[stepIndex];
    if (!step) return false;
    var rect = targetRect(step);
    if (!rect) return false;

    var pad = 10;
    var t = Math.max(0, rect.top - pad);
    var l = Math.max(0, rect.left - pad);
    var r = Math.min(window.innerWidth, rect.right + pad);
    var b = Math.min(window.innerHeight, rect.bottom + pad);
    var vw = window.innerWidth;
    var vh = window.innerHeight;

    var topH = t;
    var leftW = l;
    var holeH = Math.max(0, b - t);
    var holeW = Math.max(0, r - l);

    shades.top.style.cssText = 'top:0;left:0;width:100%;height:' + topH + 'px;';
    shades.left.style.cssText = 'top:' + t + 'px;left:0;width:' + leftW + 'px;height:' + holeH + 'px;';
    shades.right.style.cssText = 'top:' + t + 'px;left:' + r + 'px;width:' + Math.max(0, vw - r) + 'px;height:' + holeH + 'px;';
    shades.bottom.style.cssText = 'top:' + b + 'px;left:0;width:100%;height:' + Math.max(0, vh - b) + 'px;';

    ring.style.top = t + 'px';
    ring.style.left = l + 'px';
    ring.style.width = holeW + 'px';
    ring.style.height = holeH + 'px';

    var tipW = Math.min(320, vw - 24);
    var tipLeft = Math.round(Math.min(Math.max(12, l), vw - tipW - 12));
    tooltip.style.width = tipW + 'px';
    tooltip.style.left = tipLeft + 'px';

    var titleEl = document.getElementById('radiomap-coach-title');
    var bodyEl = document.getElementById('radiomap-coach-body');
    var stepEl = document.getElementById('radiomap-coach-step');
    var btnNext = document.getElementById('radiomap-coach-next');
    if (titleEl) titleEl.textContent = step.title;
    if (bodyEl) bodyEl.textContent = (step.bodyList && document.body.classList.contains('page-list')) ? step.bodyList : step.body;
    if (stepEl) stepEl.textContent = 'Paso ' + (stepIndex + 1) + ' de ' + steps.length;
    if (btnNext) {
      btnNext.textContent = stepIndex >= steps.length - 1 ? 'Listo' : 'Siguiente';
    }

    var tipH = tooltip.offsetHeight || 220;
    var below = b + 16;
    var above = t - tipH - 16;
    if (below + tipH < vh - 12) {
      tooltip.style.top = below + 'px';
    } else if (above > 12) {
      tooltip.style.top = above + 'px';
    } else {
      tooltip.style.top = Math.min(Math.max(12, below), vh - tipH - 12) + 'px';
    }

    return true;
  }

  function showStepAt(i) {
    if (i >= steps.length) {
      markDone();
      teardown();
      return;
    }
    stepIndex = i;
    var el = targets(steps[i])[0];
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        if (!root) return;
        if (stepIndex !== i) return;
        if (layoutStep()) {
          var btn = document.getElementById('radiomap-coach-next');
          if (btn) btn.focus();
          return;
        }
        showStepAt(i + 1);
      });
    });
  }

  function goNext() {
    if (stepIndex >= steps.length - 1) {
      markDone();
      teardown();
      return;
    }
    showStepAt(stepIndex + 1);
  }

  function skipTour() {
    markDone();
    teardown();
  }

  function buildDom() {
    root = document.createElement('div');
    root.id = 'radiomap-coach-root';
    root.className = 'radiomap-coach';

    function shade() {
      var d = document.createElement('div');
      d.className = 'radiomap-coach-shade';
      d.setAttribute('aria-hidden', 'true');
      return d;
    }
    shades = {
      top: shade(),
      left: shade(),
      right: shade(),
      bottom: shade(),
    };
    Object.keys(shades).forEach(function (k) {
      root.appendChild(shades[k]);
    });

    ring = document.createElement('div');
    ring.className = 'radiomap-coach-ring';
    ring.setAttribute('aria-hidden', 'true');
    root.appendChild(ring);

    tooltip = document.createElement('div');
    tooltip.className = 'radiomap-coach-tooltip';
    tooltip.setAttribute('role', 'dialog');
    tooltip.setAttribute('aria-modal', 'true');
    tooltip.setAttribute('aria-labelledby', 'radiomap-coach-title');
    tooltip.innerHTML =
      '<p class="radiomap-coach-tooltip__step" id="radiomap-coach-step"></p>' +
      '<h2 class="radiomap-coach-tooltip__title" id="radiomap-coach-title"></h2>' +
      '<p class="radiomap-coach-tooltip__body" id="radiomap-coach-body"></p>' +
      '<div class="radiomap-coach-tooltip__actions">' +
      '<button type="button" class="radiomap-coach-btn radiomap-coach-btn--ghost" id="radiomap-coach-skip">Omitir tour</button>' +
      '<button type="button" class="radiomap-coach-btn radiomap-coach-btn--primary" id="radiomap-coach-next">Siguiente</button>' +
      '</div>';
    root.appendChild(tooltip);

    document.body.appendChild(root);
    document.body.classList.add('radiomap-coach-active');

    document.getElementById('radiomap-coach-skip').addEventListener('click', skipTour);
    document.getElementById('radiomap-coach-next').addEventListener('click', goNext);

    resizeHandler = function () {
      if (root && steps[stepIndex]) layoutStep();
    };
    window.addEventListener('resize', resizeHandler);
    window.addEventListener('scroll', resizeHandler, true);

    keyHandler = function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        skipTour();
      }
    };
    document.addEventListener('keydown', keyHandler, true);
  }

  function startTour() {
    if (!pageOk() || root) return; // ya abierto: «Ver el tour» en la ayuda se adelantó al inicio automático
    steps = availableSteps();
    if (!steps.length) return;
    prevFocus = document.activeElement;
    buildDom();
    showStepAt(0);
  }

  function startIfNeeded() {
    if (!pageOk()) return;
    if (shouldSkipStorage()) return;
    var help = document.getElementById('help-overlay');
    if (help && help.classList.contains('open')) {
      var n = 0;
      var maxPolls = 150;
      var pollMs = 200;
      var id = window.setInterval(function () {
        n++;
        var h = document.getElementById('help-overlay');
        var stillOpen = h && h.classList.contains('open');
        if (!stillOpen || n >= maxPolls) {
          window.clearInterval(id);
          if (stillOpen) return;
          if (!pageOk()) return;
          if (shouldSkipStorage()) return;
          startTour();
        }
      }, pollMs);
      return;
    }
    startTour();
  }

  window.radiomapReplayCoachMarks = function () {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* ignore */ }
    if (root) teardown();
    startTour();
  };

  function scheduleTour() {
    window.setTimeout(startIfNeeded, reducedMotion() ? 200 : 550);
  }

  window.addEventListener('load', function () {
    try {
      window.localStorage.removeItem(OLD_STORAGE_KEY);
    } catch (e) { /* ignore */ }
    if (window.radiomapAfterSplash) window.radiomapAfterSplash(scheduleTour);
    else scheduleTour();
  });
})();
