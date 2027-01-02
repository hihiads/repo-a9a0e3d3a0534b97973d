// Trenutno kašnjenje vožnje (sekunde; pozitivno = kasni, negativno = ranije) iz GTFS-RT TripUpdatea.
// Uzima se prvo stajalište koje ima podatak o kašnjenju (iduće stajalište vozila), a ako ga nema, kašnjenje cijele vožnje.
// protobuf.js nepostavljena polja vraća kao 0 s prototipa, pa se postavljenost provjerava s hasOwn.

const NO_DATA_RELATIONSHIPS = new Set([1, 2]); // SKIPPED, NO_DATA
// ZET vozilu zna ostaviti staru vožnju (2. 1. 2027.: bus 112 "kasni" 126 min), pa izvan ovih granica kašnjenje nije poznato
export const MAX_DELAY_SECONDS = 60 * 60;
const MAX_EARLY_SECONDS = 20 * 60;

/** Zaokruženo kašnjenje ili null kad nije moguće */
export function plausibleDelay(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds <= MAX_DELAY_SECONDS && seconds >= -MAX_EARLY_SECONDS ? Math.round(seconds) : null;
}

export function tripDelaySeconds(tripUpdate) {
  if (!tripUpdate) return null;
  for (const update of tripUpdate.stopTimeUpdate ?? []) {
    if (NO_DATA_RELATIONSHIPS.has(Number(update?.scheduleRelationship))) continue;
    for (const event of [update?.departure, update?.arrival]) {
      if (event && Object.hasOwn(event, 'delay')) {
        const seconds = plausibleDelay(event.delay);
        if (seconds !== null) return seconds;
      }
    }
  }
  return Object.hasOwn(tripUpdate, 'delay') ? plausibleDelay(tripUpdate.delay) : null;
}
