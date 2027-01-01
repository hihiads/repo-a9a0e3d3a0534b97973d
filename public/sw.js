// Transitly notification worker: shows departure, delay and "vehicle arriving" alerts, opens the app on tap and makes
// the site installable. It caches nothing: every request goes to the network. Only when the site cannot be reached at
// all (no internet, or Cloudflare or the server down) does it answer with its own page, which keeps trying.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).then(response => [502, 504].includes(response.status) || response.status >= 520 ? unreachable() : response, unreachable));
});

function unreachable() {
  const croatian = /^(hr|bs|sr)/i.test(self.navigator.language);
  const text = croatian
    ? ['Transitly se ne može otvoriti', 'Nema interneta ili je naš server trenutačno nedostupan. Stranica će se sama otvoriti čim veza proradi.', 'Pokušaj odmah', 'Vozni red ZET-a']
    : ['Transitly cannot be reached', 'There is no internet, or our server is down. The page opens by itself as soon as the connection works.', 'Try now', 'ZET timetable'];
  return new Response(`<!doctype html><html lang="${croatian ? 'hr' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Transitly</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f2332;color:#fff;font:17px/1.5 system-ui,sans-serif}main{max-width:22rem;padding:1.5rem;text-align:center}h1{font-size:1.5rem}a{display:block;margin-top:.75rem;padding:.8rem;border-radius:.9rem;background:#a7f3d0;color:#0f2332;font-weight:700;text-decoration:none}a+a{background:none;color:#a7f3d0;border:1px solid}</style>
<main><h1>${text[0]}</h1><p>${text[1]}</p><a href="">${text[2]}</a><a href="https://www.zet.hr/" rel="noreferrer">${text[3]}</a></main>
<script>setInterval(() => fetch('/api/health', { cache: 'no-store' }).then(answer => answer.ok && location.reload()).catch(() => {}), 15000)</script></html>`,
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" } });
}

// "Vozilo stiže": poslužitelj šalje { title, body, tag, url } kad je praćena linija nekoliko minuta od stanice
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { /* poruka nije JSON */ }
  event.waitUntil(self.registration.showNotification(message.title || 'Transitly', {
    body: message.body || '',
    tag: message.tag || 'transitly',
    renotify: true,
    icon: '/icons/icon-192.png',
    badge: '/favicon.png',
    data: { url: typeof message.url === 'string' && message.url.startsWith('/') && !message.url.startsWith('//') ? message.url : '/' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(client => 'focus' in client);
    if (open) {
      if (url !== self.location.origin + '/' && 'navigate' in open) await open.navigate(url).catch(() => {});
      return open.focus();
    }
    return self.clients.openWindow(url);
  })());
});
