import { dashboardCollection } from './dashboard.js';

// Podaci za Transitly Plus: točnost linija (kašnjenje vozila uživo, zbrojeno po liniji i danu)
// i trag vožnje (pozicije vozila kroz dan, za reprodukciju na karti). Bilježi se jednom u minuti.

const zagrebDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short' });
const zagrebHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', hour: '2-digit', hourCycle: 'h23' });
export const hourOf = time => zagrebHour.format(time);
const dayMs = 86_400_000;
export const STATS_DAYS = 7;
/** Zbrojevi po danu čuvaju se dulje od prikaza, za usporedbu tjedana u javnom indeksu točnosti. */
const STATS_KEEP_DAYS = 100;
export const TRACK_DAYS = 3;
const LATE_SECONDS = 180;
const EARLY_SECONDS = -60;
// Vozilo koje stoji (okretište, garaža) ne dobiva novu točku dok se ne pomakne barem ovoliko
const MIN_MOVE_METERS = 25;
const vehicleTypes = new Set(['bus', 'tram', 'trolleybus']);
const validLine = line => /^[A-Za-z0-9-]{1,16}$/.test(line ?? '');
export const validZetId = id => /^\d{1,8}$/.test(id ?? '');
export const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day ?? '');

function fresh(vehicle, now) {
  return vehicleTypes.has(vehicle.type) && validLine(vehicle.line) && Number.isFinite(vehicle.lastUpdate) &&
    vehicle.lastUpdate <= now && now - vehicle.lastUpdate <= 300_000;
}

export function dayOf(time) { return zagrebDay.format(time); }

/** Kašnjenja vozila uživo zbrojena po liniji: broj uzoraka, zbroj kašnjenja, kasni (>3 min) i rani (>1 min). */
export function punctualitySample(vehicles, now) {
  const lines = new Map();
  for (const vehicle of vehicles) {
    const delay = vehicle.delaySeconds;
    if (!fresh(vehicle, now) || !Number.isFinite(delay) || Math.abs(delay) > 3 * 3600) continue;
    const entry = lines.get(vehicle.line) ?? { n: 0, sum: 0, late: 0, early: 0 };
    entry.n += 1;
    entry.sum += Math.round(delay);
    if (delay > LATE_SECONDS) entry.late += 1;
    if (delay < EARLY_SECONDS) entry.early += 1;
    lines.set(vehicle.line, entry);
  }
  return lines;
}

