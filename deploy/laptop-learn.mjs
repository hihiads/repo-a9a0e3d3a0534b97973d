// Runs on the computer that forwards ZET's data (see laptop.sh), in its own state directory.
//   zapisi: turn the saved ZET files in live/ into one line per new GPS position (every 10 minutes)
//   nauci:  each night learn from finished days, check the result on a day it has not seen, and write learned.json for the server
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CLASSES, classOf, ROAD_BIN } from '../backend/services/learnedRoads.js';
import { createPlannedPositions } from '../backend/services/plannedPositions.js';
import { tripDelaySeconds } from '../backend/services/tripDelay.js';

const KEEP_DAYS = 60;
const DAY_START = 4 * 3600_000; // ZET's night lines end before 4 am
const AGENT = { 'User-Agent': 'Transitly/1.0 (+https://transitly.eu)' };
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short', timeStyle: 'medium' });
const dayOf = time => clock.format(time - DAY_START).slice(0, 10);

// ---------------------------------------------------------------- recording

/** GTFS-Realtime fields by number; only what is needed here, so that nothing has to be installed from npm */
function fields(bytes) {
  const found = [], view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 0;
  const varint = () => {
    let value = 0n, shift = 0n, byte;
    do { byte = bytes[at++]; if (byte === undefined) throw new Error('Short file'); value |= BigInt(byte & 127) << shift; shift += 7n; } while (byte & 128);
    return Number(BigInt.asIntN(64, value));
  };
  while (at < bytes.length) {
    const tag = varint(), wire = tag & 7, number = tag >> 3;
    if (wire === 0) found.push([number, varint()]);
    else if (wire === 2) { const size = varint(); if (at + size > bytes.length) throw new Error('Short file'); found.push([number, bytes.subarray(at, at += size)]); }
    else if (wire === 5) { found.push([number, view.getFloat32(at, true)]); at += 4; }
    else if (wire === 1) at += 8;
    else throw new Error('Not a GTFS-Realtime file');
  }
  return found;
}
const get = (list, number) => list.find(([found]) => found === number)?.[1];
const text = bytes => bytes ? new TextDecoder().decode(bytes) : '';
const sub = (list, number) => { const bytes = get(list, number); return bytes ? fields(bytes) : []; };

export function readFeed(bytes) {
  const vehicles = [], delays = new Map();
  for (const [number, body] of fields(bytes)) {
    if (number !== 2) continue;
    const entity = fields(body), update = sub(entity, 3), vehicle = sub(entity, 4);
    if (update.length) {
      const event = (list, field) => { const delay = get(sub(list, field), 1); return delay === undefined ? {} : { delay }; };
      const delay = tripDelaySeconds({
        stopTimeUpdate: update.filter(([field]) => field === 2).map(([, item]) => {
          const list = fields(item);
          return { scheduleRelationship: get(list, 5) ?? 0, arrival: event(list, 2), departure: event(list, 3) };
        }), ...(get(update, 5) !== undefined && { delay: get(update, 5) })
      });
      if (delay !== null) delays.set(text(get(sub(update, 1), 1)).trim(), delay);
    }
    const position = sub(vehicle, 2), lat = get(position, 1), lon = get(position, 2), time = get(vehicle, 5), trip = text(get(sub(vehicle, 1), 1)).trim();
    if (trip && time && lat > 40 && lat < 50 && lon > 10 && lon < 20) vehicles.push({ id: text(get(entity, 1)), trip, lat, lon, time });
  }
  return vehicles.map(vehicle => ({ ...vehicle, delay: delays.get(vehicle.trip) ?? null }));
}

