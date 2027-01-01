import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calmName, createTimetables, stopsKey, tidyTimetable, TIMETABLE_CITIES } from './timetableCities.js';
import { encode } from './routeShapes.js';
import { cityHtml } from './cityPage.js';

const osijek = TIMETABLE_CITIES.find(({ id }) => id === 'osijek');
const osijekLine = name => osijek.line({ route_short_name: '999', route_long_name: name });
/** Dvije linije istog broja u dva smjera, bez trasa i smjera vožnje, kao u osječkom i šibenskom izvoru */
function feed() {
  const data = {
    routes: [{ route_id: 'x', route_short_name: '513', route_long_name: 'BIKARA-TRG A.STARČEVIĆA', route_type: '3' }, { route_id: 'y', route_short_name: '350', route_long_name: 'BIKARA - TRG ANTE STARČEVIĆA', route_type: '0' }],
    stops: [{ stop_id: 'a', stop_name: 'BIKARA', stop_lat: '45.5', stop_lon: '18.6' }, { stop_id: 'b', stop_name: 'TRG A. STARČEVIĆA', stop_lat: '45.51', stop_lon: '18.61' }],
    trips: [{ trip_id: '1', route_id: 'x', service_id: 's' }, { trip_id: '2', route_id: 'y', service_id: 's' }],
    stopTimesByTrip: new Map([['1', [0, 1, 1, 2]], ['2', [1, 3, 0, 9]]]), shapeResponse: { shapes: [], status: 'loaded', count: 0 }
  };
  data.routesById = new Map(data.routes.map(route => [route.route_id, route]));
  return data;
}

test('Osijek routes get their public line numbers and garage trips are left out', () => {
  for (const [name, line] of [['ZELENO POLJE - VIŠNJEVAC', 'T1'], ['BIKARA-KOLODVOR-TRG A.STARČEVIĆA-BIKARA', 'T2'], ['BIJELO BRDO - JOSIPOVAC', '5'], ['BRIJEŠĆE - TENJA 4/3', '4B'],
    ['TVRĐAVICA - IVANOVAC', '6'], ['JUG II - BOLNICA - JUG II', '8'], ['ČEPIN 4 - TRANZIT', '4A'], ['TENJA 3 - ČEPIN 3', '3'], ['JUG II - VPG - JOSIPOVAC', '1'], ['REMIZA - ŠKOLA', null], ['GRAD OSIJEK - GPP OSIJEK', null]]) {
    assert.equal(osijekLine(name), line, name);
  }
});

test('shouted names calm down and mixed-case names stay', () => {
  assert.equal(calmName('VIŠNJEVAC / UL. S.  RADIĆA'), 'Višnjevac / Ul. S. Radića');
  assert.equal(calmName('JUG II - OKRETIŠTE BIKARA'), 'Jug II - Okretište Bikara');
  assert.equal(calmName('- Zadar AK'), 'Zadar AK');
  assert.equal(calmName(undefined), '');
});

test('one line per number, directions from the last stop and shapes drawn on rails', () => {
  const data = feed(), file = join(mkdtempSync(join(tmpdir(), 'shapes-')), 'osijek.json'), key = stopsKey(data.stops), line = [[45.5, 18.6], [45.505, 18.607], [45.51, 18.61]];
  writeFileSync(file, JSON.stringify({ [key]: 'T' + encode(line), [stopsKey([...data.stops].reverse())]: 'T' + encode([...line].reverse()) }));
  tidyTimetable(data, osijek, file);
  assert.deepEqual(data.routes.map(route => [route.route_id, route.route_short_name, route.route_type]), [['tT2', 'T2', '0']]);
  assert.deepEqual(data.trips.map(trip => [trip.route_id, trip.trip_headsign]), [['tT2', 'Trg A. Starčevića'], ['tT2', 'Bikara']]);
  assert.deepEqual(data.shapeResponse.shapes.map(shape => [shape.id, shape.routeId]), [[key, 'tT2'], [data.trips[1].shape_id, 'tT2']]);
  assert.deepEqual(data.shapeResponse.shapes[0].coordinates, line);
});

test('a timetable is loaded once on demand, kept through a failed refresh and released when idle', async () => {
  let now = 0, loads = 0, fail = false;
  const cities = createTimetables(async () => { loads++; if (fail) throw new Error('HTTP 503'); return feed(); }, () => now);
  assert.equal(cities.has('split'), true);
  assert.equal(cities.has('constructor'), false);
  await Promise.all([cities.ready('osijek'), cities.ready('osijek')]);
  assert.equal(loads, 1);
  assert.equal(cities.get('osijek').data.trips.length, 2);
  now = 13 * 3600_000; fail = true;
  await cities.ready('osijek'); await new Promise(setImmediate);
  assert.equal(loads, 2);
  assert.equal(cities.get('osijek').data.trips.length, 2, 'the old timetable stays');
  await cities.ready('osijek');
  assert.equal(loads, 2, 'no retry within a minute');
  now += 31 * 60_000; cities.release();
  assert.equal(cities.get('osijek').data, null);
});

test('every city has a page with its own title and says nothing about live data or ZET', () => {
  const html = '<html lang="hr"><title>x</title><meta name="description" content="ZET uživo"><link rel="canonical" href="https://transitly.eu/"><span class="transit-loader__label">Učitavam ZET</span>';
  for (const { id, operator } of TIMETABLE_CITIES) {
    const page = cityHtml(html, id);
    assert.ok(page.includes(operator) && page.includes(`https://transitly.eu/${id}/`), id);
    assert.doesNotMatch(page, /ZET|uživo/, id);
  }
});

test('a one-day service named by its date runs that day even when the source marks no weekday', () => {
  const day = (service_id, end_date) => ({ service_id, start_date: '20270102', end_date, saturday: '0' });
  const data = { ...feed(), calendar: [day('2027-01-02', '20270102'), day('x', '20270102'), day('2027-01-02', '20270109')] };
  tidyTimetable(data, TIMETABLE_CITIES.find(({ id }) => id === 'zadar'));
  assert.deepEqual(data.calendar.map(({ saturday }) => saturday), ['1', '0', '0']);
});
