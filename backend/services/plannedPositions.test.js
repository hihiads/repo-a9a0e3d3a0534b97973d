import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlannedPositions, measure, stopArcs } from './plannedPositions.js';

const stop = (id, lat, lon) => ({ stop_id: id, stop_lat: String(lat), stop_lon: String(lon) });
function network(shape) {
  const trips = [{ trip_id: 'a', route_id: '6', service_id: 'radni', trip_headsign: 'Sopot', shape_id: 's' }, { trip_id: 'b', route_id: '6', service_id: 'nedjelja', shape_id: 's' }];
  return {
    trips, routesById: new Map([['6', { route_type: '0', route_short_name: '6' }]]),
    stops: [stop('1', 45.8, 15.9), stop('2', 45.8, 15.92), stop('3', 45.82, 15.92)],
    stopTimesByStop: new Map([['1', [0, 36000, 1, 1, 36000, 1]], ['2', [0, 36100, 2, 1, 36100, 2]], ['3', [0, 36300, 3, 1, 36300, 3]]]),
    shapeResponse: { shapes: shape ? [{ id: 's', coordinates: shape }] : [] }
  };
}
const weekday = [new Set(['radni']), new Set()];

test('a vehicle moves along its shape between the stops where the timetable puts it', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions();
  const [vehicle, ...others] = positions(data, weekday, 36040);
  assert.equal(others.length, 0, 'only services running today');
  assert.deepEqual([vehicle.line, vehicle.type, vehicle.source, vehicle.currentStopSequence, vehicle.bearing], ['6', 'tram', 'gtfs', 2, 90]);
  assert.ok(Math.abs(vehicle.lat - 45.8) < 1e-4 && Math.abs(vehicle.lon - 15.91) < 1e-4);
  const [later] = positions(data, weekday, 36190);
  assert.ok(Math.abs(later.lat - 45.81) < 1e-4 && Math.abs(later.lon - 15.92) < 1e-4);
  assert.equal(later.id, vehicle.id);
});

test('nothing is shown before the first stop or after the last one', () => {
  const data = network(null), positions = createPlannedPositions();
  assert.equal(positions(data, weekday, 35999).length, 0);
  assert.equal(positions(data, weekday, 36300).length, 0);
});

test('yesterday’s trip after midnight, a route without a shape, and a loop that passes a stop twice', () => {
  const data = network(null);
  data.stopTimesByStop = new Map([['1', [0, 86400 + 100, 1]], ['2', [0, 86400 + 200, 2]]]);
  const [night] = createPlannedPositions()(data, [new Set(), new Set(['radni'])], 150);
  assert.ok(Math.abs(night.lon - 15.91) < 1e-6);
  // Trasa na kraju opet prolazi kraj druge stanice; vozilo ne smije preskočiti na taj drugi prolaz
  const loop = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92], [45.82, 15.95], [45.8, 15.95], [45.8, 15.92]]);
  const [vehicle] = createPlannedPositions()(loop, weekday, 36099);
  assert.ok(vehicle.lon < 15.9201 && Math.abs(vehicle.lat - 45.8) < 1e-4);
});

test('a live vehicle is moved from its last GPS fix along the shape at a pace between the timetable and the usual one', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions(), now = 1e12;
  const at = (lat, lon, age, more) => ({ id: 'v', type: 'tram', tripId: 'a', lat, lon, delaySeconds: 100, lastUpdate: now - age * 1000, ...more });
  const move = (vehicle, seconds) => positions.advance(data, weekday, seconds, [vehicle], now, 10)[0];
  // Vozni red traži 19 m/s, uobičajeno je 9,5, pa vozi 14,9 m/s: za 20 s prijeđe 299 m, a za idućih 10 s još 149
  const moved = move(at(45.8, 15.91, 20), 36160);
  assert.ok(Math.abs(moved.lon - 15.91385) < 1e-4 && moved.lat === 45.8 && moved.estimated);
  assert.ok(Math.abs(moved.ahead - 149) < 3);
  assert.ok(Math.abs(move(at(45.8, 15.91, 3), 36143).lon - 15.91058) < 1e-4, 'a fresh fix is barely moved');
  // Na stanicu stigne za 52 s i ondje stoji 20 s, pa krene dalje
  for (const age of [54, 66]) assert.ok(Math.abs(move(at(45.8, 15.91, age), 36140 + age).lon - 15.92) < 1e-4 && move(at(45.8, 15.91, age), 36140 + age).lat < 45.80001);
  assert.equal(move(at(45.8, 15.91, 56), 36196).ahead, 0);
  assert.ok(move(at(45.8, 15.91, 90), 36230).lat > 45.801);
  // Na početnoj stanici čeka polazak
  assert.deepEqual([move(at(45.8, 15.9, 40), 35990).lon, move(at(45.8, 15.9, 40), 35990).ahead], [15.9, 0]);
  // Izvan trase i na nepoznatoj vožnji ostaje gdje ga je GPS vidio
  for (const vehicle of [at(45.81, 15.9, 40), at(45.8, 15.91, 40, { tripId: 'x' }), at(45.8, 15.91, 40, { tripId: null })]) assert.equal(move(vehicle, 36190), vehicle);
  // Nikad dalje od dvije minute vožnje ni preko zadnje stanice
  assert.ok(move(at(45.8, 15.9, 500), 36500).lat < 45.8026);
  assert.ok(Math.abs(move(at(45.8199, 15.92, 60), 36360).lat - 45.82) < 1e-4);
});

