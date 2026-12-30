import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressCheck, fromRijeka, rijekaEntities, tripIsCurrent } from './rijeka.js';

const bus = { gbr: 831, lon: 14.446193, lat: 45.325954, voznjaId: 1428824, voznjaBusId: 2210107 };

test('Autotrolej buses become GTFS-RT entities joined by voznjaBusId', () => {
  assert.deepEqual(rijekaEntities({ msg: 'ok', res: [bus], err: false }), [{ id: '831', vehicle: {
    trip: { tripId: '2210107' }, position: { latitude: 45.325954, longitude: 14.446193 }, vehicle: { id: '831', label: '831' } } }]);
});

test('broken rows are skipped and a broken answer is an error', () => {
  const rows = [bus, bus, null, { ...bus, gbr: 2, lat: 0, lon: 0 }, { ...bus, gbr: 3, lat: '45.3' }, { ...bus, gbr: '<b>' }, { ...bus, gbr: 4, voznjaBusId: null }];
  assert.deepEqual(rijekaEntities({ res: rows }).map(entity => entity.id), ['831']);
  assert.throws(() => rijekaEntities({ msg: '404 (Not Found).', err: true }), /404/);
  assert.throws(() => rijekaEntities(null));
});

test('only visitors from the Rijeka region are recognised', () => {
  const from = headers => fromRijeka(name => headers[name]);
  assert.equal(from({ 'cf-ipcountry': 'HR', 'cf-ipcity': 'Rijeka' }), true);
  assert.equal(from({ 'cf-ipcountry': 'HR', 'cf-region-code': '08', 'cf-ipcity': 'Opatija' }), true);
  assert.equal(from({ 'cf-ipcountry': 'HR', 'cf-region-code': '21', 'cf-ipcity': 'Zagreb' }), false);
  assert.equal(from({ 'cf-ipcountry': 'HR' }), false);
  assert.equal(from({ 'cf-ipcountry': 'IT', 'cf-region-code': '08' }), false);
});

test('a bus that stands for long or drives back along its trip gets no estimate until its trip changes', () => {
  const start = 1e12, minute = 60_000;
  const moving = createProgressCheck();
  for (let i = 0; i < 10; i++) assert.equal(moving('1', 'a', 100 + i, start + i * minute), true);
  const parked = createProgressCheck();
  assert.deepEqual([0, 2, 4, 6].map(i => parked('1', 'a', 100 + i * 60, start + i * minute)), [true, true, true, false]);
  const back = createProgressCheck();
  assert.deepEqual([0, 1, 2].map(i => back('1', 'a', 100 + i * 150, start + i * minute)), [true, false, false]);
  assert.equal(back('1', 'b', 0, start + 3 * minute), true);
});

test('a trip counts as current only around its own hours, also across midnight', () => {
  const at = (hour, minute = 0) => hour * 3600 + minute * 60;
  assert.equal(tripIsCurrent([at(6, 30), at(7, 15)], at(23, 24)), false);
  assert.equal(tripIsCurrent([at(22, 30), at(23, 20)], at(23, 24)), true);
  assert.equal(tripIsCurrent([at(23, 40), at(24, 20)], at(0, 10)), true);
  assert.equal(tripIsCurrent([at(0, 20), at(0, 50)], at(23, 50)), true);
  assert.equal(tripIsCurrent([at(4, 30), at(5, 0)], at(23, 50)), false);
});
