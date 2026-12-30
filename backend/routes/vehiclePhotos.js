import express from 'express';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdtemp, rm, rmdir, statfs, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { asyncRoute } from '../middleware/security.js';
import { auditDashboard, cleanText, dashboardCollection } from '../services/dashboard.js';

const maxBytes = 1_000_000_000;
const chunkBytes = 4 * 1024 * 1024;
const maxPixels = 50_000_000;
// Each photo is at most 2 MB and all of a vehicle's photos share one 16 MB MongoDB document.
const maxPhotosPerVehicle = 6;
const tooManyPhotos = `Vozilo već ima ${maxPhotosPerVehicle} fotografija. Uklonite jednu pa pokušajte ponovno.`;
const expiryMs = 10 * 60_000;
const formats = new Set(['image/jpeg', 'image/png', 'image/webp']);
// ZET ID, "cz" + evidencijski broj (Prag) ili "ri" + garažni broj (Rijeka), jer se brojevi mreža preklapaju
const zetId = /^(?:cz|ri)?\d{1,8}$/;
const uploads = new Map();
const collection = () => dashboardCollection('dashboard_vehicle_photos');

/** A vehicle's photos, oldest first; records from before several photos keep one photo at the top level. */
const photoList = doc => doc?.photos ?? (doc?.revision ? [{ revision: doc.revision, data: doc.data }] : []);

const startLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Previše pokušaja učitavanja. Pokušajte kasnije.' }
});
const parseChunk = express.raw({ type: 'application/octet-stream', limit: chunkBytes, inflate: false });

async function removeUpload(upload) {
  clearTimeout(upload.timer);
  try {
    if (upload.file) await rm(upload.file, { force: true });
    if (upload.directory) await rmdir(upload.directory);
  } catch (error) {
    console.error('[Vehicle photo cleanup]', error.code);
  } finally {
    uploads.delete(upload.token);
  }
}

function scheduleExpiry(upload) {
  clearTimeout(upload.timer);
  upload.timer = setTimeout(() => {
    if (upload.busy) scheduleExpiry(upload);
    else {
      upload.busy = true;
      void removeUpload(upload);
    }
  }, expiryMs);
  upload.timer.unref();
}

function ownedUpload(req, res, next) {
  const upload = uploads.get(req.params.token);
  if (!upload || upload.owner !== req.adminSessionKey) return res.sendStatus(404);
  if (upload.busy) return res.sendStatus(409);
  res.locals.upload = upload;
  next();
}

async function preparePhoto(file) {
  const image = sharp(file, { limitInputPixels: maxPixels, failOn: 'warning' }).timeout({ seconds: 45 });
  const { width, height, pages } = await image.metadata();
  if (!width || !height || width * height > maxPixels || (pages ?? 1) !== 1) return null;
  const data = await image.autoOrient().resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer();
  return data.length <= 2 * 1024 * 1024 ? data : null;
}

export const vehiclePhotoUploads = express.Router();

vehiclePhotoUploads.post('/', startLimiter, asyncRoute(async (req, res) => {
  const { id, bytes } = req.body ?? {};
  const model = cleanText(req.body?.model, 80);
  if (typeof id !== 'string' || !zetId.test(id) || !model || !Number.isSafeInteger(bytes) || bytes <= 0) {
    return res.status(400).json({ error: 'Unesite ZET ID, model i fotografiju.' });
  }
  if (bytes > maxBytes) return res.status(413).json({ error: 'Fotografija smije imati najviše 1 GB.' });
  if (!process.env.MONGODB_URI) return res.status(503).json({ error: 'Pohrana fotografija trenutačno nije dostupna.' });
  if (uploads.size) return res.status(429).json({ error: 'Učitavanje fotografije je u tijeku. Pokušajte kasnije.' });

  const upload = { token: randomUUID(), id, model, bytes, offset: 0, owner: req.adminSessionKey, busy: true };
  uploads.set(upload.token, upload);
  try {
    const photos = await collection();
    const count = photoList(await photos.findOne({ _id: id }, { projection: { revision: 1, 'photos.revision': 1 } })).length;
    if (count && res.locals.adminRole === 'rare-vehicles') {
      await removeUpload(upload);
      return res.status(409).json({ error: 'Vozilo već ima učitanu fotografiju.' });
    }
    if (count >= maxPhotosPerVehicle) {
      await removeUpload(upload);
      return res.status(409).json({ error: tooManyPhotos });
    }
    const space = await statfs(tmpdir());
    if (space.bavail * space.bsize < bytes + 128 * 1024 * 1024) {
      await removeUpload(upload);
      return res.status(507).json({ error: 'Nema dovoljno privremenog prostora za učitavanje.' });
    }
    upload.directory = await mkdtemp(join(tmpdir(), 'transitly-vehicle-photo-'));
    upload.file = join(upload.directory, 'source');
    await writeFile(upload.file, '', { flag: 'wx', mode: 0o600 });
    upload.busy = false;
    scheduleExpiry(upload);
    res.status(201).json({ token: upload.token, chunkBytes });
  } catch (error) {
    await removeUpload(upload);
    throw error;
  }
}));

