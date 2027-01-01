import assert from 'node:assert/strict';
import test from 'node:test';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { judge, learnDrives, pack, readDay, readFeed, replay } from '../../deploy/laptop-learn.mjs';
import { CLASSES, classOf, learnedRoad, readLearned } from './learnedRoads.js';

const report = { day: '2027-01-04', before: 80, after: 70, samples: 2000 };

test('days are split into working days, Saturdays, and Sundays with holidays', () => {
  const at = text => classOf(Date.parse(text));
  assert.deepEqual(['2027-01-04T08:00+01:00', '2027-01-02T08:00+01:00', '2027-01-03T08:00+01:00', '2027-01-01T08:00+01:00', '2027-03-29T08:00+02:00', '2027-05-27T08:00+02:00'].map(at), [1, 6, 11, 11, 11, 11]);
  assert.deepEqual(['2027-01-04T05:59+01:00', '2027-01-04T18:00+01:00'].map(at), [0, 4]);
});

test('a broken table is refused', () => {
  const roads = { 'a>b': Buffer.alloc(CLASSES * 3, 50).toString('base64') };
  assert.equal(readLearned({ trust: 1, report, roads }).roads.size, 1);
  for (const bad of [null, {}, { trust: 2, report, roads }, { trust: 1, roads }, { trust: 1, report, roads: { 'a>b': 'AAA=' } }, { trust: 1, report, roads: { 'a>b': 5 } }]) assert.throws(() => readLearned(bad));
});

test('the small reader gives the same as the full GTFS-Realtime library', () => {
  const { FeedMessage } = GtfsRealtimeBindings.transit_realtime;
  const bytes = FeedMessage.encode(FeedMessage.create({ header: { gtfsRealtimeVersion: '2.0', timestamp: 1_800_000_000 }, entity: [
    { id: 'u', tripUpdate: { trip: { tripId: 't1' }, stopTimeUpdate: [{ stopId: 'a', arrival: { delay: -45 } }] } },
    { id: 'v', vehicle: { trip: { tripId: 't1' }, position: { latitude: 45.8, longitude: 15.9 }, timestamp: 1_800_000_001 } }, { id: 'x', vehicle: { position: { latitude: 45.8, longitude: 15.9 } } }] })).finish();
  const [vehicle, ...others] = readFeed(bytes);
  assert.equal(others.length, 0);
  assert.deepEqual([vehicle.id, vehicle.trip, vehicle.time, vehicle.delay, vehicle.lat.toFixed(3)], ['v', 't1', 1_800_000_001, -45, '45.800']);
  assert.throws(() => readFeed(new TextEncoder().encode('<html>')));
});

// Ravna ulica od 3 km, stanice svakih 600 m; stvarna vozila voze 8 m/s, na trećoj stanici stoje 60 s, a drugdje 10 s
const LON = 111_320 * Math.cos(45.8 * Math.PI / 180), point = meters => [45.8, 15.9 + meters / LON];
const START_AT = Date.parse('2027-01-04T09:00+01:00');
const stops = Array.from({ length: 6 }, (_, i) => ({ stop_id: `s${i}`, stop_lat: 45.8, stop_lon: point(i * 600)[1] }));
const COUNT = 60, trips = Array.from({ length: COUNT }, (_, i) => ({ trip_id: `t${i}`, route_id: 'r', service_id: 'x', shape_id: 'z' }));
const HEADWAY = 123, begin = i => 9 * 3600 + i * HEADWAY; // razmak nije višekratnik od 10 s, pa GPS svakog vozila padne na drugo mjesto
const data = { trips, stops, services: new Set(['x']), share: 1, routesById: new Map([['r', { route_type: '3' }]]),
  shapeResponse: { shapes: [{ id: 'z', coordinates: Array.from({ length: 31 }, (_, i) => point(i * 100)) }] },
  stopTimesByStop: new Map(stops.map((stop, k) => [stop.stop_id, trips.flatMap((_, i) => [i, begin(i) + k * 100, k + 1])])) };
function where(seconds) {
  for (let k = 0, meters = 0; ; k++) {
    if (k) { const wait = k === 3 ? 60 : 10; if (seconds < wait) return meters; seconds -= wait; }
    if (k === 5 || seconds < 75) return Math.min(3000, meters + Math.max(0, seconds) * 8);
    seconds -= 75; meters += 600;
  }
}
function recorded() {
  const rows = [];
  for (let at = START_AT / 1000; at < START_AT / 1000 + COUNT * HEADWAY + 600; at += 10) {
    trips.forEach(({ trip_id }, i) => {
      const age = 45, time = at - age, since = time - START_AT / 1000 - i * HEADWAY;
      if (since >= 0 && since < 500 && (at / 10 + i) % 2 < 1) rows.push([at, `v${i}`, trip_id, ...point(where(since)).map(value => value.toFixed(6)), time, 0].join('\t'));
    });
  }
  return rows.join('\n');
}

test('learning finds the long stop and shows vehicles closer to where they really are', () => {
  const polls = readDay(recorded()), { drives } = replay(polls, data, null), learned = readLearned({ trust: 1, report, roads: pack(learnDrives(new Map(), drives)) });
  const kind = classOf(START_AT + 3600_000), long = learnedRoad(learned, 's2>s3', kind), short = learnedRoad(learned, 's1>s2', kind);
  assert.ok(long.dwell > 35 && long.dwell < 70, `long stop ${long.dwell}`);
  assert.ok(short.dwell < 20, `short stop ${short.dwell}`);
  assert.ok(Math.abs(long.pass(6) - 8) < 2, `speed ${long.pass(6)}`);
  const result = judge(replay(polls, data, learned.roads).errors);
  assert.ok(result.trust > 0 && result.after < result.before * 0.8, JSON.stringify(result));
});

test('a table that does not help is not used', () => {
  const same = Array(2000).fill(50);
  assert.equal(judge([same, same, same]).trust, 0);
  assert.equal(judge([same, same.map(() => 80), same.map(() => 90)]).trust, 0);
});
