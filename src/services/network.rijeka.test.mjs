import test from 'node:test';
import assert from 'node:assert/strict';

// Mreža se čita jednom pri učitavanju, pa se modul za svaku stranicu učitava iznova
const visits = [];
async function open(pathname, cookie = '') {
  globalThis.location = { pathname };
  globalThis.window = { location: { protocol: 'https:', replace: path => visits.push(path) } };
  globalThis.document = { cookie };
  return import(`./network.ts?${pathname}`);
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
