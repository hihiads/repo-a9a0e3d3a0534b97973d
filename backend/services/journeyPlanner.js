// Planer puta: od točke do točke javnim prijevozom, s kašnjenjima uživo.
// Vozni red se ne kopira: iz stopTimesByStop se za traženi vremenski prozor složi mali popis vožnji (prozor),
// a pretraga je Connection Scan (sve vožnje između dviju stanica redom po polasku) s najviše MAX_RIDES vozila.
// Vremena su sekunde od ponoći odabranog dana (jučerašnje vožnje iza ponoći i sutrašnje pomaknute su za 86 400).

const DAY = 86_400;
const INF = 0x7fffffff;
const MAX_RIDES = 4;
/** Hod: 1,3 m/s, a put pješice je u prosjeku 1,3 puta dulji od zračne linije. */
const WALK_SECONDS_PER_METER = 1;
const PATH_FACTOR = 1.3;
export const MAX_ACCESS_METERS = 1100;
const MAX_TRANSFER_METERS = 330;
const SAME_STOP_CHANGE = 45;
const WALK_CHANGE = 60;
/** Presjedanje se bira tek ako štedi barem ovoliko vremena. */
const TRANSFER_PENALTY = 240;
const METERS_PER_DEGREE = 111_320;
const EVENTS = 1_048_576;
/** Prije ulaska: minuta pričuve na stanici. Hod se pri izboru stanice računa teže nego što traje. */
const BOARD_MARGIN = 60;
const WALK_WEIGHT = 0.7;

const typeOf = route => ({ 0: 'tram', 2: 'train', 3: 'bus', 11: 'trolleybus' })[Number(route?.route_type)] ?? 'bus';

export function meters(lat1, lon1, lat2, lon2) {
  const k = Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
  return Math.hypot(lat2 - lat1, (lon2 - lon1) * k) * METERS_PER_DEGREE;
}
export const walkSeconds = distance => Math.round(distance * WALK_SECONDS_PER_METER);
export const pathMeters = distance => Math.round(distance * PATH_FACTOR);

/**
 * Stajališta s voznim redom i pješačke veze među njima (jednom po učitanom voznom redu).
 * Mreža može spojiti više voznih redova (ZET i HŽPP): vožnje su označene jednim brojem, redom po voznim redovima.
 * @param {object[]} feeds
 * @param {(lat: number, lon: number) => boolean} within područje koje planer pokriva
 */
export function buildNetwork(feeds, within = () => true) {
  const ids = [], feedOf = [], latitudes = [], longitudes = [], offsets = [];
  let trips = 0;
  feeds.forEach((data, feed) => {
    offsets.push(trips);
    trips += data.trips.length;
    for (const id of data.stopTimesByStop.keys()) {
      const stop = data.stopsById.get(id), stopLat = Number(stop?.stop_lat), stopLon = Number(stop?.stop_lon);
      if (!stop || !Number.isFinite(stopLat) || !Number.isFinite(stopLon) || !within(stopLat, stopLon)) continue;
      ids.push(id); feedOf.push(feed); latitudes.push(stopLat); longitudes.push(stopLon);
    }
  });
  const lat = Float64Array.from(latitudes), lon = Float64Array.from(longitudes);
  const cell = (a, b) => `${Math.floor(a * 250)}:${Math.floor(b * 170)}`;
  const grid = new Map();
  ids.forEach((_, index) => {
    const key = cell(lat[index], lon[index]);
    grid.has(key) ? grid.get(key).push(index) : grid.set(key, [index]);
  });
  const links = ids.map((_, index) => {
    const near = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const other of grid.get(cell(lat[index] + i / 250, lon[index] + j / 170)) ?? []) {
        if (other === index) continue;
        const distance = meters(lat[index], lon[index], lat[other], lon[other]);
        if (distance <= MAX_TRANSFER_METERS) near.push(other, walkSeconds(distance) + WALK_CHANGE);
      }
    }
    return Int32Array.from(near);
  });
  // Radna memorija pretrage; svaka pretraga koristi iste nizove (poslužitelj ima malo memorije)
  const scratch = Array.from({ length: (MAX_RIDES + 1) * 4 }, () => new Int32Array(ids.length));
  return { feeds, offsets, trips, ids, feedOf, lat, lon, links, scratch };
}

