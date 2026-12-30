/**
 * Pantalla de inicio del mapa: una vez por visita, ~1 s y se va sola cuando el mapa está listo.
 * Va en el <head> de index.html SIN defer: decide antes del primer pintado (si no, el mapa parpadea).
 * El dibujo es #splash (index.html + theme.css), oculto salvo con html.splash-on. Si este script se detiene,
 * una animación CSS lo oculta igual a los 4 s.
 * Lo que se abra solo al cargar (ayuda, tour) debe esperar con radiomapAfterSplash(fn).
 * Tests: node scripts/ci/test_splash.js
 */
(function (root) {
  var SEEN_KEY = 'ra-splash-seen';
  var MIN_MS = 1000;
  var MAX_MS = 2500;
  var FADE_MS = 350;
  /** Sin primer pintado (pestaña en segundo plano) no hay desde cuándo contar MAX_MS. */
  var GIVE_UP_MS = 5000;
  var TRACKING = /^(utm_.*|fbclid|gclid)$/;

  /**
   * Sólo en una llegada directa a la portada: un enlace a una estación, filtro o posición va directo al mapa.
   * @param {{search: string, referrer: string, origin: string, seen: boolean}} v
   */
  function shouldShow(v) {
    if (v.seen) return false;
    var direct = true;
    new URLSearchParams(v.search || '').forEach(function (_, key) {
      if (!TRACKING.test(key)) direct = false;
    });
    if (!direct) return false;
    try {
      if (v.referrer && new URL(v.referrer).origin === v.origin) return false;
    } catch (e) { /* referrer ilegible: no es de este sitio */ }
    return true;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { shouldShow: shouldShow };
    return;
  }

  var active = false;
  var waiting = [];

  root.radiomapAfterSplash = function (fn) {
    if (active) waiting.push(fn);
    else fn();
  };

  var seen = true; // Sin almacenamiento no se podría recordar: no repetirla en cada carga.
  try {
    seen = !!root.sessionStorage.getItem(SEEN_KEY);
    root.sessionStorage.setItem(SEEN_KEY, '1');
  } catch (e) { seen = true; }

  var loc = root.location;
  if (!shouldShow({ search: loc.search, referrer: document.referrer, origin: loc.origin, seen: seen })) return;

  var html = document.documentElement;
  var leaving = false;
  var mapReady = false;
  var minDone = false;

  function end() {
    if (leaving) return;
    leaving = true;
    document.removeEventListener('keydown', end, true);
    html.classList.add('splash-out');
    var reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.setTimeout(function () {
      html.classList.remove('splash-on', 'splash-out');
      active = false;
      waiting.splice(0).forEach(function (fn) { fn(); });
    }, reduced ? 0 : FADE_MS);
  }
  function endIfReady() { if (mapReady && minDone) end(); }

  active = true;
  html.classList.add('splash-on');
  new Image().src = 'images/splash-map.webp'; // Antes de que el CSS la pida.

  root.requestAnimationFrame(function () {
    root.setTimeout(function () { minDone = true; endIfReady(); }, MIN_MS);
    root.setTimeout(end, MAX_MS);
  });
  root.setTimeout(end, GIVE_UP_MS);

  document.addEventListener('keydown', end, true);
  document.addEventListener('DOMContentLoaded', function () {
    var el = document.getElementById('splash');
    if (el) el.addEventListener('click', end);
    mapReady = true; // map.js es defer: ya dibujó las estaciones.
    endIfReady();
  });
})(typeof window !== 'undefined' ? window : globalThis);
