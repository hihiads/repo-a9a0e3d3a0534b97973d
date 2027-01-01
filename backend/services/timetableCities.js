// Hrvatski gradovi s javnim voznim redom. Gradovi s `live` imaju i kašnjenja vožnji uživo (GTFS-RT TripUpdates), pa su vozila pomaknuta za njih;
// GPS položaje nitko od njih ne objavljuje.
// Vozne redove objavljuju prijevoznici i nacionalna točka promet-info.hr, a slaže ih Transitous (https://transitous.org).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decode, shapeKey, withoutSpikes } from './routeShapes.js';

const feed = name => `https://api.transitous.org/gtfs/hr_${name}.gtfs.zip`;
const baguette = name => `https://rt.gtfs.baguette.pirnet.si/gtfs-rt/${name}/trip_updates.pb`, misc = name => `https://rt-misc.ojpp-http.pirnet.si/${name}/trip-updates.pb`;

// U osječkom voznom redu stoje interni brojevi, pa se javna linija prepoznaje po nazivu (https://web.gpp-osijek.com/polasci-2/); redoslijed je bitan
const OSIJEK_LINES = [
  [/BIKARA|TRG A|HR\.REPUBLIKE/, 'T2'], [/^(?!.*TENJA).*(ZELENO POLJE|Z\.? ?POLJE|VIŠNJEVAC|PODGRAĐE)/, 'T1'], [/FILIPOVICA|CVJ/, '3B'], [/TRANZIT.*ČEPIN 3|ČEPIN 3.*TRANZIT/, '3A'],
  [/TRANZIT.*ČEPIN 4|ČEPIN 4.*TRANZIT/, '4A'], [/TENJA.*BRIJEŠĆE|BRIJEŠĆE/, '4B'], [/TRPIMIROVA.*TENJA/, '3C'], [/ČEPIN 4|TENJA 4/, '4'], [/ČEPIN 3|TENJA 3/, '3'],
  [/JUG II - VPG/, '1'], [/JOSIPOVAC|BIJELO BRDO|SARVAŠ/, '5'], [/IND\S* ?ZONA/, '7'], [/IVANOVAC|TVRĐAVICA|BRIJEST|PODRAVLJE/, '6'],
  [/BOL(NICA)?\b.*JUG II|JUG II.*BOL/, '8'], [/DRINSKA|USKE NJIVE|MAČKAMAMA/, '2'], [/JUG II|KANIŽLIĆ|V\.?P\.? ?G|P\. GORE/, '1'], [/RETFALA|HRVATSKE REPUBLIKE/, '10']
];
const osijekLine = route => OSIJEK_LINES.find(([match]) => match.test(route.route_long_name))?.[1] ?? null;

/**
 * `line` daje javni broj linije; linije bez njega (vožnje do garaže i školske) ne prikazujemo.
 * `places` ispravlja stanice kojima je u izvoru upisano zamjensko mjesto.
 */
export const TIMETABLE_CITIES = [
  { id: 'split', name: 'Split', operator: 'Promet Split', center: [43.5081, 16.4402], feed: feed('split'), live: baguette('prometSplit'), in: ['Splitu', 'Split'] },
  { id: 'osijek', name: 'Osijek', operator: 'GPP Osijek', center: [45.5560, 18.6900], feed: feed('osijekgpp'), in: ['Osijeku', 'Osijek'], trams: true, line: osijekLine,
    places: { 'HR:GPP:Quay:35:': [45.566883, 18.617413] } },
  { id: 'zadar', name: 'Zadar', operator: 'Liburnija', center: [44.1157, 15.2300], feed: feed('zadar'), live: baguette('liburnijaZadar'), in: ['Zadru', 'Zadar'] },
  { id: 'pula', name: 'Pula', operator: 'Pulapromet', center: [44.8690, 13.8470], feed: feed('pulapromet'), live: misc('pulapromet'), in: ['Puli', 'Pula'], line: route => route.route_short_name.replace(/-[a-z]$/, '') },
  { id: 'dubrovnik', name: 'Dubrovnik', operator: 'Libertas Dubrovnik', center: [42.6507, 18.0930], feed: feed('dubrovnik-libertas'), in: ['Dubrovniku', 'Dubrovnik'] },
  { id: 'sibenik', name: 'Šibenik', operator: 'Gradski parking Šibenik', center: [43.7350, 15.8950], feed: feed('gradski-parking'), live: misc('sibenik'), in: ['Šibeniku', 'Šibenik'] },
  { id: 'karlovac', name: 'Karlovac', operator: 'Autotransport Karlovac', center: [45.4910, 15.5550], feed: feed('karlovac'), in: ['Karlovcu', 'Karlovac'] },
  { id: 'sisak', name: 'Sisak', operator: 'Auto promet Sisak', center: [45.4850, 16.3730], feed: feed('sisak'), live: baguette('apSisak'), in: ['Sisku', 'Sisak'], line: route => route.route_short_name || route.route_long_name.slice(0, 1) }
];
/** Gradovi u probi: samo oni s podacima uživo i samo na probnoj adresi */
export const TRIAL_HOST = 'proba.transitly.eu';
export const TRIAL_CITIES = TIMETABLE_CITIES.filter(({ live }) => live);

