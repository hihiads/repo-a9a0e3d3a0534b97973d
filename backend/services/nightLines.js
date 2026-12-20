// Noćne linije iz voznog reda: linija je noćna kad većina njenih vožnji kreće između 22:30 i 4:30.
// GTFS vremena iza ponoći pišu se kao 24:xx i više, pa ih se broji kao noć.

const NIGHT_START = 22.5 * 3600;
const NIGHT_END = 4.5 * 3600;
const NIGHT_SHARE = 0.8;

export const isNightSecond = seconds => seconds >= NIGHT_START || seconds < NIGHT_END;

/**
 * @param trips GTFS trips (route_id), indeksirani kao u stopTimesByStop
 * @param stopTimesByStop Map stop_id -> [indeks vožnje, sekunde polaska, redni broj, ...] (po 3 broja)
 * @returns Set route_id noćnih linija
 */
export function nightRouteIds(trips, stopTimesByStop) {
  const start = new Float64Array(trips.length).fill(Infinity);
  for (const entries of stopTimesByStop.values()) {
    for (let i = 0; i < entries.length; i += 3) if (entries[i + 1] < start[entries[i]]) start[entries[i]] = entries[i + 1];
  }
  const counts = new Map();
  trips.forEach((trip, index) => {
    if (!Number.isFinite(start[index])) return;
    const routeId = String(trip.route_id);
    const count = counts.get(routeId) ?? { all: 0, night: 0 };
    count.all += 1;
    if (isNightSecond(start[index])) count.night += 1;
    counts.set(routeId, count);
  });
  return new Set([...counts].filter(([, count]) => count.night / count.all >= NIGHT_SHARE).map(([routeId]) => routeId));
}
