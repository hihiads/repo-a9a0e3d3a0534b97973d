// Zastoj na pruzi: više tramvaja koji u istom smjeru, jedan blizu drugoga, minutama stoje na mjestu.
import { measure, nearest, pointAt } from './plannedPositions.js';

const STILL_METERS = 40; // GPS stojećeg tramvaja skače, a dulje od ovoga znači da se pomaknuo
const STILL_MS = 4 * 60_000;
const FIX_GAP = 3 * 60_000; // bez GPS-a dulje od ovoga ne znamo je li tramvaj cijelo vrijeme stajao
const ON_TRACK = 40;
const TERMINUS = 300; // na okretištu tramvaji redovno stoje
const QUEUE_GAP = 250;
const MIN_TRAMS = 2;

const turn = (a, b) => Math.abs((a - b + 540) % 360 - 180);

export function createTramJams() {
  const still = new Map(); // id -> gdje i otkad tramvaj stoji

  /**
   * `vehicles` su vozila s mjestom iz GPS-a (ne predviđenim), `shapes` popis { id, coordinates }.
   * Vraća [{ id, path: [[lat, lon], ...], lines, trams, minutes }], od najduljeg zastoja.
   */
  return function find(vehicles, shapes = [], now = Date.now()) {
    const stopped = [], seen = new Set();
    let byId = null;
    for (const { id, type, line, lat, lon, lastUpdate, shapeId } of vehicles) {
      if (type !== 'tram' || !shapeId) continue;
      seen.add(id);
      let state = still.get(id);
      const moved = state && Math.hypot((lat - state.lat) * 110_540, (lon - state.lon) * 111_320 * Math.cos(lat * Math.PI / 180)) > STILL_METERS;
      if (!state || moved || state.shapeId !== shapeId || lastUpdate - state.at > FIX_GAP) still.set(id, state = { lat, lon, shapeId, since: lastUpdate });
      state.at = lastUpdate;
      if (state.at - state.since < STILL_MS || now - state.at > FIX_GAP) continue;
      byId ??= new Map(shapes.map(shape => [String(shape.id), shape]));
      const shape = byId.get(shapeId);
      if (!shape || shape.depot || shape.coordinates.length < 2) continue;
      const path = measure(shape.coordinates), end = path.arcs.at(-1), place = path.plane(lat, lon), spot = nearest(path, place, 0, end);
      if (spot.off > ON_TRACK || [path.points[0], path.points.at(-1)].some(([x, y]) => Math.hypot(place[0] - x, place[1] - y) < TERMINUS)) continue;
      const { point, bearing } = pointAt(path, spot.arc);
      stopped.push({ id, line, since: state.since, path, arc: spot.arc, bearing, ...path.geo(point) });
    }
    for (const id of still.keys()) if (!seen.has(id)) still.delete(id);

    const queues = [];
    for (const tram of stopped) {
      const near = queues.filter(queue => queue.some(other => turn(other.bearing, tram.bearing) < 90 &&
        Math.hypot((other.lat - tram.lat) * 110_540, (other.lon - tram.lon) * 111_320 * Math.cos(tram.lat * Math.PI / 180)) < QUEUE_GAP));
      for (const queue of near) queues.splice(queues.indexOf(queue), 1);
      queues.push([tram, ...near.flat()]);
    }
    return queues.filter(queue => queue.length >= MIN_TRAMS).map(queue => {
      // Dionicu crtamo po trasi tramvaja koja obuhvaća najviše mjesta u koloni
      const spans = queue.map(({ path }) => {
        const arcs = queue.map(tram => nearest(path, path.plane(tram.lat, tram.lon), 0, path.arcs.at(-1))).filter(spot => spot.off <= ON_TRACK).map(spot => spot.arc);
        return { path, count: arcs.length, from: Math.max(0, Math.min(...arcs) - 40), to: Math.min(path.arcs.at(-1), Math.max(...arcs) + 40) };
      }).sort((a, b) => b.count - a.count || (a.to - a.from) - (b.to - b.from));
      const { path, from, to } = spans[0];
      const points = [pointAt(path, from).point, ...path.points.filter((_, i) => path.arcs[i] > from && path.arcs[i] < to), pointAt(path, to).point];
      return {
        id: queue.map(tram => tram.id).sort()[0], trams: queue.length, minutes: Math.floor((now - Math.min(...queue.map(tram => tram.since))) / 60_000),
        lines: [...new Set(queue.map(tram => tram.line))].sort((a, b) => a.localeCompare(b, 'hr', { numeric: true })),
        path: points.map(point => { const { lat, lon } = path.geo(point); return [Number(lat.toFixed(6)), Number(lon.toFixed(6))]; })
      };
    }).sort((a, b) => b.minutes - a.minutes);
  };
}
