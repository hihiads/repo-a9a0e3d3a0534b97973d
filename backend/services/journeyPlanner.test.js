import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutDominated } from './journeyPlanner.js';
import { createPlanner, validPlanRequest } from './planService.js';

// Mala mreža: linija 1 A–B–C, linija 2 B2–D (B2 je 100 m od B), linija 3 A–D izravno, ali sporo
const row = (id, lat, lon) => ({ stop_id: id, stop_name: id, stop_lat: String(lat), stop_lon: String(lon) });
const stops = [row('A', 45.80, 15.90), row('B', 45.80, 15.95), row('B2', 45.8009, 15.95), row('C', 45.80, 16.00), row('D', 45.85, 15.95)];
const routes = [['r1', '1', '0'], ['r2', '2', '3'], ['r3', '3', '3']].map(([route_id, route_short_name, route_type]) => ({ route_id, route_short_name, route_type }));
const h = (hour, minute) => hour * 3600 + minute * 60;
const runs = [
  ['t1', 'r1', [['A', h(8, 0)], ['B', h(8, 10)], ['C', h(8, 20)]]],
  ['t1b', 'r1', [['A', h(8, 15)], ['B', h(8, 25)], ['C', h(8, 35)]]],
  ['t2', 'r2', [['B2', h(8, 14)], ['D', h(8, 24)]]],
  ['t2b', 'r2', [['B2', h(8, 34)], ['D', h(8, 44)]]],
  ['t3', 'r3', [['A', h(8, 2)], ['D', h(8, 50)]]],
  ['night', 'r1', [['A', h(24, 30)], ['B', h(24, 40)]]]
];
const trips = runs.map(([trip_id, route_id]) => ({ trip_id, route_id, service_id: 's', trip_headsign: 'smjer' }));
const byStop = new Map(stops.map(stop => [stop.stop_id, []]));
runs.forEach(([, , calls], trip) => calls.forEach(([stop, time], index) => byStop.get(stop).push(trip, time, index + 1)));
const feed = {
  trips, stopTimesByStop: new Map([...byStop].map(([id, list]) => [id, Uint32Array.from(list)])),
  stopsById: new Map(stops.map(stop => [stop.stop_id, stop])), routesById: new Map(routes.map(route => [route.route_id, route]))
};
const midnight = date => Date.UTC(date.year, date.month - 1, date.day);
const planner = createPlanner({
  feeds: () => [feed], servicesOn: () => new Set(['s']),
  addDays: (date, amount) => { const next = new Date(midnight(date) + amount * 86_400_000); return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }; },
  dateParts: time => { const date = new Date(time); return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }; },
  epoch: (date, seconds) => midnight(date) + seconds * 1000
});
const A = { lat: 45.80, lon: 15.90 }, D = { lat: 45.85, lon: 15.95 }, C = { lat: 45.80, lon: 16.00 };
const day = '2027-01-11';
const request = (from, to, mode, time) => validPlanRequest({ from, to, mode, at: `${day}T${time}` });
const at = (hour, minute) => Date.UTC(2027, 0, 11, hour, minute);
const rides = journey => journey.legs.filter(leg => leg.kind === 'ride');

test('finds a change between nearby stops and the wait behind it', () => {
  const [first] = planner(request(A, D, 'depart', '07:50'), { now: at(7, 0) }).journeys;
  assert.deepEqual(rides(first).map(leg => leg.tripId), ['t1', 't2']);
  assert.equal(first.arriveAt, at(8, 24));
  assert.equal(first.leaveAt, at(7, 59));
  assert.equal(rides(first)[1].tightTransfer, true);
  assert.deepEqual(rides(first)[1].next, [at(8, 34)]);
});

test('arrive-by returns the latest departure that still makes it', () => {
  const { journeys } = planner(request(A, D, 'arrive', '08:55'), { now: at(6, 0) });
  assert.deepEqual(rides(journeys.at(-1)).map(leg => leg.tripId), ['t1b', 't2b']);
  assert.ok(journeys.every(journey => journey.arriveAt <= at(8, 55)));
});

test('live delay that breaks the change picks the next vehicle, cancelled trips are skipped', () => {
  const live = { delayByTrip: new Map([['t1', 600]]), cancelledTrips: new Set() };
  const late = planner(request(A, D, 'depart', '07:58'), { now: at(7, 58), realtime: live }).journeys;
  assert.ok(late.every(journey => !(rides(journey)[0].tripId === 't1' && rides(journey)[1]?.tripId === 't2')));
  const [first] = planner(request(A, C, 'depart', '07:58'), { now: at(7, 58), realtime: live }).journeys;
  assert.equal(rides(first)[0].delaySeconds, 600);
  assert.equal(rides(first)[0].departAt, at(8, 10));
  const cancelled = { delayByTrip: new Map(), cancelledTrips: new Set(['t1']) };
  const other = planner(request(A, C, 'depart', '07:58'), { now: at(7, 58), realtime: cancelled }).journeys;
  assert.equal(rides(other[0])[0].tripId, 't1b');
});

test('trips after midnight belong to the previous service day', () => {
  const { journeys } = planner(request(A, { lat: 45.80, lon: 15.95 }, 'depart', '00:10'), { now: at(0, 5) });
  assert.equal(rides(journeys[0])[0].tripId, 'night');
  assert.equal(rides(journeys[0])[0].departAt, at(0, 30));
});

test('usual lateness moves the latest safe departure', () => {
  const usual = new Map([['2:08', 900]]);
  const { journeys } = planner(request(A, D, 'arrive', '08:50'), { now: at(6, 0), usual });
  assert.ok(journeys.every(journey => rides(journey).at(-1).tripId !== 't2b'));
});

test('dominated journeys and bad requests are rejected', () => {
  const journey = (leave, arrive, board) => ({ leave, arrive, rides: [{ board, alight: board + 1 }] });
  assert.deepEqual(withoutDominated([journey(10, 50, 1), journey(20, 45, 5), journey(30, 60, 9)]).map(item => item.leave), [20, 30]);
  assert.equal(validPlanRequest({ from: A, to: { lat: 1, lon: 1 }, mode: 'now' }), null);
  assert.equal(validPlanRequest({ from: A, to: D, mode: 'arrive', at: '2027-02-31T08:00' }), null);
  assert.equal(validPlanRequest(null), null);
});

test('forget releases the timetable and the next plan builds it again', () => {
  planner.forget();
  assert.deepEqual(rides(planner(request(A, D, 'depart', '07:50'), { now: at(7, 0) }).journeys[0]).map(leg => leg.tripId), ['t1', 't2']);
});