function record() {
  for (const name of ['dani', 'live']) mkdirSync(name, { recursive: true });
  const seen = new Map(), days = new Map(), done = [];
  for (const name of readdirSync('live').filter(name => /^\d+$/.test(name)).sort()) {
    try {
      for (const { id, trip, lat, lon, time, delay } of readFeed(readFileSync(`live/${name}`))) {
        if (seen.get(id) === time || /[\t\n]/.test(id + trip)) continue;
        seen.set(id, time);
        const day = dayOf(Number(name) * 1000);
        if (!days.has(day)) days.set(day, []);
        days.get(day).push([name, id, trip, lat.toFixed(6), lon.toFixed(6), time, delay ?? ''].join('\t'));
      }
    } catch (error) { console.error(`${name}: ${error.message}`); }
    done.push(name);
  }
  for (const [day, rows] of days) appendFileSync(`dani/${day}.tsv.gz`, gzipSync(rows.join('\n') + '\n'));
  for (const name of done) rmSync(`live/${name}`);
  for (const old of readdirSync('dani').sort().slice(0, -KEEP_DAYS)) rmSync(`dani/${old}`);
}

/** A recorded day as [{ at, fixes }], one entry per ZET file; repeated positions are left out */
export function readDay(tsv) {
  const polls = new Map(), last = new Map();
  for (const line of tsv.split('\n')) {
    const [at, id, tripId, lat, lon, time, delay] = line.split('\t');
    if (time === undefined || last.get(id) >= Number(time)) continue;
    last.set(id, Number(time));
    if (!polls.has(at)) polls.set(at, []);
    polls.get(at).push({ id, tripId, lat: Number(lat), lon: Number(lon), lastUpdate: Number(time) * 1000, delaySeconds: delay ? Number(delay) : null });
  }
  return [...polls].map(([at, fixes]) => ({ at: Number(at) * 1000, fixes }));
}

// ---------------------------------------------------------------- timetable

function csv(line) {
  const cells = [];
  for (const [, quoted, plain] of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) cells.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
  return cells;
}
function table(zip, name) {
  const [header, ...lines] = execFileSync('unzip', ['-p', zip, name], { encoding: 'utf8', maxBuffer: 2 ** 28 }).replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const names = csv(header);
  return lines.map(line => { const cells = csv(line); return Object.fromEntries(names.map((key, i) => [key, cells[i]])); });
}

/** The timetable of the trips in `wanted`, in the form plannedPositions.js reads; `share` of them was found */
export async function readTimetable(zip, wanted, shapes) {
  const trips = table(zip, 'trips.txt').filter(trip => wanted.has(trip.trip_id)), stops = table(zip, 'stops.txt');
  const index = new Map(trips.map((trip, i) => [trip.trip_id, i])), times = new Map();
  const reader = spawn('unzip', ['-p', zip, 'stop_times.txt'], { stdio: ['ignore', 'pipe', 'inherit'] });
  let columns = null;
  for await (const line of createInterface({ input: reader.stdout })) {
    if (!columns) { const names = csv(line.replace(/^\uFEFF/, '')); columns = ['trip_id', 'departure_time', 'stop_id', 'stop_sequence'].map(name => names.indexOf(name)); continue; }
    const cells = line.split(',', 5).map(cell => cell.replaceAll('"', '')), trip = index.get(cells[columns[0]]);
    if (trip === undefined) continue;
    const [hour, minute, second] = cells[columns[1]].split(':').map(Number), stop = cells[columns[2]];
    if (!Number.isFinite(hour + minute + second)) continue;
    if (!times.has(stop)) times.set(stop, []);
    times.get(stop).push(trip, hour * 3600 + minute * 60 + second, Number(cells[columns[3]]));
  }
  return { trips, stops, stopTimesByStop: times, routesById: new Map(table(zip, 'routes.txt').map(route => [route.route_id, route])),
    shapeResponse: { shapes }, services: new Set(trips.map(trip => trip.service_id)), share: trips.length / Math.max(1, wanted.size) };
}

// ---------------------------------------------------------------- learning

