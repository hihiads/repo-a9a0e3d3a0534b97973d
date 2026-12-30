import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { publicVehiclePhotos, vehiclePhotoUploads } from './vehiclePhotos.js';

test('bounds and verifies photo uploads, publishes sanitized images and prevents contributor overwrites', async t => {
  process.env.MONGODB_URI = 'mongodb://127.0.0.1/fixture';
  const records = new Map();
  const collection = {
    findOne: async filter => records.get(filter._id) ?? null,
    deleteOne: async filter => records.delete(filter._id),
    insertOne: async row => {
      if (records.has(row._id)) throw Object.assign(new Error('Duplicate'), { code: 11000 });
      records.set(row._id, row);
    },
    replaceOne: async (filter, row) => records.set(filter._id, row)
  };
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: 1 });
  mongoose.connection.db = { collection: name => name === 'dashboard_audit' ? { insertOne: async () => {} } : collection };

  const app = express();
  app.use(express.json());
  app.use('/photos', publicVehiclePhotos);
  app.use('/uploads', (req, res, next) => {
    const owner = req.get('x-fixture-owner');
    if (!owner) return res.sendStatus(401);
    req.adminSessionKey = owner;
    res.locals.adminRole = owner === 'admin' ? 'admin' : 'rare-vehicles';
    next();
  }, vehiclePhotoUploads);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const send = (path, method, owner, body) => fetch(origin + path, {
    method,
    headers: {
      ...(owner && { 'x-fixture-owner': owner }),
      'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json'
    },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body)
  });
  const start = (owner, bytes, model = 'Test model') => send('/uploads', 'POST', owner, { id: '554', model, bytes });
  assert.equal((await start(null, 10)).status, 401);
  assert.equal((await start('contributor', 1_000_000_001)).status, 413);
  const biggest = await start('contributor', 1_000_000_000);
  assert.equal(biggest.status, 201);
  const { token: biggestToken } = await biggest.json();
  assert.equal((await send(`/uploads/${biggestToken}`, 'DELETE', 'contributor')).status, 204);

  const invalid = Buffer.from('not an image');
  const { token: invalidToken } = await (await start('contributor', invalid.length)).json();
  assert.equal((await send(`/uploads/${invalidToken}/0`, 'PUT', 'contributor', invalid)).status, 422);

  const original = await sharp({ create: { width: 25, height: 20, channels: 3, background: '#aabbcc' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const { token } = await (await start('contributor', original.length)).json();
  assert.equal((await send(`/uploads/${token}/finish`, 'POST', 'contributor')).status, 409);
  assert.equal((await send(`/uploads/${token}/0`, 'PUT', 'another-session', original)).status, 404);
  assert.equal((await send(`/uploads/${token}/1`, 'PUT', 'contributor', original)).status, 409);
  assert.equal((await send(`/uploads/${token}/0`, 'PUT', 'contributor', original)).status, 204);
  assert.equal((await send(`/uploads/${token}/finish`, 'POST', 'contributor')).status, 201);

  assert.equal((await fetch(`${origin}/photos/555`)).status, 404);
  const metadata = await (await fetch(`${origin}/photos/554`)).json();
  assert.equal(metadata.model, 'Test model');
  assert.equal(metadata.data, undefined);
  const response = await fetch(`${origin}/photos/554/${metadata.revision}.webp`);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  const photo = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.equal(photo.format, 'webp');
  assert.equal(photo.exif, undefined);
  assert.equal(photo.width, 20);
  assert.equal((await start('contributor', original.length)).status, 409);

  const addAsAdmin = async model => {
    const response = await start('admin', original.length, model);
    if (response.status !== 201) return response.status;
    const { token: adminToken } = await response.json();
    await send(`/uploads/${adminToken}/0`, 'PUT', 'admin', original);
    return (await send(`/uploads/${adminToken}/finish`, 'POST', 'admin')).status;
  };
  assert.equal(await addAsAdmin('Second'), 201);
  assert.equal(records.get('554').model, 'Second');
  const both = await (await fetch(`${origin}/photos/554`)).json();
  assert.equal(both.revisions.length, 2);
  assert.equal(both.revision, metadata.revision);
  assert.equal((await fetch(`${origin}/photos/554/${both.revisions[1]}.webp`)).status, 200);

  assert.equal((await send(`/uploads/photos/554/${metadata.revision}`, 'DELETE', 'contributor')).status, 403);
  assert.equal((await send(`/uploads/photos/554/${metadata.revision}`, 'DELETE', 'admin')).status, 204);
  assert.equal((await fetch(`${origin}/photos/554/${metadata.revision}.webp`)).status, 404);
  assert.deepEqual((await (await fetch(`${origin}/photos/554`)).json()).revisions, [both.revisions[1]]);

  for (let count = 1; count < 6; count++) assert.equal(await addAsAdmin('Full'), 201);
  assert.equal(await addAsAdmin('Too many'), 409);

  // Prague vehicles use "cz" + fleet number, kept apart from the ZET ID with the same digits
  const pragueStart = await send('/uploads', 'POST', 'admin', { id: 'cz554', model: 'Škoda 15T', bytes: original.length });
  assert.equal(pragueStart.status, 201);
  const { token: pragueToken } = await pragueStart.json();
  await send(`/uploads/${pragueToken}/0`, 'PUT', 'admin', original);
  assert.equal((await send(`/uploads/${pragueToken}/finish`, 'POST', 'admin')).status, 201);
  assert.equal((await (await fetch(`${origin}/photos/cz554`)).json()).model, 'Škoda 15T');
  assert.equal(records.get('554').model, 'Full', 'the ZET vehicle 554 is untouched');
  // Rijeka buses use "ri" + garage number
  const { token: rijekaToken } = await (await send('/uploads', 'POST', 'admin', { id: 'ri554', model: 'Conecto', bytes: original.length })).json();
  await send(`/uploads/${rijekaToken}/0`, 'PUT', 'admin', original);
  assert.equal((await send(`/uploads/${rijekaToken}/finish`, 'POST', 'admin')).status, 201);
  assert.equal((await (await fetch(`${origin}/photos/ri554`)).json()).model, 'Conecto');
  assert.equal(records.get('cz554').model, 'Škoda 15T');
  assert.equal((await send('/uploads', 'POST', 'admin', { id: 'xx554', model: 'x', bytes: 10 })).status, 400);

  // A record saved before several photos per vehicle is still served and extended
  const legacyRevision = '00000000-0000-4000-8000-000000000000';
  records.set('600', { _id: '600', model: 'Legacy', revision: legacyRevision, data: Buffer.from('legacy') });
  assert.deepEqual(await (await fetch(`${origin}/photos/600`)).json(), { model: 'Legacy', revision: legacyRevision, revisions: [legacyRevision] });
  assert.equal(await (await fetch(`${origin}/photos/600/${legacyRevision}.webp`)).text(), 'legacy');
  const legacyStart = await send('/uploads', 'POST', 'admin', { id: '600', model: 'Legacy', bytes: original.length });
  const { token: legacyToken } = await legacyStart.json();
  await send(`/uploads/${legacyToken}/0`, 'PUT', 'admin', original);
  assert.equal((await send(`/uploads/${legacyToken}/finish`, 'POST', 'admin')).status, 201);
  assert.equal(records.get('600').photos.length, 2);
  assert.equal(records.get('600').photos[0].revision, legacyRevision);
});
