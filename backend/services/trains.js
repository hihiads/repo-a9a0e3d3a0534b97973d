// Vlakovi uživo s neovisnog servisa HŽPP Live (hzpp.top), uz dopuštenje autora i vidljiv izvor na karti.
// Položaj je njihova procjena iz voznog reda i prijavljenog kašnjenja, ne GPS.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchFeed } from './gtfsArchive.js';
import { simplifyShape } from './simplifyShape.js';

const ORIGIN = 'https://api.hzpp.top';
const TTL = 27_000; // malo kraće od osvježavanja karte (30 s), da svaki krug donese novi položaj
const STALE_AFTER = 3 * 60_000;
const RETRY_AFTER = 60_000;
/** Karta dobiva i koliko metara vlak prijeđe do idućeg osvježavanja, pa ga crta tamo gdje jest, a ne pola minute iza */
const AHEAD_SECONDS = 30;
const PATH_GAP = 3000;
const PATH_ID = /^path_[A-Za-z0-9]{10,40}$/;

const text = value => String(value ?? '').slice(0, 80);
const time = value => Number.isFinite(value) ? value : null;
const CAR_KINDS = { electricLocomotive: 'l', dieselLocomotive: 'l', dieselShuntingEngine: 'l', passengerVehicle: 'w' };

/** Vozila od čela prema kraju kao "serija/izgled/vrsta"; izgled je broj slike, po kojem karta bira model i boje */
const cars = composition => [...composition?.locomotives ?? [], ...composition?.wagons ?? []].slice(0, 20)
  .map(car => [car?.series, String(car?.image ?? '').split('/').pop(), CAR_KINDS[car?.type] ?? 'm'].map(part => String(part ?? '').replace(/[^\w.-]/g, '').slice(0, 12)).join('/'));

function metersAhead({ state, speedKmh, legLengthMeters, legDistanceMeters }) {
  if (state !== 'moving' || !(speedKmh > 0)) return 0;
  const left = legLengthMeters - legDistanceMeters, way = speedKmh / 3.6 * AHEAD_SECONDS;
  return Math.round(Math.max(0, Number.isFinite(left) ? Math.min(left, way) : way));
}

/** Sažetak odgovora /snapshot/active: samo vlakovi s položajem i samo polja koja karta prikazuje. */
export function compactTrains(payload) {
  if (!Array.isArray(payload?.data)) throw new Error('neočekivan odgovor');
  return payload.data.flatMap(run => {
    const { latitude: lat, longitude: lon, bearing, state } = run?.position ?? {};
    if (run?.isRouteBus || !Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(run.stops)) return [];
    const delay = run.realtime?.available ? run.realtime.delayMinutes : null;
    return [{
      id: text(run.id), number: text(run.trainNumber), category: text(run.category),
      from: text(run.origin?.name), to: text(run.destination?.name),
      lat, lon, bearing: time(bearing), moving: state === 'moving', ahead: metersAhead(run.position),
      path: PATH_ID.test(run.position.pathId) ? run.position.pathId : null, cars: cars(run.composition),
      delay: Number.isFinite(delay) ? Math.max(0, Math.round(delay)) : null,
      stops: run.stops.map(stop => ({
        name: text(stop.name), at: time(stop.adjustedArrival) ?? time(stop.adjustedDeparture), passed: Boolean(stop.passed), bus: Boolean(stop.busAffected)
      }))
    }];
  });
}

async function read(path) {
  const response = await fetchFeed(`${ORIGIN}${path}`, { allowedOrigin: ORIGIN, timeout: 10_000, maxBytes: 8 * 1024 * 1024 });
  if (!response.ok) {
    response.body?.destroy();
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

/**
 * Jedan zahtjev prema izvoru za sve korisnike, najviše svakih 27 s i samo dok netko gleda kartu.
 * Nakon greške izvor pustimo na miru minutu; stare položaje vraćamo najviše 3 minute, pa null.
 */
export function createTrainFeed(readSnapshot = () => read('/snapshot/active')) {
  let result = null, pending = null, nextTry = 0;
  return async (now = Date.now()) => {
    if (now >= nextTry) {
      pending ??= (async () => {
        try {
          result = { updatedAt: now, trains: compactTrains(await readSnapshot()) };
          nextTry = now + TTL;
        } catch (error) {
          nextTry = now + RETRY_AFTER;
          console.error('[Vlakovi]', error.message);
        } finally { pending = null; }
      })();
      await pending;
    }
    return result && now - result.updatedAt < STALE_AFTER ? result : null;
  };
}

/** GeoJSON pruge jedne vožnje -> [lat, lon] redom kojim vlak vozi; dijelove koji se samo dodiruju spaja u jednu crtu */
export function compactPath(payload) {
  const points = (payload?.features ?? []).filter(({ geometry }) => geometry?.type === 'LineString')
    .flatMap(({ geometry }) => geometry.coordinates).map(([lon, lat]) => [lat, lon]);
  if (points.length < 2 || !points.every(point => point.every(Number.isFinite))) throw new Error('neočekivana putanja');
  return simplifyShape(points, { toleranceMeters: 0.4, decimals: 6 });
}

/**
 * Putanje po pruzi: svaku od izvora tražimo jednom, jednu po jednu s razmakom, i trajno je čuvamo na disku.
 * Traže se samo putanje vlakova koji upravo voze, pa posjetitelj ne može pokretati zahtjeve prema izvoru.
 */
export function createTrainPaths(directory, { readPath = runId => read(`/geo/runs/${encodeURIComponent(runId)}`), gap = PATH_GAP } = {}) {
  const ready = new Set(), waiting = new Map();
  let working = null;
  const file = id => join(directory, `${id}.json`);
  const work = async () => {
    await mkdir(directory, { recursive: true });
    for (const [id, runId] of waiting) {
      waiting.delete(id);
      try {
        const body = JSON.stringify(compactPath(await readPath(runId)));
        await writeFile(`${file(id)}.tmp`, body);
        await rename(`${file(id)}.tmp`, file(id));
        ready.add(id);
        await new Promise(resolve => { setTimeout(resolve, gap); });
      } catch (error) {
        // Nakon greške stajemo; idući krug karte pokušat će opet
        waiting.clear();
        console.error('[Vlakovi] putanja', error.message);
        await new Promise(resolve => { setTimeout(resolve, gap * 20); });
      }
    }
  };
  return {
    /** Dodaje putanje koje još nemamo; vraća obećanje samo radi testa */
    async want(trains) {
      for (const { path, id } of trains) {
        if (!path || ready.has(path) || waiting.has(path)) continue;
        if (await readFile(file(path)).then(() => true, () => false)) ready.add(path); else waiting.set(path, id);
      }
      if (waiting.size) await (working ??= work().finally(() => { working = null; }));
    },
    has: id => ready.has(id),
    file
  };
}
