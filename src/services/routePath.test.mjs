import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function load(name) {
  const source = readFileSync(new URL(`./${name}.ts`, import.meta.url), 'utf8');
  const script = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  runInNewContext(script, { exports, Number, Math, require: () => ({}) });
  return exports;
}
const { pathAlongShape, pointAlong, snapToShape } = load('routePath');

// Route turns a corner: east along lat 45.8 to lon 15.91, then north to lat 45.81
const corner = [[45.8, 15.9], [45.8, 15.91], [45.81, 15.91]];

test('a bus between two points on different legs follows the corner instead of cutting the building block', () => {
  const from = { lat: 45.8, lon: 15.9005 };
  const to = { lat: 45.8025, lon: 15.91 };
  const path = pathAlongShape(corner, from, to);
  assert.ok(path, 'vehicle is on the route');
  assert.deepEqual(path[0], from);
  assert.deepEqual(path[path.length - 1], to);
  // The corner vertex must be part of the path, so the bus turns there
  assert.ok(path.some(point => point.lat === 45.8 && point.lon === 15.91), 'corner vertex is on the path');
  // Distance along the route is longer than the straight chord, which is the cut-through we avoid
  const length = points => points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.lat - points[i].lat, point.lon - points[i].lon), 0);
  assert.ok(length(path) > Math.hypot(to.lat - from.lat, to.lon - from.lon) * 1.05);
});

test('moving backwards along the route keeps the vertices in driving direction', () => {
  const straightWithMiddle = [[45.8, 15.9], [45.8, 15.91], [45.8, 15.92]];
  const path = pathAlongShape(straightWithMiddle, { lat: 45.8, lon: 15.915 }, { lat: 45.8, lon: 15.905 });
  assert.ok(path);
  assert.ok(path.some(point => point.lon === 15.91), 'middle vertex is crossed');
  const lons = path.map(point => point.lon);
  assert.ok(lons.every((lon, i) => i === 0 || lon < lons[i - 1]), 'lon decreases from start to end');
});

test('a vehicle far from the route is not snapped to it', () => {
  const from = { lat: 45.8 + 0.001, lon: 15.905 }; // about 111 m north of the route
  const to = { lat: 45.8 + 0.001, lon: 15.906 };
  assert.equal(pathAlongShape(corner, from, to), null);
});

test('a jump that is much longer along the route than in a straight line is rejected', () => {
  // Loop: start -> east -> north -> west -> back to start. Near the start, the vehicle appears
  // on the last leg, which is almost the whole loop away along the route.
  const loop = [[45.8, 15.9], [45.8, 15.92], [45.81, 15.92], [45.81, 15.9], [45.8, 15.9]];
  const path = pathAlongShape(loop, { lat: 45.8, lon: 15.9001 }, { lat: 45.8001, lon: 15.9 });
  // Either no route path (straight move) or the short hop near the start, never the trip round the loop
  assert.ok(path === null || !path.some(point => point.lon === 15.92), 'does not go round the loop');
});

test('pointAlong moves by length, so the corner sits at the east leg share of the path length', () => {
  const path = [{ lat: 45.8, lon: 15.9 }, { lat: 45.8, lon: 15.91 }, { lat: 45.81, lon: 15.91 }];
  // East leg is 0.01 deg of longitude at lat 45.8, north leg is 0.01 deg of latitude
  const east = 0.01 * Math.cos((45.8 * Math.PI) / 180) * 111320;
  const north = 0.01 * 111320;
  const corner = pointAlong(path, east / (east + north));
  assert.ok(Math.abs(corner.lat - 45.8) < 1e-9 && Math.abs(corner.lon - 15.91) < 1e-9, 'corner at the east share');
  assert.deepEqual(pointAlong(path, 0), path[0]);
  assert.deepEqual(pointAlong(path, 1), path[2]);
});

test('a two-point path is a straight line, the old behaviour', () => {
  const path = [{ lat: 45.8, lon: 15.9 }, { lat: 45.8, lon: 15.92 }];
  const middle = pointAlong(path, 0.25);
  assert.ok(Math.abs(middle.lon - 15.905) < 1e-9);
});

test('a shape with fewer than two points gives no path, so the bus moves straight', () => {
  const from = { lat: 45.8, lon: 15.9 };
  const to = { lat: 45.8, lon: 15.91 };
  assert.equal(pathAlongShape([], from, to), null);
  assert.equal(pathAlongShape([[45.8, 15.9]], from, to), null);
});

test('duplicate consecutive shape points (zero-length segments) give finite positions, not NaN', () => {
  const shape = [[45.8, 15.9], [45.8, 15.9], [45.8, 15.91]];
  const path = pathAlongShape(shape, { lat: 45.8, lon: 15.902 }, { lat: 45.8, lon: 15.905 });
  assert.ok(path);
  for (const point of path) {
    assert.ok(Number.isFinite(point.lat) && Number.isFinite(point.lon), 'finite lat and lon');
  }
  const middle = pointAlong(path, 0.5);
  assert.ok(Number.isFinite(middle.lat) && Number.isFinite(middle.lon), 'pointAlong finite on the path');
});

