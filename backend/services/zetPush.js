import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { byteLimit } from './gtfsArchive.js';
import { readLearned } from './learnedRoads.js';
import { mergeZetNews, parseZetNews } from './zetNews.js';

const digest = text => createHash('sha256').update(text).digest();
// Zahtjev s laptopa ponekad zapne pa 80-90 s nema novih podataka; dotad vozila voze po procjeni
const LIVE_MS = 120_000;
export const scheduleUrl = 'https://www.zet.hr/gtfs-scheduled/latest';

/**
 * ZET odgovara samo hrvatskim mrežama, pa računalo u Hrvatskoj (deploy/laptop.sh) šalje njegove javne datoteke ovamo.
 * Bez ključa od barem 32 znaka prijem ne postoji.
 */
export function createZetPush({ key, onSchedule, maxArchive = 64 * 1024 * 1024 }) {
  const router = express.Router();
  const news = new Map(); // adresa ZET-ova RSS-a -> obavijesti
  let liveCopy = null, archive = null, receiving = false, learned = null;
  const push = {
    router,
    /** ZET-ove obavijesti; null dok ih laptop ne pošalje */
    news: () => news.size ? mergeZetNews([...news.values()]) : null,
    /** Što je računalo noću naučilo o brzini vožnje (learnedRoads.js); null dok ne stigne */
    learned: () => learned,
    live: () => liveCopy && Date.now() - liveCopy.at < LIVE_MS ? liveCopy.bytes : null,
    /** Zadnji poslani vozni red u obliku odgovora na fetchFeed(scheduleUrl) */
    schedule: () => archive && { ok: true, status: 200, url: scheduleUrl, headers: archive.headers, body: createReadStream(archive.path) }
  };
  if (!key) return push;
  if (key.length < 32) throw new Error('ZET_PUSH_KEY mora imati barem 32 znaka');

  const expected = digest(`Bearer ${key}`);
  router.use(rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!timingSafeEqual(digest(req.get('authorization') ?? ''), expected)) return res.sendStatus(401);
    next();
  });
  // Odgovor je oznaka voznog reda koji server ima: kad se razlikuje od ZET-ove, laptop šalje novi
  router.post('/live', express.raw({ type: 'application/x-protobuf', limit: '8mb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.sendStatus(400);
    liveCopy = { bytes: req.body, at: Date.now() };
    res.type('text/plain').send(archive?.headers.get('etag') ?? '');
  });
  router.post('/news', express.raw({ type: 'application/rss+xml', limit: '2mb' }), (req, res) => {
    const source = req.get('x-zet-path');
    if (!Buffer.isBuffer(req.body) || !source || source.length > 200 || (!news.has(source) && news.size >= 3)) return res.sendStatus(400);
    try { news.set(source, parseZetNews(req.body)); } catch { return res.sendStatus(400); }
    res.sendStatus(204);
  });
  // Laptop tablicu šalje svakih pola sata, pa je server ne treba spremati
  router.post('/learned', express.json({ limit: '8mb' }), (req, res) => {
    try { learned = readLearned(req.body); } catch { return res.sendStatus(400); }
    res.sendStatus(204);
  });
  router.post('/schedule', async (req, res) => {
    const etag = req.get('x-zet-etag'), modified = req.get('x-zet-last-modified');
    if (!etag || !modified) return res.sendStatus(400);
    if (receiving) return res.sendStatus(409);
    receiving = true;
    let directory = null;
    try {
      directory = await mkdtemp(join(tmpdir(), 'transitly-zet-'));
      const part = join(directory, 'part'), path = join(directory, 'zet.zip');
      await pipeline(req, byteLimit(maxArchive, 'GTFS archive is too large'), createWriteStream(part));
      await rename(part, path);
      const previous = archive;
      archive = { path, directory, headers: new Headers({ etag, 'last-modified': modified, 'content-length': String((await stat(path)).size) }) };
      if (previous) await rm(previous.directory, { recursive: true, force: true });
      res.sendStatus(204);
      onSchedule?.();
    } catch (error) {
      if (directory) await rm(directory, { recursive: true, force: true });
      console.error('[ZET laptop]', error.message);
      if (!res.headersSent) res.sendStatus(400);
    } finally {
      receiving = false;
    }
  });
  return push;
}
