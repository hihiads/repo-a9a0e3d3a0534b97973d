import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMesh, TILE_METERS } from './tile.ts';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { LANDMARKS } from './landmarks.ts';
import { funicularAt } from './landmarkPainter.ts';
import { Sculptor } from './sculptor.ts';
import { planStreet } from './street.ts';
import { ORIGIN_TILE } from './fleet.ts';
import { Fleet, sectionsOf, toPlane } from './fleet.ts';
import { frameMs } from './runCity.ts';
import { sunPosition } from './sun.ts';
import { Builder } from './modelPainter.ts';
import { tramPainter, tramSpec } from './tramModels.ts';

function pack(buildings, trees = []) {
  const delta = values => values.map((value, i) => (i ? value - values[i - 1] : value) & 0xffff);
  const u16 = [];
  u16.push(...buildings.map(b => b.v.length), ...buildings.map(b => b.t.length));
  for (const axis of [0, 1, 2]) for (const b of buildings) u16.push(...delta(b.v.map(p => p[axis])));
  for (const b of buildings) u16.push(...delta(b.t.map(t => t[0])));
  for (const k of [1, 2]) for (const b of buildings) u16.push(...b.t.map(t => (t[k] - t[0]) & 0xffff));
  for (const axis of [0, 1, 2]) u16.push(...trees.map(tree => tree[axis]));
  const count = key => buildings.reduce((sum, b) => sum + b[key].length, 0);
  const buffer = new ArrayBuffer(16 + u16.length * 2);
  new Uint32Array(buffer, 0, 4).set([buildings.length, count('v'), count('t'), trees.length]);
  new Uint16Array(buffer, 16).set(u16);
  return buffer;
}

test('a roof gets walls down to the ground only along its outer edges', () => {
  const square = { v: [[-20, 0, 90], [100, 0, 90], [100, 100, 90], [-20, 100, 90]], t: [[0, 1, 2], [0, 2, 3]] };
  const hut = { v: [[300, 300, 30], [340, 300, 30], [300, 350, 30]], t: [[2, 1, 0]] };
  const { vertices, indices, cells, trees } = buildMesh(pack([square, hut], [[10, 20, 60]]));
  assert.deepEqual([...trees], [4, 8, 12]);
  // 2 roof + 4 * 2 wall triangles, then 1 roof + 3 * 2 wall triangles
  assert.equal(indices.length, (10 + 7) * 3);
  assert.equal(vertices.length / 4, 4 + 8 + 3 + 6);
  assert.deepEqual([...vertices.slice(0, 3)], [-20, 0, 90]);
  // Both stand in the first of 16 fields, the larger one first
  assert.deepEqual(cells[0], { first: 0, levels: [30, 30, 51] });
  assert.ok(cells.length === 16 && cells.slice(1).every(({ first, levels }) => first === 51 && !levels[2]));
  const heights = new Set();
  for (let i = 4 * 4; i < 12 * 4; i += 4) heights.add(vertices[i + 2]);
  assert.deepEqual([...heights].sort(), [0, 90]);
  assert.ok(vertices[3] & 0x8000);
  assert.ok(!(vertices[4 * 4 + 3] & 0x8000));
});

const shape = { id: 's', routeId: '1', coordinates: [[45.81, 15.97], [45.81, 15.98], [45.82, 15.98]] };
const tram = (lat, lon, extra = {}) => ({ id: 't', type: 'tram', line: '1', lat, lon, zetId: '102234', shapeId: 's', ...extra });

test('a tram bends around the corner, section by section, and glides along the track', () => {
  const fleet = new Fleet();
  fleet.setShapes([shape]);
  fleet.update([tram(45.81, 15.9799)], () => null, 0);
  fleet.update([tram(45.8101, 15.98)], () => null, 1000);
  const out = new Float32Array(80);
  assert.equal(fleet.write('t', 10_000, 1, out, 0), 40);
  const heading = i => Math.round((Math.atan2(out[i * 8 + 3], out[i * 8 + 2]) * 180) / Math.PI);
  assert.equal(heading(0), -90, 'front section drives north');
  assert.equal(heading(4), 0, 'rear section still drives east');
  assert.deepEqual([0, 1, 4].map(i => out[i * 8 + 7]), [1, 0, 2]);
  const halfway = fleet.place('t', 5500), start = toPlane(45.81, 15.9799), end = toPlane(45.8101, 15.98);
  assert.ok(halfway.x > start.x - 5 && halfway.y > end.y - 5);
  assert.equal(fleet.moving(5500), true);
  assert.equal(fleet.moving(10_001), false);
});

