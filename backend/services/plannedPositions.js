// Predviđeni položaji: gdje bi vozila sada trebala biti po voznom redu. Služe dok izvor ne šalje podatke uživo.
import { classOf, learnedRoad, ROAD_BIN } from './learnedRoads.js';
import { bucketOf, createTravelTimes } from './travelTimes.js';

const DAY = 86_400;
const SPAN = 45 * 60; // koliko sekundi prije i poslije uzimamo stanice; razmak dviju stanica je uvijek manji
const REUSE = 10 * 60;
const ON_ROUTE = 25; // GPS ZET-ovih vozila je unutar ~10 m od ceste; dalje od ovoga vozilo ne vozi tom trasom
const SURE = 60; // stanica dalje od ovoga od trase znak je da je traženje redom zalutalo
const ARRIVING = 45_000;
const AT_STOP = 15; // metara od stanice
const MAX_ADVANCE = 120; // starije GPS mjesto ne pomičemo dalje od dvije minute vožnje
const DWELL = { 0: 20, 3: 10, 11: 10 }; // koliko sekundi vozilo stoji na stanici, po vrsti (izmjereno: s ovim je položaj točniji nego bez stajanja)
const FIX_GAP = 90; // između dva GPS-a duži razmak ne kaže kad je vozilo krenulo sa stanice
// Vožnja od zadnjeg GPS-a, namješteno na 9300 GPS mjesta ZET-a od 28. 12. 2026. i provjereno na vozilima koja u tome nisu sudjelovala.
// dwell: stajanje na stanici (s), inside: koliko ga je u vremenu voznog reda, least: najmanje još stoji kad ga je GPS vidio na stanici,
// timetable: udio brzine iz voznog reda prema uobičajenoj (usual, m/s), momentum: udio zadnje izmjerene brzine na prvih 150 m
const DRIVE = {
  tram: { dwell: 20, inside: 20, least: 10, timetable: 0.55, usual: 9.5, top: 18, momentum: 0.15 },
  bus: { dwell: 12, inside: 8, least: 8, timetable: 0.45, usual: 10, top: 16, momentum: 0.4 }
};
const ROAD_PRIOR = 20; // izračunata brzina vrijedi kao 20 s vožnje drugih vozila tim dijelom ulice
const ROAD_MEMORY = 240; // nakon ovoliko sekundi starija vožnja vrijedi upola, da se vidi sadašnji promet
// shortcut: iznad ovoga se novi parovi stanica ne pamte (ZET ih ima oko 4000), povećati ako mreža naraste
const MAX_ROADS = 12_000;
const TYPES = { 0: 'tram', 3: 'bus', 11: 'trolleybus' };

/** Trasa u metrima oko svoje prve točke, s prijeđenim putem do svake točke */
export function measure(coordinates) {
  const [lat0, lon0] = coordinates[0], east = 111_320 * Math.cos(lat0 * Math.PI / 180), north = 110_540;
  const points = coordinates.map(([lat, lon]) => [(lon - lon0) * east, (lat - lat0) * north]);
  const arcs = [0];
  for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, arcs, plane: (lat, lon) => [(lon - lon0) * east, (lat - lat0) * north], geo: ([x, y]) => ({ lat: lat0 + y / north, lon: lon0 + x / east }) };
}

