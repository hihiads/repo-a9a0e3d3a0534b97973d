import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('every own vehicle photo is listed under its ZET ID, and every listed one exists', () => {
  const list = readFileSync(new URL('./vehiclePhotos.ts', import.meta.url), 'utf8').match(/ownPhotos = \[(.*)\]/)[1].match(/\d+/g);
  const files = readdirSync(new URL('../../public/vehicle-photos/zet', import.meta.url)).map(file => file.replace('.webp', ''));
  assert.deepEqual(files.sort(), list.sort());
});