test('a vehicle off its route stays at its real position and one that disappears is dropped', () => {
  const fleet = new Fleet();
  fleet.setShapes([shape]);
  fleet.update([tram(45.80, 15.95, { type: 'bus' })], () => 180, 0);
  const place = fleet.place('t', 0), real = toPlane(45.80, 15.95);
  assert.ok(Math.hypot(place.x - real.x, place.y - real.y) < 3);
  assert.equal(Math.round((place.heading * 180) / Math.PI), 90, 'south is down');
  fleet.update([], () => null, 1);
  assert.equal(fleet.place('t', 1), null);
});

test('each tram model has its own sections', () => {
  const sections = zetId => sectionsOf({ type: 'tram', zetId }).sections.length;
  assert.deepEqual(['102234', '102405', '10320', '10482', '102110'].map(sections), [5, 3, 2, 2, 3]);
  assert.deepEqual(sectionsOf({ type: 'bus', zetId: '482' }).sections, [12]);
});

test('the sun over Zagreb: high in the south at a June noon, below the horizon on a December evening', () => {
  const noon = sunPosition(new Date('2026-06-21T10:58:00Z'), 45.81, 15.98), evening = sunPosition(new Date('2026-12-26T20:00:00Z'), 45.81, 15.98);
  assert.ok(Math.abs((noon.altitude * 180) / Math.PI - 67.6) < 1);
  assert.ok(Math.abs((noon.azimuth * 180) / Math.PI - 180) < 4);
  assert.ok(evening.altitude < -0.5);
  assert.ok(sunPosition(new Date('2026-06-21T05:00:00Z'), 45.81, 15.98).azimuth < Math.PI / 2 + 0.1);
});

test('every tram model has its own drawing, with doors only on the right-hand side of the whole tram', () => {
  const ids = { 2200: '102234', 2300: '102301', 2400: '102405', 2100: '102110', GT6M: '101004', KT4: '10320', T4: '10482' }, seen = new Set();
  const { parts, shapes } = tramPainter();
  for (const [name, zetId] of Object.entries(ids)) {
    const spec = tramSpec({ type: 'tram', zetId });
    assert.equal(spec.kinds.length, spec.sections.length, name);
    let doors = 0;
    spec.kinds.forEach((kind, i) => {
      const part = parts[Math.abs(kind) - 1];
      assert.equal(part.length, spec.sections[i], name);
      const builder = new Builder(part.length);
      shapes[part.shape](builder, part.length);
      assert.ok(builder.out.length && builder.out.every(Number.isFinite), name);
      const count = left => { let marks = 0; const mark = () => { marks++; }; part.draw({ length: part.length, left, paint: mark, glass: mark, shape: mark }); return marks; };
      const right = kind < 0, more = count(right) - count(!right);
      assert.ok(more >= 0, `${name}: no doors on the left`);
      doors += more;
    });
    assert.ok(doors > 0, `${name}: doors on the right`);
    seen.add(spec.kinds.join());
  }
  assert.equal(seen.size, 7);
  assert.deepEqual(tramSpec({ type: 'tram', zetId: null }).kinds, tramSpec({ type: 'tram', zetId: ids[2200] }).kinds, 'unknown tram');
  assert.equal(tramSpec({ type: 'bus', zetId: '482' }).kinds, undefined);
});

