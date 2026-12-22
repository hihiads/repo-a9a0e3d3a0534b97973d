import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runCode, runSchedule, scheduledTripsNow, tripBounds } from './runSchedule.js';

test('a run lists today\'s trips on every line it serves, in time order', () => {
  const trips = [
    { trip_id: '0_1_16101_161_2', route_id: '161', service_id: 'w', trip_headsign: 'Štrpet' },
    { trip_id: '0_1_16101_133_3', route_id: '133', service_id: 'w', trip_headsign: 'Čehi' },
    { trip_id: '0_1_16101_161_1', route_id: '161', service_id: 'w', trip_headsign: 'Savski most' },
    { trip_id: '0_1_16102_161_4', route_id: '161', service_id: 'w', trip_headsign: 'Štrpet' },
    { trip_id: '0_1_16101_161_5', route_id: '161', service_id: 'sunday', trip_headsign: 'Štrpet' }
  ];
  const h = hours => hours * 3600;
  // stanica -> [vožnja, sekunde, redni broj]
  const stopTimesByStop = new Map([
    ['A', [0, h(6), 1, 1, h(7.5), 2, 2, h(4), 1, 3, h(6), 1, 4, h(8), 1]],
    ['B', [0, h(6.5), 2, 1, h(7), 1, 2, h(4.75), 2, 3, h(6.5), 2, 4, h(8.5), 2]]
  ]);
  const schedule = runSchedule({
    trips, bounds: tripBounds(trips.length, stopTimesByStop), activeServices: new Set(['w']), run: '16101',
    routesById: new Map([['161', { route_short_name: '161', route_type: '3' }], ['133', { route_short_name: '133', route_type: '3' }]]),
    stopsById: new Map([['A', { stop_name: 'Savski most' }], ['B', { stop_name: 'Štrpet' }]])
  });
  assert.deepEqual(schedule.map(trip => `${trip.start}-${trip.end} ${trip.line} ${trip.from}>${trip.to}`), [
    '04:00-04:45 161 Savski most>Štrpet', '06:00-06:30 161 Savski most>Štrpet', '07:00-07:30 133 Štrpet>Savski most'
  ]);
  assert.equal(runCode('0_1_17605_177_10033'), '17605');
  assert.equal(runCode('weird'), null);
});

test('scheduled trips in progress are counted per line, including yesterday after midnight', () => {
  const trips = [
    { trip_id: 'a', route_id: '6', service_id: 'today' },
    { trip_id: 'b', route_id: '6', service_id: 'today' },
    { trip_id: 'c', route_id: '6', service_id: 'other' },
    { trip_id: 'd', route_id: '31', service_id: 'yesterday' }
  ];
  const h = hours => hours * 3600;
  const bounds = tripBounds(4, new Map([['A', [0, h(0), 1, 1, h(0.2), 1, 2, h(0), 1, 3, h(24.1), 1]], ['B', [0, h(0.5), 2, 1, h(0.25), 2, 2, h(1), 2, 3, h(24.6), 2]]]));
  const counts = scheduledTripsNow({ trips, bounds, routesById: new Map([['6', { route_short_name: '6' }], ['31', { route_short_name: '31' }]]),
    servicesToday: new Set(['today']), servicesYesterday: new Set(['yesterday']), nowSeconds: h(0.3) });
  assert.deepEqual(Object.fromEntries(counts), { 6: 1, 31: 1 });
});
