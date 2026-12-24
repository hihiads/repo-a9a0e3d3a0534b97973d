// Zaslon polazaka: dvaput u minuti preuzima istu stranicu i mijenja samo sadržaj, pa pri prekidu veze ostaju zadnji podaci.
const screenElement = document.getElementById('screen'), offline = document.getElementById('offline');
async function refresh() {
  try {
    const response = await fetch(location.href, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(String(response.status));
    const next = new DOMParser().parseFromString(await response.text(), 'text/html').getElementById('screen');
    if (!next) throw new Error('empty');
    screenElement.replaceChildren(...next.childNodes);
    offline.hidden = true;
  } catch { offline.hidden = false; }
}
setInterval(refresh, 30000);
// Zaslon tableta ne smije se ugasiti; preglednici bez te mogućnosti rade i dalje
const stayAwake = () => document.visibilityState === 'visible' && navigator.wakeLock?.request('screen').catch(() => {});
if (window.top === window) { stayAwake(); document.addEventListener('visibilitychange', stayAwake); }