/** Vožnja, linija i vozni red za broj vožnje u mreži. */
export function tripAt(network, tripIndex) {
  let feed = network.offsets.length - 1;
  while (network.offsets[feed] > tripIndex) feed--;
  const trip = network.feeds[feed].trips[tripIndex - network.offsets[feed]];
  return { feed, trip, route: network.feeds[feed].routesById.get(String(trip.route_id)) };
}

/** Stajališta u pješačkoj udaljenosti od točke: [stajalište, sekunde hoda]. */
export function nearbyStops(network, point, margin = 0, limit = MAX_ACCESS_METERS) {
  const near = [];
  for (let index = 0; index < network.ids.length; index++) {
    const distance = meters(point.lat, point.lon, network.lat[index], network.lon[index]);
    if (distance <= limit) near.push([index, walkSeconds(distance) + margin]);
  }
  return near;
}

/**
 * Sve vožnje u prozoru [from, to], poredane po vožnji i rednom broju stanice.
 * @param {{ active: Set<string>[], shift: number }[]} days dani (usluge po voznom redu) i njihov pomak u sekundama
 */
export function buildWindow(network, days, from, to) {
  const mask = new Uint8Array(network.trips);
  network.feeds.forEach((data, feed) => data.trips.forEach((trip, index) => {
    const service = String(trip.service_id);
    days.forEach((day, bit) => { if (day.active[feed].has(service)) mask[network.offsets[feed] + index] |= 1 << bit; });
  }));
  const each = visit => network.ids.forEach((id, stop) => {
    const entries = network.feeds[network.feedOf[stop]].stopTimesByStop.get(id), offset = network.offsets[network.feedOf[stop]];
    for (let i = 0; i < entries.length; i += 3) {
      const active = mask[offset + entries[i]];
      if (!active) continue;
      for (let bit = 0; bit < days.length; bit++) {
        const time = entries[i + 1] + days[bit].shift;
        if (active & (1 << bit) && time >= from && time <= to) visit(stop, (offset + entries[i]) * 4 + bit, time, entries[i + 2]);
      }
    }
  });
  let total = 0;
  each(() => { total++; });
  // Vožnja, dan, redni broj stanice i položaj u jednom broju: sortira se kao brojevi, bez objekata
  const keys = new Float64Array(total), stops = new Uint16Array(total), times = new Int32Array(total);
  let index = 0;
  each((stop, run, time, sequence) => {
    keys[index] = (run * 256 + Math.min(sequence, 255)) * EVENTS + index;
    stops[index] = stop;
    times[index++] = time;
  });
  keys.sort();
  const run = new Uint32Array(total), stop = new Uint16Array(total), time = new Int32Array(total);
  for (let event = 0; event < total; event++) {
    const source = keys[event] % EVENTS;
    run[event] = Math.floor(keys[event] / EVENTS / 256);
    stop[event] = stops[source];
    time[event] = times[source];
  }
  return { from, to, run, stop, time };
}

/**
 * Veze između susjednih stanica iste vožnje, po polasku, s primijenjenim kašnjenjem.
 * @param {(tripIndex: number, dayIndex: number, firstTime: number, lastTime: number) => number | null} delayOf kašnjenje u sekundama; null = vožnja je otkazana
 */
export function buildConnections(window, delayOf = () => 0) {
  const { run, stop, time } = window;
  const total = run.length;
  const delay = new Int32Array(total);
  const slot = new Uint32Array(total);
  const picked = new Float64Array(total);
  let slots = 0, count = 0;
  for (let start = 0; start < total;) {
    let end = start;
    while (end + 1 < total && run[end + 1] === run[start]) end++;
    const late = delayOf(run[start] >> 2, run[start] & 3, time[start], time[end]);
    for (let event = start; event <= end; event++) {
      slot[event] = slots;
      delay[event] = late ?? 0;
      if (late !== null && event < end) picked[count++] = (time[event] + delay[event] + DAY) * EVENTS + event;
    }
    slots++;
    start = end + 1;
  }
  const sorted = picked.subarray(0, count).sort();
  const order = new Uint32Array(count);
  for (let index = 0; index < count; index++) order[index] = sorted[index] % EVENTS;
  return { ...window, slot, slots, delay, order, boarded: Array.from({ length: MAX_RIDES + 1 }, () => new Int32Array(slots)) };
}

