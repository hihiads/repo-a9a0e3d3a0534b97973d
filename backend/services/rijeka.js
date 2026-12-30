// Rijeka: položaji autobusa iz otvorenog API-ja Autotroleja (CC BY 4.0) u obliku GTFS-RT zapisa.
// API uz vozilo daje samo garažni broj, mjesto i vožnju; `voznjaBusId` je trip_id iz voznog reda, a `voznjaId` dijeli više autobusa.
const AREA = { south: 45, north: 45.7, west: 13.9, east: 15 };
const id = value => Number.isSafeInteger(value) && value > 0 ? String(value) : null;

export function rijekaEntities(body) {
  if (body?.err || !Array.isArray(body?.res)) throw new Error(`Autotrolej: ${String(body?.msg ?? 'neočekivan odgovor').slice(0, 120)}`);
  const seen = new Set();
  return body.res.slice(0, 1000).flatMap(bus => {
    const number = id(bus?.gbr), tripId = id(bus?.voznjaBusId), { lat, lon } = bus ?? {};
    if (!number || !tripId || seen.has(number) || typeof lat !== 'number' || typeof lon !== 'number' || !(lat > AREA.south && lat < AREA.north && lon > AREA.west && lon < AREA.east)) return [];
    seen.add(number);
    return [{ id: number, vehicle: { trip: { tripId }, position: { latitude: lat, longitude: lon }, vehicle: { id: number, label: number } } }];
  });
}

/** Posjetitelj iz Rijeke i okolice prema Cloudflareovim zaglavljima o lokaciji (ISO 3166-2 HR-08 je Primorsko-goranska županija) */
export const fromRijeka = header => header('cf-ipcountry') === 'HR' && (header('cf-region-code') === '08' || header('cf-ipcity') === 'Rijeka');

const STUCK_MS = 5 * 60_000, BACK_SECONDS = 60;
/**
 * Autotrolej zna autobusu ostaviti već završenu vožnju: tada on stoji ili vozi natrag, a izračunato kašnjenje raste bez kraja.
 * Procjena vrijedi samo dok autobus na svojoj vožnji napreduje (`due` je vrijeme po voznom redu za mjesto na kojem jest).
 */
export function createProgressCheck() {
  const buses = new Map();
  return (id, tripId, delaySeconds, now) => {
    for (const [key, { seen }] of buses) if (now - seen > 60 * 60_000) buses.delete(key);
    const due = now / 1000 - delaySeconds, last = buses.get(id);
    if (last?.tripId !== tripId || due > last.due) {
      buses.set(id, { tripId, due, at: now, seen: now });
      return true;
    }
    last.seen = now;
    return due > last.due - BACK_SECONDS && now - last.at < STUCK_MS;
  };
}

const NEAR_SECONDS = 90 * 60;
/** Vozi li se vožnja otprilike sada; parkirani autobus zna satima nositi jutarnju vožnju. Vožnje iza ponoći imaju i vremena preko 24:00. */
export const tripIsCurrent = ([start, end], seconds) => [seconds - 86_400, seconds, seconds + 86_400]
  .some(time => time > start - NEAR_SECONDS && time < end + NEAR_SECONDS);