/** Najbliže mjesto na trasi između dva prijeđena puta */
export function nearest({ points, arcs }, [px, py], from, to) {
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

/** Prijeđeni put do svake stanice, redom; null ako trasa ne prolazi kraj neke od njih */
export function stopArcs(path, places, reach = 300) {
  const end = path.arcs.at(-1), arcs = [];
  let previous = null, sure = true;
  for (const place of places) {
    const start = arcs.at(-1) ?? 0;
    // Trasa ista mjesta zna proći dvaput (petlja, okretište), pa iduću stanicu tražimo samo malo ispred prethodne
    const near = previous ? nearest(path, place, start, start + 3 * Math.hypot(place[0] - previous[0], place[1] - previous[1]) + 500) : null;
    const found = near && near.off <= 150 ? near : nearest(path, place, start, end);
    if (!found || found.off > SURE) { sure = false; break; }
    arcs.push(found.arc);
    previous = place;
  }
  return sure ? arcs : fitStops(path, places, reach);
}

/** Kad traženje redom zaluta (kružna linija počinje i završava na istom mjestu): raspored svih stanica koji je ukupno najbliži trasi */
function fitStops({ points, arcs }, places, reach) {
  let layer = null;
  for (const [px, py] of places) {
    const spots = [];
    let last = null, falling = true;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], dx = points[i][0] - ax, dy = points[i][1] - ay, square = dx * dx + dy * dy;
      const part = square ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / square)) : 0;
      const spot = { arc: arcs[i - 1] + part * (arcs[i] - arcs[i - 1]), off: Math.hypot(px - ax - dx * part, py - ay - dy * part) };
      if (last && spot.off > last.off) { if (falling && last.off <= reach) spots.push(last); falling = false; } else if (last && spot.off < last.off) falling = true;
      last = spot;
    }
    if (falling && last.off <= reach) spots.push(last);
    // Metar dalje od stanice vrijedi koliko i 100 m duljeg puta
    const next = spots.flatMap(spot => {
      let best = layer ? null : { total: 0, chain: null };
      for (const state of layer ?? []) if (state.arc <= spot.arc) { const total = state.total + (spot.arc - state.arc) / 100; if (!best || total < best.total) best = { total, chain: state }; }
      return best ? [{ arc: spot.arc, total: best.total + spot.off, previous: best.chain }] : [];
    });
    if (!next.length) return null;
    layer = next;
  }
  const result = [];
  for (let state = layer.reduce((a, b) => b.total < a.total ? b : a); state; state = state.previous) result.unshift(state.arc);
  return result;
}

export function pointAt({ points, arcs }, arc) {
  let i = 1;
  while (i < arcs.length - 1 && arcs[i] < arc) i++;
  const length = arcs[i] - arcs[i - 1], part = length ? Math.max(0, Math.min(1, (arc - arcs[i - 1]) / length)) : 0;
  const [ax, ay] = points[i - 1], [bx, by] = points[i];
  return { point: [ax + (bx - ax) * part, ay + (by - ay) * part], bearing: (Math.atan2(bx - ax, by - ay) * 180 / Math.PI + 360) % 360 };
}

/** Vrijednost iz `ys` na mjestu `x` u rastućem nizu `xs` */
function between(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return xs[i] === xs[i - 1] ? ys[i] : ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys.at(-1);
}

