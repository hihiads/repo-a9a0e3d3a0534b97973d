import test from 'node:test';
import assert from 'node:assert/strict';

// Mreža se čita jednom pri učitavanju, pa se modul za svaku stranicu učitava iznova
const visits = [];
async function open(pathname, cookie = '', hostname = 'transitly.eu') {
  globalThis.location = { pathname, hostname };
  globalThis.window = { location: { protocol: 'https:', replace: path => visits.push(path) } };
  globalThis.document = { cookie };
  return import(`./network.ts?${hostname}${pathname}`);
}

test('the page decides the network', async () => {
  const rijeka = await open('/rijeka/vehicle-history'), zagreb = await open('/rijekaa');
  assert.deepEqual([rijeka.networkCityId, rijeka.networkHome, rijeka.isZagreb, rijeka.isRijeka], ['rijeka', '/rijeka/', false, true]);
  assert.deepEqual([zagreb.networkCityId, zagreb.networkHome, zagreb.isZagreb], ['zagreb', '/', true]);
});

test('only a visitor in Rijeka who has not chosen a network is moved to Autotrolej', async () => {
  const { followLocation } = await open('/');
  assert.equal(followLocation(45.813, 15.977), false, 'Zagreb');
  assert.equal(followLocation(45.327, 14.442), true, 'Rijeka');
  assert.equal(followLocation(45.337, 14.305), true, 'Opatija');
  globalThis.document.cookie = 'a=1; transitly-network=zet';
  assert.equal(followLocation(45.327, 14.442), false, 'the choice from the menu wins');
  globalThis.document.cookie = '';
  assert.equal((await open('/praha/')).followLocation(45.327, 14.442), false);
  assert.deepEqual(visits, ['/rijeka/', '/rijeka/']);
});

test('cities on trial exist only on the trial address', async () => {
  const trial = path => open(path, '', 'proba.transitly.eu');
  const split = await trial('/split/'), osijek = await trial('/osijek/'), odd = await trial('/constructor/');
  assert.deepEqual([split.networkCityId, split.networkHome, split.isZagreb, split.onlyBuses], ['split', '/split/', false, true]);
  assert.deepEqual([osijek.isZagreb, odd.isZagreb], [true, true], 'Osijek has no live data');
  assert.deepEqual(split.networkOptions.map(([id]) => id), ['zet', 'rijeka', 'hzpp', 'split', 'zadar', 'pula', 'sibenik', 'sisak']);
  const { followLocation } = await trial('/');
  visits.length = 0;
  for (const [latitude, longitude] of [[43.508, 16.44], [44.119, 15.231]]) assert.equal(followLocation(latitude, longitude), true);
  assert.deepEqual(visits, ['/split/', '/zadar/']);
  for (const host of ['transitly.eu', 'localhost']) {
    const live = await open('/split/', '', host);
    assert.deepEqual([live.isZagreb, live.networkOptions.length, live.followLocation(43.508, 16.44)], [true, 3, false], host);
  }
});
