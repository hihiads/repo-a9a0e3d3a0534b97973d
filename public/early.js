// Izvršava se prije glavne skripte (koja se preuzima dulje). Dvije stvari:
//  1) odmah traži podatke koje će aplikacija ionako tražiti (gradovi i vozila), pa su gotovi dok se skripta pokrene;
//  2) postavlja tamnu temu prije prvog crtanja, da stranica ne zatreperi bijelo.
(function () {
  try {
    if (localStorage.getItem('transitly-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
  } catch (error) { /* tema se svejedno postavlja iz aplikacije */ }

  document.addEventListener('DOMContentLoaded', function () {
    if (document.cookie.indexOf('transitly-language=en') === -1 || /^\/(praha|rijeka)(\/|$)/.test(location.pathname)) return;
    var label = document.querySelector('.transit-loader__label');
    if (label) label.textContent = 'Loading ZET and Transitly data…';
  });

  var meta = document.querySelector('meta[name="transitly-api"]');
  var base = (meta && meta.getAttribute('content')) || '';
  if (base.charAt(0) === '%') base = '';
  var host = location.hostname;
  // Samo za web karte; mobilne aplikacije (localhost / capacitor) i ostale stranice se preskaču
  if (!/^https?:$/.test(location.protocol) || location.pathname !== '/' || (!base && (host === 'localhost' || host === '127.0.0.1'))) return;
  function request(path) {
    return fetch(base + path).catch(function () { return null; });
  }
  window.__transitlyEarly = { at: Date.now(), cities: request('/api/cities'), vehicles: request('/api/vehicles/zagreb') };
})();
