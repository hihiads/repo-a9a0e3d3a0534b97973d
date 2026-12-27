import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({ entryPoints: [new URL('./trainStations.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false });
const { nearestStation, stationKey, trainsTo } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('the nearest station is nearest on the ground, and a station without a place is skipped', () => {
  // U Hrvatskoj je stupanj dužine kraći od stupnja širine, pa je istočnija stanica bliža
  const stations = [{ name: 'bez položaja' }, { name: 'sjever', lat: 45.9, lon: 16 }, { name: 'istok', lat: 45.8, lon: 16.12 }];
  const nearest = nearestStation(stations, 45.8, 16);
  assert.equal(nearest.name, 'istok');
  assert.ok(nearest.meters > 9000 && nearest.meters < 9500);
  assert.equal(nearestStation([{ name: 'x' }], 45, 16), null);
});

test('trains to a station are matched across spellings, sorted by time, without those that already passed', () => {
  assert.equal(stationKey('Varaždin kol.'), stationKey('VARAZDIN  Kolodvor'));
  const train = (id, at, passed = false) => ({ id, stops: [{ name: 'Zagreb Glavni Kolodvor', at, passed }] });
  const found = trainsTo([train('kasniji', 20), train('prošao', 5, true), train('raniji', 10), train('bez vremena', null), { id: 'drugdje', stops: [] }], 'Zagreb Glavni kolodvor');
  assert.deepEqual(found.map(({ train: { id } }) => id), ['raniji', 'kasniji', 'bez vremena']);
});
