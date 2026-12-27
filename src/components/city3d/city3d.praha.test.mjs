import test from 'node:test';
import assert from 'node:assert/strict';

// Mreža se čita jednom pri učitavanju, zato ovaj test ima svoju datoteku (svoj proces)
globalThis.location = { pathname: '/praha/' };
const { toTile, TILE_METERS } = await import('./tile.ts');
const { fromPlane, sectionsOf, toPlane } = await import('./fleet.ts');

test('Prague has its own origin and tile size', () => {
  assert.ok(Math.abs(TILE_METERS - 784.7) < 1);
  const { x, y } = toPlane(50.0875, 14.4213), back = fromPlane(x, y);
  assert.ok(Math.hypot(x, y) < 3000, 'the centre is near the origin, so positions stay precise');
  assert.ok(Math.abs(back.lat - 50.0875) < 1e-6 && Math.abs(back.lon - 14.4213) < 1e-6);
  const tile = toTile(50.0875, 14.4213);
  assert.deepEqual([Math.floor(tile.x), Math.floor(tile.y)], [17696, 11100]);
});

test('Prague trams get their sections from the fleet number', () => {
  const sections = garageNumber => sectionsOf({ type: 'tram', zetId: null, garageNumber }).sections.length;
  assert.deepEqual(['9512', '9248', '9150', '9082', '8216', null].map(sections), [5, 3, 5, 3, 2, 2]);
  assert.deepEqual(sectionsOf({ type: 'bus', zetId: null, garageNumber: '9500' }).sections, [12]);
});