const at = (net, event) => net.time[event] + net.delay[event];

function firstConnection(net, time) {
  let low = 0, high = net.order.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (at(net, net.order[middle]) < time) low = middle + 1; else high = middle;
  }
  return low;
}

/** Najraniji dolasci za svaki broj vozila (1 do MAX_RIDES); vraća sirove vožnje [{ board, alight }] po broju vozila. */
function scan(network, net, departAt, access, egress) {
  const [reach, rideTime, rideEvent, walkedFrom] = [INF, INF, -1, -1].map((empty, group) =>
    network.scratch.slice(group * (MAX_RIDES + 1), (group + 1) * (MAX_RIDES + 1)).map(row => row.fill(empty)));
  const boarded = net.boarded.map(row => row.fill(-1));
  for (const [stop, seconds] of access) reach[0][stop] = departAt + seconds;
  const best = new Array(MAX_RIDES + 1).fill(INF);
  const bestStop = new Array(MAX_RIDES + 1).fill(-1);
  let overall = INF;

  for (let position = firstConnection(net, departAt); position < net.order.length; position++) {
    const event = net.order[position];
    const departure = at(net, event);
    if (overall !== INF && departure > overall + TRANSFER_PENALTY * 2) break;
    const from = net.stop[event], to = net.stop[event + 1], slot = net.slot[event];
    const arrival = Math.max(departure, at(net, event + 1));
    for (let k = 1; k <= MAX_RIDES; k++) {
      // Isto stajalište: kratka pričuva za presjedanje (hod je već uračunat u reach)
      if (boarded[k][slot] < 0 && reach[k - 1][from] <= departure) boarded[k][slot] = event;
      if (boarded[k][slot] < 0 || arrival >= rideTime[k][to]) continue;
      rideTime[k][to] = arrival;
      rideEvent[k][to] = event + 1;
      const change = arrival + SAME_STOP_CHANGE;
      if (change < reach[k][to]) { reach[k][to] = change; walkedFrom[k][to] = to; }
      const links = network.links[to];
      for (let i = 0; i < links.length; i += 2) {
        if (arrival + links[i + 1] < reach[k][links[i]]) { reach[k][links[i]] = arrival + links[i + 1]; walkedFrom[k][links[i]] = to; }
      }
      const walk = egress.get(to);
      if (walk !== undefined && arrival + walk * (1 + WALK_WEIGHT) < best[k]) {
        best[k] = arrival + walk * (1 + WALK_WEIGHT);
        bestStop[k] = to;
        if (best[k] < overall) overall = best[k];
      }
    }
  }

  const found = [];
  for (let k = 1; k <= MAX_RIDES; k++) {
    if (bestStop[k] < 0) continue;
    const rides = [];
    let stop = bestStop[k];
    for (let level = k; level >= 1; level--) {
      const alight = rideEvent[level][stop];
      const board = boarded[level][net.slot[alight]];
      rides.unshift({ board, alight });
      stop = walkedFrom[level - 1][net.stop[board]];
    }
    found.push({ rides, cost: best[k] + TRANSFER_PENALTY * (k - 1) });
  }
  return found;
}

function transferSeconds(network, from, to) {
  if (from === to) return SAME_STOP_CHANGE;
  const links = network.links[from];
  for (let i = 0; i < links.length; i += 2) if (links[i] === to) return links[i + 1];
  return null;
}

/** Isti niz vozila, ali s manje hoda: bliža ulazna stanica i najkraće presjedanje. */
function tidy(network, net, rides, departAt, accessSeconds) {
  const first = rides[0];
  let leave = at(net, first.board) - accessSeconds.get(net.stop[first.board]);
  for (let event = first.board + 1; event < first.alight; event++) {
    const walk = accessSeconds.get(net.stop[event]);
    if (walk !== undefined && at(net, event) - walk >= Math.max(departAt, leave)) { first.board = event; leave = at(net, event) - walk; }
  }
  for (let index = 1; index < rides.length; index++) {
    const before = rides[index - 1], after = rides[index];
    let best = transferSeconds(network, net.stop[before.alight], net.stop[after.board]) ?? INF;
    let { alight } = before, { board } = after;
    const same = event => net.slot[event] === net.slot[before.board];
    for (let out = before.board + 1; out < net.run.length && same(out); out++) {
      if (at(net, out) > at(net, after.alight)) break;
      for (let into = after.board; into < after.alight; into++) {
        const seconds = transferSeconds(network, net.stop[out], net.stop[into]);
        if (seconds !== null && seconds < best && at(net, out) + seconds <= at(net, into)) { best = seconds; alight = out; board = into; }
      }
    }
    before.alight = alight;
    after.board = board;
  }
  return { rides, leave };
}