test('a slow stretch measured on other vehicles slows the estimate there, and a vehicle seen standing at a stop leaves sooner', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), now = 1e12;
  const at = (id, lon, second) => ({ id, type: 'tram', tripId: 'a', lat: 45.8, lon, delaySeconds: 100, lastUpdate: now + second * 1000 });
  const distance = positions => positions.advance(data, weekday, 36160, [at('v', 15.91, -20)], now, 9)[0].lon - 15.91;
  const positions = createPlannedPositions(), before = distance(positions);
  // Kolona: drugi tramvaj istim putem ide 2 m/s
  for (let second = -600; second <= -30; second += 10) positions.learn(data, weekday, 36140 + second, [at('w', 15.905 + (second + 600) * 2 / 77_600, second)], now + second * 1000);
  assert.ok(distance(positions) < before * 0.7, 'one slow vehicle already counts about as much as the calculated speed');

  const standing = seconds => {
    const other = createPlannedPositions();
    for (let second = -seconds; second <= 0; second += 10) other.learn(data, weekday, 36200 + second, [at('v', 15.92, second)], now + second * 1000);
    return other.advance(data, weekday, 36215, [at('v', 15.92, 0)], now + 15_000, 9)[0].lat;
  };
  assert.ok(standing(0) < 45.80001 && standing(20) > 45.8001);
});

test('arrivals follow from the last GPS fix, skip passed stops, and are empty when the vehicle waits or the fix is old', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions(), now = 1e12;
  const arrive = (lat, lon, age, seconds) => [...positions.arrivals(data, weekday, seconds, { id: 'v', tripId: 'a', lat, lon, delaySeconds: 100, lastUpdate: now - age * 1000 }, now)].map(([id, at]) => [id, Math.round((at - now) / 1000)]);
  // Prije 20 s na pola puta: na drugu stanicu stiže za 20 s (najmanje 30 da ne nestane s popisa), na treću za 220 s
  assert.deepEqual(arrive(45.8, 15.91, 20, 36160), [['2', 30], ['3', 220]]);
  assert.deepEqual(arrive(45.81, 15.92, 10, 36320).map(([id]) => id), ['3']);
  assert.deepEqual(arrive(45.8, 15.9, 10, 35990), []);
  assert.deepEqual(arrive(45.8, 15.91, 200, 36340), []);
});

test('the delay follows from the place on the shape, and is unknown while the vehicle waits or is off the shape', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions(), now = 1e12;
  const delay = (lat, lon, seconds, tripId = 'a') => positions.delay(data, weekday, seconds, { id: 'v', tripId, lat, lon, delaySeconds: null, lastUpdate: now }, now);
  // Na pola puta do druge stanice po voznom redu je 40 s nakon polaska
  assert.ok(Math.abs(delay(45.8, 15.91, 36340) - 300) <= 5);
  assert.ok(Math.abs(delay(45.8, 15.91, 36010) + 30) <= 5, 'early');
  assert.equal(delay(45.8, 15.92, 36090), 0, 'standing at a stop on time');
  assert.equal(delay(45.8, 15.9, 36100), null);
  assert.equal(delay(45.9, 15.91, 36040), null);
  assert.equal(delay(45.8, 15.91, 36040, 'x'), null);
});

test('a circular route keeps its stops in order although it starts and ends at the same place', () => {
  const at = (x, y) => [45 + y / 110_540, 16 + x / (111_320 * Math.cos(45 * Math.PI / 180))];
  // Kružna trasa 1 km x 1 km; polazna stanica je metar bliže kraju trase nego početku
  const path = measure([at(0, 0), at(1000, 0), at(1000, 1000), at(0, 1000), at(0, 2)]);
  const places = [[-3, 3], [500, 5], [1005, 500], [500, 1005], [-5, 500], [-3, 3]].map(([x, y]) => path.plane(...at(x, y)));
  const arcs = stopArcs(path, places);
  assert.ok(arcs[0] < 10 && Math.abs(arcs[1] - 500) < 2 && Math.abs(arcs[3] - 2500) < 2 && arcs[5] > 3990, String(arcs));
  assert.equal(stopArcs(path, [[500, 0], [5000, 5000]]), null, 'a stop far from the route');
});

test('a live delay moves the vehicle back along its route, and a cancelled trip disappears', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions(), now = 1e12;
  const at = (seconds, delay, cancelled = []) => positions(data, weekday, seconds, now, { delayByTrip: new Map(delay === null ? [] : [['a', delay]]), cancelledTrips: new Set(cancelled), at: now - 20_000 })[0];
  const planned = positions(data, weekday, 36040, now)[0], late = at(36160, 120);
  assert.deepEqual([late.lat, late.lon, late.source, late.delaySeconds, late.lastUpdate, late.estimated], [planned.lat, planned.lon, 'realtime', 120, now - 20_000, true]);
  assert.equal(at(36160, null).source, 'gtfs', 'no live data for this trip');
  assert.equal(at(36040, 120), undefined, 'still waiting for its late departure');
  assert.equal(at(36040, 0, ['a']), undefined);
});
