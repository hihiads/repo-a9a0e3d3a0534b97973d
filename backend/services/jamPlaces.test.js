import assert from 'node:assert/strict';
import test from 'node:test';
import { withoutPlaces } from './jamPlaces.js';

test('a hidden place hides only the queue that stands there, until it expires', () => {
  const jam = lon => ({ id: String(lon), path: [[45.8, lon - 0.0005], [45.8, lon], [45.8, lon + 0.0005]] }), now = 1000;
  const ids = (...places) => withoutPlaces([jam(15.95), jam(15.96)], places, now).map(({ id }) => id);
  assert.deepEqual(ids(), ['15.95', '15.96']);
  assert.deepEqual(ids({ lat: 45.8005, lon: 15.95, expiresAt: null }), ['15.96']);
  assert.deepEqual(ids({ lat: 45.8, lon: 15.95, expiresAt: new Date(1001) }), ['15.96']);
  assert.deepEqual(ids({ lat: 45.8, lon: 15.95, expiresAt: new Date(999) }), ['15.95', '15.96']);
});
