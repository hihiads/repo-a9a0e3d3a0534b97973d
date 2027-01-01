// Mjesta na kojima kolona tramvaja nije zastoj (npr. ulaz u spremište): odredi ih moderator, a vraća admin.
import { randomUUID } from 'node:crypto';
import { dashboardCollection } from './dashboard.js';

const NEAR = 150; // metara
const HIDE_MS = 2 * 60 * 60_000;
const REFRESH_MS = 60_000;
let places = [], refreshAt = 0, reading = null;

const middle = jam => jam.path[jam.path.length >> 1];
const metres = ([lat, lon], place) => Math.hypot((lat - place.lat) * 110_540, (lon - place.lon) * 111_320 * Math.cos(lat * Math.PI / 180));

/** Zastoji čija sredina nije blizu skrivenog mjesta; zastoj drugdje na istoj pruzi i dalje se vidi */
export const withoutPlaces = (jams, hidden, now = Date.now()) =>
  jams.filter(jam => !hidden.some(place => (!place.expiresAt || place.expiresAt > now) && metres(middle(jam), place) < NEAR));

export async function listJamPlaces() {
  return (await dashboardCollection('dashboard_jam_places')).find({ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }, { maxTimeMS: 2000 })
    .sort({ createdAt: -1 }).limit(200).toArray();
}

export async function visibleJams(jams) {
  if (process.env.MONGODB_URI && Date.now() >= refreshAt) {
    reading ??= listJamPlaces().then(list => { places = list; }, error => console.error('[Zastoji]', error.name))
      .finally(() => { refreshAt = Date.now() + REFRESH_MS; reading = null; });
    await reading;
  }
  return withoutPlaces(jams, places);
}

export async function hideJam(jam, always) {
  const [lat, lon] = middle(jam), collection = await dashboardCollection('dashboard_jam_places');
  await collection.deleteMany({ expiresAt: { $lte: new Date() } }); // null (zauvijek) ne odgovara usporedbi s datumom
  await collection.insertOne({ _id: randomUUID(), lat, lon, lines: jam.lines, createdAt: new Date(), expiresAt: always ? null : new Date(Date.now() + HIDE_MS) });
  refreshAt = 0;
}

export async function showJamPlace(id) {
  const { deletedCount } = await (await dashboardCollection('dashboard_jam_places')).deleteOne({ _id: id });
  refreshAt = 0;
  return deletedCount > 0;
}
