import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLeaveAlerts, decide, leaveMessage, nextArrival, newLeaveAlert, validLeaveAlert } from './leaveAlerts.js';

const midnight = date => Date.UTC(date.year, date.month - 1, date.day);
const parts = time => { const date = new Date(time); return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }; };
const calendar = { dateParts: parts, addDays: (date, days) => parts(midnight(date) + days * 86_400_000), epoch: (date, seconds) => midnight(date) + seconds * 1000 };
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) } };
const body = { subscription, from: { lat: 45.812345, lon: 15.977777 }, to: { lat: 45.77, lon: 15.94 }, name: 'Škola', arriveBy: '08:00', days: [1, 2, 3, 4, 5] };
const monday = (hour, minute) => Date.UTC(2027, 0, 11, hour, minute);
const journey = (leaveAt, extra = {}) => ({ leaveAt, arriveAt: leaveAt + 30 * 60_000, legs: [{ kind: 'walk' }, { kind: 'ride', type: 'tram', line: '6', from: { name: 'Trg' }, departAt: leaveAt + 6 * 60_000, delaySeconds: null, ...extra }] });

test('request validation rounds the home location and rejects bad input', () => {
  const alert = validLeaveAlert(body);
  assert.deepEqual(alert.from, { lat: 45.812, lon: 15.978 });
  assert.equal(validLeaveAlert({ ...body, arriveBy: '25:00' }), null);
  assert.equal(validLeaveAlert({ ...body, days: [8] }), null);
  assert.equal(validLeaveAlert({ ...body, days: [] }), null);
  assert.equal(validLeaveAlert({ ...body, subscription: { endpoint: 'https://evil.example/x' } }), null);
});

test('next arrival skips weekends and finished days', () => {
  const alert = validLeaveAlert(body);
  assert.equal(nextArrival(alert, monday(6, 0), calendar).key, '2027-01-11');
  assert.equal(nextArrival({ ...alert, doneDay: '2027-01-11' }, monday(6, 0), calendar).key, '2027-01-12');
  assert.equal(nextArrival(alert, Date.UTC(2027, 0, 15, 9, 0), calendar).key, '2027-01-18');
  assert.equal(newLeaveAlert({ ...alert, days: [], date: '2027-01-10' }, monday(6, 0), calendar), null);
});

test('sends once when it is time to leave, and explains when the traveller will be late', async () => {
  const alert = { ...newLeaveAlert(validLeaveAlert(body), monday(6, 0), calendar), _id: 'x' };
  const arrival = nextArrival(alert, monday(7, 0), calendar);
  const early = await decide(alert, arrival, async () => ({ journeys: [journey(monday(7, 24))] }), monday(7, 0));
  assert.equal(early.leaveAt, monday(7, 24));
  assert.ok(early.checkAt > monday(7, 0) && early.checkAt <= monday(7, 19));
  const due = await decide(alert, arrival, async () => ({ journeys: [journey(monday(7, 24), { delaySeconds: 240 })] }), monday(7, 20));
  assert.equal(due.message.title, 'Kreni za 4 min: tramvaj 6 u 08:30');
  assert.match(due.message.body, /sa stanice Trg · kasni 4 min · Škola, dolazak 08:54/);
  const missed = await decide({ ...alert, leaveAt: monday(7, 24) }, arrival, async request => ({ journeys: request.mode === 'now' ? [journey(monday(7, 35))] : [] }), monday(7, 25));
  assert.match(missed.message.body, /Nećeš stići/);
  assert.match(leaveMessage({ ...alert, language: 'en' }, journey(monday(7, 0)), monday(7, 0)).title, /^Leave now: tram 6 at/);
});

test('worker marks the day done before sending', async () => {
  const stored = { ...newLeaveAlert(validLeaveAlert(body), monday(6, 0), calendar), _id: 'x' };
  const sent = [];
  const collection = {
    find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [{ ...stored }] }) }) }),
    updateOne: async (filter, { $set }) => {
      if (filter.doneDay && stored.doneDay === filter.doneDay.$ne) return { modifiedCount: 0 };
      Object.assign(stored, $set);
      return { modifiedCount: 1 };
    }
  };
  const options = { now: monday(7, 20), collection, send: async (_, message) => { assert.equal(stored.doneDay, '2027-01-11'); sent.push(message); return 'sent'; } };
  await checkLeaveAlerts(async () => ({ journeys: [journey(monday(7, 24))] }), calendar, options);
  assert.equal(sent.length, 1);
  assert.equal(stored.checkAt.getTime(), monday(8, 1));
});
