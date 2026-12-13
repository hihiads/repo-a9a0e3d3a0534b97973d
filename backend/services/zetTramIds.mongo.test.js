// The tram-ID migration against a real MongoDB, through the same code the server runs on start.
//
//   docker run -d --rm --name tram-test-mongo -p 27018:27017 mongo:7.0
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27018 node --test backend/services/zetTramIds.mongo.test.js
//
// Each run uses its own database and drops it afterwards. Skipped when TEST_MONGODB_URI is not set.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';

const baseUri = process.env.TEST_MONGODB_URI;
const skip = !baseUri && 'set TEST_MONGODB_URI to a MongoDB server';
let mongoose, db, migrateStoredTramIds, migrateTramIds, listRareVehicles, markRareVehicles, User, server, photosUrl;

const tramPhoto = randomBytes(2048);
const busPhoto = randomBytes(1024);
const quiet = { info() {}, warn() {} };

before(async () => {
  if (skip) return;
  const url = new URL(baseUri);
  url.pathname = `/transit_tram_ids_${Date.now()}_${randomBytes(3).toString('hex')}`;
  process.env.MONGODB_URI = url.href;
  mongoose = (await import('mongoose')).default;
  ({ migrateStoredTramIds, migrateTramIds } = await import('./zetTramIds.js'));
  ({ listRareVehicles, markRareVehicles } = await import('./dashboard.js'));
  User = (await import('../models/User.js')).default;
  const { connectDatabase } = await import('../config/database.js');
  await connectDatabase();
  db = mongoose.connection.db;

  // The public photo routes, served the way the app serves them.
  const express = (await import('express')).default;
  const { publicVehiclePhotos } = await import('../routes/vehiclePhotos.js');
  const app = express().use('/vehicle-photos', publicVehiclePhotos);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  photosUrl = `http://127.0.0.1:${server.address().port}/vehicle-photos`;
});

after(async () => {
  if (skip) return;
  server?.close();
  await db?.dropDatabase();
  await mongoose?.disconnect();
});

async function seed() {
  await db.dropDatabase();
  await db.collection('dashboard_rare_vehicles').insertMany([
    { _id: '482', type: 'tram', model: 'Tatra T4YU', garageNumber: '482', source: '', rare: true },
    { _id: '2234', type: 'tram', model: 'Crotram TMK 2200', garageNumber: '', source: '', rare: false },
    { _id: '10341', type: 'tram', model: 'Tatra KT4YU', garageNumber: '341', source: '', rare: true },
    { _id: '22105', type: 'tram', model: 'Crotram TMK 2200', garageNumber: '', source: '', rare: true },
    { _id: '382', type: 'bus', model: "MAN NL 323 LION'S CITY", garageNumber: '382', source: 'https://autobusi.org/forum/index.php?topic=3819.0', rare: true }
  ]);
  // Users through the real model, so the follow list has its production shape and index.
  await User.init();
  const user = (email, follows) => ({ email, password: 'x'.repeat(60), emailVerified: true, rareVehicleFollows: follows });
  await User.collection.insertMany([
    user('a@example.org', [{ vehicleId: '482', language: 'hr' }, { vehicleId: '382', language: 'hr' }]),
    user('b@example.org', [{ vehicleId: '482', language: 'en' }, { vehicleId: '10482', language: 'en' }]),
    user('c@example.org', [{ vehicleId: '382', language: 'hr' }])
  ]);
  await db.collection('dashboard_vehicle_photos').insertMany([
    { _id: '482', model: 'Tatra T4YU', revision: '11111111-1111-4111-8111-111111111111', data: tramPhoto },
    { _id: '382', model: "MAN NL 323 LION'S CITY", revision: '22222222-2222-4222-8222-222222222222', data: busPhoto }
  ]);
}
const ids = async name => (await db.collection(name).find({}, { projection: { _id: 1 } }).toArray()).map(doc => doc._id).sort();
const followsOf = async email => (await User.findOne({ email }).select('+rareVehicleFollows').lean()).rareVehicleFollows
  .map(({ vehicleId, language }) => ({ vehicleId, language }));