test('landmarks are drawn at their own place, with sane heights and a light total', () => {
  let total = 0;
  for (const { name, x, y, build } of LANDMARKS) {
    const model = new Sculptor();
    build(model);
    total += model.colors.length;
    assert.ok(model.colors.length > 100 && model.points.every(Number.isFinite), name);
    for (let i = 0; i < model.points.length; i += 3) {
      assert.ok(Math.hypot(model.points[i] - x, model.points[i + 1] - y) < 170, `${name} strays from its place`);
      assert.ok(model.points[i + 2] > -1 && model.points[i + 2] < 106, `${name} has height ${model.points[i + 2]}`);
    }
  }
  assert.ok(total < 260_000, `${total} vertices`);
  assert.equal(funicularAt(0), 0); assert.equal(funicularAt(50), 1); assert.ok(funicularAt(20) > 0.4 && funicularAt(20) < 0.6);
});

test('a building replaced by a landmark is left out and the others keep their shape', () => {
  const file = readFileSync(new URL('../../../backend/city3d/17837-11676.bin', import.meta.url)), raw = file[0] === 0x1f ? gunzipSync(file) : file;
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), place = { x: (17837 - ORIGIN_TILE.x) * TILE_METERS, y: (11676 - ORIGIN_TILE.y) * TILE_METERS }, town = hidden => ({ old: { x: 0, y: 0, radius: 1500 }, hidden, looks: [] }), whole = buildMesh(buffer, place.x, place.y, town([])), first = whole.vertices;
  const less = buildMesh(buffer, place.x, place.y, town([{ x: place.x + first[0] / 10, y: place.y + first[1] / 10, radius: 60 }]));
  assert.ok(less.indices.length < whole.indices.length && less.indices.length > 0);
  assert.equal(less.cells.reduce((sum, { levels }) => sum + levels[2], 0), less.indices.length);
  assert.ok(whole.cells.filter(({ levels }) => levels[2]).length > 8 && whole.cells.every(({ first, levels: [a, b, c] }, i) => a <= b && b <= c && (whole.cells[i + 1]?.first ?? whole.indices.length) === first + c));
  assert.ok(less.indices.every(index => index < less.vertices.length / 4));
  assert.equal(buildMesh(buffer, place.x, place.y, town([{ x: 1e6, y: 1e6, radius: 5 }])).indices.length, whole.indices.length);
});

test('street lamps stay off the tracks and out of buildings', () => {
  const track = [{ x: -200, y: 0 }, { x: 200, y: 0 }], house = [[{ x: -50, y: 5 }, { x: 50, y: 5 }, { x: 50, y: 40 }, { x: -50, y: 40 }]];
  const { lamps, wires, model } = planStreet({ eye: { x: 0, y: 0 }, radius: 150, limit: 200, tracks: [track, track], roads: [{ line: track, side: 7 }, { line: [{ x: 0, y: -100 }, { x: 0, y: 100 }], side: 0 }], squares: [], buildings: [house], stops: [{ x: 0, y: -2 }] });
  assert.ok(lamps.length > 9 && wires.length > 0 && model.colors.length > 0);
  for (let i = 0; i < lamps.length; i += 3) {
    assert.ok(Math.abs(lamps[i + 1]) >= 2.6, 'lamp on the track');
    assert.ok(!(Math.abs(lamps[i]) < 50 && lamps[i + 1] > 5 && lamps[i + 1] < 40), 'lamp inside a house');
    for (let k = i + 3; k < lamps.length; k += 3) assert.ok(Math.hypot(lamps[i] - lamps[k], lamps[i + 1] - lamps[k + 1]) >= 13, 'lamps on top of each other');
  }
});

test('up close the 3D map keeps 30 frames a second', () => assert.ok([17, 18, 19.5].every(zoom => frameMs(zoom) === 1000 / 30)));
test('from afar the 3D map draws less often, but never below 10 frames a second', () => {
  const zooms = [9.5, 12, 14, 15, 16, 17, 19.5].map(frameMs);
  assert.ok(zooms.every((ms, i) => ms <= 100 && ms <= (zooms[i - 1] ?? 100)) && zooms[0] === 100);
});
test('a repaint pause is always a usable number', () => assert.ok([0, 9.5, 19.5, 25].every(zoom => Number.isFinite(frameMs(zoom)) && frameMs(zoom) > 0)));
