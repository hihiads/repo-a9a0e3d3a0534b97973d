import assert from 'node:assert/strict';
import test from 'node:test';
import { tripDelaySeconds } from './tripDelay.js';

test('uses the first stop update that carries a delay', () => {
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ departure: { delay: 180 } }, { departure: { delay: 300 } }] }), 180);
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ arrival: { delay: -60 } }] }), -60);
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ departure: { delay: 0 } }] }), 0);
});

test('skips stops without data and falls back to the trip-level delay', () => {
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ scheduleRelationship: 1, departure: { delay: 999 } }, { scheduleRelationship: 2 }, { departure: { delay: 120 } }] }), 120);
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ departure: { time: 5 } }], delay: 240 }), 240);
});

test('an unset delay is unknown, not zero (protobuf defaults live on the prototype)', () => {
  const prototype = { delay: 0 };
  const event = Object.create(prototype); // nema vlastito polje delay
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ departure: event }] }), null);
  const trip = Object.create({ delay: 0 });
  trip.stopTimeUpdate = [];
  assert.equal(tripDelaySeconds(trip), null);
  assert.equal(tripDelaySeconds({}), null);
  assert.equal(tripDelaySeconds(undefined), null);
});

test('ignores absurd values', () => {
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ departure: { delay: 24 * 3600 } }] }), null);
  assert.equal(tripDelaySeconds({ stopTimeUpdate: [{ departure: { delay: NaN } }] }), null);
});

test('a trip ZET forgot on the vehicle gives no delay, a badly late one still does', () => {
  const delay = seconds => tripDelaySeconds({ stopTimeUpdate: [{ departure: { delay: seconds } }] });
  assert.deepEqual([delay(7542), delay(-2479), delay(3300), delay(-900)], [null, null, 3300, -900]);
});
