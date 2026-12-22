import { API_ROOT } from './platform';

let nextReport = 0;
const loadedAt = Date.now();
// Posjet se broji tek nakon 10 s otvorene stranice; automatizirani preglednici (navigator.webdriver) se ne broje
const MIN_VISIT_MS = 10_000;

function send() {
  if (navigator.webdriver || Date.now() - loadedAt < MIN_VISIT_MS) return;
  if (document.visibilityState !== 'visible' || Date.now() < nextReport) return;
  nextReport = Date.now() + 60_000;
  void fetch(`${API_ROOT}/auth/activity`, {
    method: 'POST', credentials: 'include', keepalive: true
  }).catch(() => {});
}

export function reportActivity(event: Event) {
  if (event.isTrusted) send();
}

/** Posjet se broji i kad netko samo gleda kartu: 10 s nakon otvaranja i svake 2 minute dok je stranica vidljiva. */
export function startPresenceReports() {
  const first = window.setTimeout(send, MIN_VISIT_MS + 500);
  const timer = window.setInterval(send, 120_000);
  const onVisible = () => send();
  document.addEventListener('visibilitychange', onVisible);
  return () => { window.clearTimeout(first); window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
}
