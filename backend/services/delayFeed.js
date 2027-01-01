// Kašnjenja vožnji iz GTFS-RT TripUpdates izvora koji ne šalju ni GPS ni uvijek gotovo kašnjenje (Split, Zadar, Pula, Šibenik, Sisak).
// Izvori šalju i davno završene ili vožnje od prije nekoliko tjedana s današnjim vremenom u zaglavlju, pa se svaka vožnja provjerava zasebno.
const CANCELED = 3, SKIPPED = 1;
const MAX_DELAY = 90 * 60, EARLY = -15 * 60; // izvan ovoga je gotovo sigurno krivo spojena vožnja
const SILENT = 20 * 60; // toliko sekundi bez novog javljanja: vozilo je završilo ili je izvor stao
const number = (object, key) => object && Object.hasOwn(object, key) && Number.isFinite(Number(object[key])) ? Number(object[key]) : null;

/**
 * @param entities entiteti iz FeedMessage
 * @param scheduleOf oznaka vožnje -> [{ id, sequence, seconds }] redom iz voznog reda; prazno ako vožnje nema
 * @param midnights današnji i jučerašnji datum (GGGGMMDD) -> ponoć u epoch sekundama
 * @param now epoch ms
 */
export function readDelays(entities, scheduleOf, midnights, now) {
  const delayByTrip = new Map(), tripUpdatesByStop = new Map(), cancelledTrips = new Set(), clock = now / 1000;
  let unknown = 0, old = 0;
  for (const { tripUpdate } of entities) {
    const tripId = String(tripUpdate?.trip?.tripId ?? '').trim();
    if (!tripId) continue;
    const date = tripUpdate.trip.startDate;
    if (date && !midnights.has(date)) { old++; continue; }
    const stops = scheduleOf(tripId);
    if (!stops.length) { unknown++; continue; }
    if (Number(tripUpdate.trip.scheduleRelationship) === CANCELED) { cancelledTrips.add(tripId); continue; }
    // Bez datuma vrijedi dan na koji je vožnja sada bliže svojem voznom redu
    const middle = (stops[0].seconds + stops.at(-1).seconds) / 2;
    const midnight = midnights.get(date) ?? [...midnights.values()].reduce((a, b) => Math.abs(b + middle - clock) < Math.abs(a + middle - clock) ? b : a);
    const bySequence = new Map(stops.map(stop => [stop.sequence, stop])), byId = new Map(stops.map(stop => [stop.id, stop])), seen = [], skipped = [];
    for (const update of tripUpdate.stopTimeUpdate ?? []) {
      const sequence = number(update, 'stopSequence'), id = String(update.stopId ?? '');
      const bySeq = bySequence.get(sequence), stop = bySeq && (!id || bySeq.id === id) ? bySeq : byId.get(id);
      if (!stop) continue;
      if (Number(update.scheduleRelationship) === SKIPPED) { skipped.push(stop); continue; }
      // Vrijeme 0 znači da ga izvor nema
      const time = [update.departure, update.arrival].map(event => number(event, 'time')).find(value => value > 0);
      const delay = time ? time - midnight - stop.seconds : [update.departure, update.arrival].map(event => number(event, 'delay')).find(value => value !== null);
      if (Number.isFinite(delay) && delay <= MAX_DELAY && delay >= EARLY) seen.push({ stop, delay: Math.round(delay), at: midnight + stop.seconds + delay });
    }
    seen.sort((a, b) => a.stop.sequence - b.stop.sequence);
    const current = seen.findLast(({ at }) => at <= clock) ?? seen[0];
    if (!current || seen.at(-1).at < clock - SILENT) { old++; continue; }
    delayByTrip.set(tripId, current.delay);
    // Stanice iza zadnjeg javljanja nose zadnje poznato kašnjenje
    const known = new Map(seen.map(({ stop, delay }) => [stop, delay]));
    let delay = current.delay;
    for (const stop of stops) {
      delay = known.get(stop) ?? delay;
      if (stop.sequence >= current.stop.sequence) tripUpdatesByStop.set(`${tripId}:${stop.id}`, { timestamp: (midnight + stop.seconds + delay) * 1000, delay, scheduleRelationship: skipped.includes(stop) ? SKIPPED : 0 });
    }
  }
  return { delayByTrip, tripUpdatesByStop, cancelledTrips, unknown, old };
}