const START = { tram: { speed: 9.5, dwell: 20 }, bus: { speed: 10, dwell: 12 } }; // before anything is known, as in plannedPositions.js
const PRIOR = 3, SHARED = 5; // in passes: how much the starting value and the other parts of the day weigh
const ENOUGH = 8; // passes
const FORGET = 0.93; // per day
const ROUNDS = 12;
const TRUST = [0, 0.5, 1];

/** Splits a drive between two GPS positions into 40 m parts of each pair of stops, and the stops in between */
function partsOf({ arcs, roads }, from, to) {
  const parts = [];
  for (let i = 1; i < roads.length; i++) {
    const start = arcs[i * 2 - 2], end = arcs[i * 2];
    if (end <= from) continue;
    if (start >= to) break;
    for (let bin = Math.max(0, Math.floor((from - start) / ROAD_BIN)); start + bin * ROAD_BIN < Math.min(end, to); bin++) {
      const meters = Math.min(end, to, start + (bin + 1) * ROAD_BIN) - Math.max(from, start + bin * ROAD_BIN);
      if (meters > 0) parts.push({ key: roads[i], length: end - start, bin, amount: meters });
    }
    if (end < to) parts.push({ key: roads[i], length: end - start, bin: -1, amount: 1 });
  }
  return parts;
}

/** Seconds and amounts (metres, or stops made) for every part of a road and kind of day; the last column is the stop */
const emptyRoad = (type, length) => { const width = Math.ceil(length / ROAD_BIN) + 1; return { type, width, seconds: new Float32Array(width * CLASSES), amounts: new Float32Array(width * CLASSES) }; };

/** Seconds per metre (or per stop) for every cell, leaning on other times of day where there are few passes */
function rates({ type, width, seconds, amounts }) {
  const result = new Float32Array(width * CLASSES), passes = new Float32Array(width);
  for (let column = 0; column < width; column++) {
    const stop = column === width - 1, one = stop ? 1 : ROAD_BIN, start = stop ? START[type].dwell : 1 / START[type].speed;
    let time = 0, amount = 0;
    for (let kind = 0; kind < CLASSES; kind++) { time += seconds[kind * width + column]; amount += amounts[kind * width + column]; }
    passes[column] = amount / one;
    const all = (PRIOR * one * start + time) / (PRIOR * one + amount);
    for (let kind = 0; kind < CLASSES; kind++) result[kind * width + column] = (SHARED * one * all + seconds[kind * width + column]) / (SHARED * one + amounts[kind * width + column]);
  }
  return { result, passes };
}

/**
 * GPS comes about every 18 s, so one drive covers several road parts and maybe a stop. Its time is divided among them in the
 * ratio expected so far, and the expectation is then computed again; after a few rounds stops and slow places stand apart.
 */
export function learnDrives(old, drives) {
  const faded = new Map();
  for (const [key, road] of old) {
    const seconds = road.seconds.map(value => value * FORGET), amounts = road.amounts.map(value => value * FORGET);
    if (amounts.some(value => value > 0.5)) faded.set(key, { ...road, seconds, amounts });
  }
  let roads = faded;
  for (let round = 0; round < ROUNDS; round++) {
    const expected = new Map([...roads].map(([key, road]) => [key, rates(road).result]));
    const next = new Map([...faded].map(([key, road]) => [key, { ...road, seconds: road.seconds.slice(), amounts: road.amounts.slice() }]));
    for (const { type, kind, seconds, parts } of drives) {
      const rate = ({ key, bin }) => {
        const values = expected.get(key), width = roads.get(key)?.width;
        if (!values || bin >= width - 1) return bin < 0 ? START[type].dwell : 1 / START[type].speed;
        return values[kind * width + (bin < 0 ? width - 1 : bin)];
      };
      const total = parts.reduce((sum, part) => sum + part.amount * rate(part), 0), scale = Math.min(seconds / total, 4);
      for (const part of parts) {
        let road = next.get(part.key);
        if (!road) next.set(part.key, road = emptyRoad(type, part.length));
        if (part.bin >= road.width - 1) continue; // another line goes a longer way between the same two stops
        const cell = kind * road.width + (part.bin < 0 ? road.width - 1 : part.bin);
        road.seconds[cell] += part.amount * rate(part) * scale;
        road.amounts[cell] += part.amount;
      }
    }
    roads = next;
  }
  return roads;
}