function meters(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos((a.lat + b.lat) / 2 * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6_371_000;
}

/** Nove točke traga: [sekunda, lat, lon, linija] za vozila koja su se pomaknula ili promijenila liniju. */
export function trackPoints(vehicles, last, now) {
  const points = [];
  for (const vehicle of vehicles) {
    if (!fresh(vehicle, now) || !validZetId(vehicle.zetId) || !Number.isFinite(vehicle.lat) || !Number.isFinite(vehicle.lon)) continue;
    const key = `${vehicle.type}_${vehicle.zetId}`;
    const previous = last.get(key);
    const position = { lat: Number(vehicle.lat.toFixed(5)), lon: Number(vehicle.lon.toFixed(5)), line: vehicle.line, day: dayOf(vehicle.lastUpdate) };
    if (previous && previous.day === position.day && previous.line === position.line && meters(previous, position) < MIN_MOVE_METERS) continue;
    last.set(key, position);
    points.push({ key, day: position.day, type: vehicle.type, zetId: vehicle.zetId,
      point: [Math.round(vehicle.lastUpdate / 1000), position.lat, position.lon, position.line] });
  }
  return points;
}

/** Prosjek, udio kašnjenja i ranih polazaka iz zbroja (null kad nema uzoraka). */
export function summarize(entry) {
  if (!entry?.n) return null;
  return { avgDelay: Math.round(entry.sum / entry.n), latePct: Math.round(entry.late / entry.n * 100), earlyPct: Math.round(entry.early / entry.n * 100), samples: entry.n };
}

export function createPlusRecorder() {
  const last = new Map();
  let indexes;

  async function collections() {
    const [stats, tracks] = await Promise.all([dashboardCollection('plus_line_punctuality'), dashboardCollection('plus_vehicle_tracks')]);
    indexes ??= Promise.all([
      stats.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      tracks.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      tracks.createIndex({ zetId: 1, day: 1 })
    ]).catch(error => { indexes = undefined; throw error; });
    await indexes;
    return { stats, tracks };
  }

  async function record(vehicles, now = Date.now()) {
    const day = dayOf(now);
    const sample = punctualitySample(vehicles, now);
    const points = trackPoints(vehicles, last, now);
    for (const [key, position] of last) if (position.day < dayOf(now - dayMs)) last.delete(key);
    if (!sample.size && !points.length) return;
    const { stats, tracks } = await collections();
    if (sample.size) {
      const inc = {};
      const hour = hourOf(now);
      for (const [line, entry] of sample) {
        for (const field of ['n', 'sum', 'late', 'early']) inc[`lines.${line}.${field}`] = entry[field];
        // Isto po satu dana, za "u ovo doba obično kasni"
        inc[`lines.${line}.h.${hour}.n`] = entry.n;
        inc[`lines.${line}.h.${hour}.sum`] = entry.sum;
      }
      await stats.updateOne({ _id: day }, { $setOnInsert: { expiresAt: new Date(Date.parse(day) + STATS_KEEP_DAYS * dayMs) }, $inc: inc }, { upsert: true });
    }
    if (points.length) {
      await tracks.bulkWrite(points.map(({ key, day: pointDay, type, zetId, point }) => ({ updateOne: {
        filter: { _id: `${pointDay}:${key}` },
        update: { $setOnInsert: { day: pointDay, type, zetId, expiresAt: new Date(Date.parse(pointDay) + (TRACK_DAYS + 1) * dayMs) }, $push: { pts: point } },
        upsert: true
      } })), { ordered: false });
    }
  }

  /** Točnost po liniji: danas i zadnjih STATS_DAYS dana (uključujući danas). */
  async function readPunctuality(now = Date.now()) {
    const today = dayOf(now);
    const earliest = dayOf(now - (STATS_DAYS - 1) * dayMs);
    const { stats } = await collections();
    const days = await stats.find({ _id: { $gte: earliest, $lte: today } }, { maxTimeMS: 3000 }).toArray();
    const week = new Map();
    for (const doc of days) for (const [line, entry] of Object.entries(doc.lines ?? {})) {
      const total = week.get(line) ?? { n: 0, sum: 0, late: 0, early: 0 };
      for (const field of ['n', 'sum', 'late', 'early']) total[field] += entry[field] ?? 0;
      week.set(line, total);
    }
    const todayLines = days.find(doc => doc._id === today)?.lines ?? {};
    return { today, earliest, days: days.length,
      lines: [...week].map(([line, total]) => ({ line, today: summarize(todayLines[line]), week: summarize(total) })) };
  }

  /** Jedna linija: danas, zadnjih STATS_DAYS dana i prosjek po satu dana (sati s barem 5 uzoraka). */
  async function readLine(line, now = Date.now()) {
    const today = dayOf(now);
    const { stats } = await collections();
    const days = await stats.find({ _id: { $gte: dayOf(now - (STATS_DAYS - 1) * dayMs), $lte: today } },
      { projection: { [`lines.${line}`]: 1 }, maxTimeMS: 3000 }).toArray();
    const week = { n: 0, sum: 0, late: 0, early: 0 };
    const hours = new Map();
    for (const doc of days) {
      const entry = doc.lines?.[line];
      if (!entry) continue;
      for (const field of ['n', 'sum', 'late', 'early']) week[field] += entry[field] ?? 0;
      for (const [hour, value] of Object.entries(entry.h ?? {})) {
        const total = hours.get(hour) ?? { n: 0, sum: 0 };
        total.n += value.n ?? 0;
        total.sum += value.sum ?? 0;
        hours.set(hour, total);
      }
    }
    return {
      line, hour: hourOf(now),
      today: summarize(days.find(doc => doc._id === today)?.lines?.[line]), week: summarize(week),
      hours: [...hours].filter(([, total]) => total.n >= 5).sort(([a], [b]) => a.localeCompare(b))
        .map(([hour, total]) => ({ hour, avgDelay: Math.round(total.sum / total.n), samples: total.n }))
    };
  }

  /** Uobičajeno kašnjenje (sekunde) po liniji i satu iz zadnjih STATS_DAYS dana, ključ "linija:sat" (barem 20 uzoraka). */
  async function readUsual(now = Date.now()) {
    const { stats } = await collections();
    const totals = new Map();
    for (const doc of await stats.find({ _id: { $gte: dayOf(now - (STATS_DAYS - 1) * dayMs) } }, { maxTimeMS: 5000 }).toArray()) {
      for (const [line, entry] of Object.entries(doc.lines ?? {})) for (const [hour, value] of Object.entries(entry.h ?? {})) {
        const total = totals.get(`${line}:${hour}`) ?? { n: 0, sum: 0 };
        total.n += value.n ?? 0;
        total.sum += value.sum ?? 0;
        totals.set(`${line}:${hour}`, total);
      }
    }
    return new Map([...totals].filter(([, total]) => total.n >= 20).map(([key, total]) => [key, Math.round(total.sum / total.n)]));
  }

  /**
   * Zbrojevi za javni indeks točnosti: zadnjih STATS_DAYS završenih dana i isto toliko prije njih.
   * Današnji dan se ne računa da se objavljeni brojevi ne mijenjaju tijekom dana.
   */
  async function readIndex(now = Date.now()) {
    const { stats } = await collections();
    const from = dayOf(now - STATS_DAYS * dayMs), to = dayOf(now - dayMs);
    const docs = await stats.find({ _id: { $gte: dayOf(now - 2 * STATS_DAYS * dayMs), $lte: to } }, { maxTimeMS: 5000 }).toArray();
    const empty = () => ({ n: 0, sum: 0, late: 0, early: 0 });
    const add = (total, entry) => { for (const field of ['n', 'sum', 'late', 'early']) total[field] += entry[field] ?? 0; };
    const lines = new Map(), hours = new Map(), total = empty(), before = empty();
    for (const doc of docs) for (const [line, entry] of Object.entries(doc.lines ?? {})) {
      if (doc._id < from) { add(before, entry); continue; }
      add(total, entry);
      if (!lines.has(line)) lines.set(line, empty());
      add(lines.get(line), entry);
      for (const [hour, value] of Object.entries(entry.h ?? {})) {
        const sum = hours.get(hour) ?? { n: 0, sum: 0 };
        sum.n += value.n ?? 0;
        sum.sum += value.sum ?? 0;
        hours.set(hour, sum);
      }
    }
    const days = docs.filter(doc => doc._id >= from).map(doc => doc._id).sort();
    return { from: days[0] ?? from, to, days: days.length, total, lines, hours,
      before: docs.filter(doc => doc._id < from).length === STATS_DAYS ? before : null };
  }

  /** Trag vozila za dan: točke [sekunda, lat, lon, linija] i dani za koje postoji trag. */
  async function readTrack(zetId, day) {
    const { tracks } = await collections();
    const docs = await tracks.find({ zetId }, { projection: { day: 1, type: 1, pts: { $cond: [{ $eq: ['$day', day] }, '$pts', '$$REMOVE'] } }, maxTimeMS: 3000 }).toArray();
    const match = docs.filter(doc => doc.day === day).sort((a, b) => b.pts.length - a.pts.length)[0];
    return { days: [...new Set(docs.map(doc => doc.day))].sort().reverse(), type: match?.type ?? null, points: match?.pts ?? [] };
  }

  /** Tragovi svih vozila za dan (Zagreb u 24 sata): svaka treća točka (~3 min), samo [sekunda, lat, lon]; prorjeđuje baza. */
  async function readDay(day) {
    const { tracks } = await collections();
    return tracks.aggregate([
      { $match: { day } },
      { $project: { _id: 0, z: '$zetId', t: '$type', p: { $map: {
        input: { $range: [0, { $size: '$pts' }, 3] }, as: 'i', in: { $slice: [{ $arrayElemAt: ['$pts', '$$i'] }, 3] }
      } } } }
    ], { maxTimeMS: 8000 }).toArray();
  }

  return { record, readPunctuality, readIndex, readUsual, readLine, readTrack, readDay };
}
