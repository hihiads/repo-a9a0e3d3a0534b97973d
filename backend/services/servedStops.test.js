import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cachedServedStopIds, servedStopIds, servicesRunningWithin, withinHorizon } from './servedStops.js';

// 2026-11-30 je ponedjeljak
const today = { year: 2026, month: 11, day: 30 };
const weekdays = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' };
const none = { monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '0', sunday: '0' };

const calendar = [
  { service_id: 'radni', start_date: '20260101', end_date: '20261231', ...weekdays },
  // end_date je u budućnosti, ali se ne vozi nijedan dan u tjednu
  { service_id: 'nikad', start_date: '20260101', end_date: '20261231', ...none },
  // istekao
  { service_id: 'istekao', start_date: '20260101', end_date: '20261120', ...weekdays },
  // počinje tek za mjesec dana
  { service_id: 'kasnije', start_date: '20261231', end_date: '20270630', ...weekdays },
  { service_id: 'samo_izuzetak', start_date: '20260101', end_date: '20261231', ...none },
  { service_id: 'ukinut', start_date: '20260101', end_date: '20261231', ...weekdays },
];
const calendarDates = [
  { service_id: 'samo_izuzetak', date: '20261205', exception_type: '1' },
  // ukidanje svih radnih dana unutar horizonta od 14 dana (30.11. – 13.12.)
  ...['20261130', '20261201', '20261202', '20261203', '20261204', '20261207', '20261208', '20261209', '20261210', '20261211']
    .map(date => ({ service_id: 'ukinut', date, exception_type: '2' })),
];
const trips = [
  { trip_id: 't0', service_id: 'radni' },
  { trip_id: 't1', service_id: 'nikad' },
  { trip_id: 't2', service_id: 'istekao' },
  { trip_id: 't3', service_id: 'kasnije' },
  { trip_id: 't4', service_id: 'samo_izuzetak' },
  { trip_id: 't5', service_id: 'ukinut' },
];

test('lists services that really run within the horizon', () => {
  const running = servicesRunningWithin(calendar, calendarDates, today, 14);
  assert.deepEqual([...running].sort(), ['radni', 'samo_izuzetak']);
});

test('a service that starts later is included once the horizon reaches it', () => {
  assert.ok(servicesRunningWithin(calendar, calendarDates, { year: 2026, month: 12, day: 20 }, 14).has('kasnije'));
});

test('keeps only stops with a departure on a running service (indexed stop times)', () => {
  // stopTimesByStop: [tripIndex, seconds, sequence] po polasku
  const stopTimesByStop = new Map([
    ['A', Uint32Array.from([0, 3600, 1])],            // radni -> ostaje
    ['B', Uint32Array.from([1, 3600, 1])],            // servis se nikad ne vozi
    ['C', Uint32Array.from([2, 3600, 1])],            // servis je istekao
    ['D', Uint32Array.from([3, 3600, 1])],            // servis počinje poslije horizonta
    ['E', Uint32Array.from([4, 3600, 1])],            // vozi samo zbog izuzetka -> ostaje
    ['F', Uint32Array.from([5, 3600, 1])],            // sve ukinuto u horizontu
    ['G', Uint32Array.from([1, 3600, 1, 0, 7200, 2])],// prva vožnja mrtva, druga radna -> ostaje
    ['H', new Uint32Array(0)],                         // bez ijednog polaska
  ]);
  const ids = servedStopIds({ calendar, calendarDates, trips, stopTimesByStop }, today, 14);
  assert.deepEqual([...ids].sort(), ['A', 'E', 'G']);
});

test('works with plain stop_times rows too', () => {
  const stopTimes = [
    { trip_id: 't0', stop_id: 'A' },
    { trip_id: 't1', stop_id: 'B' },
    { trip_id: 'nepoznat', stop_id: 'C' },
  ];
  const ids = servedStopIds({ calendar, calendarDates, trips, stopTimes }, today, 14);
  assert.deepEqual([...ids], ['A']);
});

test('a request while stop times are still loading does not lock an empty list for the day', () => {
  // Pri pokretanju servera stops i trips su već objavljeni, a stopTimesByStop je još prazan
  const data = { stops: [{ stop_id: 'A' }], trips, calendar, calendarDates, stopTimesByStop: new Map() };
  assert.equal(cachedServedStopIds(data, today).size, 0);
  // Učitavanje završi: isti stops i trips, novi indeks polazaka
  data.stopTimesByStop = new Map([['A', [0, 28800, 1]]]);
  assert.deepEqual([...cachedServedStopIds(data, today)], ['A']);
  // Isti dan, isti podaci: vraća spremljeni rezultat
  assert.equal(cachedServedStopIds(data, today), cachedServedStopIds(data, today));
});

test('withinHorizon keeps services from yesterday up to the horizon and those only in calendar_dates', () => {
  const rows = [['prosli', '20261101', '20261128'], ['jucer', '20261101', '20261129'], ['rub', '20270129', '20270204'], ['daleko', '20270130', '20270205']]
    .map(([service_id, start_date, end_date]) => ({ service_id, start_date, end_date }));
  const trips = [...rows.map(row => row.service_id), 'iznimka'].map(service_id => ({ trip_id: service_id, service_id }));
  const kept = withinHorizon({ calendar: rows, trips }, today, 60);
  assert.deepEqual(kept.calendar.map(row => row.service_id), ['jucer', 'rub']);
  assert.deepEqual(kept.trips.map(trip => trip.trip_id), ['jucer', 'rub', 'iznimka']);
});
