import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeName, searchPlaces } from './places.js';

const stops = ['Trg bana J. Jelačića', 'Glavni kolodvor', 'Savski most'].map((name, index) => ({ name, kind: 'stop', key: normalizeName(name), lat: 45.81 - index / 100, lon: 15.97 }));

test('finds stops, places and streets without diacritics', () => {
  assert.equal(searchPlaces(stops, 'jelacica')[0].name, 'Trg bana J. Jelačića');
  assert.equal(searchPlaces(stops, 'GLAVNI KOL')[0].kind, 'stop');
  assert.ok(searchPlaces(stops, 'avenue mall').some(place => place.kind === 'mall'));
  assert.ok(searchPlaces(stops, 'ilica').every(place => place.near));
});

test('student abbreviations lead to the full name', () => {
  assert.match(searchPlaces(stops, 'FER')[0].name, /elektrotehnike/i);
});

test('short or missing queries return nothing', () => {
  assert.deepEqual(searchPlaces(stops, 'a'), []);
  assert.deepEqual(searchPlaces(stops, undefined), []);
});
