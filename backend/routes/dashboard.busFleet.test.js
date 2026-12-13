import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import dashboardRoutes from './dashboard.js';

const post = (path, f) => (origin, body, type) => fetch(origin + path, { method: 'POST', headers: { 'Content-Type': type }, body });
const row = (id, rows) => `<div class="inner" data-msgid="${id}">${['garažni broj -- tablica', ...rows].join('<br>')}</div>`;
const page = row('29388', ['101 -- ZG-8924-KK -- MAN Lion&#39;s City NL 323']) + row('29389', ['437 -- ZG-1937-KM -- Mercedes Benz Citaro C2'])
  + row('226485', ['341 -- ZG-3852-JT -- MAN NL 313 LION&#39;S CITY']);

test('the bus fleet import accepts only a forum page, bounded in size, as HTML or text', async t => {
  const saved = process.env.MONGODB_URI;
  delete process.env.MONGODB_URI;
  const app = express();
  app.use('/dashboard', dashboardRoutes);
  const server = await new Promise(resolve => { const started = app.listen(0, '127.0.0.1', () => resolve(started)); });
  t.after(() => { server.close(); if (saved !== undefined) process.env.MONGODB_URI = saved; });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const send = post('/dashboard/bus-fleet');

  assert.equal((await send(origin, '<html>not the topic</html>', 'text/html')).status, 422);
  assert.equal((await send(origin, '<script>alert(1)</script>', 'text/html')).status, 422);
  assert.equal((await send(origin, 'x'.repeat(2 * 1024 * 1024 + 1), 'text/html')).status, 413, 'more than 2 MB is refused');
  const json = await send(origin, JSON.stringify({ html: page }), 'application/json');
  assert.equal(json.status, 422, 'a JSON body is not read as the page');
  const ok = await send(origin, page, 'text/html');
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).count, 3);
});
