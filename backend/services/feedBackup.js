import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';

// Zadnji ispravan ZET zip u bazi: kad zet.hr ne radi, restart servera inače ostavi stranicu bez voznog reda.
async function bucket() {
  await connectDatabase();
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'zet_feed' });
}

/** Stores the archive at `path` and drops older ones; a version that is already stored is left alone. */
export async function saveFeedBackup(path, version) {
  const files = await bucket();
  const stored = await files.find().toArray();
  if (version && stored.some(file => file.metadata?.version === version)) return;
  await pipeline(createReadStream(path), files.openUploadStream('zet.zip', { metadata: { version } }));
  // Stari zip briše se tek kad je novi cijeli u bazi
  for (const file of stored) await files.delete(file._id);
}

/** The newest stored archive as { body, version, savedAt }, or null. */
export async function readFeedBackup() {
  const files = await bucket();
  const [file] = await files.find().sort({ uploadDate: -1 }).limit(1).toArray();
  return file ? { body: files.openDownloadStream(file._id), version: file.metadata?.version ?? null, savedAt: file.uploadDate } : null;
}
