import test from 'node:test';
import assert from 'node:assert/strict';
import { readDelays } from './delayFeed.js';

const midnight = Date.parse('2027-01-04T00:00:00+01:00') / 1000, midnights = new Map([['20270104', midnight], ['20270103', midnight - 86_400]]);
const stops = [['a', 8], ['b', 8.1], ['c', 8.2], ['d', 8.3]].map(([id, hour], index) => ({ id, sequence: index + 1, seconds: Math.round(hour * 3600) }));
const read = (trip, stopTimeUpdate, hour) => readDelays([{ tripUpdate: { trip: { tripId: 't', ...trip }, stopTimeUpdate } }], id => id === 't' ? stops : [], midnights, (midnight + hour * 3600) * 1000);
const time = (sequence, hour) => ({ stopSequence: sequence, arrival: { time: midnight + hour * 3600 } });
const today = { startDate: '20270104' };

test('the delay follows from the last stop the vehicle has passed and carries over to the next ones', () => {
  const { delayByTrip, tripUpdatesByStop } = read(today, [{ stopSequence: 1, arrival: { time: 0 } }, time(1, 8.05), time(2, 8.2), { stopSequence: 3 }], 8.22);
  assert.equal(delayByTrip.get('t'), 360);
  assert.equal(tripUpdatesByStop.get('t:d').timestamp, (midnight + 8.4 * 3600) * 1000);
  assert.equal(tripUpdatesByStop.has('t:a'), false, 'already passed');
});
test('a ready delay works without times and without stop ids', () => {
  const { delayByTrip, tripUpdatesByStop } = read(today, [{ stopSequence: 1, arrival: { delay: 60 } }, { stopSequence: 3, arrival: { delay: 120 } }], 8.05);
  assert.equal(delayByTrip.get('t'), 60);
  assert.deepEqual(['b', 'c', 'd'].map(id => tripUpdatesByStop.get(`t:${id}`).delay), [60, 120, 120]);
});
test('a trip from weeks ago is not live, whatever its delay says', () => {
  const { delayByTrip, old } = read({ startDate: '20261216' }, [{ stopSequence: 1, arrival: { delay: 0 } }], 8);
  assert.deepEqual([delayByTrip.size, old], [0, 1]);
});
test('a finished trip and one outside our timetable are left out', () => {
  assert.equal(read(today, [time(1, 8), time(4, 8.3)], 9).old, 1);
  assert.equal(read({ tripId: 'x' }, [time(1, 8)], 8).unknown, 1);
});
test('without a date the nearer day counts, and a wild time is ignored', () => {
  assert.equal(read({}, [time(1, 8.05)], 8.06).delayByTrip.get('t'), 180);
  assert.equal(read(today, [time(1, 14)], 14).delayByTrip.size, 0);
});
test('cancelled trips and skipped stops are kept', () => {
  assert.deepEqual([...read({ ...today, scheduleRelationship: 3 }, [], 8).cancelledTrips], ['t']);
  assert.equal(read(today, [time(1, 8), { stopSequence: 2, scheduleRelationship: 1 }], 8.01).tripUpdatesByStop.get('t:b').scheduleRelationship, 1);
});
test('a stop id from another timetable does not take the time of our stop', () => assert.equal(read(today, [{ ...time(1, 8), stopId: 'zz' }], 8).delayByTrip.size, 0));