/** `learned` vraća tablicu iz learnedRoads.js ili null */
export function createPlannedPositions(travel = createTravelTimes(), learned = () => null) {
  let kept = null;
  const seenVehicles = new Map();
  const roads = new Map(); // "od>do" -> [sekunde, metri] za svakih ROAD_BIN metara, iz vožnji svih vozila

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
    const path = kept.measured.get(id);
    const arcs = stopArcs(path, run.stops.map(({ stopIndex }) => path.plane(Number(data.stops[stopIndex].stop_lat), Number(data.stops[stopIndex].stop_lon))));
    if (!arcs) return null;
    run.path = path;
    // Vrijeme u voznom redu je polazak: vozilo na stanicu stigne ranije i ondje stoji
    const stay = DWELL[Number(data.routesById.get(String(run.trip.route_id))?.route_type)] ?? 0;
    run.times = [run.stops[0].time];
    run.arcs = [arcs[0]];
    // Ista vremena, ali s izmjerenim trajanjem vožnje između stanica
    run.pace = [run.stops[0].time];
    const stopId = index => String(data.stops[run.stops[index].stopIndex].stop_id);
    run.roads = arcs.map((_, i) => i ? `${stopId(i - 1)}>${stopId(i)}` : null);
    for (let i = 1; i < arcs.length; i++) {
      const { time } = run.stops[i], before = run.stops[i - 1].time;
      run.times.push(time - Math.min(stay, (time - before) / 2), time);
      run.arcs.push(arcs[i], arcs[i]);
      const left = run.pace.at(-1), length = travel.seconds(stopId(i - 1), stopId(i), kept.bucket, time - before);
      run.pace.push(left + length - Math.min(stay, length / 2), left + length);
    }
    return run.arcs;
  }

  function prepare(data, days, seconds, now) {
    if (kept?.trips !== data.trips || days.some((day, index) => day !== kept.days[index]) || seconds < kept.at || seconds > kept.at + REUSE) {
      kept = collect(data, days, seconds);
      kept.bucket = bucketOf(now);
      kept.kind = classOf(now);
    }
  }

  function runOf(tripId, seconds) {
    kept.byTrip ??= Map.groupBy(kept.runs, run => String(run.trip.trip_id));
    // Ista vožnja zna voziti danas i jučer (iza ponoći): vrijedi ona čije je vrijeme bliže
    const distance = ({ stops }) => Math.max(stops[0].time - seconds, seconds - stops.at(-1).time);
    return kept.byTrip.get(String(tripId ?? '').trim())?.reduce((a, b) => distance(b) < distance(a) ? b : a);
  }

  /** Mjesto zadnjeg GPS-a na trasi; null ako vozilo ne vozi tom trasom. `due` je vrijeme po voznom redu za to mjesto. */
  function locate(run, vehicle, due) {
    const point = run.path.plane(vehicle.lat, vehicle.lon);
    // Trasa istom ulicom zna ići tamo i natrag, pa vozilo prvo tražimo oko mjesta gdje je po voznom redu i kašnjenju
    const expected = between(run.times, run.arcs, due);
    let spot = nearest(run.path, point, expected - 1500, expected + 1500);
    if (!spot || spot.off > ON_ROUTE) spot = nearest(run.path, point, 0, run.path.arcs.at(-1));
    return spot && spot.off <= ON_ROUTE ? spot : null;
  }

  /** Gdje je vozilo bilo na trasi kad ga je GPS vidio (`from` u sekundama izmjerenog vremena vožnje) i koliko još čeka polazak */
  function progress(data, vehicle, seconds, age) {
    const run = runOf(vehicle.tripId, seconds), arcs = run && along(run, data);
    if (!arcs || arcs.length < 2) return null;
    const { times, pace } = run, seen = seconds - age, due = seen - (vehicle.delaySeconds ?? 0), spot = locate(run, vehicle, due);
    if (!spot) return null;
    // Na stanici GPS ne kaže je li vozilo tek stiglo ili već kreće: to govori vozni red s kašnjenjem
    const start = Math.max(between(arcs, times, spot.arc - AT_STOP), Math.min(between(arcs, times, spot.arc + AT_STOP), due));
    // Na početnoj stanici čeka svoj polazak
    const waiting = spot.arc < arcs[0] + 60;
    return { run, arc: spot.arc, from: between(times, pace, start), waiting, wait: waiting ? Math.max(0, times[0] - seen) : 0 };
  }

  /** Upiše koliko je vozilo stvarno vozilo kojim dijelom ulice */
  function noteRoad(run, from, to, seconds) {
    const { arcs } = run, still = to - from < 8;
    if (seconds > 45 || from < arcs[0] + 60 || to > arcs.at(-1) - 60) return;
    const parts = still ? 1 : Math.ceil((to - from) / ROAD_BIN);
    for (let part = 0, i = 1; part < parts; part++) {
      const arc = from + (to - from) * (part + 0.5) / parts;
      while (arcs[i * 2] <= arc) i++;
      const start = arcs[i * 2 - 2], length = arcs[i * 2] - start, bin = Math.floor((arc - start) / ROAD_BIN) * 2;
      let road = roads.get(run.roads[i]);
      if (!road) {
        if (roads.size >= MAX_ROADS) return;
        roads.set(run.roads[i], road = new Float32Array(2 * (Math.ceil(length / ROAD_BIN) + 2)));
      }
      if (bin + 1 >= road.length) continue; // druga linija istim parom stanica ide duljom trasom
      road[bin] += seconds / parts;
      if (!still) road[bin + 1] += (to - from) / parts;
      if (road[bin] > ROAD_MEMORY) { road[bin] /= 2; road[bin + 1] /= 2; }
    }
  }

  /** Dokle vozilo stigne za `time` sekundi od mjesta `arc`: između stanica vozi, na stanicama stoji */
  function drive(run, arc, time, last, waiting, type) {
    const { arcs, pace } = run, rules = DRIVE[type] ?? DRIVE.bus, speed = last?.speed ?? null;
    let i = 1, at = arc;
    while (i < run.stops.length - 1 && arcs[i * 2] <= arc + AT_STOP) i++;
    const table = learned(), known = index => learnedRoad(table, run.roads[index], kept.kind);
    const dwell = road => road?.dwell ? rules.dwell + (road.dwell - rules.dwell) * road.trust : rules.dwell;
    const atStop = [i - 1, i].find(index => Math.abs(arcs[index * 2] - arc) < AT_STOP);
    if (atStop !== undefined && !waiting) {
      const stay = dwell(known(atStop));
      time -= Math.max(Math.min(rules.least, stay), stay - (last?.still ?? 0));
    }
    for (; time > 0 && i < run.stops.length; i++) {
      const start = arcs[i * 2 - 2], end = arcs[i * 2], road = roads.get(run.roads[i]), usually = known(i);
      const planned = (end - start) / Math.max(8, pace[i * 2] - pace[i * 2 - 2] - rules.inside);
      const usual = Math.max(2, Math.min(rules.top, rules.timetable * planned + (1 - rules.timetable) * rules.usual));
      while (time > 0 && at < end - 1) {
        const bin = Math.max(0, Math.floor((at - start) / ROAD_BIN)), step = Math.min(end, start + (bin + 1) * ROAD_BIN) - at;
        const taught = usually?.pass(bin), expected = taught ? usual + (taught - usual) * usually.trust : usual;
        let pass = road?.[bin * 2] ? (ROAD_PRIOR * expected + road[bin * 2 + 1]) / (ROAD_PRIOR + road[bin * 2]) : expected;
        if (speed > 2 && at - arc < 150) pass += (speed - pass) * rules.momentum;
        pass = Math.max(1, pass);
        at += Math.min(step, pass * time) || 1;
        time -= step / pass;
      }
      time -= dwell(usually);
    }
    return Math.max(arc, Math.min(at, arcs.at(-1)));
  }

  /**
   * @param {object} data vozni red mreže
   * @param {Set<string>[]} days usluge koje voze danas i jučer (vožnje iza ponoći pripadaju jučerašnjem danu)
   * @param {number} seconds sekunde od ponoći
   * @param live kašnjenja vožnji uživo { delayByTrip, cancelledTrips, at }: takvo je vozilo ondje gdje je po voznom redu bilo prije toliko sekundi
   */
  function positions(data, days, clock, now = Date.now(), live = null) {
    prepare(data, days, clock, now);
    return kept.runs.flatMap(run => {
      const { trip, stops, day } = run, tripId = String(trip.trip_id).trim();
      // Oznaka vožnje ista je svaki dan: podatak uživo vrijedi za onu koja je sada bliže
      const own = live && runOf(tripId, clock) === run, delay = own ? live.delayByTrip.get(tripId) ?? null : null, seconds = clock - (delay ?? 0);
      if (own && live.cancelledTrips.has(tripId)) return [];
      if (seconds < stops[0].time || seconds >= stops.at(-1).time) return [];
      let index = 0;
      while (stops[index + 1].time <= seconds) index++;
      const here = stops[index], next = stops[index + 1], part = (seconds - here.time) / (next.time - here.time);
      const arcs = along(run, data);
      let place, bearing = null;
      if (arcs) {
        const spot = pointAt(run.path, between(run.times, arcs, seconds));
        place = run.path.geo(spot.point);
        bearing = Math.round(spot.bearing);
      } else {
        const [a, b] = [here, next].map(({ stopIndex }) => [Number(data.stops[stopIndex].stop_lat), Number(data.stops[stopIndex].stop_lon)]);
        place = { lat: a[0] + (b[0] - a[0]) * part, lon: a[1] + (b[1] - a[1]) * part };
      }
      if (!Number.isFinite(place.lat) || !Number.isFinite(place.lon)) return [];
      const route = data.routesById.get(String(trip.route_id));
      return [{
        id: `plan-${day}-${trip.trip_id}`, zetId: null, garageNumber: null, registrationNumber: null, source: delay === null ? 'gtfs' : 'realtime', ...(delay !== null && { estimated: true }),
        type: TYPES[Number(route?.route_type)] ?? 'unknown', line: String(route?.route_short_name ?? ''), direction: trip.trip_headsign || route?.route_long_name || '',
        lat: Number(place.lat.toFixed(6)), lon: Number(place.lon.toFixed(6)), bearing, lastUpdate: delay === null ? now : live.at, delaySeconds: delay,
        tripId: String(trip.trip_id), routeId: String(trip.route_id), shapeId: trip.shape_id ? String(trip.shape_id) : null,
        currentStopSequence: next.sequence, currentStatus: null
      }];
    });
  }

  /**
   * GPS do karte stigne star oko 50 s. Vozilo od zadnjeg GPS-a vozimo po trasi: brzinom kojom tuda upravo voze
   * druga vozila, a gdje njih nema prema voznom redu, uz stajanje na stanicama.
   * `ahead` su metri do idućeg osvježavanja (`lead` sekundi). Vozilo izvan trase ostaje točno gdje ga je GPS vidio.
   */
  positions.advance = function advance(data, days, seconds, vehicles, now, lead) {
    prepare(data, days, seconds, now);
    return vehicles.map(vehicle => {
      const age = Math.max(0, (now - vehicle.lastUpdate) / 1000), spot = progress(data, vehicle, seconds, age);
      if (!spot) return vehicle;
      const { run, run: { path }, waiting, wait } = spot, seen = seenVehicles.get(vehicle.id);
      const last = seen?.tripId === vehicle.tripId && Math.abs(seen.at - vehicle.lastUpdate) < 30_000 ? seen : null;
      const arcAfter = time => drive(run, spot.arc, Math.min(MAX_ADVANCE, Math.max(0, time - wait)), last, waiting, vehicle.type);
      const arc = arcAfter(age), { lat, lon } = path.geo(pointAt(path, arc).point);
      return { ...vehicle, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), estimated: true, ahead: Math.round(arcAfter(age + lead) - arc) };
    });
  };

  /**
   * Dolasci na sljedeće stanice (oznaka stanice -> epoch ms) od zadnjeg GPS-a, tempom izmjerenim između stanica. Prazno dok
   * vozilo čeka na početnoj stanici ili ga na trasi nema. Izmjereno 28. 12. 2026. navečer: ZET-ova procjena medijan kasni 38 s.
   */
  positions.arrivals = function arrivals(data, days, seconds, vehicle, now) {
    const result = new Map(), age = (now - vehicle.lastUpdate) / 1000;
    if (!(age >= 0 && age <= MAX_ADVANCE)) return result;
    prepare(data, days, seconds, now);
    const spot = progress(data, vehicle, seconds, age);
    if (!spot || spot.waiting) return result;
    const { run: { stops, arcs, pace }, arc, from } = spot;
    for (let i = 1; i < stops.length; i++) {
      const id = String(data.stops[stops[i].stopIndex].stop_id);
      if (arcs[i * 2] + AT_STOP >= arc && !result.has(id)) {
        const at = vehicle.lastUpdate + Math.max(0, pace[i * 2 - 1] - from) * 1000;
        // Vozilo koje upravo stiže ne smije nestati s popisa polazaka prije nego što ga GPS vidi iza stanice
        result.set(id, at > now - ARRIVING ? Math.max(at, now + 30_000) : at);
      }
    }
    return result;
  };

  /** Kašnjenje u sekundama prema mjestu vozila na trasi, za izvore koji ga ne šalju; null dok čeka polazak ili ga na trasi nema */
  positions.delay = function delay(data, days, seconds, vehicle, now) {
    prepare(data, days, seconds, now);
    const age = Math.max(0, (now - vehicle.lastUpdate) / 1000), spot = progress(data, vehicle, seconds, age);
    if (!spot || spot.waiting) return null;
    // Dok stoji na stanici vrijeme po voznom redu teče od dolaska do polaska: unutar toga vozilo ne kasni
    const { times } = spot.run, arcs = spot.run.arcs, due = seconds - age;
    const from = between(arcs, times, spot.arc - AT_STOP), to = between(arcs, times, spot.arc + AT_STOP);
    return Math.round(due - Math.max(from, Math.min(to, due)));
  };

  /** Iz novih GPS mjesta izmjeri koliko je vozilo vozilo od stanice do stanice (od polaska do polaska); `trace` dobiva svako mjesto na trasi */
  positions.learn = function learn(data, days, seconds, vehicles, now, trace) {
    prepare(data, days, seconds, now);
    for (const [id, { at }] of seenVehicles) if (now - at > 10 * 60_000) seenVehicles.delete(id);
    for (const { id, tripId, lat, lon, lastUpdate, delaySeconds } of vehicles) {
      const last = seenVehicles.get(id);
      if (last?.at >= lastUpdate) continue;
      const seen = seconds - (now - lastUpdate) / 1000;
      const run = runOf(tripId, seconds), arcs = run && along(run, data);
      const spot = arcs?.length > 1 && locate(run, { lat, lon }, seen - (delaySeconds ?? 0));
      if (!spot) { seenVehicles.delete(id); continue; }
      trace?.(id, run, spot.arc, lastUpdate);
      const state = { tripId, arc: spot.arc, at: lastUpdate, left: null, speed: null, still: 0 };
      const gap = (lastUpdate - last?.at) / 1000;
      if (last?.tripId === tripId && gap <= FIX_GAP && spot.arc >= last.arc) {
        state.left = last.left;
        state.speed = (spot.arc - last.arc) / gap;
        noteRoad(run, last.arc, spot.arc, gap);
        // Od druge stanice: s početne polazi po voznom redu, a čekanje na okretištu nije vožnja
        for (let i = 1; i < run.stops.length - 1; i++) {
          const edge = arcs[i * 2] + AT_STOP;
          if (edge <= last.arc || edge > spot.arc) continue;
          const time = last.at + (edge - last.arc) / (spot.arc - last.arc) * gap * 1000, { sequence, stopIndex } = run.stops[i], before = run.stops[i - 1];
          if (state.left?.sequence === before.sequence) {
            travel.observe(String(data.stops[before.stopIndex].stop_id), String(data.stops[stopIndex].stop_id), time, (time - state.left.time) / 1000, run.stops[i].time - before.time);
          }
          state.left = { sequence, time };
        }
      } else if (last?.tripId === tripId && gap <= FIX_GAP && last.arc - spot.arc < 30) {
        // GPS stojećeg vozila malo skače unatrag
        Object.assign(state, { arc: last.arc, left: last.left, speed: 0 });
        noteRoad(run, last.arc, last.arc, gap);
      }
      if (state.speed !== null && state.speed * gap < 8) state.still = last.still + gap;
      seenVehicles.set(id, state);
    }
  };
  return positions;
}
