import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactTrains, createTrainFeed } from './trains.js';

const run = {
  id: 'run_1', trainNumber: '520', category: 'IC', isRouteBus: false, origin: { name: 'Split' }, destination: { name: 'Zagreb Glavni Kolodvor' },
  position: { state: 'moving', latitude: 45.1, longitude: 15.2, bearing: 90 }, realtime: { available: true, delayMinutes: 12 },
  stops: [{ name: 'Split', adjustedArrival: null, adjustedDeparture: 1000, passed: true }, { name: 'Knin', adjustedArrival: 2000, adjustedDeparture: 2100, passed: false }]
};

test('trains keep only the fields the map shows; buses and trains without a position are left out', () => {
  const trains = compactTrains({ data: [run, { ...run, isRouteBus: true }, { ...run, position: null }, { ...run, realtime: { available: false, delayMinutes: 0 } }] });
  assert.equal(trains.length, 2);
  assert.deepEqual(trains[0], {
    id: 'run_1', number: '520', category: 'IC', from: 'Split', to: 'Zagreb Glavni Kolodvor', lat: 45.1, lon: 15.2, bearing: 90, moving: true, delay: 12,
    stops: [{ name: 'Split', at: 1000, passed: true, bus: false }, { name: 'Knin', at: 2000, passed: false, bus: false }]
  });
  assert.equal(trains[1].delay, null, 'an unknown delay must not read as on time');
  assert.throws(() => compactTrains({ error: 'x' }));
});

test('all viewers share one request, failures back off and old positions expire', async () => {
  let calls = 0, broken = false;
  const feed = createTrainFeed(async () => { calls++; if (broken) throw new Error('test'); return { data: [run] }; });
  await Promise.all([feed(0), feed(0), feed(5_000)]);
  assert.equal(calls, 1);
  await feed(15_000);
  assert.equal(calls, 2);
  broken = true;
  assert.equal((await feed(30_000)).updatedAt, 15_000);
  await feed(60_000);
  assert.equal(calls, 3, 'no retry within a minute of a failure');
  assert.equal(await feed(15_000 + 180_000), null);
});
