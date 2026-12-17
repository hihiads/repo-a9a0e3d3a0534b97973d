import assert from 'node:assert/strict';
import test from 'node:test';
import { parseServiceAlerts } from './serviceAlerts.js';

const now = Date.parse('2026-12-01T10:00:00Z');
const at = iso => String(Math.floor(Date.parse(iso) / 1000));
const text = (hr, en) => ({ translation: [{ text: hr, language: 'hr' }, ...(en ? [{ text: en, language: 'en' }] : [])] });
const routesById = new Map([['r6', { route_short_name: '6' }], ['r11', { route_short_name: '11' }]]);
const alert = (id, body) => ({ id, alert: { headerText: text('Naslov'), ...body } });

test('turns an alert for one route into a line bulletin', () => {
  const [entry] = parseServiceAlerts([alert('a1', {
    effect: 4, headerText: text('Obilazak zbog radova', 'Detour due to works'), descriptionText: text('Tramvaji voze preko Savske.'),
    informedEntity: [{ routeId: 'r6' }, { routeId: 'r6' }],
    activePeriod: [{ start: at('2026-12-01T08:00:00Z'), end: at('2026-12-01T18:00:00Z') }]
  })], { now, routesById });
  assert.equal(entry._id, 'rt-a1');
  assert.equal(entry.kind, 'detour');
  assert.equal(entry.level, 'warning');
  assert.equal(entry.line, '6');
  assert.deepEqual(entry.lines, ['6']);
  assert.equal(entry.text, 'Obilazak zbog radova — Tramvaji voze preko Savske.');
  assert.equal(entry.textEn, 'Detour due to works');
  assert.equal(entry.expiresAt.toISOString(), '2026-12-01T18:00:00.000Z');
  assert.equal(entry.audience, 'zet');
});

test('an alert for several routes has no single line but lists them', () => {
  const [entry] = parseServiceAlerts([alert('a2', { informedEntity: [{ routeId: 'r6' }, { routeId: 'r11' }, { routeId: 'x99' }] })], { now, routesById });
  assert.equal(entry.line, null);
  assert.deepEqual(entry.lines, ['6', '11', 'x99']);
  assert.equal(entry.kind, 'announcement');
});

test('drops alerts that are not active now, have no text or are not alerts', () => {
  const entries = parseServiceAlerts([
    alert('past', { activePeriod: [{ start: at('2026-11-30T08:00:00Z'), end: at('2026-11-30T09:00:00Z') }] }),
    alert('future', { activePeriod: [{ start: at('2026-12-02T08:00:00Z'), end: '0' }] }),
    alert('empty', { headerText: { translation: [{ text: '  ', language: 'hr' }] } }),
    { id: 'vehicle', vehicle: {} },
    alert('open', { activePeriod: [{ start: at('2026-12-01T09:00:00Z'), end: '0' }] }),
    alert('noperiod', {})
  ], { now, routesById });
  assert.deepEqual(entries.map(entry => entry._id), ['rt-open', 'rt-noperiod']);
  assert.ok(entries[0].expiresAt > new Date(now));
});

test('informational effects are not warnings; English-only text is still shown', () => {
  const [info] = parseServiceAlerts([alert('i', { effect: 5 })], { now, routesById });
  assert.equal(info.level, 'info');
  const [english] = parseServiceAlerts([{ id: 'e', alert: { headerText: { translation: [{ text: 'Service suspended', language: 'en' }] } } }], { now, routesById });
  assert.equal(english.text, 'Service suspended');
  assert.equal(english.textEn, '');
});

test('limits the number and length of alerts and ignores duplicates', () => {
  const many = Array.from({ length: 40 }, (_, i) => alert(`m${i}`, {}));
  assert.equal(parseServiceAlerts(many, { now, routesById }).length, 20);
  assert.equal(parseServiceAlerts([alert('d', {}), alert('d', {})], { now, routesById }).length, 1);
  const [long] = parseServiceAlerts([alert('l', { descriptionText: text('x'.repeat(2000)) })], { now, routesById });
  assert.ok(long.text.length <= 500);
  assert.deepEqual(parseServiceAlerts(undefined), []);
});

test('ZET cancelled trips with machine headers become one readable bulletin per line', () => {
  const cancelled = (id, start, routeId = '172') => ({ id, alert: {
    activePeriod: [{ start: at(start), end: at('2026-12-01T11:00:00Z') }], effect: 1,
    informedEntity: [{ trip: { tripId: 't' + id, routeId, scheduleRelationship: 3 } }],
    headerText: { translation: [{ text: '172/10361,172/10382,172/10441,' }] }, descriptionText: { translation: [{ text: '' }] } } });
  const alerts = parseServiceAlerts([
    cancelled('c1', '2026-12-01T09:50:00Z'), cancelled('c2', '2026-12-01T09:20:00Z'),
    { id: 'junk', alert: { effect: 4, headerText: { translation: [{ text: '106/10233,106/10234,' }] } } }
  ], { now, routesById });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].line, '172');
  assert.equal(alerts[0].text, 'Otkazani polasci: 10:20, 10:50');
  assert.equal(alerts[0].textEn, 'Cancelled departures: 10:20, 10:50');
});
