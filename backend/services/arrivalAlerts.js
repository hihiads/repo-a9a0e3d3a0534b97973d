// Obavijesti "vozilo stiže": korisnik odabere liniju na stanici i koliko minuta prije želi obavijest.
// Pretplata je standardni Web Push (radi i kad je stranica zatvorena); prijava nije potrebna, a
// uređaj je određen svojim push endpointom. Svako praćenje šalje jednu obavijest i zatim nestaje.
import mongoose from 'mongoose';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { connectDatabase } from '../config/database.js';

export const MAX_WATCHES_PER_DEVICE = 5;
export const WATCH_LIFETIME_MS = 3 * 60 * 60 * 1000;
export const ALLOWED_MINUTES = [1, 2, 3, 5, 7, 10, 15];

// Push servisi preglednika (Chrome/Edge/Samsung preko FCM-a, Firefox, Safari, Windows). Slanje na bilo koji
// drugi host bi od poslužitelja napravilo proxy za zahtjeve prema proizvoljnim adresama.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function validSubscription(subscription) {
  if (!subscription || typeof subscription !== 'object') return null;
  const { endpoint, keys } = subscription;
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !PUSH_HOSTS.some(host => host.test(url.hostname))) return null;
  if (!keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  if (!/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(keys.p256dh) || !/^[A-Za-z0-9_-]{16,32}={0,2}$/.test(keys.auth)) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export function validEndpoint(endpoint) {
  return validSubscription({ endpoint, keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) } })?.endpoint ?? null;
}

/** Provjerava i čisti zahtjev za novo praćenje; vraća null za neispravan unos. */
export function validWatchRequest(body) {
  if (!body || typeof body !== 'object') return null;
  const subscription = validSubscription(body.subscription);
  const { stopId, route, direction, minutes, language, stopName, type, tripId } = body;
  if (!subscription || typeof stopId !== 'string' || !/^[\w.:-]{1,64}$/.test(stopId)) return null;
  if (typeof tripId !== 'string' || !/^[\w.:-]{1,100}$/.test(tripId)) return null;
  if (typeof route !== 'string' || !/^[\p{L}\p{N}-]{1,10}$/u.test(route)) return null;
  if (direction != null && (typeof direction !== 'string' || direction.length > 120)) return null;
  if (!ALLOWED_MINUTES.includes(minutes)) return null;
  return {
    subscription, stopId, route, minutes, tripId,
    direction: direction ? String(direction).replace(/[\u0000-\u001f]/g, '').trim() || null : null,
    stopName: typeof stopName === 'string' ? stopName.replace(/[\u0000-\u001f]/g, '').slice(0, 120) : '',
    type: type === 'tram' || type === 'bus' ? type : 'unknown',
    language: language === 'en' ? 'en' : 'hr',
  };
}

const texts = {
  hr: {
    tram: 'Tramvaj', bus: 'Autobus', unknown: 'Linija',
    arrives: (vehicle, route, minutes) => minutes <= 0 ? `${vehicle} ${route} stiže sada` : `${vehicle} ${route} stiže za ${minutes} min`,
    towards: 'smjer', scheduled: 'po voznom redu',
  },
  en: {
    tram: 'Tram', bus: 'Bus', unknown: 'Line',
    arrives: (vehicle, route, minutes) => minutes <= 0 ? `${vehicle} ${route} is arriving now` : `${vehicle} ${route} arrives in ${minutes} min`,
    towards: 'to', scheduled: 'timetable',
  },
};
const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Sadržaj obavijesti za praćenje i polazak koji ga je okinuo. */
export function arrivalMessage(watch, departure, now) {
  const text = texts[watch.language] ?? texts.hr;
  const minutes = Math.max(0, Math.round((departure.timestamp - now) / 60_000));
  const details = [watch.stopName, `${text.towards} ${departure.direction}`, clock.format(new Date(departure.timestamp))]
    .filter(Boolean).join(' · ');
  return {
    title: text.arrives(text[departure.type] ?? text.unknown, departure.route, minutes),
    body: departure.source === 'scheduled' ? `${details} (${text.scheduled})` : details,
    tag: `arrival:${watch.stopId}:${departure.route}`,
    url: `/?stop=${encodeURIComponent(watch.stopId)}`,
  };
}