/** The table for the server (readLearned in learnedRoads.js) */
export function pack(roads, enough = ENOUGH) {
  const result = {};
  for (const [key, road] of roads) {
    const { result: values, passes } = rates(road), { width } = road, bytes = Buffer.alloc(width * CLASSES);
    for (let cell = 0; cell < bytes.length; cell++) {
      const column = cell % width;
      if (passes[column] < enough) continue;
      bytes[cell] = Math.max(1, Math.min(255, Math.round(column === width - 1 ? values[cell] : 10 / values[cell])));
    }
    if (bytes.some(Boolean)) result[key] = bytes.toString('base64');
  }
  return result;
}

const metres = (a, b) => Math.hypot((a.lat - b.lat) * 110_540, (a.lon - b.lon) * 111_320 * Math.cos(a.lat * Math.PI / 180));

/**
 * Drives a recorded day through the server's own code. Returns the drives between GPS positions and, for every trust in `TRUST`,
 * how far (metres) the shown place was from where later GPS positions say the vehicle was. `unpacked` is the table of earlier days.
 */
export function replay(polls, data, unpacked) {
  const days = [data.services, data.services], types = new Map(), tracks = new Map(), open = new Map(), drives = [], errors = TRUST.map(() => []);
  for (const trip of data.trips) types.set(trip.trip_id, Number(data.routesById.get(trip.route_id)?.route_type) === 0 ? 'tram' : 'bus');
  for (const { fixes } of polls) for (const fix of fixes) { if (!tracks.has(fix.id)) tracks.set(fix.id, []); tracks.get(fix.id).push(fix); }
  let trust = 0;
  const compute = createPlannedPositions(undefined, () => unpacked && { roads: unpacked, trust }), latest = new Map(), places = new Map();
  const trace = (id, run, arc, at) => {
    const { arcs } = run, past = open.get(id), inside = arc > arcs[0] + 60 && arc < arcs.at(-1) - 60;
    if (!inside || !past || past.run !== run && past.run.trip !== run.trip || at - past.last > 90_000 || arc < past.top - 60 || at - past.at > 600_000) {
      if (inside) open.set(id, { run, arc, top: arc, at, last: at }); else open.delete(id);
      return;
    }
    past.top = Math.max(past.top, arc);
    past.last = at;
    // A vehicle at a stop is in the middle of its wait: keep going, so that the whole wait counts for that stop
    if (past.top - past.arc < ROAD_BIN || arcs.some(stop => Math.abs(stop - past.top) < 20)) return;
    drives.push({ type: types.get(String(run.trip.trip_id)), kind: classOf(at), seconds: (at - past.at) / 1000, parts: partsOf(run, past.arc, past.top) });
    open.set(id, { run, arc: past.top, top: past.top, at, last: at });
  };
  polls.forEach(({ at, fixes }, index) => {
    const [, hour, minute, second] = /(\d+):(\d+):(\d+)$/.exec(clock.format(at)).map(Number), seconds = hour * 3600 + minute * 60 + second;
    compute.learn(data, days, seconds, fixes, at, trace);
    for (const fix of fixes) latest.set(fix.id, { ...fix, type: types.get(fix.tripId) });
    if (!unpacked || index % 6) return;
    const shown = [], truth = [];
    for (const [id, vehicle] of latest) {
      if (at - vehicle.lastUpdate > 120_000) { latest.delete(id); continue; }
      const track = tracks.get(id);
      let next = places.get(id) ?? 1;
      while (next < track.length && track[next].lastUpdate < at) next++;
      places.set(id, next);
      const a = track[next - 1], b = track[next];
      if (!b || a.tripId !== vehicle.tripId || b.tripId !== vehicle.tripId || a.lastUpdate > at || b.lastUpdate - a.lastUpdate > 30_000) continue;
      const part = (at - a.lastUpdate) / (b.lastUpdate - a.lastUpdate);
      shown.push(vehicle);
      truth.push({ lat: a.lat + (b.lat - a.lat) * part, lon: a.lon + (b.lon - a.lon) * part });
    }
    TRUST.forEach((value, i) => {
      trust = value;
      compute.advance(data, days, seconds, shown, at, 9).forEach((place, k) => { if (place.estimated) errors[i].push(metres(place, truth[k])); });
    });
  });
  return { drives: drives.filter(drive => drive.type && drive.parts.length), errors };
}

