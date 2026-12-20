import { API_ROOT } from './platform';

let nextReport = 0;

function send() {
  if (document.visibilityState !== 'visible' || Date.now() < nextReport) return;
  nextReport = Date.now() + 60_000;
  void fetch(`${API_ROOT}/auth/activity`, {
    method: 'POST', credentials: 'include', keepalive: true
  }).catch(() => {});
}

export function reportActivity(event: Event) {
  if (event.isTrusted) send();
}

/** Posjet se broji i kad netko samo gleda kartu: pri otvaranju i svake 2 minute dok je stranica vidljiva. */
export function startPresenceReports() {
  send();
  const timer = window.setInterval(send, 120_000);
  const onVisible = () => send();
  document.addEventListener('visibilitychange', onVisible);
  return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
}
