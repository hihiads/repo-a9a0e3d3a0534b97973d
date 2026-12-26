import test from 'node:test';
import assert from 'node:assert/strict';
import { tileUrlFrom } from './tileJson.ts';

test('only a valid OpenFreeMap answer replaces the fallback tiles', () => {
  const url = 'https://tiles.openfreemap.org/planet/20261220_080001_pt/{z}/{x}/{y}.pbf';
  assert.equal(tileUrlFrom({ tiles: [url] }), url);
  for (const body of [null, {}, { tiles: [] }, { tiles: [7] }, { tiles: ['https://example.com/{z}/{x}/{y}.pbf'] }]) assert.equal(tileUrlFrom(body), null);
});