test('a path with zero total length (same point twice) returns that point for any fraction', () => {
  const point = { lat: 45.8, lon: 15.9 };
  assert.deepEqual(pointAlong([point, { ...point }], 0.5), point);
  assert.deepEqual(pointAlong([point, { ...point }], 1), point);
});

test('a vehicle that has not moved gets a two-point path at its position', () => {
  const still = { lat: 45.8, lon: 15.905 };
  const path = pathAlongShape(corner, still, { ...still });
  assert.ok(path);
  assert.equal(path.length, 2);
  assert.deepEqual(path[0], still);
  assert.deepEqual(path[1], still);
});

// Distance in meters from a point to the nearest segment of a route (independent of routePath.ts)
function metersToRoute(point, route) {
  const k = Math.cos((point.lat * Math.PI) / 180) * 111320;
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [aLat, aLon] = route[i - 1], [bLat, bLon] = route[i];
    const ax = (aLon - point.lon) * k, ay = (aLat - point.lat) * 111320;
    const dx = (bLon - point.lon) * k - ax, dy = (bLat - point.lat) * 111320 - ay;
    const lengthSquared = dx * dx + dy * dy;
    const f = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    best = Math.min(best, Math.hypot(ax + dx * f, ay + dy * f));
  }
  return best;
}

test('a bus turning a block corner between two updates stays on the street, while the straight line cuts through the block', () => {
  // Street grid corner: south edge, then east edge going north
  const block = [[45.8, 15.9], [45.8, 15.902], [45.8015, 15.902], [45.8015, 15.9]];
  const from = { lat: 45.8, lon: 15.9015 };
  const to = { lat: 45.80075, lon: 15.902 };

  const path = pathAlongShape(block, from, to);
  assert.ok(path, 'bus is on the street');
  const frames = Array.from({ length: 101 }, (_, i) => pointAlong(path, i / 100));
  const worstOnStreet = Math.max(...frames.map(frame => metersToRoute(frame, block)));
  assert.ok(worstOnStreet < 1, `every animation frame is on the street, worst ${worstOnStreet.toFixed(2)} m`);

  const straight = Array.from({ length: 101 }, (_, i) => ({
    lat: from.lat + ((to.lat - from.lat) * i) / 100,
    lon: from.lon + ((to.lon - from.lon) * i) / 100,
  }));
  const worstStraight = Math.max(...straight.map(point => metersToRoute(point, block)));
  assert.ok(worstStraight > 20, `straight line would be ${worstStraight.toFixed(1)} m off the street`);
});

test('on a street the route runs both ways, a GPS fix nearer the return lane still follows the outbound lane', () => {
  // East along lat 45.8 to lon 15.92, then back west about 11 m north (opposite lane)
  const outAndBack = [[45.8, 15.9], [45.8, 15.9075], [45.8, 15.92], [45.8001, 15.92], [45.8001, 15.9]];
  const from = { lat: 45.8, lon: 15.905 };
  const to = { lat: 45.80008, lon: 15.91 }; // 9 m from outbound, 2 m from return lane
  const path = pathAlongShape(outAndBack, from, to);
  assert.ok(path, 'vehicle follows the route instead of moving straight');
  assert.ok(path.some(point => point.lon === 15.9075 && point.lat === 45.8), 'passes the outbound vertex');
  assert.ok(!path.some(point => point.lon === 15.92), 'does not detour around the far turnaround');
});

test('a GPS fix up to 60 m off the route is drawn on the route, a farther one where it is', () => {
  const street = [[45.8, 15.9], [45.8, 15.91]]; // east-west street
  const inTheGrass = { lat: 45.8003, lon: 15.905 }; // ~33 m north of the street
  const snapped = snapToShape(street, inTheGrass);
  assert.equal(snapped.lat, 45.8, 'moved onto the street');
  assert.ok(Math.abs(snapped.lon - 15.905) < 1e-9, 'at the nearest point, not elsewhere along the street');
  const detour = { lat: 45.801, lon: 15.905 }; // ~111 m away: a diversion or the depot, keep the real position
  assert.deepEqual(snapToShape(street, detour), detour);
  assert.deepEqual(snapToShape([[45.8, 15.9]], inTheGrass), inTheGrass, 'no route, no snapping');
  const beyondTheEnd = snapToShape(street, { lat: 45.8001, lon: 15.9104 }); // past the last point, ~33 m
  assert.deepEqual([beyondTheEnd.lat, beyondTheEnd.lon], [45.8, 15.91], 'clamped to the route end');
});
