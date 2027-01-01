import test from 'node:test';
import assert from 'node:assert/strict';
import { delaySamples, parseCode, renderCertificate, stopDelays } from './delayCertificates.js';

const start = Date.parse('2027-01-04T07:00:00Z'); // 08:00 u Zagrebu
const tram = (delaySeconds, now, extra) => ({ tripId: '0_1_601_6_1', line: '6', type: 'tram', zetId: '2201', direction: 'Črnomerec', delaySeconds, lastUpdate: now, ...extra });

test('kašnjenje se bilježi tek kad ga potvrde dva očitanja, a jedan krivi skok ne ulazi', () => {
  const last = new Map(), at = (minute, delay, extra) => delaySamples([tram(delay, start + minute * 60_000, extra)], last, start + minute * 60_000).map(item => item.point[1]);
  assert.deepEqual(at(0, 60), []);
  assert.deepEqual(at(1, 400), []);
  assert.deepEqual(at(2, 420), [400]);
  assert.deepEqual(at(3, 5000), [], 'skok');
  assert.deepEqual(at(4, 430), []);
  assert.deepEqual(at(5, 800), []);
  assert.deepEqual(at(6, 840), [800]);
  assert.deepEqual(at(7, 850, { lastUpdate: start }), [], 'stari položaj');
  assert.deepEqual(delaySamples([tram(900, start, { type: 'unknown' }), tram(NaN, start), tram(900, start, { tripId: '$a b' })], new Map(), start), []);
});

test('vožnja preko ponoći ostaje na danu kad je počela', () => {
  const last = new Map(), night = Date.parse('2027-01-04T22:59:00Z');
  delaySamples([tram(600, night)], last, night);
  assert.equal(delaySamples([tram(600, night + 120_000)], last, night + 120_000)[0].day, '2027-01-04');
});

test('vrijeme po stanicama dolazi iz voznog reda i zabilježenog kašnjenja', () => {
  const stops = [['A', 7.9], ['B', 8], ['C', 8.25], ['D', 9]].map(([name, hour]) => ({ name, seconds: hour * 3600 }));
  const epoch = start / 1000;
  assert.deepEqual(stopDelays(stops, [[epoch + 300, 300], [epoch + 1740, 840]]), [
    { name: 'B', scheduled: '08:00', actual: '08:05', delay: 300 }, { name: 'C', scheduled: '08:15', actual: '08:29', delay: 840 }]);
  const late = [{ name: 'X', seconds: 24.5 * 3600 }];
  assert.equal(stopDelays(late, [[Date.parse('2027-01-04T23:40:00Z') / 1000, 600]])[0].actual, '00:40');
  assert.deepEqual(stopDelays([], [[epoch, 300]]), []);
});

test('kod se čita i bez crtice, a stranica ne propušta HTML', () => {
  assert.equal(parseCode('abcde-23456'), 'ABCDE23456');
  for (const bad of [undefined, '', 'ABCDE-2345', 'ABCDE-2345O', { $ne: null }]) assert.equal(parseCode(bad), null);
  const html = renderCertificate({ _id: 'ABCDE23456', day: '2027-01-04', line: '6', type: 'tram', zetId: '2201', direction: '<script>', delay: 899, at: '08:29', issuedAt: new Date(start), stops: [{ name: '<b>', scheduled: '08:15', actual: '08:29', delay: 840 }] });
  assert.match(html, /Tramvaj 6 kasnio je 14 min/);
  assert.match(html, /ABCDE-23456/);
  assert.doesNotMatch(html, /<script>|<td><b>/);
  assert.match(renderCertificate(null), /ne postoji/);
});
