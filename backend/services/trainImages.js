// Crteži vozila s HŽPP Livea. Svaki od izvora tražimo jednom, jedan po jedan, i trajno ga čuvamo na disku.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readBytes } from './trains.js';

const PAUSE = 60_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export function createTrainImages(directory, { readImage = id => readBytes(`/images/${id}`), gap = 250, clock = Date.now } = {}) {
  const known = new Map();
  let last = Promise.resolve(), pausedUntil = 0;

  async function load(id, file) {
    if (await readFile(file).then(() => true, () => false)) return file;
    const job = last.then(async () => {
      if (clock() < pausedUntil) throw new Error('stanka nakon greške');
      const image = await readImage(id);
      if (!image.subarray(0, 4).equals(PNG)) throw new Error('nije PNG');
      await mkdir(directory, { recursive: true });
      await writeFile(`${file}.tmp`, image);
      await rename(`${file}.tmp`, file);
      return file;
    });
    last = job.catch(() => {}).then(() => new Promise(resolve => { setTimeout(resolve, gap); }));
    return job;
  }

  /** Datoteka sa slikom, ili null kad je nema. "fallback" je crtež s natpisom da slike nema, pa ga ne prikazujemo. */
  return async id => {
    if (!/^[\w-]{1,40}$/.test(id) || id === 'fallback') return null;
    if (!known.has(id)) known.set(id, load(id, join(directory, `${id}.png`)).catch(error => {
      if (error.status === 404) return null; // pamtimo do ponovnog pokretanja
      if (clock() >= pausedUntil) { pausedUntil = clock() + PAUSE; console.error('[Vlakovi] slika', error.message); }
      known.delete(id);
      return null;
    }));
    return known.get(id);
  };
}
