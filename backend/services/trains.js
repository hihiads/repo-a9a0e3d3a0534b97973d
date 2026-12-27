// Vlakovi uživo s neovisnog servisa HŽPP Live (hzpp.top), uz dopuštenje autora i vidljiv izvor na karti.
// Položaj je njihova procjena iz voznog reda i prijavljenog kašnjenja, ne GPS.
import { fetchFeed } from './gtfsArchive.js';

const ORIGIN = 'https://api.hzpp.top';
const TTL = 27_000; // malo kraće od osvježavanja karte (30 s), da svaki krug donese novi položaj
const STALE_AFTER = 3 * 60_000;
const RETRY_AFTER = 60_000;

const text = value => String(value ?? '').slice(0, 80);
const time = value => Number.isFinite(value) ? value : null;

/** Sažetak odgovora /snapshot/active: samo vlakovi s položajem i samo polja koja karta prikazuje. */
export function compactTrains(payload) {
  if (!Array.isArray(payload?.data)) throw new Error('neočekivan odgovor');
  return payload.data.flatMap(run => {
    const { latitude: lat, longitude: lon, bearing, state } = run?.position ?? {};
    if (run?.isRouteBus || !Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(run.stops)) return [];
    const delay = run.realtime?.available ? run.realtime.delayMinutes : null;
    return [{
      id: text(run.id), number: text(run.trainNumber), category: text(run.category),
      from: text(run.origin?.name), to: text(run.destination?.name),
      lat, lon, bearing: time(bearing), moving: state === 'moving',
      delay: Number.isFinite(delay) ? Math.max(0, Math.round(delay)) : null,
      stops: run.stops.map(stop => ({
        name: text(stop.name), at: time(stop.adjustedArrival) ?? time(stop.adjustedDeparture), passed: Boolean(stop.passed), bus: Boolean(stop.busAffected)
      }))
    }];
  });
}

async function readSnapshot() {
  const response = await fetchFeed(`${ORIGIN}/snapshot/active`, { allowedOrigin: ORIGIN, timeout: 10_000, maxBytes: 8 * 1024 * 1024 });
  if (!response.ok) {
    response.body?.destroy();
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

/**
 * Jedan zahtjev prema izvoru za sve korisnike, najviše svakih 27 s i samo dok netko gleda kartu.
 * Nakon greške izvor pustimo na miru minutu; stare položaje vraćamo najviše 3 minute, pa null.
 */
export function createTrainFeed(read = readSnapshot) {
  let result = null, pending = null, nextTry = 0;
  return async (now = Date.now()) => {
    if (now >= nextTry) {
      pending ??= (async () => {
        try {
          result = { updatedAt: now, trains: compactTrains(await read()) };
          nextTry = now + TTL;
        } catch (error) {
          nextTry = now + RETRY_AFTER;
          console.error('[Vlakovi]', error.message);
        } finally { pending = null; }
      })();
      await pending;
    }
    return result && now - result.updatedAt < STALE_AFTER ? result : null;
  };
}
