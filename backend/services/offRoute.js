// Otkrivanje obilazaka: vozilo koje vozi daleko od trase svoje vožnje (shapes.txt) vjerojatno ide obilaznim putem.
// Označava se tek kad je izvan trase nekoliko čitanja zaredom, da GPS šum ne pali lažne obilaske.

export const OFF_ROUTE_METERS = 150;
const ON_ROUTE_METERS = 60;
const CONFIRMATIONS = 2;

/** Najmanja udaljenost (m) točke od izlomljene linije [[lat, lon], ...]. */
export function distanceToShape(shape, lat, lon) {
  const cosLat = Math.cos(lat * Math.PI / 180);
  const toX = value => value * cosLat * 111_320;
  const toY = value => value * 110_540;
  const px = toX(lon), py = toY(lat);
  let best = Infinity;
  for (let i = 1; i < shape.length; i++) {
    const ax = toX(shape[i - 1][1]), ay = toY(shape[i - 1][0]), bx = toX(shape[i][1]), by = toY(shape[i][0]);
    const dx = bx - ax, dy = by - ay, lengthSquared = dx * dx + dy * dy;
    const f = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
    best = Math.min(best, Math.hypot(px - (ax + dx * f), py - (ay + dy * f)));
  }
  return best;
}

export function createOffRouteTracker({ meters = OFF_ROUTE_METERS, confirmations = CONFIRMATIONS } = {}) {
  const strikes = new Map();
  const shapeMaps = new WeakMap();

  function shapesById(shapes) {
    let map = shapeMaps.get(shapes);
    if (!map) shapeMaps.set(shapes, map = new Map(shapes.map(shape => [String(shape.id), shape.coordinates])));
    return map;
  }

  /** Postavlja `offRoute: true` na vozila koja su potvrđeno izvan trase. `shapes` je popis { id, coordinates }. */
  return function mark(vehicles, shapes) {
    if (!Array.isArray(shapes) || !shapes.length) return;
    const byId = shapesById(shapes);
    const seen = new Set();
    for (const vehicle of vehicles) {
      const shape = vehicle.shapeId && byId.get(vehicle.shapeId);
      if (!shape || shape.length < 2 || !Number.isFinite(vehicle.lat) || !Number.isFinite(vehicle.lon)) continue;
      const key = `${vehicle.id}:${vehicle.tripId}`;
      seen.add(key);
      const distance = distanceToShape(shape, vehicle.lat, vehicle.lon);
      // Vozilo koje na ovoj vožnji još nije bilo na trasi dolazi iz garaže ili čeka početak (ZET ne šalje
      // redni broj stanice), pa se obilazak broji tek nakon što je vozilo jednom viđeno na trasi
      const state = strikes.get(key) ?? { onRoute: false, count: 0 };
      if (distance <= ON_ROUTE_METERS) state.onRoute = true;
      state.count = state.onRoute && distance > meters ? state.count + 1 : 0;
      strikes.set(key, state);
      if (state.count >= confirmations) vehicle.offRoute = true;
    }
    for (const key of strikes.keys()) if (!seen.has(key)) strikes.delete(key);
  };
}
