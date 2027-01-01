import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createTrustProxy, visitorFromTunnel } from '../config/trustProxy.js';
import { createShield } from './shield.js';

async function serve(options, run) {
  const sent = [], shield = createShield({ notify: text => sent.push(text), timer: false, ...options }), app = express();
  app.set('trust proxy', createTrustProxy(1));
  app.use(visitorFromTunnel, shield.guard);
  app.get('/ip', (req, res) => res.send(req.ip));
  app.get('/plan', shield.spare, (req, res) => res.send('put'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const get = (path, headers) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers });
  try { await run({ shield, sent, get }); } finally { server.close(); }
}

test('a visitor with a Cloudflare address (WARP) cannot pretend to be someone else', () => serve({}, async ({ get }) => {
  const warp = '104.28.1.2';
  for (const fake of ['203.0.113.1', '203.0.113.2']) {
    const answer = await get('/ip', { 'cf-connecting-ip': warp, 'x-forwarded-for': `${fake}, ${warp}` });
    assert.equal(await answer.text(), warp);
  }
}));

test('an address that floods is refused for ten minutes, others are not, and one mail is sent', async () => {
  let now = 1_800_000_000_000;
  await serve({ perMinute: 5, now: () => now }, async ({ shield, sent, get }) => {
    const ask = ip => get('/ip', { 'cf-connecting-ip': ip }).then(({ status }) => status);
    for (let i = 0; i < 5; i++) assert.equal(await ask('198.51.100.1'), 200);
    assert.equal(await ask('198.51.100.1'), 429);
    assert.equal(await ask('198.51.100.2'), 200);
    now += 60_000;
    assert.equal(await ask('198.51.100.1'), 429);
    assert.deepEqual(shield.status(), { requestsLastMinute: 7, blocked: 1, overloaded: false });
    now += 10 * 60_000;
    assert.equal(await ask('198.51.100.1'), 200);
    assert.equal(sent.length, 1);
  });
});

test('costly pages pause only when the server is both slow and busy', () => serve({ perMinute: 1000 }, async ({ shield, sent, get }) => {
  shield.check(900); shield.check(900);
  assert.equal((await get('/plan')).status, 200);
  for (let round = 0; round < 2; round++) {
    await Promise.all(Array.from({ length: 50 }, () => get('/ip')));
    shield.check(900);
  }
  assert.equal((await get('/plan')).status, 503);
  assert.equal((await get('/ip')).status, 200);
  for (let i = 0; i < 4; i++) shield.check(10);
  assert.equal((await get('/plan')).status, 200);
  assert.equal(sent.length, 1);
}));

test('the last allowed request still passes', () => serve({ perMinute: 3 }, async ({ get }) => {
  const answers = [];
  for (let i = 0; i < 4; i++) answers.push((await get('/ip')).status);
  assert.deepEqual(answers, [200, 200, 200, 429]);
}));

test('one IPv6 household counts as one visitor, another is separate', () => serve({ perMinute: 2 }, async ({ get }) => {
  const ask = ip => get('/ip', { 'cf-connecting-ip': ip }).then(({ status }) => status);
  assert.deepEqual([await ask('2a05:4f46::1'), await ask('2a05:4f46::2'), await ask('2a05:4f46::3'), await ask('2a05:4f47::1')], [200, 200, 429, 200]);
}));

test('a nonsense visitor address is ignored', () => serve({}, async ({ get }) => {
  const answer = await get('/ip', { 'cf-connecting-ip': '<script>' });
  assert.equal(answer.status, 200);
  assert.match(await answer.text(), /127\.0\.0\.1/);
}));

test('a mail that cannot be sent does not stop the defence', () => serve({ perMinute: 1, notify: () => { throw new Error('mail'); } }, async ({ get }) => {
  await get('/ip');
  assert.equal((await get('/ip')).status, 429);
  assert.equal((await get('/ip')).status, 429);
}));

test('a refused visitor is told when to return', () => serve({ perMinute: 1 }, async ({ get }) => {
  await get('/ip');
  const { headers } = await get('/ip');
  assert.equal(headers.get('retry-after'), '600');
  assert.equal(headers.get('cache-control'), 'no-store');
}));
