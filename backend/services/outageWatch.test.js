import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutageWatch, startOutageWatch } from './outageWatch.js';

const minute = 60_000;

// In-memory stand-in for the settings document, the service_outage state and the audit log
function fakeStore({ siteClosed = false, autoClosed = false } = {}) {
  const store = { settings: { siteClosed }, state: autoClosed, audits: [] };
  return {
    store,
    readState: async () => store.state,
    writeState: async value => { store.state = value; },
    readSettings: async () => ({ ...store.settings }),
    saveSettings: async next => { store.settings = { ...next }; },
    audit: async (action, target) => { store.audits.push([action, target]); }
  };
}

function setup(extra = {}) {
  const state = { zet: true, hzpp: true };
  const messages = [];
  const closed = [];
  const check = createOutageWatch({
    services: [
      { name: 'ZET vozni red', critical: true, healthy: () => state.zet },
      { name: 'HŽPP vozni red', healthy: () => state.hzpp }
    ],
    failAfterMs: 10 * minute,
    notify: async message => { messages.push(message); },
    setAutoClosed: async (value, reason) => { closed.push([value, reason]); },
    ...extra
  });
  return { state, messages, closed, check };
}

test('a short outage is not reported and does not close the site', async () => {
  const { state, messages, closed, check } = setup();
  state.zet = false;
  await check(0);
  await check(9 * minute);
  assert.deepEqual(messages, []);
  assert.deepEqual(closed, []);
});

test('a critical outage is reported once and closes the site once', async () => {
  const { state, messages, closed, check } = setup();
  state.zet = false;
  await check(0);
  await check(10 * minute);
  await check(11 * minute);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /ZET vozni red: nema podataka/);
  assert.match(messages[0], /Stranica se zatvara/);
  assert.deepEqual(closed, [[true, 'ZET vozni red']]);
});

test('recovery reports the service and reopens an auto-closed site', async () => {
  const { state, messages, closed, check } = setup();
  state.zet = false;
  await check(0);
  await check(10 * minute);
  state.zet = true;
  await check(12 * minute);
  assert.equal(messages.length, 2);
  assert.match(messages[1], /ZET vozni red: vraćeno/);
  assert.deepEqual(closed, [[true, 'ZET vozni red'], [false, '']]);
});

test('a non-critical outage is reported but never closes the site', async () => {
  const { state, messages, closed, check } = setup();
  state.hzpp = false;
  await check(0);
  await check(10 * minute);
  assert.equal(messages.length, 1);
  assert.doesNotMatch(messages[0], /zatvara/);
  assert.deepEqual(closed, []);
});

test('after a restart, a site closed by the watch is reopened once the service is back', async () => {
  const { closed, check } = setup({ autoClosed: true });
  assert.equal(await check(0), false);
  assert.deepEqual(closed, [[false, '']]);
});

test('a failed close is retried on the next check', async () => {
  let attempts = 0;
  const { state, closed, check } = setup({
    setAutoClosed: async (value, reason) => {
      attempts += 1;
      if (attempts === 1) throw new Error('database down');
      closed.push([value, reason]);
    }
  });
  state.zet = false;
  await check(0);
  await assert.rejects(check(10 * minute), /database down/);
  assert.equal(await check(11 * minute), true);
  assert.deepEqual(closed, [[true, 'ZET vozni red']]);
});

test('a service can have its own limit, and notify gets the service for the outage and the recovery', async () => {
  let live = false;
  const calls = [];
  const check = createOutageWatch({
    services: [{ name: 'ZET vozila uživo', mail: true, failAfterMs: 5 * minute, healthy: () => live }],
    failAfterMs: 10 * minute,
    notify: async (text, service) => { calls.push([text, service.mail]); },
    setAutoClosed: async () => assert.fail('must not close the site')
  });
  await check(0);
  await check(4 * minute);
  assert.equal(calls.length, 0);
  await check(5 * minute);
  await check(9 * minute);
  live = true;
  await check(12 * minute);
  assert.equal(calls.length, 2);
  assert.match(calls[1][0], /vraćeno/);
  assert.deepEqual(calls.map(call => call[1]), [true, true]);
});

test('a critical outage saves the closure, the state and the audit entry, and recovery undoes them', async () => {
  const fake = fakeStore();
  const state = { zet: true };
  const check = await startOutageWatch({
    services: [{ name: 'ZET vozni red', critical: true, healthy: () => state.zet }],
    failAfterMs: 10 * minute,
    notify: async () => {},
    store: fake
  });
  state.zet = false;
  await check(0);
  await check(10 * minute);
  assert.deepEqual(fake.store, { settings: { siteClosed: true }, state: true, audits: [['site.auto-closed', 'ZET vozni red']] });
  state.zet = true;
  await check(12 * minute);
  assert.deepEqual(fake.store, { settings: { siteClosed: false }, state: false, audits: [['site.auto-closed', 'ZET vozni red'], ['site.auto-reopened', '']] });
});

test('after a restart during an outage, the stored closure reopens the site once the service is back', async () => {
  const fake = fakeStore({ siteClosed: true, autoClosed: true });
  const check = await startOutageWatch({
    services: [{ name: 'ZET vozni red', critical: true, healthy: () => true }],
    failAfterMs: 10 * minute,
    notify: async () => {},
    store: fake
  });
  await check(0);
  assert.deepEqual(fake.store, { settings: { siteClosed: false }, state: false, audits: [['site.auto-reopened', '']] });
});

test('after a restart, a site closed by hand stays closed', async () => {
  const fake = fakeStore({ siteClosed: true, autoClosed: false });
  const check = await startOutageWatch({
    services: [{ name: 'ZET vozni red', critical: true, healthy: () => true }],
    failAfterMs: 10 * minute,
    notify: async () => {},
    store: fake
  });
  await check(0);
  await check(20 * minute);
  assert.deepEqual(fake.store, { settings: { siteClosed: true }, state: false, audits: [] });
});