/** Putovanja od polaska departAt: najbrže, i ono s manje presjedanja ako kasni manje od 15 min. */
function journeysAt(network, net, departAt, access, accessSeconds, egress) {
  const found = scan(network, net, departAt, access, egress);
  if (!found.length) return [];
  const best = found.reduce((a, b) => b.cost < a.cost ? b : a);
  const simpler = found.find(item => item.rides.length < best.rides.length && item.cost - best.cost <= 600);
  return [best, simpler].filter(Boolean).map(item => {
    const { rides, leave } = tidy(network, net, item.rides, departAt, accessSeconds);
    const last = rides.at(-1).alight;
    return { rides, leave, arrive: at(net, last) + egress.get(net.stop[last]) };
  });
}

const signature = journey => journey.rides.map(ride => `${ride.board}-${ride.alight}`).join('|');

/** Bez dvojnika i bez putovanja koja kreću prije, a stižu kasnije od drugoga (uz jednak ili veći broj vozila). */
export function withoutDominated(journeys) {
  const unique = [...new Map(journeys.map(journey => [signature(journey), journey])).values()];
  return unique.filter(a => !unique.some(b => b !== a && b.leave >= a.leave && b.arrive <= a.arrive && b.rides.length <= a.rides.length &&
    (b.leave > a.leave || b.arrive < a.arrive || b.rides.length < a.rides.length)))
    .sort((a, b) => a.leave - b.leave || a.arrive - b.arrive);
}

/** Sljedeća putovanja od trenutka `time`. */
export function planDepartures(network, net, from, to, time, limit = 5) {
  const access = nearbyStops(network, from, BOARD_MARGIN), egress = new Map(nearbyStops(network, to));
  if (!access.length || !egress.size) return [];
  const accessSeconds = new Map(access);
  let found = [];
  let departAt = time;
  for (let round = 0; round < limit + 3 && departAt < time + 2 * 3600; round++) {
    const next = journeysAt(network, net, departAt, access, accessSeconds, egress);
    if (!next.length) break;
    found = withoutDominated([...found, ...next]);
    if (found.length >= limit) break;
    departAt = Math.min(...next.map(journey => journey.leave)) + 30;
  }
  // Putovanje koje traje puno dulje od najbržeg (npr. pola sata čekanja usred puta) nije koristan izbor
  const fastest = Math.min(...found.map(journey => journey.arrive - journey.leave));
  return found.filter(journey => journey.arrive - journey.leave <= fastest * 1.3 + 600).slice(0, limit);
}

/**
 * Putovanja koja stižu najkasnije do `time`, zadnje najkasniji polazak.
 * `lateness(journey)`: koliko sekundi se dolazak računa kasnije (uobičajeno kašnjenje linije).
 */
export function planArrivals(network, net, from, to, time, { earliest = -Infinity, limit = 3, lateness = () => 0 } = {}) {
  const access = nearbyStops(network, from, BOARD_MARGIN), egress = new Map(nearbyStops(network, to));
  if (!access.length || !egress.size) return [];
  const accessSeconds = new Map(access);
  const run = departAt => journeysAt(network, net, departAt, access, accessSeconds, egress);
  // Trajanje puta procijeni jednom pretragom, pa kreni od malo ranijeg polaska
  const sample = run(Math.max(earliest, time - 5400))[0];
  if (!sample) return [];
  const duration = sample.arrive - Math.max(earliest, time - 5400);
  let found = [];
  for (const margin of [1500, 3600, 7200]) {
    let departAt = Math.max(earliest, time - duration - margin);
    for (let round = 0; round < 14; round++) {
      const next = run(departAt);
      if (!next.length || next.every(journey => journey.arrive > time)) break;
      found = withoutDominated([...found, ...next.filter(journey => journey.arrive + lateness(journey) <= time)]);
      departAt = Math.min(...next.map(journey => journey.leave)) + 30;
    }
    if (found.length || time - duration - margin <= earliest) break;
  }
  return found.slice(-limit);
}

