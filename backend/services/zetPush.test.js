import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import express from 'express';
import { createZetPush } from './zetPush.js';

const key = 'k'.repeat(40);
async function serve(options, run) {
  const push = createZetPush(options), server = express().use('/zet', push.router).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const post = (path, body, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/zet/${path}`, {
    method: 'POST', body, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-protobuf', ...headers }
  });
  try { await run(push, post); } finally { server.close(); }
}

test('without a key there is nothing to post to, and a short key is refused', async () => {
  await serve({}, async (push, post) => assert.equal((await post('live', 'x')).status, 404));
  assert.throws(() => createZetPush({ key: 'kratak' }));
});

test('live positions need the key, are unpacked, and expire', async t => {
  await serve({ key }, async (push, post) => {
    for (const authorization of ['', 'Bearer krivi', key]) assert.equal((await post('live', 'x', { authorization })).status, 401);
    assert.equal(push.live(), null);
    assert.equal((await post('live', '')).status, 400);
    const sent = await post('live', gzipSync('feed'), { 'content-encoding': 'gzip' });
    assert.deepEqual([sent.status, await sent.text(), push.live().toString()], [200, '', 'feed']);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 95_000 });
    assert.equal(push.live()?.toString(), 'feed', 'one stuck laptop request does not empty the map');
    t.mock.timers.setTime(Date.now() + 30_000);
    assert.equal(push.live(), null);
  });
});

test('ZET news is kept per feed and merged; anything that is not RSS is refused', async () => {
  await serve({ key }, async (push, post) => {
    const rss = title => `<rss><channel><item><title>${title}</title></item></channel></rss>`, send = (path, body) => post('news', body, { 'content-type': 'application/rss+xml', 'x-zet-path': path });
    assert.equal(push.news(), null);
    assert.deepEqual([(await send('/a', '<html></html>')).status, push.news()], [400, null]);
    for (const [path, title] of [['/a', 'staro'], ['/a', 'novo'], ['/b', 'drugo']]) assert.equal((await send(path, rss(title))).status, 204);
    assert.deepEqual(push.news().map(({ title }) => title), ['novo', 'drugo']);
  });
});

test('a timetable is stored, announced and reported back; a bad one leaves the old one', async () => {
  let loads = 0;
  await serve({ key, onSchedule: () => loads++, maxArchive: 10 }, async (push, post) => {
    const labels = { 'content-type': 'application/zip', 'x-zet-etag': 'W/"a-1"', 'x-zet-last-modified': 'Mon, 21 Dec 2026 09:54:55 GMT' };
    assert.equal((await post('schedule', 'zip', { 'content-type': 'application/zip' })).status, 400);
    assert.equal((await post('schedule', 'zip', labels)).status, 204);
    const big = await post('schedule', 'x'.repeat(11), { ...labels, 'x-zet-etag': 'W/"b"' }).catch(() => null);
    assert.ok(!big || big.status === 400);
    const stored = push.schedule();
    assert.equal(Buffer.concat(await stored.body.toArray()).toString(), 'zip');
    assert.deepEqual([stored.headers.get('etag'), stored.headers.get('content-length'), loads], ['W/"a-1"', '3', 1]);
    assert.equal(await (await post('live', 'feed')).text(), 'W/"a-1"');
  });
});

test('the learned table is kept, and a broken one does not replace it', async () => {
  await serve({ key }, async (push, post) => {
    const send = body => post('learned', gzipSync(JSON.stringify(body)), { 'content-type': 'application/json', 'content-encoding': 'gzip' });
    assert.equal(push.learned(), null);
    assert.equal((await send({ trust: 1, report: { day: '2027-01-04', before: 80, after: 70, samples: 9 }, roads: {} })).status, 204);
    assert.equal((await send({ trust: 1 })).status, 400);
    assert.equal(push.learned().report.after, 70);
  });
});
