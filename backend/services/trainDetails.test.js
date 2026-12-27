import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTrainDetails } from './trainDetails.js';

const HOUR = 3_600_000;
const replies = {
  '/runs/run_1/weather': { stops: [{ entityName: 'Split', weather: { icon: 'cloudy', temperatureC: 6, validAt: 'x' } }, { entityName: 'Knin', weather: null }] },
  '/trains/520/stats': { period: { days: 30 }, runs: { total: 7, onTime: 3, late: 2, delayed: 2 }, stats: { averageDelayMinutes: 3, punctualityPercent: 42.9 }, daily: [{ date: '2026-12-21', allDelayMinutes: 10 }], stations: [] },
  '/trains/520/calendar': { startDate: 'a', endDate: 'b', trips: [{ operating: { messages: ['Vozi svakodnevno.'] } }, { operating: { messages: ['Vozi svakodnevno.'] } }] },
  '/trains/520': { nextDepartureAt: 'n', vagonwebUrl: 'javascript:alert(1)' },
  '/vehicle-series': [{ id: 's0', series: '7024', image: '/images/1', specifications: {} }, { id: 's1', series: '7024', image: '/images/7503', operator: 'HŽPP', specifications: { seats: 150, maximumSpeedKmh: 160, bogieType: null } }],
  '/passenger-series': [{ seriesId: 'p1', vehicleSeriesId: 's1' }],
  '/passenger-series/p1': { variants: [{ vehicleSeriesId: 's1', specifications: { image: '/images/7503', passengerFeatures: { wifi: true, toilets: null }, capacity: { seats: 151 } } }] },
  '/vehicles/907/stats': { appearanceCount: 118 },
  '/vehicles/907/history?limit=10': [{ serviceDate: '2026-12-27', trainNumber: '520', category: 'IC', delayMinutes: 3 }]
};

function setup() {
  const asked = [], state = { now: 0, broken: false, active: 0 };
  const read = async path => {
    assert.equal(++state.active, 1, 'one request at a time');
    asked.push(path);
    await new Promise(resolve => { setTimeout(resolve, 1); });
    state.active--;
    if (state.broken) throw new Error('test');
    if (!(path in replies)) throw Object.assign(new Error('HTTP 404'), { status: 404 });
    return { data: replies[path] };
  };
  return { asked, state, details: createTrainDetails({ read, gap: 0, clock: () => state.now }) };
}
const train = { id: 'run_1', number: '520' };

test('train details are asked for once, one at a time, and shared by all viewers', async () => {
  const { asked, state, details } = setup();
  const [first] = await Promise.all([details.train(train), details.train(train)]);
  assert.equal(asked.length, 6);
  assert.deepEqual(first.weather.map(stop => [stop.name, stop.temperature, stop.wind]), [['Split', 6, null]]);
  assert.deepEqual([first.stats.punctuality, first.stats.daily], [42.9, [{ date: '2026-12-21', delay: 10 }]]);
  assert.deepEqual(first.calendar.messages, ['Vozi svakodnevno.']);
  assert.deepEqual([first.formation, first.vagonweb, first.next], [null, null, 'n'], 'a missing part does not hide the rest, a foreign link is dropped');
  state.now = HOUR;
  await details.train(train);
  assert.deepEqual(asked.slice(6), ['/runs/run_1/weather'], 'after an hour only the weather is asked for again');
});

test('a vehicle joins the short and the full description of its own variant', async () => {
  const { details } = setup();
  const { group, stats, history } = await details.vehicle({ number: '907', series: '7024', look: '7503' });
  assert.deepEqual(group.specs, { 'performance.maxSpeed': '160 km/h', 'capacity.seats': '151', 'passengerFeatures.wifi': true });
  assert.deepEqual([group.operator, stats.rides, history[0].train], ['HŽPP', 118, '520']);
  assert.equal((await details.vehicle({ number: '1', series: 'x', look: '' })).group, null);
});

test('after a failure the source is left alone for a minute, then asked again', async () => {
  const { asked, state, details } = setup();
  state.broken = true;
  assert.equal((await details.train(train)).stats, null);
  assert.equal(asked.length, 1, 'the rest of the queue is dropped');
  state.broken = false; state.now = 59_000;
  await details.train(train);
  assert.equal(asked.length, 1);
  state.now = 61_000;
  assert.equal((await details.train(train)).stats.runs, 7);
});
