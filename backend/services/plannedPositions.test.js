import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlannedPositions } from './plannedPositions.js';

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

test('a live vehicle is moved from its last GPS fix along the shape at the pace of the timetable', () => {
  const data = network([[45.8, 15.9], [45.8, 15.92], [45.82, 15.92]]), positions = createPlannedPositions(), now = 1e12;
  const at = (lat, lon, age, more) => ({ id: 'v', tripId: 'a', lat, lon, delaySeconds: 100, lastUpdate: now - age * 1000, ...more });
  const move = (vehicle, seconds) => positions.advance(data, weekday, seconds, [vehicle], now, 10)[0];
  // Na pola puta do druge stanice (80 s vožnje za 0.02°) prije 20 s: sada je na tri četvrtine, a za 10 s još 194 m dalje
  const moved = move(at(45.8, 15.91, 20), 36160);
  assert.ok(Math.abs(moved.lon - 15.915) < 1e-4 && moved.lat === 45.8 && moved.estimated);
  assert.ok(Math.abs(moved.ahead - 194) < 3);
  assert.ok(Math.abs(move(at(45.8, 15.91, 3), 36143).lon - 15.91075) < 1e-4, 'a fresh fix is barely moved');
  // Na stanicu stigne za 40 s i ondje stoji 20 s, pa krene dalje
  for (const age of [40, 48]) assert.ok(Math.abs(move(at(45.8, 15.91, age), 36140 + age).lon - 15.92) < 1e-4 && move(at(45.8, 15.91, age), 36140 + age).lat < 45.80001);
  assert.equal(move(at(45.8, 15.91, 45), 36185).ahead, 0);
  assert.ok(move(at(45.8, 15.91, 80), 36220).lat > 45.801);
  // Na početnoj stanici čeka polazak
  assert.deepEqual([move(at(45.8, 15.9, 40), 35990).lon, move(at(45.8, 15.9, 40), 35990).ahead], [15.9, 0]);
  // Izvan trase i na nepoznatoj vožnji ostaje gdje ga je GPS vidio
  for (const vehicle of [at(45.81, 15.9, 40), at(45.8, 15.91, 40, { tripId: 'x' }), at(45.8, 15.91, 40, { tripId: null })]) assert.equal(move(vehicle, 36190), vehicle);
  // Nikad dalje od dvije minute vožnje ni preko zadnje stanice
  assert.ok(move(at(45.8, 15.9, 500), 36500).lat < 45.8026);
  assert.ok(Math.abs(move(at(45.8199, 15.92, 60), 36360).lat - 45.82) < 1e-4);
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
