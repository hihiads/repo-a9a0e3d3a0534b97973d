import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nightRouteIds } from './nightLines.js';

test('a route is a night line when its trips start between 22:30 and 4:30', () => {
  const trips = [{ route_id: 'n31' }, { route_id: 'n31' }, { route_id: '6' }, { route_id: '6' }, { route_id: 'mixed' }, { route_id: 'mixed' }];
  const hour = h => h * 3600;
  // Svaka vožnja ima dvije stanice; vrijeme polaska vožnje je najranije
  const stopTimesByStop = new Map([
    ['a', [0, hour(23.5), 1, 1, hour(25), 1, 2, hour(7), 1, 3, hour(12), 1, 4, hour(23), 1, 5, hour(9), 1]],
    ['b', [0, hour(23.8), 2, 1, hour(25.2), 2, 2, hour(7.3), 2, 3, hour(12.3), 2, 4, hour(23.2), 2, 5, hour(9.2), 2]]
  ]);
  assert.deepEqual([...nightRouteIds(trips, stopTimesByStop)], ['n31']);
});
