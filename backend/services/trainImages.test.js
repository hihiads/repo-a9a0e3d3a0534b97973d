import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createTrainImages } from './trainImages.js';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]);

test('each picture is downloaded once, one at a time, kept on disk, and failures pause the source', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'train-images-')), asked = [];
  let active = 0, now = 0, reply = png;
  const readImage = async id => {
    assert.equal(++active, 1, 'one request at a time');
    asked.push(id);
    await new Promise(resolve => { setTimeout(resolve, 2); });
    active--;
    if (id === 'gone') throw Object.assign(new Error('HTTP 404'), { status: 404 });
    return reply;
  };
  try {
    const image = createTrainImages(directory, { readImage, gap: 0, clock: () => now });
    const [first] = await Promise.all([image('7503'), image('7503'), image('710-b')]);
    assert.deepEqual(asked, ['7503', '710-b']);
    assert.deepEqual(await readFile(first), png);
    assert.deepEqual(await Promise.all(['fallback', '../../etc/passwd', '', 'a.b'].map(image)), [null, null, null, null]);
    assert.deepEqual([await image('gone'), await image('gone')], [null, null]);
    assert.equal(asked.length, 3, 'nothing invalid reaches the source and a missing picture is asked for once');
    reply = Buffer.from('<html>');
    assert.equal(await image('1'), null);
    reply = png;
    assert.equal(await image('2'), null, 'paused after a failure');
    assert.equal(asked.length, 4);
    now = 61_000;
    assert.ok(await image('1'));
    assert.deepEqual((await readdir(directory)).sort(), ['1.png', '710-b.png', '7503.png']);
    await createTrainImages(directory, { readImage, gap: 0 })('7503');
    assert.equal(asked.length, 5, 'a restart reads the saved pictures');
  } finally { await rm(directory, { recursive: true }); }
});