/** Mora se primijeniti prije stopsKey, i na serveru i u scripts/routes/buildStops.mjs */
export function placeStops(stops, { places = {} }) {
  for (const stop of stops) if (places[stop.stop_id]) [stop.stop_lat, stop.stop_lon] = places[stop.stop_id];
}
const lineOf = (city, route) => (city.line ? city.line(route) : route.route_short_name)?.trim() || null;

/** Otisak slijeda stanica: ključ složene trase kad je izvor nema */
export const stopsKey = stops => createHash('sha1').update(stops.map(stop => `${Number(stop.stop_lat).toFixed(4)},${Number(stop.stop_lon).toFixed(4)}`).join(';')).digest('base64url').slice(0, 12);

const SMALL = new Set(['i', 'u', 'na', 'od', 'do', 'kod']);
const CAPITALS = new Set(['AK', 'GP', 'HNK', 'KBC', 'MIO', 'OŠ', 'SC', 'TC', 'TTTS', 'VPG', 'ZOO']);
/** „VIŠNJEVAC / UL. S. RADIĆA” -> „Višnjevac / Ul. S. Radića”; nazivi koji nisu pisani samo velikim slovima ostaju */
export function calmName(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').replace(/^[-–\s]+|[-–\s]+$/g, '');
  if (name.length < 4 || name !== name.toLocaleUpperCase('hr')) return name;
  return name.replace(/\p{L}+/gu, (word, at) => {
    const small = word.toLocaleLowerCase('hr');
    if (/^[IVX]{2,}$/.test(word) || CAPITALS.has(word)) return word;
    return at && SMALL.has(small) && name[at + word.length] !== '.' ? small : word[0] + small.slice(1);
  });
}

// Metri u ravnini oko Hrvatske; točnost je dovoljna za izlete od 20 m
const plane = point => [point[1] * 79_500, point[0] * 110_540, point];
const commonest = counts => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
const count = (counts, key) => counts.set(key, (counts.get(key) ?? 0) + 1);

const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/**
 * Sređuje učitani vozni red: jedna linija po broju (izvori je zapisuju posebno za svaki smjer i varijantu), smjer vožnje i kad ga izvor nema,
 * te trase složene na ulice i tračnice (backend/data/shapes/, scripts/routes).
 */