/** Praćeni polazak (ista vožnja) ako je unutar zadanih minuta od stanice; inače null. */
export function dueDeparture(watch, departures, now) {
  const next = departures.find(departure => departure.tripId === watch.tripId && departure.timestamp > now - 30_000);
  if (!next) return null;
  return next.timestamp - now <= watch.minutes * 60_000 ? next : null;
}

/** Praćenje istječe sat vremena nakon očekivanog dolaska (i najkasnije za WATCH_LIFETIME_MS), ako vožnja nestane iz podataka. */
export function watchExpiry(departureTimestamp, now) {
  return new Date(Math.min(now + WATCH_LIFETIME_MS, departureTimestamp + 60 * 60 * 1000));
}

let vapidReady = null;
let publicKey = null;

async function settingsCollection() {
  await connectDatabase();
  return mongoose.connection.db.collection('push_settings');
}

export async function watchCollection() {
  await connectDatabase();
  const collection = mongoose.connection.db.collection('arrival_watches');
  if (!watchCollection.indexed) {
    watchCollection.indexed = Promise.all([
      collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      collection.createIndex({ endpoint: 1 }),
    ]).catch(error => { watchCollection.indexed = null; throw error; });
  }
  await watchCollection.indexed;
  return collection;
}

/**
 * VAPID ključevi iz okoline (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) ili, ako ih nema, jednom generirani i
 * spremljeni u bazu da prežive restart (pretplate vezane uz stari ključ bi inače prestale raditi).
 */
export function ensureVapid() {
  vapidReady ??= (async () => {
    let keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } : null;
    if (!keys) {
      if (!process.env.MONGODB_URI) return false;
      const collection = await settingsCollection();
      const generated = generateVAPIDKeys();
      await collection.updateOne({ _id: 'vapid' }, { $setOnInsert: { ...generated, createdAt: new Date() } }, { upsert: true });
      const stored = await collection.findOne({ _id: 'vapid' });
      keys = { publicKey: stored.publicKey, privateKey: stored.privateKey };
    }
    setVapidDetails(process.env.VAPID_SUBJECT || 'https://transitly.eu', keys.publicKey, keys.privateKey);
    publicKey = keys.publicKey;
    return true;
  })().catch(error => { vapidReady = null; throw error; });
  return vapidReady;
}

export async function vapidPublicKey() {
  return (await ensureVapid()) ? publicKey : null;
}

export async function sendArrivalPush(watch, message) {
  await ensureVapid();
  try {
    await sendNotification({ endpoint: watch.endpoint, keys: watch.keys }, JSON.stringify(message), { TTL: 120, urgency: 'high' });
    return 'sent';
  } catch (error) {
    // Pretplata više ne postoji (korisnik je ukinuo dozvolu ili obrisao podatke preglednika)
    if (error.statusCode === 404 || error.statusCode === 410) return 'gone';
    throw error;
  }
}

let checking = false;

/**
 * Jedan prolaz radnika: za svaku stanicu s praćenjima dohvaća polaske i šalje obavijesti koje su na redu.
 * `departuresFor(stopId)` vraća polaske (kao /api/zagreb/stop/:id/departures) ili null.
 */
export async function checkArrivalWatches(departuresFor, { now = Date.now(), collection = null, send = sendArrivalPush } = {}) {
  if (checking || (!collection && !process.env.MONGODB_URI)) return;
  checking = true;
  try {
    collection ??= await watchCollection();
    const watches = await collection.find({ expiresAt: { $gt: new Date(now) } }, { maxTimeMS: 5000 }).sort({ expiresAt: 1 }).limit(2000).toArray();
    const byStop = new Map();
    for (const watch of watches) {
      if (!byStop.has(watch.stopId)) byStop.set(watch.stopId, []);
      byStop.get(watch.stopId).push(watch);
    }
    for (const [stopId, stopWatches] of byStop) {
      const departures = await departuresFor(stopId).catch(() => null);
      if (!departures) continue;
      for (const watch of stopWatches) {
        const departure = dueDeparture(watch, departures, now);
        if (!departure) continue;
        // Brisanje prije slanja: ako dva prolaza preklope, obavijest ide samo jednom
        const claimed = await collection.findOneAndDelete({ _id: watch._id });
        if (!claimed) continue;
        try {
          if (await send(watch, arrivalMessage(watch, departure, now)) === 'gone') await collection.deleteMany({ endpoint: watch.endpoint });
        } catch (error) {
          console.error('[Arrival alerts] slanje nije uspjelo:', error.statusCode ?? error.name);
        }
      }
    }
  } finally {
    checking = false;
  }
}
