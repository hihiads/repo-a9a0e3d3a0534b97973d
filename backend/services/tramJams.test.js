import test from 'node:test';
import assert from 'node:assert/strict';
import { createTramJams } from './tramJams.js';

// Ravna pruga prema istoku, 4 km; trasa natrag ide istom ulicom
const east = Array.from({ length: 41 }, (_, i) => [45.8, 15.95 + i * 0.00129]);
const shapes = [{ id: 'tamo', coordinates: east }, { id: 'natrag', coordinates: east.toReversed() }];
const START = 1_800_000_000_000, MINUTE = 60_000;
const tram = (id, line, lon, at, more = {}) => ({ id, type: 'tram', line, lat: 45.8, lon, lastUpdate: at, shapeId: 'tamo', ...more });

function run(minutes, trams) {
  const find = createTramJams();
  let jams = [];
  for (let minute = 0; minute <= minutes; minute++) jams = find(trams(START + minute * MINUTE, minute), shapes, START + minute * MINUTE);
  return jams;
}

test('dva tramvaja koja stoje jedan iza drugoga su zastoj, s linijama i dionicom', () => {
  const jams = run(6, at => [tram('a', '12', 15.97, at), tram('b', '4', 15.971, at), tram('c', '7', 15.98, at)]);
  assert.equal(jams.length, 1);
  const [{ lines, trams, minutes, path }] = jams;
  assert.deepEqual({ lines, trams, minutes }, { lines: ['4', '12'], trams: 2, minutes: 6 });
  assert.ok(path[0][1] < 15.97 && path.at(-1)[1] > 15.971 && path.at(-1)[1] < 15.973);
});

test('kratko stajanje, vožnja, suprotni smjer, okretište i autobus nisu zastoj', () => {
  const none = trams => assert.deepEqual(run(6, trams), []);
  assert.deepEqual(run(3, at => [tram('a', '4', 15.97, at), tram('b', '4', 15.971, at)]), []);
  none((at, minute) => [tram('a', '4', 15.97 + minute * 0.002, at), tram('b', '4', 15.971 + minute * 0.002, at)]);
  none(at => [tram('a', '4', 15.97, at), tram('b', '4', 15.971, at, { shapeId: 'natrag' })]);
  none(at => [tram('a', '4', 15.951, at), tram('b', '4', 15.952, at)]);
  none(at => [tram('a', '4', 15.97, at), tram('b', '4', 15.971, at, { type: 'bus' })]);
  none(at => [tram('a', '4', 15.97, at), tram('b', '4', 15.971, at, { lat: 45.804 })]);
});

test('stari GPS ne produljuje zastoj, a kad kolona krene, zastoj nestaje', () => {
  assert.deepEqual(run(6, () => [tram('a', '4', 15.97, START), tram('b', '4', 15.971, START)]), []);
  assert.deepEqual(run(7, (at, minute) => [tram('a', '4', minute < 7 ? 15.97 : 15.973, at), tram('b', '4', 15.971, at)]), []);
});
