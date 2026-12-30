import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { publicVehiclePhotos } from './vehiclePhotos.js';

test('photo routes refuse anything but a ZET ID or "cz"/"ri" + fleet number before touching the database', async t => {
  const saved = process.env.MONGODB_URI;
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:9/unreachable';
  const app = express();
  app.use('/photos', publicVehiclePhotos);
  const server = await new Promise(resolve => { const started = app.listen(0, '127.0.0.1', () => resolve(started)); });
  t.after(() => { server.close(); if (saved === undefined) delete process.env.MONGODB_URI; else process.env.MONGODB_URI = saved; });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const revision = '11111111-1111-4111-8111-111111111111';
  for (const id of ['..%2F..%2Fetc%2Fpasswd', 'cz..', 'czz12', 'CZ12', 'cz', '123456789', 'cz123456789', 'ri', 'RI736', 'czri12', 'ri123456789', '%24where', '12%20']) {
    assert.equal((await fetch(`${origin}/photos/${id}`)).status, 404, id);
    assert.equal((await fetch(`${origin}/photos/${id}/${revision}.webp`)).status, 404, id);
  }
  assert.equal((await fetch(`${origin}/photos/554/not-a-revision.webp`)).status, 404);
  assert.equal((await fetch(`${origin}/photos/cz554/${revision}%00.webp`)).status, 404);
});