/** Which trust showed vehicles closest to the truth; the learned table must be at least 1 % better than none */
export function judge(errors) {
  // A few lost vehicles hundreds of metres away must not decide
  const mean = list => list.reduce((sum, value) => sum + Math.min(value, 300), 0) / list.length, scores = errors.map(mean);
  const median = list => Math.round(list.toSorted((a, b) => a - b)[list.length >> 1]);
  let best = scores.indexOf(Math.min(...scores));
  if (!(scores[best] < scores[0] * 0.99)) best = 0;
  return { trust: TRUST[best], before: median(errors[0]), after: median(errors[best]), samples: errors[0].length };
}

const save = (name, content) => { writeFileSync(`${name}.part`, content); renameSync(`${name}.part`, name); };
async function download(url, name) {
  const response = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  save(name, Buffer.from(await response.arrayBuffer()));
}

async function learn() {
  let state = existsSync('znanje.v8') ? deserialize(readFileSync('znanje.v8')) : { last: '', roads: new Map() };
  const today = dayOf(Date.now()), waiting = existsSync('dani') ? readdirSync('dani').map(name => name.slice(0, 10)).filter(day => day > state.last && day < today).sort() : [];
  if (!waiting.length) return console.log('Nema novog dana za ucenje');
  await download('https://transitly.eu/api/shapes/zagreb', 'trase.json');
  const { shapes } = JSON.parse(readFileSync('trase.json', 'utf8'));
  if (!shapes?.length) throw new Error('Transitly trenutacno nema trase');
  for (const day of waiting) {
    const polls = readDay(gunzipSync(readFileSync(`dani/${day}.tsv.gz`)).toString()), wanted = new Set(polls.flatMap(({ fixes }) => fixes.map(fix => fix.tripId)));
    let data = existsSync('vozni-red.zip') ? await readTimetable('vozni-red.zip', wanted, shapes) : null;
    if (!(data?.share > 0.8)) {
      await download('https://www.zet.hr/gtfs-scheduled/latest', 'vozni-red.zip');
      data = await readTimetable('vozni-red.zip', wanted, shapes);
    }
    if (data.share < 0.5) console.log(`${day}: vozni red ne odgovara voznjama, dan se preskace`);
    else {
      const unpacked = state.roads.size ? new Map(Object.entries(pack(state.roads)).map(([key, bytes]) => [key, new Uint8Array(Buffer.from(bytes, 'base64'))])) : null;
      const { drives, errors } = replay(polls, data, unpacked), result = errors[0].length > 1000 ? { day, ...judge(errors) } : null;
      state = { last: day, roads: learnDrives(state.roads, drives) };
      if (result) {
        const { trust, ...report } = result;
        save('learned.json', JSON.stringify({ trust, report, roads: trust ? pack(state.roads) : {} }));
        console.log(`${day}: bez ucenja ${report.before} m, s ucenjem ${report.after} m (${report.samples} provjera)${trust ? '' : ', jos nije bolje pa se ne koristi'}`);
      } else console.log(`${day}: nauceno ${drives.length} voznji; provjera tocnosti krece iduci dan`);
    }
    state.last = day;
    save('znanje.v8', serialize(state));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await { zapisi: record, nauci: learn }[process.argv[2]]();
