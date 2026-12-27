import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WATCH_LIFETIME_MS, arrivalMessage, checkArrivalWatches, dueDeparture, validEndpoint, validSubscription, validWatchRequest, watchExpiry } from './arrivalAlerts.js';

const keys = { p256dh: 'B' + 'x'.repeat(86), auth: 'y'.repeat(22) };
const fcm = 'https://fcm.googleapis.com/fcm/send/abc:def';

test('accepts subscriptions only for known browser push services over https', () => {
  for (const endpoint of [fcm, 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/QK', 'https://wns2-db5p.notify.windows.com/w/?token=x']) {
    assert.ok(validSubscription({ endpoint, keys }), endpoint);
  }
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x',
    'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'not a url', 'https://' + 'a'.repeat(1001)]) {
    assert.equal(validSubscription({ endpoint, keys }), null, endpoint);
  }
  assert.equal(validSubscription({ endpoint: fcm, keys: { p256dh: 'short', auth: keys.auth } }), null);
  assert.equal(validSubscription({ endpoint: fcm }), null);
  assert.equal(validEndpoint(fcm), fcm);
  assert.equal(validEndpoint('https://evil.example/x'), null);
});

test('validates and cleans a watch request', () => {
  const base = { subscription: { endpoint: fcm, keys }, stopId: '1234_21', tripId: '0_11_611_6_13065', route: '6', minutes: 5, stopName: 'Trg\u0007 bana', direction: ' Sopot ', language: 'en', type: 'tram' };
  const watch = validWatchRequest(base);
  assert.equal(watch.stopName, 'Trg bana');
  assert.equal(watch.direction, 'Sopot');
  assert.equal(watch.language, 'en');
  assert.equal(validWatchRequest({ ...base, language: 'de' }).language, 'hr');
  assert.equal(validWatchRequest({ ...base, direction: undefined }).direction, null);
  for (const bad of [{ minutes: 4 }, { minutes: '5' }, { route: '6; drop' }, { route: '' }, { stopId: '../x' }, { direction: 'x'.repeat(121) }, { tripId: undefined }, { tripId: 'a b' }, { subscription: { endpoint: 'https://evil.example', keys } }]) {
    assert.equal(validWatchRequest({ ...base, ...bad }), null, JSON.stringify(bad));
  }
});

const now = 1_000_000_000_000;
const departures = [
  { route: '6', direction: 'Črnomerec', timestamp: now + 3 * 60_000, source: 'live', type: 'tram', tripId: 't1' },
  { route: '6', direction: 'Sopot', timestamp: now + 4 * 60_000, source: 'scheduled', type: 'tram', tripId: 't2' },
  { route: '6', direction: 'Sopot', timestamp: now + 12 * 60_000, source: 'live', type: 'tram', tripId: 't3' },
];

test('fires only for the watched trip, once it is within the chosen minutes', () => {
  assert.equal(dueDeparture({ tripId: 't1', minutes: 3 }, departures, now), departures[0]);
  assert.equal(dueDeparture({ tripId: 't2', minutes: 5 }, departures, now), departures[1]);
  assert.equal(dueDeparture({ tripId: 't2', minutes: 3 }, departures, now), null);
  // kasniji polazak iste linije ne okida obavijest dok nije sam dovoljno blizu
  assert.equal(dueDeparture({ tripId: 't3', minutes: 10 }, departures, now), null);
  assert.equal(dueDeparture({ tripId: 't3', minutes: 15 }, departures, now), departures[2]);
  assert.equal(dueDeparture({ tripId: 'gone', minutes: 15 }, departures, now), null);
});

test('a watch expires an hour after the expected arrival, at most after its lifetime', () => {
  assert.equal(watchExpiry(now + 10 * 60_000, now).getTime(), now + 70 * 60_000);
  assert.equal(watchExpiry(now + 5 * 3600_000, now).getTime(), now + WATCH_LIFETIME_MS);
});

test('builds the notification text in the chosen language', () => {
  const hr = arrivalMessage({ stopId: 'S1', stopName: 'Trg bana Jelačića', language: 'hr' }, departures[0], now);
  assert.equal(hr.title, 'Tramvaj 6 stiže za 3 min');
  assert.match(hr.body, /^Trg bana Jelačića · smjer Črnomerec · \d{2}:\d{2}$/);
  assert.equal(hr.url, '/?stop=S1');
  const en = arrivalMessage({ stopId: 'S 1', stopName: 'Trg', language: 'en' }, { ...departures[1], timestamp: now + 10_000 }, now);
  assert.equal(en.title, 'Tram 6 is arriving now');
  assert.match(en.body, /\(timetable\)$/);
  assert.equal(en.url, '/?stop=S%201');
});

function fakeCollection(watches) {
  const docs = new Map(watches.map(watch => [watch._id, watch]));
  return {
    docs,
    find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [...docs.values()] }) }) }),
    findOneAndDelete: async ({ _id }) => { const doc = docs.get(_id); docs.delete(_id); return doc ?? null; },
    deleteMany: async ({ endpoint }) => { for (const [id, doc] of docs) if (doc.endpoint === endpoint) docs.delete(id); },
  };
}

test('the worker sends one alert per due watch, keeps the others and drops dead subscriptions', async () => {
  const base = { stopName: 'Trg', language: 'hr', minutes: 5, keys };
  const collection = fakeCollection([
    { _id: 1, endpoint: 'e1', stopId: 'S1', tripId: 't1', ...base },
    { _id: 2, endpoint: 'e1', stopId: 'S1', tripId: 't3', ...base },
    { _id: 3, endpoint: 'gone', stopId: 'S2', tripId: 't1', ...base },
    { _id: 4, endpoint: 'gone', stopId: 'S1', tripId: 't3', ...base },
  ]);
  const sent = [];
  const lookups = [];
  await checkArrivalWatches(async stopId => { lookups.push(stopId); return departures; }, {
    now, collection, send: async (watch, message) => { sent.push([watch._id, message.title]); return watch.endpoint === 'gone' ? 'gone' : 'sent'; }
  });
  assert.deepEqual(lookups, ['S1', 'S2']);
  assert.deepEqual(sent, [[1, 'Tramvaj 6 stiže za 3 min'], [3, 'Tramvaj 6 stiže za 3 min']]);
  // 1 i 3 su poslane i obrisane; 4 je obrisana jer pretplata više ne postoji; 2 čeka
  assert.deepEqual([...collection.docs.keys()], [2]);
});

test('a failed send is logged and does not stop the other watches', async () => {
  const collection = fakeCollection([
    { _id: 1, endpoint: 'e1', stopId: 'S1', tripId: 't1', minutes: 5, language: 'hr', keys },
    { _id: 2, endpoint: 'e2', stopId: 'S1', tripId: 't2', minutes: 5, language: 'hr', keys },
  ]);
  const sent = [];
  const error = console.error; console.error = () => {};
  try {
    await checkArrivalWatches(async () => departures, { now, collection, send: async watch => {
      sent.push(watch._id);
      if (watch._id === 1) throw Object.assign(new Error('push service down'), { statusCode: 503 });
      return 'sent';
    } });
  } finally { console.error = error; }
  assert.deepEqual(sent, [1, 2]);
});
