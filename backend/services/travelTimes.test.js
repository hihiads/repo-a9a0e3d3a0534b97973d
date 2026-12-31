import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlannedPositions } from './plannedPositions.js';
import { bucketOf, createTravelTimes } from './travelTimes.js';

const monday = Date.UTC(2026, 11, 28, 9, 30); // 10:30 u Zagrebu

test('hours are Zagreb hours, with the weekend kept apart', () => {
  assert.equal(bucketOf(monday), 10);
  assert.equal(bucketOf(Date.UTC(2026, 11, 27, 23, 5)), 0);
  assert.equal(bucketOf(Date.UTC(2026, 11, 27, 9)), 34);
});

test('measurements gradually replace the timetable, only for their own hour, and nonsense is ignored', () => {
  const travel = createTravelTimes();
  assert.equal(travel.seconds('a', 'b', 10, 100), 100);
  for (const wrong of [2, 20, 500, NaN]) travel.observe('a', 'b', monday, wrong, 100);
  assert.equal(travel.size, 0);
  travel.observe('a', 'b', monday, 60, 100);
  assert.equal(travel.seconds('a', 'b', 10, 100), 80);
  assert.equal(travel.seconds('a', 'b', 11, 100), 100);
  for (let i = 0; i < 200; i++) travel.observe('a', 'b', monday, 60, 100);
  assert.ok(Math.abs(travel.seconds('a', 'b', 10, 100) - 60) < 2);
  // Promet se promijenio: nova mjerenja nadjačaju stara
  for (let i = 0; i < 200; i++) travel.observe('a', 'b', monday, 90, 100);
  assert.ok(travel.seconds('a', 'b', 10, 100) > 85);
});

function fakeCollection(stored = new Map(), failAfter = Infinity) {
  return { stored, find: () => (async function* () {
    let count = 0;
    for (const [_id, values] of stored) { if (count++ >= failAfter) throw new Error('prekid'); yield { _id, values }; }
  })(), replaceOne: async ({ _id }, document) => { stored.set(_id, document.values); } };
}

test('measurements survive a restart, and a failed load never overwrites them', async () => {
  const collection = fakeCollection(), first = createTravelTimes(async () => collection);
  first.observe('a', 'b', monday, 60, 100);
  first.observe('c', 'd', monday + 3_600_000, 50, 100);
  await first.sync();
  assert.deepEqual([...collection.stored.keys()], [10, 11]);

  const second = createTravelTimes(async () => broken);
  let broken = fakeCollection(collection.stored, 1);
  second.observe('a', 'b', monday, 60, 100);
  await assert.rejects(second.sync(), /prekid/);
  assert.equal(collection.stored.get(10)[1], 1, 'nothing is written before everything is read');
  broken = collection;
  await second.sync();
  assert.equal(collection.stored.get(10)[1], 2);
  assert.equal(second.seconds('c', 'd', 11, 100), 75);
});

test('GPS fixes of a vehicle teach the time between stops, and the estimate then uses it', () => {
  const stop = (id, lon) => ({ stop_id: id, stop_lat: '45.8', stop_lon: String(lon) });
  // Četiri stanice svakih 0.01° (oko 776 m) po 100 s; vozilo stvarno vozi dvostruko brže
  const data = {
    trips: [{ trip_id: 't', route_id: '6', service_id: 'x', shape_id: 's' }],
    routesById: new Map([['6', { route_type: '0', route_short_name: '6' }]]),
    stops: [stop('1', 15.90), stop('2', 15.91), stop('3', 15.92), stop('4', 15.93)],
    stopTimesByStop: new Map([1, 2, 3, 4].map(n => [String(n), [0, 37800 + (n - 1) * 100, n]])),
    shapeResponse: { shapes: [{ id: 's', coordinates: [[45.8, 15.90], [45.8, 15.93]] }] }
  };
  const days = [new Set(['x']), new Set()], travel = createTravelTimes(), positions = createPlannedPositions(travel);
  const vehicle = (seconds, lon) => ({ id: 'v', type: 'tram', tripId: 't', lat: 45.8, lon, delaySeconds: 0, lastUpdate: monday + seconds * 1000 });
  for (let second = 0; second <= 140; second += 10) {
    positions.learn(data, days, 37800 + second, [vehicle(second, 15.90 + second * 0.0002)], monday + second * 1000);
  }
  assert.equal(travel.size, 1, 'the first stop is where vehicles wait, so only 2>3 is measured');
  assert.ok(Math.abs(travel.seconds('2', '3', 10, 100) - 75) < 1, 'one 50 s run against a 100 s timetable');

  // Isti položaj na pola puta između 2. i 3. stanice, star 20 s: s mjerenjima vozilo odmakne dalje
  const fix = vehicle(150, 15.915), ahead = target => target.advance(data, days, 37800 + 170, [fix], monday + 170_000, 9)[0].lon;
  assert.ok(ahead(createPlannedPositions(travel)) > ahead(createPlannedPositions()) + 0.0005);
});
