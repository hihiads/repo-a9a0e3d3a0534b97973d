import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { decode, depotShapes, drawShapes, encode, shapeKey, withoutSpikes } from './routeShapes.js';

test('a detour to the stop point is removed, a real corner and a turning loop stay', () => {
  // ZET: trasa, 6 m u stranu do stanice, natrag
  assert.deepEqual(withoutSpikes([[0, 0], [100, 0], [103, 6], [106, 0], [200, 0]]).filter(([, y]) => y), []);
  const corner = [[0, 0], [100, 0], [100, 80]], jog = [[0, 0], [100, 0], [100, 12], [180, 12]];
  assert.deepEqual(withoutSpikes(corner), corner);
  assert.deepEqual(withoutSpikes(jog, 2 * Math.PI / 3), jog);
  const loop = [[0, 0], [100, 0], ...[1, 2, 3, 4, 5, 6, 7].map(i => [100 + 12 * Math.sin(i * Math.PI / 4), 12 - 12 * Math.cos(i * Math.PI / 4)])];
  assert.equal(withoutSpikes(loop).length, loop.length);
});

test('a saved shape reads back exactly', () => {
  const line = [[45.812828, 15.983432], [45.8, -15.9], [-0.000001, 0]];
  assert.deepEqual(decode(encode(line)), line);
});

test('trips from and to the depot are not part of the line, a detour between the same ends is', () => {
  const shape = (id, ...coordinates) => ({ id, coordinates }), a = [45.80, 15.95], b = [45.81, 16.00], depot = [45.79, 15.94];
  const shapes = [shape('main', a, b), shape('toDepot', a, depot), shape('fromDepot', depot, b), shape('detour', a, [45.82, 15.97], b), shape('bus', depot, b), shape('busMain', a, b)];
  const trips = [['6', 'main', 'Sopot', 90], ['6', 'toDepot', 'Spr. Trešnj.', 5], ['6', 'fromDepot', 'Sopot', 5], ['6', 'detour', 'Sopot', 5], ['109', 'busMain', 'Dugave', 95], ['109', 'bus', 'Dugave', 5]]
    .flatMap(([route_id, shape_id, trip_headsign, count]) => Array.from({ length: count }, () => ({ route_id, shape_id, trip_headsign, direction_id: '0' })));
  assert.deepEqual([...depotShapes(shapes, trips, new Set(['6']))].sort(), ['fromDepot', 'toDepot']);
});

test('a known shape is replaced, a new one only loses its spikes and says that it is waiting', () => {
  const known = [[45.8, 15.9], [45.81, 15.9]], unknown = [[45.8, 15.95], [45.801, 15.95], [45.80102, 15.95008], [45.80104, 15.95], [45.802, 15.95]];
  const file = join(mkdtempSync(join(tmpdir(), 'trase-')), 'zet.json');
  writeFileSync(file, JSON.stringify({ [shapeKey(known)]: encode([[45.8, 15.900001], [45.81, 15.900001]]) }));
  const shapes = [{ id: '1', coordinates: known }, { id: '2', coordinates: unknown }];
  assert.equal(drawShapes(shapes, [], new Set(), file), 1);
  assert.equal(shapes[0].coordinates[0][1], 15.900001);
  assert.deepEqual([shapes[1].pending, shapes[1].coordinates.length], [shapeKey(unknown), 4]);
});

test('every saved ZET shape is a usable line inside the Zagreb area', () => {
  const saved = Object.values(JSON.parse(readFileSync(new URL('../data/zet-shapes.json', import.meta.url), 'utf8')));
  assert.ok(saved.length > 400);
  for (const text of saved) {
    const line = decode(text);
    assert.ok(line.length > 1 && line.every(([lat, lon]) => lat > 45.5 && lat < 46.1 && lon > 15.6 && lon < 16.5));
  }
});
