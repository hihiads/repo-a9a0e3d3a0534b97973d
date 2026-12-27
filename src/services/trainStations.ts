import { distanceMeters } from './geo';

/** Zajednički oblik naziva stanice, jer izvori različito pišu velika slova, kvačice i "kol." */
export function stationKey(value: string) {
  return value.toLocaleLowerCase('hr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\bkol\.?(?=\s|$)/g, 'kolodvor').replace(/\s+/g, ' ').trim();
}

export function nearestStation<T extends { lat?: number; lon?: number }>(stations: T[], lat: number, lon: number) {
  let best: (T & { meters: number }) | null = null;
  for (const station of stations) {
    if (!Number.isFinite(station.lat) || !Number.isFinite(station.lon)) continue;
    const meters = distanceMeters(lat, lon, station.lat!, station.lon!);
    if (!best || meters < best.meters) best = { ...station, meters };
  }
  return best;
}

interface Call { name: string; at: number | null; passed: boolean }
/** Vlakovi koji tek dolaze u stanicu, najraniji prvi */
export function trainsTo<T extends { stops: Call[] }>(trains: T[], station: string) {
  const key = stationKey(station);
  return trains.flatMap(train => {
    const stop = train.stops.find(item => !item.passed && stationKey(item.name) === key) as T['stops'][number] | undefined;
    return stop ? [{ train, stop }] : [];
  }).sort((a, b) => (a.stop.at ?? Infinity) - (b.stop.at ?? Infinity));
}
