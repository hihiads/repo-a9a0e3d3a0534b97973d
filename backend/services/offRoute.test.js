import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOffRouteTracker, distanceToShape } from './offRoute.js';

// Ravna trasa istok-zapad kroz Zagreb
const shapes = [{ id: 's1', coordinates: [[45.8, 15.9], [45.8, 16.0]] }];
const vehicle = (lat, extra = {}) => ({ id: 'v1', tripId: 't1', shapeId: 's1', lat, lon: 15.95, ...extra });

test('distance to a shape is measured to the nearest segment in metres', () => {
  assert.ok(distanceToShape(shapes[0].coordinates, 45.8, 15.95) < 1);
  const off = distanceToShape(shapes[0].coordinates, 45.802, 15.95);
  assert.ok(off > 210 && off < 235, String(off));
});

test('a vehicle is off route only after consecutive readings far from its shape', () => {
  const mark = createOffRouteTracker();
  const far = () => [vehicle(45.803)];
  let current = [vehicle(45.8)]; mark(current, shapes);
  current = far(); mark(current, shapes);
  assert.equal(current[0].offRoute, undefined, 'one reading can be GPS noise');
  current = far(); mark(current, shapes);
  assert.equal(current[0].offRoute, true);
  current = [vehicle(45.8001)]; mark(current, shapes);
  assert.equal(current[0].offRoute, undefined, 'back on route');
});

test('a vehicle coming from the depot that was never on its route, or without a known shape, is never flagged', () => {
  const mark = createOffRouteTracker();
  for (let i = 0; i < 3; i++) {
    const current = [vehicle(45.81), vehicle(45.81, { id: 'v2', shapeId: 'unknown' })];
    mark(current, shapes);
    assert.equal(current.some(item => item.offRoute), false);
  }
});
