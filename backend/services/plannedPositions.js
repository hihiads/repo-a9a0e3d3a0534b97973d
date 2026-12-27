// Predviđeni položaji: gdje bi vozila sada trebala biti po voznom redu. Služe dok izvor ne šalje podatke uživo.
const DAY = 86_400;
const SPAN = 45 * 60; // koliko sekundi prije i poslije uzimamo stanice; razmak dviju stanica je uvijek manji
const REUSE = 10 * 60;
const TYPES = { 0: 'tram', 3: 'bus', 11: 'trolleybus' };

/** Trasa u metrima oko svoje prve točke, s prijeđenim putem do svake točke */
function measure(coordinates) {
  const [lat0, lon0] = coordinates[0], east = 111_320 * Math.cos(lat0 * Math.PI / 180), north = 110_540;
  const points = coordinates.map(([lat, lon]) => [(lon - lon0) * east, (lat - lat0) * north]);
  const arcs = [0];
  for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, arcs, plane: (lat, lon) => [(lon - lon0) * east, (lat - lat0) * north], geo: ([x, y]) => ({ lat: lat0 + y / north, lon: lon0 + x / east }) };
}

/** Najbliže mjesto na trasi između dva prijeđena puta */
function nearest({ points, arcs }, [px, py], from, to) {
  let best = null;
  for (let i = 1; i < points.length && arcs[i - 1] <= to; i++) {
    if (arcs[i] < from) continue;
    const [ax, ay] = points[i - 1], dx = points[i][0] - ax, dy = points[i][1] - ay, square = dx * dx + dy * dy;
    const part = square ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / square)) : 0;
    const arc = Math.max(from, arcs[i - 1] + part * (arcs[i] - arcs[i - 1])), off = Math.hypot(px - ax - dx * part, py - ay - dy * part);
    if (!best || off < best.off) best = { arc, off };
  }
  return best;
}

function pointAt({ points, arcs }, arc) {
  let i = 1;
  while (i < arcs.length - 1 && arcs[i] < arc) i++;
  const length = arcs[i] - arcs[i - 1], part = length ? Math.max(0, Math.min(1, (arc - arcs[i - 1]) / length)) : 0;
  const [ax, ay] = points[i - 1], [bx, by] = points[i];
  return { point: [ax + (bx - ax) * part, ay + (by - ay) * part], bearing: (Math.atan2(bx - ax, by - ay) * 180 / Math.PI + 360) % 360 };
}

export function createPlannedPositions() {
  let kept = null;

  function collect(data, days, seconds) {
    const from = seconds - SPAN, to = seconds + SPAN + REUSE, runs = new Map();
    data.stops.forEach((stop, stopIndex) => {
      const entries = data.stopTimesByStop.get(String(stop.stop_id));
      if (!entries) return;
      for (let i = 0; i < entries.length; i += 3) {
        for (let day = 0; day < days.length; day++) {
          const time = entries[i + 1] - day * DAY;
          if (time < from || time > to || !days[day].has(String(data.trips[entries[i]].service_id))) continue;
          const key = entries[i] * 2 + day;
          let run = runs.get(key);
          if (!run) runs.set(key, run = { trip: data.trips[entries[i]], day, stops: [] });
          run.stops.push({ time, sequence: entries[i + 2], stopIndex });
        }
      }
    });
    for (const run of runs.values()) run.stops.sort((a, b) => a.sequence - b.sequence);
    const shapes = new Map((data.shapeResponse?.shapes ?? []).map(shape => [String(shape.id), shape.coordinates]));
    return { trips: data.trips, days, at: seconds, runs: [...runs.values()], shapes, measured: new Map() };
  }

  /** Mjesta stanica na trasi, redom; null ako trase nema ili ne prolazi kraj stanica */
  function along(run, data) {
    if (run.arcs !== undefined) return run.arcs;
    const id = String(run.trip.shape_id ?? ''), coordinates = kept.shapes.get(id);
    run.arcs = null;
    if (!coordinates || coordinates.length < 2) return null;
    if (!kept.measured.has(id)) kept.measured.set(id, measure(coordinates));
    const path = kept.measured.get(id), end = path.arcs.at(-1), arcs = [];
    let previous = null;
    for (const { stopIndex } of run.stops) {
      const place = path.plane(Number(data.stops[stopIndex].stop_lat), Number(data.stops[stopIndex].stop_lon));
      const start = arcs.at(-1) ?? 0;
      // Trasa ista mjesta zna proći dvaput (petlja, okretište), pa iduću stanicu tražimo samo malo ispred prethodne
      const near = previous ? nearest(path, place, start, start + 3 * Math.hypot(place[0] - previous[0], place[1] - previous[1]) + 500) : null;
      const found = near && near.off <= 150 ? near : nearest(path, place, start, end);
      if (!found || found.off > 300) return null;
      arcs.push(found.arc);
      previous = place;
    }
    run.path = path;
    return run.arcs = arcs;
  }

  /**
   * @param {object} data vozni red mreže
   * @param {Set<string>[]} days usluge koje voze danas i jučer (vožnje iza ponoći pripadaju jučerašnjem danu)
   * @param {number} seconds sekunde od ponoći
   */
  return function positions(data, days, seconds, now = Date.now()) {
    if (kept?.trips !== data.trips || days.some((day, index) => day !== kept.days[index]) || seconds < kept.at || seconds > kept.at + REUSE) kept = collect(data, days, seconds);
    return kept.runs.flatMap(run => {
      const { trip, stops, day } = run;
      if (seconds < stops[0].time || seconds >= stops.at(-1).time) return [];
      let index = 0;
      while (stops[index + 1].time <= seconds) index++;
      const here = stops[index], next = stops[index + 1], part = (seconds - here.time) / (next.time - here.time);
      const arcs = along(run, data);
      let place, bearing = null;
      if (arcs) {
        const spot = pointAt(run.path, arcs[index] + (arcs[index + 1] - arcs[index]) * part);
        place = run.path.geo(spot.point);
        bearing = Math.round(spot.bearing);
      } else {
        const [a, b] = [here, next].map(({ stopIndex }) => [Number(data.stops[stopIndex].stop_lat), Number(data.stops[stopIndex].stop_lon)]);
        place = { lat: a[0] + (b[0] - a[0]) * part, lon: a[1] + (b[1] - a[1]) * part };
      }
      if (!Number.isFinite(place.lat) || !Number.isFinite(place.lon)) return [];
      const route = data.routesById.get(String(trip.route_id));
      return [{
        id: `plan-${day}-${trip.trip_id}`, zetId: null, garageNumber: null, registrationNumber: null, source: 'gtfs',
        type: TYPES[Number(route?.route_type)] ?? 'unknown', line: String(route?.route_short_name ?? ''), direction: trip.trip_headsign || route?.route_long_name || '',
        lat: Number(place.lat.toFixed(6)), lon: Number(place.lon.toFixed(6)), bearing, lastUpdate: now, delaySeconds: null,
        tripId: String(trip.trip_id), routeId: String(trip.route_id), shapeId: trip.shape_id ? String(trip.shape_id) : null,
        currentStopSequence: next.sequence, currentStatus: null
      }];
    });
  };
}
