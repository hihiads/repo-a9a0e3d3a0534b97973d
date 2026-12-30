import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { rijekaBus } from './rijekaFleet.js';
import { busLook } from '../../src/services/autotrolejBuses.ts';

test('garage number gives the plate, model and drive', () => {
  assert.deepEqual(rijekaBus('789'), { registrationNumber: 'RI-1689-O', model: "MAN 12C Lion's City NL330", drive: 'diesel' });
  assert.equal(rijekaBus('831').drive, 'CNG');
  assert.equal(rijekaBus('305').drive, 'electric');
  assert.equal(rijekaBus('303').registrationNumber, null);
  assert.deepEqual(rijekaBus('999'), {});
  assert.deepEqual(rijekaBus('constructor'), {});
});

test('every model in the list has the right drawing', () => {
  const fleet = JSON.parse(readFileSync(new URL('./rijekaFleet.json', import.meta.url), 'utf8'));
  const looks = Object.fromEntries(Object.entries(fleet).map(([garageNumber, { model }]) => [model, busLook({ garageNumber, model })]));
  assert.deepEqual(looks, {
    'Karsan e-ATA 10': 'karsan', 'Otokar Navigo C': 'mini', 'Feniksbus FBI 83M': 'mini',
    'Mercedes-Benz O345 Conecto I C': 'conecto12', 'Mercedes-Benz Conecto II G': 'conecto18', 'Mercedes-Benz O530 Citaro G': 'citaro18',
    'Irisbus Arway 12M': 'crossway', 'Iveco Crossway 12M': 'crossway', 'Iveco Crossway LE 12M': 'crosswayle', 'Iveco Crossway LE 12M NP': 'crosswaylegas',
    "MAN A21 Lion's City NL323": 'man12', "MAN A23 Lion's City G NG363": 'man18', "MAN A23 Lion's City G NG313 CNG": 'man18gas',
    "MAN 12C Lion's City NL330": 'man12c', "MAN 18C Lion's City NG360": 'man18c', 'Sercar (MAN ND233)': 'man12',
    'Irisbus Citelis 12M CNG': 'urbanway12', 'Iveco Urbanway 12M CNG': 'urbanway12', 'Iveco Urbanway 18M CNG': 'urbanway18', 'Iveco Urbanway 10.5M CNG': 'urbanway10'
  });
  assert.deepEqual(['307', '850', '129', '800', '700'].map(garageNumber => busLook({ garageNumber })), ['karsan', 'urbanway12', 'mini', 'urbanway12', 'man12']);
});