test('moves rare trams, followers and tram photos in a real MongoDB, as on server start', { skip }, async () => {
  await seed();
  const moved = await migrateStoredTramIds();
  assert.deepEqual(moved, { rareVehicles: 2, follows: 2, photos: 1, skipped: [] });

  assert.deepEqual(await ids('dashboard_rare_vehicles'), ['102234', '10341', '10482', '22105', '382']);
  const rare = await db.collection('dashboard_rare_vehicles').findOne({ _id: '10482' });
  assert.deepEqual(rare, { _id: '10482', type: 'tram', model: 'Tatra T4YU', garageNumber: '482', source: '', rare: true });
  assert.equal((await db.collection('dashboard_rare_vehicles').findOne({ _id: '102234' })).rare, false);

  assert.deepEqual(await followsOf('a@example.org'), [{ vehicleId: '10482', language: 'hr' }, { vehicleId: '382', language: 'hr' }]);
  assert.deepEqual(await followsOf('b@example.org'), [{ vehicleId: '10482', language: 'en' }]);
  assert.deepEqual(await followsOf('c@example.org'), [{ vehicleId: '382', language: 'hr' }]);
  assert.equal(await User.countDocuments({ 'rareVehicleFollows.vehicleId': '482' }), 0);

  assert.deepEqual(await ids('dashboard_vehicle_photos'), ['10482', '382']);
  const photo = await db.collection('dashboard_vehicle_photos').findOne({ _id: '10482' });
  assert.ok(Buffer.from(photo.data.buffer).equals(tramPhoto), 'tram photo bytes are unchanged');
  assert.ok(Buffer.from((await db.collection('dashboard_vehicle_photos').findOne({ _id: '382' })).data.buffer).equals(busPhoto));

  // A second start changes nothing.
  assert.deepEqual(await migrateStoredTramIds(), { rareVehicles: 0, follows: 0, photos: 0, skipped: [] });
});

test('after the move the app matches tram 10482 and bus 482 correctly', { skip }, async () => {
  await seed();
  await migrateStoredTramIds();
  assert.deepEqual((await listRareVehicles()).map(row => row._id), ['102234', '10341', '10482', '22105', '382']);

  // Live vehicles as the ZET feed sends them.
  const live = [
    { zetId: '10482', type: 'tram', line: '4', lastUpdate: Date.now() },
    { zetId: '482', type: 'bus', line: '268', lastUpdate: Date.now() },
    { zetId: '382', type: 'bus', line: '109', lastUpdate: Date.now() }
  ];
  await markRareVehicles(live);
  assert.equal(live[0].rare, true);
  assert.equal(live[0].model, 'Tatra T4YU');
  assert.equal(live[1].rare, undefined, 'bus 482 is not mistaken for the rare tram');
  assert.equal(live[2].model, "MAN NL 323 LION'S CITY");
  const sighting = (await db.collection('dashboard_rare_vehicles').findOne({ _id: '10482' })).sighting;
  assert.equal(sighting.line, '4');

  // The public photo routes serve the tram photo under 10482, and nothing under the bus number 482.
  assert.equal((await fetch(`${photosUrl}/482`)).status, 404);
  const meta = await (await fetch(`${photosUrl}/10482`)).json();
  assert.deepEqual(meta, { model: 'Tatra T4YU', revision: '11111111-1111-4111-8111-111111111111', revisions: ['11111111-1111-4111-8111-111111111111'] });
  const image = await fetch(`${photosUrl}/10482/${meta.revision}.webp`);
  assert.equal(image.status, 200);
  assert.ok(Buffer.from(await image.arrayBuffer()).equals(tramPhoto));
  assert.equal((await (await fetch(`${photosUrl}/382`)).json()).model, "MAN NL 323 LION'S CITY");
});

test('two servers starting at once move each record exactly once', { skip }, async () => {
  await seed();
  const runs = await Promise.all([migrateTramIds(db, quiet), migrateTramIds(db, quiet), migrateTramIds(db, quiet)]);
  for (const run of runs) assert.deepEqual(run.skipped, []);
  assert.deepEqual(await ids('dashboard_rare_vehicles'), ['102234', '10341', '10482', '22105', '382']);
  assert.deepEqual(await ids('dashboard_vehicle_photos'), ['10482', '382']);
  assert.deepEqual(await followsOf('a@example.org'), [{ vehicleId: '10482', language: 'hr' }, { vehicleId: '382', language: 'hr' }]);
  assert.deepEqual(await followsOf('b@example.org'), [{ vehicleId: '10482', language: 'en' }]);
});

test('keeps both records and reports the conflict when 10… already holds another vehicle', { skip }, async () => {
  await seed();
  await db.collection('dashboard_rare_vehicles').insertOne({ _id: '10482', type: 'tram', model: 'Nešto drugo', garageNumber: '', source: '', rare: true });
  const warnings = [];
  const moved = await migrateTramIds(db, { info() {}, warn: message => warnings.push(message) });
  assert.deepEqual(moved.skipped, ['rare 482: 10482 already holds another vehicle']);
  assert.deepEqual(warnings, ['[Tram IDs] skipped rare 482: 10482 already holds another vehicle']);
  assert.equal((await db.collection('dashboard_rare_vehicles').findOne({ _id: '482' })).model, 'Tatra T4YU');
  assert.equal((await db.collection('dashboard_rare_vehicles').findOne({ _id: '10482' })).model, 'Nešto drugo');
  // Followers of the unmoved entry keep following it.
  assert.deepEqual(await followsOf('a@example.org'), [{ vehicleId: '482', language: 'hr' }, { vehicleId: '382', language: 'hr' }]);
});
