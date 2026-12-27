import test from 'node:test';
import assert from 'node:assert/strict';
import { Fleet, toPlane } from './fleet.ts';
import { trainDrawing } from './trainDrawing.ts';
import { trainSpec } from './trainModels.ts';

const total = ({ sections, gap }) => sections.reduce((sum, part) => sum + part, 0) + gap * (sections.length - 1);

test('a train is built from the vehicles that really run, with its tail cab turned round', () => {
  const regional = trainSpec({ cars: ['6112/2624/m'] });
  assert.equal(regional.sections.length, 4);
  assert.ok(Math.abs(total(regional) - 75) < 1, 'Končar 6112 is 75 m long');
  assert.equal(regional.kinds[3], -regional.kinds[0]);
  assert.ok(regional.kinds.slice(0, 3).every(kind => kind > 0));
  const express = trainSpec({ cars: ['2044/7336/l', '2070/696/w', '2107/686/w'] });
  assert.deepEqual([express.sections.length, new Set(express.kinds).size], [3, 2]);
});

test('an unknown picture takes the look of its series; unknown vehicles and missing data still give a train', () => {
  assert.deepEqual(trainSpec({ cars: ['7023/99999/m'] }).kinds, trainSpec({ cars: ['7023/7379/m'] }).kinds);
  for (const cars of [[], undefined, ['9999/1/l', '/x/w', 'constructor/__proto__/?']]) {
    const spec = trainSpec({ cars });
    assert.ok(spec.kinds.length && spec.kinds.every(kind => Number.isInteger(kind) && kind !== 0) && total(spec) > 10);
  }
});

test('a train drives ahead along the rails between two reports and never backwards', () => {
  const rails = [[45.81, 15.96], [45.81, 15.98], [45.83, 15.98]];
  const fleet = new Fleet({ motionMs: 30_000, snapMeters: 4000, jitterMeters: 800, spec: trainSpec });
  fleet.setShapes([{ id: 'p', routeId: 'p', coordinates: rails }]);
  const train = (lat, lon, ahead) => ({ id: 't', type: 'unknown', shapeId: 'p', routeId: 'p', cars: ['7122/2628/m'], lat, lon, ahead });
  const corner = toPlane(45.81, 15.98), at = now => { const { x, y } = fleet.place('t', now); return x - y; };
  fleet.update([train(45.81, 15.975, 900)], () => null, 0);
  const way = [];
  for (let s = 0; s <= 30; s++) { const place = fleet.place('t', s * 1000); way.push(at(s * 1000)); assert.ok(Math.min(Math.abs(place.y - corner.y), Math.abs(place.x - corner.x)) < 0.5, 'on the rails'); }
  // Izvor kaže da je vlak ipak malo iza nacrtanog mjesta: pričeka, ne vraća se
  fleet.update([train(45.8125, 15.98, 0)], () => null, 30_000);
  for (let s = 31; s <= 60; s++) way.push(at(s * 1000));
  assert.ok(way.every((place, i) => !i || place >= way[i - 1] - 1e-6), 'only forward');
  assert.ok(way.at(-1) - way[0] > 850);
});

test('the side drawing covers every vehicle, known or not, with real numbers and shared bogies drawn once', () => {
  const wheels = [];
  const context = new Proxy({}, { get: (_, name) => (...values) => {
    assert.ok(values.every(value => typeof value !== 'number' || Number.isFinite(value)), `${String(name)} ${values}`);
    if (name === 'arc' && values[2] === 0.46) wheels.push(values[0]);
    return { addColorStop() {} };
  }, set: () => true });
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} };
  const drawn = cars => { wheels.length = 0; const drawing = trainDrawing(cars); drawing.draw(context, 10); return [Math.round(drawing.meters), wheels.length]; };
  assert.deepEqual(drawn(['6112/2624/m']), [76, 10], 'four sections stand on five bogies');
  assert.deepEqual(drawn(['2044/7336/l', '2070/696/w']), [43, 10]);
  for (const cars of [[], ['//b'], ['9999/1/l', '9999//w', 'constructor/x/?'], ['7121/710/m', '4121/709/m'], ['7123/713/m', '7123/714/m'], ['2132/719/l', '1141/716/l', '6111/7328/m']]) assert.ok(drawn(cars)[1] > 0);
});