vehiclePhotoUploads.put('/:token/:offset', ownedUpload, asyncRoute(async (req, res) => {
  const upload = res.locals.upload;
  if (String(upload.offset) !== req.params.offset) return res.sendStatus(409);
  const length = Math.min(chunkBytes, upload.bytes - upload.offset);
  const declaredLength = req.get('content-length');
  if (length <= 0 || !req.is('application/octet-stream') || (declaredLength && declaredLength !== String(length))) {
    return res.status(400).json({ error: 'Dio fotografije nije ispravno učitan.' });
  }
  upload.busy = true;
  try {
    await new Promise((resolve, reject) => parseChunk(req, res, error => error ? reject(error) : resolve()));
    if (!Buffer.isBuffer(req.body) || req.body.length !== length) {
      return res.status(400).json({ error: 'Dio fotografije nije ispravno učitan.' });
    }
    if (upload.offset === 0) {
      const type = await fileTypeFromBuffer(req.body).catch(() => null);
      if (!formats.has(type?.mime)) {
        await removeUpload(upload);
        return res.status(422).json({ error: 'Odaberite ispravnu JPG, PNG ili WebP fotografiju do 50 megapiksela.' });
      }
    }
    await appendFile(upload.file, req.body);
    upload.offset += length;
    res.sendStatus(204);
  } catch (error) {
    await removeUpload(upload);
    if (error.code === 'ENOSPC') return res.status(507).json({ error: 'Nema dovoljno privremenog prostora za učitavanje.' });
    throw error;
  } finally {
    upload.busy = false;
    if (uploads.has(upload.token)) scheduleExpiry(upload);
  }
}));

vehiclePhotoUploads.post('/:token/finish', ownedUpload, asyncRoute(async (_req, res) => {
  const upload = res.locals.upload;
  if (upload.offset !== upload.bytes) return res.sendStatus(409);
  upload.busy = true;
  let error;
  try {
    error = await publishPhoto(upload, res.locals.adminRole);
  } finally {
    // Free the single upload slot before answering, so the next photo can start right away
    await removeUpload(upload);
  }
  if (error) return res.status(error[0]).json({ error: error[1] });
  res.sendStatus(201);
}));

/** Saves the uploaded photo after the vehicle's others; returns [status, message] when it cannot. */
async function publishPhoto(upload, role) {
  const data = await preparePhoto(upload.file).catch(() => null);
  if (!data) return [422, 'Odaberite ispravnu JPG, PNG ili WebP fotografiju do 50 megapiksela.'];
  const photos = await collection();
  const { id: _id, model } = upload;
  const photo = { revision: randomUUID(), data };
  const current = await photos.findOne({ _id });
  if (!current) {
    try {
      await photos.insertOne({ _id, model, photos: [photo] });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return [409, 'Vozilo već ima učitanu fotografiju.'];
    }
  } else if (role !== 'admin') {
    return [409, 'Vozilo već ima učitanu fotografiju.'];
  } else {
    const list = photoList(current);
    if (list.length >= maxPhotosPerVehicle) return [409, tooManyPhotos];
    await photos.replaceOne({ _id }, { _id, model, photos: [...list, photo] });
  }
  await auditDashboard('vehicle.photo_publish', `${role}:${_id}`);
}

vehiclePhotoUploads.delete('/photos/:id/:revision', asyncRoute(async (req, res) => {
  const { id: _id, revision } = req.params;
  if (res.locals.adminRole !== 'admin') return res.sendStatus(403);
  if (!process.env.MONGODB_URI || !zetId.test(_id)) return res.sendStatus(404);
  const photos = await collection();
  const current = await photos.findOne({ _id });
  const list = photoList(current);
  const rest = list.filter(photo => photo.revision !== revision);
  if (rest.length === list.length) return res.sendStatus(404);
  if (rest.length) await photos.replaceOne({ _id }, { _id, model: current.model, photos: rest });
  else await photos.deleteOne({ _id });
  await auditDashboard('vehicle.photo_remove', `${_id}:${revision}`);
  res.sendStatus(204);
}));

vehiclePhotoUploads.delete('/:token', ownedUpload, asyncRoute(async (_req, res) => {
  const upload = res.locals.upload;
  upload.busy = true;
  await removeUpload(upload);
  res.sendStatus(204);
}));

export const publicVehiclePhotos = express.Router();

publicVehiclePhotos.get('/:id', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!process.env.MONGODB_URI || !zetId.test(req.params.id)) return res.sendStatus(404);
  const photo = await (await collection()).findOne({ _id: req.params.id }, { projection: { model: 1, revision: 1, 'photos.revision': 1 } });
  const revisions = photoList(photo).map(item => item.revision);
  if (!revisions.length) return res.sendStatus(404);
  // `revision` stays for app versions that show one photo
  res.json({ model: photo.model, revision: revisions[0], revisions });
}));

publicVehiclePhotos.get('/:id/:revision.webp', asyncRoute(async (req, res) => {
  const { id, revision } = req.params;
  res.set('Cache-Control', 'no-store');
  if (!process.env.MONGODB_URI || !zetId.test(id) || !/^[a-f0-9-]{36}$/.test(revision)) return res.sendStatus(404);
  const photo = await (await collection()).findOne({ _id: id, $or: [{ revision }, { 'photos.revision': revision }] },
    { projection: { revision: 1, data: 1, photos: { $elemMatch: { revision } } }, promoteBuffers: true });
  const data = photoList(photo).find(item => item.revision === revision)?.data;
  if (!Buffer.isBuffer(data)) return res.sendStatus(404);
  res.set({ 'Cache-Control': 'public, max-age=300', 'Cross-Origin-Resource-Policy': 'cross-origin' })
    .type('image/webp').send(data);
}));
