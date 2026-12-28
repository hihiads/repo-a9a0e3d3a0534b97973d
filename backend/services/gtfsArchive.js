import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import fetch from 'node-fetch';
import yauzl from 'yauzl';

const MiB = 1024 * 1024;
const redirects = new Set([301, 302, 303, 307, 308]);

export async function fetchFeed(url, { allowedOrigin, maxBytes, headers, timeout = 30_000 }) {
  const signal = AbortSignal.timeout(timeout);
  let destination = new URL(url);
  for (let hop = 0; hop <= 3; hop++) {
    if (destination.protocol !== 'https:' || destination.origin !== allowedOrigin ||
        destination.username || destination.password) {
      throw new Error('GTFS destination is outside the configured HTTPS origin');
    }

    const response = await fetch(destination, { redirect: 'manual', signal, size: maxBytes, headers });
    if (!redirects.has(response.status)) return response;
    const location = response.headers.get('location');
    response.body?.destroy();
    if (!location) throw new Error('GTFS redirect has no destination');
    destination = new URL(location, destination);
  }
  throw new Error('Too many GTFS redirects');
}

/** Bytes passed through, failing once more than `limit` went by. */
export function byteLimit(limit, message) {
  let total = 0;
  return new Transform({
    transform(chunk, _encoding, done) {
      total += chunk.length;
      done(total > limit ? new Error(message) : null, chunk);
    }
  });
}

export const archiveName = '.feed.zip';

/**
 * Writes the allowed GTFS files of the archive in `response` to `directory`, streaming the download and every
 * entry through disk so a large feed (Prague's stop_times is 150 MB) never sits in memory whole.
 * `keepArchive` leaves the zip in the directory as archiveName.
 */
export async function extractFeed(response, directory, allowedFiles, maxArchiveBytes = 64 * MiB, keepArchive = false) {
  const archivePath = join(directory, archiveName);
  await pipeline(response.body, byteLimit(maxArchiveBytes, 'GTFS archive is too large'), createWriteStream(archivePath, { flags: 'wx' }));
  const zip = await new Promise((resolve, reject) =>
    yauzl.open(archivePath, { lazyEntries: true, autoClose: false }, (error, file) => error ? reject(error) : resolve(file)));
  try {
    const files = new Map();
    let totalSize = 0;
    await new Promise((resolve, reject) => {
      zip.on('entry', entry => {
        const size = entry.uncompressedSize;
        if (allowedFiles.includes(entry.fileName)) {
          if (!Number.isSafeInteger(size) || size < 0 || size > 256 * MiB ||
              totalSize + size > 384 * MiB || files.has(entry.fileName)) {
            return reject(new Error('Invalid GTFS archive size or duplicate file'));
          }
          files.set(entry.fileName, entry);
          totalSize += size;
        }
        zip.readEntry();
      });
      zip.once('end', resolve);
      zip.once('error', reject);
      zip.readEntry();
    });
    for (const [name, entry] of files) {
      const input = await new Promise((resolve, reject) =>
        zip.openReadStream(entry, (error, stream) => error ? reject(error) : resolve(stream)));
      // yauzl checks the inflated length against the declared size; the limit also stops a lying header
      await pipeline(input, byteLimit(entry.uncompressedSize, 'GTFS archive entry size mismatch'),
        createWriteStream(join(directory, name), { flags: 'wx' }));
    }
  } finally {
    zip.close();
    if (!keepArchive) await rm(archivePath, { force: true });
  }
}
