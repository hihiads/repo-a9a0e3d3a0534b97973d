import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import AdmZip from 'adm-zip';
import { extractFeed, archiveName } from './gtfsArchive.js';

const archive = files => {
  const zip = new AdmZip();
  for (const [name, text] of Object.entries(files)) zip.addFile(name, Buffer.from(text));
  return { body: Readable.from([zip.toBuffer()]) };
};

test('extracts only the allowed GTFS files and refuses an oversized archive', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gtfs-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const stopTimes = 'trip_id,stop_id\n' + 'T1,S1\n'.repeat(50_000);
  await extractFeed(archive({ 'stops.txt': 'stop_id\nS1\n', 'stop_times.txt': stopTimes, 'notes.txt': 'skip me' }), directory, ['stops.txt', 'stop_times.txt']);
  assert.deepEqual((await readdir(directory)).sort(), ['stop_times.txt', 'stops.txt'], 'the downloaded archive is removed and unlisted files skipped');
  assert.equal(await readFile(join(directory, 'stop_times.txt'), 'utf8'), stopTimes);

  const kept = await mkdtemp(join(tmpdir(), 'gtfs-test-'));
  t.after(() => rm(kept, { recursive: true, force: true }));
  await extractFeed(archive({ 'stops.txt': 'stop_id\nS1\n' }), kept, ['stops.txt'], undefined, true);
  assert.deepEqual((await readdir(kept)).sort(), [archiveName, 'stops.txt'].sort(), 'the archive stays when a copy will be stored');

  const small = await mkdtemp(join(tmpdir(), 'gtfs-test-'));
  t.after(() => rm(small, { recursive: true, force: true }));
  await assert.rejects(extractFeed(archive({ 'stops.txt': 'x'.repeat(10_000) }), small, ['stops.txt'], 100), /too large/);
});