export function tidyTimetable(data, city, shapeFile = new URL(`../data/shapes/${city.id}.json`, import.meta.url)) {
  // Zadarski izvor subotnjim uslugama ne označi dan, iako im je oznaka upravo taj datum
  for (const service of data.calendar ?? []) {
    if (service.start_date === service.end_date && String(service.service_id).replaceAll('-', '') === service.start_date) for (const day of WEEK) service[day] = '1';
  }
  let ownShapes = {};
  try { ownShapes = JSON.parse(readFileSync(shapeFile, 'utf8')); } catch (error) { console.error(`[${city.name}] trase:`, error.message); }
  const drawn = new Map(), lines = new Map();
  let missing = 0;
  placeStops(data.stops, city);
  for (const stop of data.stops) stop.stop_name = calmName(stop.stop_name);
  for (const trip of data.trips) {
    const entries = data.stopTimesByTrip.get(String(trip.trip_id).trim()) ?? [], order = [];
    for (let i = 0; i < entries.length; i += 2) order.push([entries[i + 1], data.stops[entries[i]]]);
    const stops = order.sort((a, b) => a[0] - b[0]).map(([, stop]) => stop), route = data.routesById.get(String(trip.route_id));
    let type = String(route.route_type);
    if (!trip.shape_id && stops.length > 1) {
      const key = stopsKey(stops), shape = ownShapes[key];
      if (shape) { drawn.set(key, shape); trip.shape_id = key; type = shape[0] === 'T' ? '0' : '3'; } else missing++;
    }
    trip.trip_headsign = calmName(trip.trip_headsign) || stops.at(-1)?.stop_name || '';
    if (!stops.length) continue;
    const name = lineOf(city, route), key = `${type}:${name}`;
    const line = lines.get(key) ?? lines.set(key, { name, type, routes: new Map(), headsigns: new Map(), trips: [] }).get(key);
    count(line.routes, route); count(line.headsigns, trip.trip_headsign); line.trips.push(trip);
  }
  data.routes = [...lines.values()].map(({ name, type, routes, headsigns, trips }) => {
    const route = commonest(routes), id = `${type === '0' ? 't' : 'b'}${name}`, long = calmName(route.route_long_name);
    for (const trip of trips) trip.route_id = id;
    return { ...route, route_id: id, route_short_name: name, route_long_name: /^(GP - Linija.*)?$/.test(long) ? commonest(headsigns) : long, route_type: type };
  });
  data.routesById = new Map(data.routes.map(route => [route.route_id, route]));
  const routeByShape = new Map(data.trips.map(trip => [String(trip.shape_id ?? ''), trip.route_id]));
  let unmatched = 0;
  for (const shape of data.shapeResponse.shapes) {
    const key = shapeKey(shape.coordinates);
    if (ownShapes[key]) { shape.coordinates = decode(ownShapes[key].slice(1)); continue; }
    unmatched++;
    shape.pending = key;
    shape.coordinates = withoutSpikes(shape.coordinates.map(plane)).map(([, , point]) => point);
  }
  if (unmatched) console.warn(`[${city.name}] ${unmatched} trasa nije složeno na ulice; pokrenuti scripts/routes/build.mjs`);
  data.shapeResponse.shapes.push(...[...drawn].map(([id, shape]) => ({ id, coordinates: decode(shape.slice(1)) })));
  for (const shape of data.shapeResponse.shapes) {
    shape.routeId = routeByShape.get(String(shape.id)) ?? '';
    shape.color = data.routesById.get(shape.routeId)?.route_color || null;
  }
  data.shapeResponse.count = data.shapeResponse.shapes.length;
  if (missing) console.warn(`[${city.name}] ${missing} vožnji nema trasu; pokrenuti scripts/routes/buildStops.mjs`);
  return data;
}

const REFRESH = 12 * 3600_000, IDLE = 30 * 60_000, RETRY = 60_000;

/** Vozni redovi gradova: učitavaju se kad ih netko prvi put otvori i otpuštaju kad ih pola sata nitko ne treba, da ne troše memoriju. */
export function createTimetables(load, now = Date.now) {
  const states = new Map(TIMETABLE_CITIES.map(city => [city.id, { city, data: null, updated: 0, used: 0, tried: -Infinity, error: null, pending: null }]));
  function refresh(state) {
    state.tried = now();
    return state.pending ??= load(state.city)
      .then(data => Object.assign(state, { data: tidyTimetable(data, state.city), updated: now(), error: null }))
      .catch(error => { state.error = error.message; console.error(`[${state.city.name}] ✗ ${error.message}`); })
      .finally(() => { state.pending = null; });
  }
  return {
    has: id => states.has(id),
    get: id => states.get(id),
    /** Bilježi da se grad koristi i čeka prvi vozni red; stari vozni red vrijedi dok se novi učitava */
    async ready(id, wait = 8_000) {
      const state = states.get(id);
      state.used = now();
      if ((!state.data || now() - state.updated > REFRESH) && (state.pending || now() - state.tried > RETRY)) {
        const loading = refresh(state);
        if (!state.data) { let timer; await Promise.race([loading, new Promise(resolve => { timer = setTimeout(resolve, wait); })]); clearTimeout(timer); }
      }
    },
    release() { for (const state of states.values()) if (state.data && now() - state.used > IDLE) state.data = null; }
  };
}
