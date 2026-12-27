import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compactTrains, createTrainFeed, createTrainPaths } from './trains.js';

const run = {
  id: 'run_1', trainNumber: '520', category: 'IC', isRouteBus: false, origin: { name: 'Split' }, destination: { name: 'Zagreb Glavni Kolodvor' },
  position: { state: 'moving', latitude: 45.1, longitude: 15.2, bearing: 90, speedKmh: 72, legLengthMeters: 5000, legDistanceMeters: 1000, pathId: 'path_0123456789abc', fromEntity: '1', toEntity: '2', totalProgress: 0.234, scheduleSpeedConflict: false, calculatedAt: 950 },
  serviceDate: '2026-12-27', fullService: [{ stationName: 'Ljubljana', position: 'end' }], freshness: { compositionAt: 100 },
  works: [{ title: 'Radovi', date: { from: '2026-12-13', to: '2027-05-31' }, affectedStations: ['2', '9'], isBusReplacement: true, texts: ['Pruga je zatvorena.'] }],
  composition: { locomotives: [{ fullNumber: '92', name: '2044 001', startStation: '1', endStation: '2', series: '2044', type: 'dieselLocomotive', image: '/images/7336' }], wagons: [{ series: '2070', type: 'passengerVehicle', image: '/images/696' }] }, realtime: { available: true, delayMinutes: 12, departureConfirmedAt: false, delayObservedAt: 900, busSections: [{ stations: ['Split', 'Knin'], busNumbers: ['7'], descriptionHr: 'Knin\t11:49\n', descriptionEn: null }] },
  stops: [{ uicId: '1', name: 'Split', adjustedArrival: null, adjustedDeparture: 1000, passed: true }, { uicId: '2', name: 'Knin', scheduledArrival: 1500, scheduledDeparture: 1600, adjustedArrival: 2000, adjustedDeparture: 2100, passed: false }]
};

test('trains keep everything the source says about a run; route buses and trains without a position are left out', () => {
  const trains = compactTrains({ data: [run, { ...run, isRouteBus: true }, { ...run, position: null }, { ...run, realtime: { available: false, delayMinutes: 0 } }] });
  assert.equal(trains.length, 2);
  const { stops, vehicles, works, buses, ...first } = trains[0];
  assert.deepEqual(first, {
    id: 'run_1', number: '520', category: 'IC', from: 'Split', to: 'Zagreb Glavni Kolodvor', lat: 45.1, lon: 15.2, bearing: 90, moving: true, delay: 12,
    ahead: 600, path: 'path_0123456789abc', cars: ['2044/7336/l', '2070/696/w'],
    state: 'moving', speed: 72, leg: { from: 'Split', to: 'Knin', left: 4000 }, progress: 23, unsure: false, date: '2026-12-27', through: [{ name: 'Ljubljana', position: 'end' }],
    station: null, departed: false, finished: null, seen: { delay: 900, position: 950, vehicles: 100, missingSince: null }
  });
  assert.deepEqual(stops[1], { name: 'Knin', at: 2000, passed: false, bus: false, arrival: 2000, departure: 2100, plannedArrival: 1500, plannedDeparture: 1600 });
  assert.deepEqual(vehicles[0], { number: '92', name: '2044 001', series: '2044', type: 'dieselLocomotive', look: '7336', others: [], from: 'Split', to: 'Knin' });
  assert.deepEqual(works, [{ title: 'Radovi', from: '2026-12-13', to: '2027-05-31', bus: true, stations: ['Knin'], texts: ['Pruga je zatvorena.'] }]);
  assert.deepEqual(buses, [{ stations: ['Split', 'Knin'], numbers: ['7'], hr: 'Knin\t11:49\n', en: '' }]);
  const [bus] = compactTrains({ data: [{ ...run, composition: null, works: null, realtime: null, position: { ...run.position, state: 'replacement_bus', speedKmh: null } }] });
  assert.deepEqual([bus.state, bus.cars, bus.vehicles, bus.works, bus.speed, bus.departed], ['replacement_bus', ['//b'], [], [], null, null]);
  assert.equal(trains[1].delay, null, 'an unknown delay must not read as on time');
  assert.throws(() => compactTrains({ error: 'x' }));
  const position = { ...run.position, legDistanceMeters: 4900, pathId: '../../etc/passwd' };
  const [near] = compactTrains({ data: [{ ...run, position }] });
  assert.equal(near.ahead, 100, 'never drawn past the next stop');
  assert.equal(near.path, null, 'only a real path id may become a file name');
});

test('all viewers share one request, failures back off and old positions expire', async () => {
  let calls = 0, broken = false;
  const feed = createTrainFeed(async () => { calls++; if (broken) throw new Error('test'); return { data: [run] }; });
  await Promise.all([feed(0), feed(0), feed(5_000)]);
  assert.equal(calls, 1);
  await feed(30_000);
  assert.equal(calls, 2);
  broken = true;
  assert.equal((await feed(60_000)).updatedAt, 30_000);
  await feed(90_000);
  assert.equal(calls, 3, 'no retry within a minute of a failure');
  assert.equal(await feed(30_000 + 180_000), null);
});

test('each path along the rails is asked for once, one at a time, and kept on disk', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'train-paths-')), asked = [];
  let active = 0;
  const readPath = async runId => {
    assert.equal(++active, 1, 'one request at a time');
    asked.push(runId);
    await new Promise(resolve => { setTimeout(resolve, 5); });
    active--;
    return { features: [{ geometry: { type: 'LineString', coordinates: [[15, 45], [15.01, 45]] } }, { geometry: { type: 'LineString', coordinates: [[15.01, 45], [15.01, 45.01]] } }] };
  };
  const trains = [{ id: 'a', path: 'path_aaaaaaaaaa' }, { id: 'b', path: 'path_bbbbbbbbbb' }, { id: 'c', path: 'path_aaaaaaaaaa' }, { id: 'd', path: null }];
  try {
    const paths = createTrainPaths(directory, { readPath, gap: 1 });
    await Promise.all([paths.want(trains), paths.want(trains)]);
    assert.deepEqual(asked, ['a', 'b']);
    assert.ok(paths.has('path_aaaaaaaaaa') && !paths.has('path_cccccccccc'));
    assert.deepEqual(JSON.parse(await readFile(paths.file('path_aaaaaaaaaa'), 'utf8')), [[45, 15], [45, 15.01], [45.01, 15.01]]);
    await createTrainPaths(directory, { readPath, gap: 1 }).want(trains);
    assert.equal(asked.length, 2, 'a restart reads the saved paths');
  } finally { await rm(directory, { recursive: true }); }
});
