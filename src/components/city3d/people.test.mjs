import assert from 'node:assert/strict';
import test from 'node:test';
import { Lanes } from './fleet.ts';
import { crowd, PERSON_FLOATS, personMesh } from './people.ts';

// Ravna pruga prema istoku kroz (0, 0)
const lanes = new Lanes();
for (let x = -300; x <= 300; x++) lanes.add({ x, y: 0, heading: 0 });
const people = (stops, paths, limit = 400) => {
  const all = crowd({ x: 0, y: 0 }, 300, limit, stops, paths, lanes);
  return Array.from({ length: all.length / PERSON_FLOATS }, (_, i) => [...all.subarray(i * PERSON_FLOATS, (i + 1) * PERSON_FLOATS)]);
};

test('na stanici se čeka desno od smjera vožnje i nitko nije na tračnicama', () => {
  for (const y of [-5, 0, 1, 4]) {
    const waiting = people([{ x: 10, y }], []);
    assert.ok(waiting.length >= 2);
    for (const [ax, ay, bx, by] of waiting) { assert.ok(ay >= 2.5 && ay < 7 && Math.abs(ax - 10) < 9); assert.deepEqual([ax, ay], [bx, by]); }
  }
  assert.equal(people([{ x: 10, y: 60 }], []).length, 0, 'stanica bez trase u blizini ostaje prazna');
});

test('hoda se pločnikom, ali ne preko pruge ni tik uz nju', () => {
  assert.ok(people([], [[{ x: -100, y: 8 }, { x: 100, y: 8 }]]).length >= 5);
  assert.equal(people([], [[{ x: 5, y: -80 }, { x: 5, y: 80 }]]).length, 0);
  assert.equal(people([], [[{ x: -100, y: 1 }, { x: 100, y: 1 }]]).length, 0);
});

test('isti pogled daje iste ljude, udvostručene pločnike broji jednom i poštuje granicu', () => {
  const path = [{ x: -100, y: 8 }, { x: 100, y: 8 }];
  assert.deepEqual(people([{ x: 10, y: 3 }], [path]), people([{ x: 10, y: 3 }], [path, path]));
  assert.equal(people([{ x: 10, y: 3 }], [path], 3).length, 3);
});

test('čovječuljak ima cijele trokute i visok je oko 1,75 m', () => {
  const mesh = personMesh();
  assert.equal(mesh.length % 12, 0);
  let top = 0;
  for (let i = 2; i < mesh.length; i += 4) top = Math.max(top, mesh[i]);
  assert.ok(top > 1.7 && top < 1.8);
});
