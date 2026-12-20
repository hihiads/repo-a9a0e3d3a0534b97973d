import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeStations } from './bikeShare.js';

test('bike stations join information with live status and skip stations out of service', () => {
  const stations = mergeStations(
    [{ station_id: 1, name: 'Trg bana Jelačića', lat: 45.81, lon: 15.97 }, { station_id: 2, name: 'Zatvorena', lat: 45.8, lon: 15.9 }, { station_id: 3, name: 'Bez statusa', lat: 45.8, lon: 15.9 }],
    [{ station_id: '1', num_bikes_available: 4, num_docks_available: 6, is_renting: true }, { station_id: '2', num_bikes_available: 3, is_renting: false }]
  );
  assert.deepEqual(stations, [{ id: '1', name: 'Trg bana Jelačića', lat: 45.81, lon: 15.97, bikes: 4, docks: 6 }]);
});
