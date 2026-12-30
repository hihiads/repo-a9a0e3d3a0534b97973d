import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('every own vehicle photo is listed under its ZET ID, and every listed one exists', () => {
  const list = readFileSync(new URL('./vehiclePhotos.ts', import.meta.url), 'utf8').match(/ownPhotos = \[(.*)\]/)[1].match(/\d+/g);
  const files = readdirSync(new URL('../../public/vehicle-photos/zet', import.meta.url)).map(file => file.replace('.webp', ''));
  assert.deepEqual(files.sort(), list.sort());
});

test('every Rijeka model photo belongs to a model in the fleet, has its file and an open licence', () => {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const models = new Set(Object.values(read('../../backend/services/rijekaFleet.json')).map(bus => bus.model));
  const files = readdirSync(new URL('../../public/vehicle-photos', import.meta.url));
  for (const [model, photos] of Object.entries(read('../data/rijekaPhotos.json'))) {
    assert.ok(models.has(model), model);
    for (const photo of photos) {
      assert.ok(files.includes(photo.file), photo.file);
      assert.match(photo.license, /^(CC BY(-SA)? [\d.]+|CC0|Public domain)/);
      assert.ok(photo.author && photo.source.startsWith('https://') && photo.licenseUrl.startsWith('https://'), photo.file);
    }
  }
});