/** Podaci putovanja za prikaz; `clock` pretvara sekunde dana u epoch ms. */
export function describeJourney(network, net, journey, from, to, { clock, live = () => false, usual = () => null }) {
  const place = stop => {
    const row = network.feeds[network.feedOf[stop]].stopsById.get(network.ids[stop]);
    return { id: network.ids[stop], name: row.stop_name ?? '', lat: network.lat[stop], lon: network.lon[stop] };
  };
  const straight = (stop, point) => meters(network.lat[stop], network.lon[stop], point.lat, point.lon);
  const legs = [];
  const walk = (distance, seconds) => { if (distance >= 25) legs.push({ kind: 'walk', meters: pathMeters(distance), seconds }); };
  journey.rides.forEach((ride, index) => {
    const boardStop = net.stop[ride.board], alightStop = net.stop[ride.alight];
    if (index === 0) {
      const distance = straight(boardStop, from);
      walk(distance, walkSeconds(distance));
    } else {
      const previous = net.stop[journey.rides[index - 1].alight];
      if (previous !== boardStop) {
        const distance = meters(network.lat[previous], network.lon[previous], network.lat[boardStop], network.lon[boardStop]);
        walk(distance, walkSeconds(distance));
      }
    }
    const tripIndex = net.run[ride.board] >> 2;
    const { feed, trip, route } = tripAt(network, tripIndex);
    const type = typeOf(route);
    const line = type === 'train' ? trip.trip_short_name || '' : route?.route_short_name || String(trip.route_id);
    const isLive = live(tripIndex, net.run[ride.board] & 3);
    const usualDelay = isLive ? null : usual(line, net.time[ride.board]);
    const before = index ? journey.rides[index - 1] : null;
    const slack = before ? at(net, ride.board) - at(net, before.alight) -
      (transferSeconds(network, net.stop[before.alight], boardStop) ?? 0) : null;
    const riskFrom = before ? legs.filter(leg => leg.kind === 'ride').at(-1)?.usualDelaySeconds ?? 0 : 0;
    legs.push({
      kind: 'ride', line, type, feed, headsign: trip.trip_headsign || (type === 'train' ? route?.route_long_name?.split(' - ').at(-1) : '') || '', tripId: String(trip.trip_id),
      from: place(boardStop), to: place(alightStop),
      departAt: clock(at(net, ride.board)), arriveAt: clock(at(net, ride.alight)),
      scheduledDepartAt: clock(net.time[ride.board]),
      delaySeconds: isLive ? net.delay[ride.board] : null, usualDelaySeconds: usualDelay !== null && usualDelay >= 90 ? usualDelay : null,
      stops: Array.from({ length: ride.alight - ride.board }, (_, i) => place(net.stop[ride.board + 1 + i]).name),
      // Pričuva za presjedanje (nakon hoda); `next` je sljedeće vozilo iste linije ako presjedanje propadne
      transferSlackSeconds: slack, tightTransfer: slack !== null && slack - Math.max(0, riskFrom) < 90,
      next: nextOfLine(network, net, ride, route).map(time => clock(time))
    });
  });
  const last = net.stop[journey.rides.at(-1).alight];
  const distance = straight(last, to);
  walk(distance, walkSeconds(distance));
  return {
    leaveAt: clock(journey.leave), arriveAt: clock(journey.arrive), transfers: journey.rides.length - 1,
    walkMeters: legs.reduce((sum, leg) => sum + (leg.meters ?? 0), 0), legs
  };
}

/** Sljedeća dva polaska iste linije s iste stanice koja idu i do izlazne stanice. */
function nextOfLine(network, net, ride, route) {
  const board = net.stop[ride.board], alight = net.stop[ride.alight], times = [];
  for (let position = firstConnection(net, at(net, ride.board) + 1); position < net.order.length && times.length < 2; position++) {
    const event = net.order[position];
    if (net.stop[event] !== board || tripAt(network, net.run[event] >> 2).route !== route) continue;
    for (let later = event + 1; later < net.run.length && net.slot[later] === net.slot[event]; later++) {
      if (net.stop[later] === alight) { times.push(at(net, event)); break; }
    }
  }
  return times;
}
