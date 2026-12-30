import test from 'node:test';
import assert from 'node:assert/strict';
import { Fleet, fromPlane, toPlane } from './fleet.ts';

const shape = (id, routeId, coordinates) => ({ id, routeId, coordinates });
const vehicle = (lat, lon, extra = {}) => ({ id: 'v', type: 'bus', line: '109', routeId: '109', shapeId: 'own', zetId: '1', lat, lon, ...extra });

/** Udaljenost u metrima od najbližeg dijela ceste (neovisno o fleet.ts) */
function metersFrom(road, { x, y }) {
  const points = road.map(([lat, lon]) => toPlane(lat, lon));
  return Math.min(...points.slice(1).map((b, i) => {
    const a = points[i], dx = b.x - a.x, dy = b.y - a.y, f = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - a.x - dx * f, y - a.y - dy * f);
  }));
}
/** Osvježavanja svakih 10 s; vraća položaj svake sekunde */
function drive(shapes, updates, others = []) {
  const fleet = new Fleet(), places = [];
  fleet.setShapes(shapes);
  updates.forEach((next, i) => {
    fleet.update([next, ...others], () => null, i * 10_000);
    for (let s = 0; s < 10; s++) places.push(fleet.place('v', i * 10_000 + s * 1000));
  });
  return places;
}

const corner = [[45.81, 15.96], [45.81, 15.97], [45.82, 15.97]];

test('a bus turning a corner stays on the street all the way', () => {
  const places = drive([shape('own', '109', corner)], [vehicle(45.81, 15.9685), vehicle(45.8112, 15.97)]);
  assert.ok(Math.max(...places.map(place => metersFrom(corner, place))) < 1);
  const end = toPlane(45.8112, 15.97);
  assert.ok(Math.hypot(places.at(-1).x - end.x, places.at(-1).y - end.y) < 1);
});

test('GPS noise never makes a vehicle drive backwards or leave the street', () => {
  const places = drive([shape('own', '109', corner)], [vehicle(45.81005, 15.965), vehicle(45.80995, 15.9658), vehicle(45.8101, 15.9655), vehicle(45.81, 15.9665)]);
  assert.ok(places.every((place, i) => !i || place.x >= places[i - 1].x), 'only forward');
  assert.ok(Math.max(...places.map(place => metersFrom(corner, place))) < 1);
});

test('on a detour a vehicle follows the line that uses that street instead of crossing the block', () => {
  const other = [[45.805, 15.96], [45.805, 15.97], [45.80, 15.97]];
  const detour = [vehicle(45.805, 15.968), vehicle(45.8035, 15.97)];
  const places = drive([shape('own', '109', corner), shape('other', '118', other)], detour);
  assert.ok(Math.max(...places.map(place => metersFrom(other, place))) < 1);
});

test('a tram takes only tram tracks and a bus never takes them', () => {
  const street = [[45.805, 15.96], [45.805, 15.98]], shapes = [shape('own', '6', corner), shape('street', '118', street)];
  const tram = lon => vehicle(45.80505, lon, { type: 'tram', line: '6', routeId: '6' });
  const real = toPlane(45.80505, 15.97), places = drive(shapes, [tram(15.968), tram(15.97)]);
  assert.ok(Math.abs(places.at(-1).y - real.y) < 0.5, 'tram is not moved onto the bus street');
  const track = [shape('own', '109', corner), shape('track', '6', street)];
  const bus = drive(track, [vehicle(45.80505, 15.968), vehicle(45.80505, 15.97)], [vehicle(45.81, 15.96, { id: 'x', type: 'tram', routeId: '6' })]);
  assert.ok(Math.abs(bus.at(-1).y - real.y) < 0.5, 'bus is not moved onto the track');
});

test('a loop is never driven round when the vehicle only moved a little', () => {
  const loop = [[45.81, 15.96], [45.81, 15.98], [45.82, 15.98], [45.82, 15.96], [45.81, 15.96]];
  const places = drive([shape('own', '109', loop)], [vehicle(45.81, 15.9602), vehicle(45.8103, 15.96)]);
  const start = toPlane(45.81, 15.96);
  assert.ok(places.every(place => Math.hypot(place.x - start.x, place.y - start.y) < 60));
});

test('on a street used both ways a vehicle keeps to its own lane', () => {
  const outAndBack = [[45.81, 15.96], [45.81, 15.98], [45.8101, 15.98], [45.8101, 15.96]];
  // 9 m od svog smjera, 2 m od suprotnog
  const places = drive([shape('own', '109', outAndBack)], [vehicle(45.81, 15.965), vehicle(45.81008, 15.969)]);
  assert.ok(Math.abs(places.at(-1).y - toPlane(45.81, 15.969).y) < 1);
  assert.ok(Math.abs(places.at(-1).heading) < 0.1, 'still drives east');
});

test('repeated points in a shape give finite positions', () => {
  const places = drive([shape('own', '109', [[45.81, 15.96], [45.81, 15.96], [45.81, 15.97]])], [vehicle(45.81, 15.962), vehicle(45.81, 15.963)]);
  assert.ok(places.every(place => Number.isFinite(place.x + place.y + place.heading)));
});

test('map plane converts back to the same coordinates', () => {
  const { x, y } = toPlane(45.79, 16.02), back = fromPlane(x, y);
  assert.ok(Math.abs(back.lat - 45.79) < 1e-9 && Math.abs(back.lon - 16.02) < 1e-9);
});

test('an estimated vehicle waits when the new GPS fix is behind the estimate, and does not turn to the opposite lane', () => {
  const road = [[45.81, 15.96], [45.81, 15.98]], back = [[45.81005, 15.98], [45.81005, 15.96]];
  const estimated = (lon, ahead) => vehicle(45.81, lon, { estimated: true, ahead });
  const places = drive([shape('own', '109', road), shape('back', '109', back)], [estimated(15.965, 60), estimated(15.968, 60), estimated(15.9665, 60), estimated(15.971, 60)]);
  assert.ok(places.every((place, i) => !i || place.x >= places[i - 1].x), 'only forward');
  assert.ok(places.every(place => Math.abs(place.heading) < 0.01), 'always facing east');
});

test('an estimated vehicle keeps the usual pace of the street instead of racing to a corrected estimate', () => {
  const road = [[45.81, 15.96], [45.81, 16.0]], meters = 1 / (toPlane(45.81, 15.961).x - toPlane(45.81, 15.96).x) / 1000;
  // Uobičajeno 60 m u 9 s; druga procjena je 200 m ispred nacrtanog mjesta
  const estimated = x => vehicle(45.81, 15.965 + x * meters, { estimated: true, ahead: 60 });
  const steps = places => places.slice(1).map((place, i) => place.x - places[i].x);
  const places = drive([shape('own', '109', road)], [estimated(0), ...Array.from({ length: 20 }, (_, i) => estimated(260 + i * 66))]);
  assert.ok(Math.max(...steps(places)) < (60 / 9) * 1.31, 'at most 30 % faster than usual');
  const target = toPlane(45.81, 15.965 + (260 + 19 * 66) * meters).x;
  assert.ok(Math.abs(places.at(-10).x - target) < 60, 'and still catches up');
  // Preveliku razliku ne hvata vožnjom
  const far = drive([shape('own', '109', road)], [estimated(0), estimated(900)]);
  assert.ok(Math.max(...steps(far)) > 700);
});
