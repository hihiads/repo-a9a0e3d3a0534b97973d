import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHzppQuery, createHzppCache, hzppReply, maxHzppResponseBytes } from './hzppProxy.js';

const journey = { lang: 'hr', deviceType: 'WEB', clientUICOperatorCode: '1178', from: '1', to: '25', startTime: '2026-11-30T08:15:00', trainClass: '2', benefit: '1', countForBenefit: '1' };

test('accepts the exact parameters the HŽPP frontend sends', () => {
  const { query, error } = buildHzppQuery({ ...journey, transportChanges: 'DIRECT' }, '/journeys-with-details/busInfo');
  assert.equal(error, undefined);
  assert.equal(query.get('startTime'), '2026-11-30T08:15:00');
  assert.equal(query.get('transportChanges'), 'DIRECT');
  assert.equal(buildHzppQuery({ lang: 'hr', deviceType: 'WEB' }, '/stations').query.toString(), 'lang=hr&deviceType=WEB');
});

test('ignores unknown parameters and rejects malformed or repeated ones', () => {
  const { query } = buildHzppQuery({ ...journey, evil: 'x', __proto__: { from: '9' } }, '/journeys-with-details/busInfo');
  assert.equal(query.has('evil'), false);
  for (const bad of [
    { lang: 'hr\r\nX-Injected: 1' }, { lang: '<b>' }, { lang: ['hr', 'en'] }, { from: '1 OR 1=1' },
    { startTime: '2026-11-30' }, { deviceType: 'web' }, { transportChanges: 'direct;rm' }
  ]) {
    assert.ok(buildHzppQuery({ ...journey, ...bad }, '/journeys-with-details/busInfo').error, JSON.stringify(bad));
  }
});

test('journey search requires origin, destination and start time', () => {
  assert.ok(buildHzppQuery({ lang: 'hr', from: '1', to: '2' }, '/journeys-with-details/busInfo').error);
  assert.ok(buildHzppQuery({}, '/journeys-with-details/busInfo').error);
});

test('only JSON replies are forwarded; HTML and oversized bodies become a generic error', () => {
  assert.deepEqual(hzppReply(200, 'application/json; charset=utf-8', '{"ok":1}'), { status: 200, body: '{"ok":1}' });
  assert.deepEqual(hzppReply(404, 'application/problem+json', '{}'), { status: 404, body: '{}' });
  assert.equal(hzppReply(503, 'application/json', '{}').status, 502);
  const html = hzppReply(200, 'text/html; charset=utf-8', '<script>alert(1)</script>');
  assert.equal(html.status, 502);
  assert.equal(html.body, undefined);
  assert.equal(hzppReply(400, 'text/html', '<h1>Bad</h1>').status, 400);
  assert.equal(hzppReply(200, undefined, '{}').status, 502);
  assert.equal(hzppReply(200, 'application/json', 'x'.repeat(maxHzppResponseBytes + 1)).status, 502);
});

test('the same question reaches HŽPP once, failures are not kept, and a flood stops at the limit', async () => {
  let now = 1e6, asked = 0, reply = { status: 200, body: '[]' };
  const ask = createHzppCache(async () => { asked++; return reply; }, { perMinute: 3, clock: () => now });
  await Promise.all([ask('/a', 30_000), ask('/a', 30_000)]);
  assert.equal(asked, 1);
  now += 31_000;
  reply = { status: 502, json: {} };
  await ask('/a', 30_000);
  await ask('/a', 30_000);
  assert.equal(asked, 3);
  assert.equal(ask('/b', 30_000), null);
  now += 60_000;
  assert.ok(ask('/b', 30_000));
});
