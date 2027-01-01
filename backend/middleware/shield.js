// Vlastita obrana od navale, ako je Cloudflare ne zaustavi: pretjerano brzu adresu odbija prije ikakvog posla, a kad
// server ne stiže, privremeno gasi skupe stranice da karta i vozila rade i dalje. Ništa se ne sprema izvan memorije.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { ipKeyGenerator } from 'express-rate-limit';

// Cijela škola ili mobilna mreža može dijeliti adresu, pa je granica daleko iznad svega što ljudi naprave
const PER_MINUTE = 6000, BLOCK_MS = 10 * 60_000, MAX_BLOCKED = 20_000;
const SLOW_MS = 150, BUSY_PER_SECOND = 20, CHECK_MS = 2000, NOTIFY_MS = 60 * 60_000;

export function createShield({ notify, now = Date.now, perMinute = PER_MINUTE, timer = true }) {
  const blocked = new Map();
  let counts = new Map(), minute = 0, requests = 0, lastMinute = 0, recent = 0, slow = 0, notified = -Infinity;
  const alarm = text => {
    if (now() - notified < NOTIFY_MS) return;
    notified = now();
    console.warn('[Obrana]', text);
    Promise.resolve().then(() => notify(text)).catch(error => console.error('[Obrana] mail', error.name));
  };
  const turn = () => {
    const current = Math.floor(now() / 60_000);
    if (current === minute) return;
    lastMinute = current === minute + 1 ? requests : 0;
    minute = current; requests = 0; counts = new Map();
    for (const [key, until] of blocked) if (until <= now()) blocked.delete(key);
  };
  const shield = {
    guard(req, res, next) {
      turn();
      requests++; recent++;
      const key = ipKeyGenerator(req.ip ?? '');
      let refuse = blocked.get(key) > now();
      if (!refuse) {
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        if (count > perMinute) {
          if (blocked.size < MAX_BLOCKED) blocked.set(key, now() + BLOCK_MS);
          refuse = true;
          alarm(`Jedna adresa poslala je više od ${perMinute} zahtjeva u minuti i blokirana je 10 minuta. Stranica radi dalje.`);
        }
      }
      if (!refuse) return next();
      res.writeHead(429, { 'Retry-After': '600', 'Cache-Control': 'no-store' }).end();
    },
    /** Skupe stranice: pod navalom odmah odgovaraju da se pokuša kasnije */
    spare(req, res, next) {
      if (!shield.overloaded()) return next();
      res.set({ 'Retry-After': '30', 'Cache-Control': 'no-store' }).status(503).json({ error: 'Velika je gužva na stranici. Pokušaj ponovno za pola minute.' });
    },
    overloaded: () => slow >= 2,
    /** Svake 2 s: koliko server kasni; sporost bez navale (npr. čitanje voznog reda) nije napad */
    check(delayMs) {
      const was = shield.overloaded();
      slow = delayMs > SLOW_MS && recent / (CHECK_MS / 1000) > BUSY_PER_SECOND ? Math.min(slow + 1, 5) : Math.max(0, slow - 1);
      recent = 0;
      if (!was && shield.overloaded()) alarm('Server ne stiže sve zahtjeve, pa su planer, povijest i popisi linija privremeno ugašeni. Karta radi dalje.');
    },
    status() {
      turn();
      return { requestsLastMinute: lastMinute, blocked: [...blocked.values()].filter(until => until > now()).length, overloaded: shield.overloaded() };
    }
  };
  if (timer) {
    const delay = monitorEventLoopDelay({ resolution: 20 });
    delay.enable();
    setInterval(() => { shield.check(delay.mean / 1e6); delay.reset(); }, CHECK_MS).unref();
  }
  return shield;
}
