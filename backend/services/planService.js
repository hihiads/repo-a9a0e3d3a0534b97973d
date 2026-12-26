// Zahtjevi planera puta: provjera unosa, vremenski prozor voznog reda i kašnjenja uživo oko journeyPlanner.js.
import { buildConnections, buildNetwork, buildWindow, describeJourney, meters, pathMeters, planArrivals, planDepartures, tripAt, walkSeconds } from './journeyPlanner.js';

const DAY = 86_400;
const BUCKET = 1800;
const MAX_WINDOWS = 3;

const within = (lat, lon) => lat > 45.5 && lat < 46.05 && lon > 15.6 && lon < 16.45;
const point = value => {
  const lat = Number(value?.lat), lon = Number(value?.lon);
  return within(lat, lon) ? { lat, lon } : null;
};

/** Provjerava zahtjev; vraća null za neispravan unos. `at` je zagrebačko vrijeme "YYYY-MM-DDTHH:MM". */
export function validPlanRequest(body) {
  const from = point(body?.from), to = point(body?.to);
  const mode = body?.mode ?? 'now';
  if (!from || !to || !['now', 'depart', 'arrive'].includes(mode)) return null;
  if (mode === 'now') return { from, to, mode };
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(body.at ?? '');
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  return { from, to, mode, date: { year, month, day }, seconds: hour * 3600 + minute * 60 };
}

/**
 * @param {object} deps
 * @param {() => object[]} deps.feeds vozni redovi; prvi je ZET (jedini s podacima uživo)
 * @param {(feed: object, date: object) => Set<string>} deps.servicesOn usluge koje voze na datum
 * @param {(date: object, days: number) => object} deps.addDays
 * @param {(time: number) => object} deps.dateParts zagrebački datum i vrijeme
 * @param {(date: object, seconds: number) => number} deps.epoch sekunde dana u epoch ms
 */
export function createPlanner({ feeds, servicesOn, addDays, dateParts, epoch }) {
  let network = null, windows = new Map(), liveNet = null;

  function windowFor(date, from, to) {
    const start = Math.floor(from / BUCKET) * BUCKET, end = Math.ceil(to / BUCKET) * BUCKET;
    const key = `${date.year}-${date.month}-${date.day}:${start}:${end}`;
    let found = windows.get(key);
    if (!found) {
      const days = [[0, 0], [-1, -DAY], [1, DAY]].map(([offset, shift]) => ({ active: network.feeds.map(feed => servicesOn(feed, addDays(date, offset))), shift }));
      found = buildWindow(network, days, start, end);
      if (windows.size >= MAX_WINDOWS) windows.delete(windows.keys().next().value);
      windows.set(key, found);
    }
    return { key, window: found };
  }

  /** Pušta vozni red koji mreža drži, da se novi može složiti bez oba u memoriji. */
  plan.forget = () => { network = null; windows = new Map(); liveNet = null; };
  return plan;

  function plan(request, { now = Date.now(), realtime = null, usual = null } = {}) {
    const current = feeds();
    // Vozni red se pri osvježavanju zamjenjuje, pa se mreža tada slaže iznova
    if (network?.source.length !== current.length || current.some((feed, index) => feed.stopTimesByStop !== network.source[index])) {
      network = { ...buildNetwork(current, within), source: current.map(feed => feed.stopTimesByStop) };
      windows = new Map();
      liveNet = null;
    }
    const today = dateParts(now);
    const date = request.date ?? { year: today.year, month: today.month, day: today.day };
    const clock = seconds => epoch(date, seconds);
    const nowSeconds = Math.round((now - clock(0)) / 1000);
    const time = request.mode === 'now' ? nowSeconds : request.seconds;
    const arrive = request.mode === 'arrive';
    const { key, window } = arrive ? windowFor(date, time - 4 * 3600, time + 600) : windowFor(date, time, time + 3.5 * 3600);

    // Podaci uživo vrijede samo za primjerak vožnje koji je sada na cesti (isti trip_id vozi svaki dan)
    const isCurrent = (first, last) => first - 1800 <= nowSeconds && nowSeconds <= last + 3600;
    const running = new Set();
    const delayOf = (tripIndex, day, first, last) => {
      if (!realtime || !isCurrent(first, last)) return 0;
      const { trip, feed } = tripAt(network, tripIndex);
      if (feed) return 0;
      const tripId = String(trip.trip_id);
      if (realtime.cancelledTrips.has(tripId)) return null;
      const delay = realtime.delayByTrip.get(tripId);
      if (!Number.isFinite(delay)) return 0;
      running.add(tripIndex * 4 + day);
      return first > nowSeconds ? Math.max(0, delay) : delay;
    };
    if (liveNet?.key !== key || liveNet.realtime !== realtime) liveNet = { key, realtime, net: buildConnections(window, delayOf), running };
    const { net, running: live } = liveNet;

    const usualAt = (line, seconds) => usual?.get(`${line}:${String(Math.floor(seconds / 3600) % 24).padStart(2, '0')}`) ?? null;
    const lastDelay = journey => {
      const { board } = journey.rides.at(-1);
            if (live.has(net.run[board])) return 0;
      return Math.max(0, usualAt(tripAt(network, net.run[board] >> 2).route?.route_short_name, net.time[board]) ?? 0);
    };
    const journeys = arrive
      ? planArrivals(network, net, request.from, request.to, time, { earliest: date.day === today.day && date.month === today.month ? nowSeconds : -Infinity, lateness: lastDelay })
      : planDepartures(network, net, request.from, request.to, time);
    const straight = meters(request.from.lat, request.from.lon, request.to.lat, request.to.lon);
    return {
      journeys: journeys.map(journey => describeJourney(network, net, journey, request.from, request.to, {
        clock, live: (tripIndex, day) => live.has(tripIndex * 4 + day), usual: usualAt
      })),
      walk: straight <= 2300 ? { meters: pathMeters(straight), seconds: walkSeconds(straight) } : null
    };
  }
}
