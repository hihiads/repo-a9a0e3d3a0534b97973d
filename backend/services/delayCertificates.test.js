import test from 'node:test';
import assert from 'node:assert/strict';
import { delaySamples, parseCode, recentDays, renderCertificate, stopDelays, validTripId } from './delayCertificates.js';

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

/** Očitanja [minuta, kašnjenje, izmjene vozila] redom; vraća zabilježena kašnjenja */
function recorded(readings) {
  const last = new Map();
  return readings.flatMap(([minute, delay, extra]) => {
    const now = start + minute * 60_000;
    return delaySamples([tram(delay, now, extra)], last, now).map(({ point }) => point[1]);
  });
}

test('vozilo koje ide ranije ne ostavlja zapis', () => assert.deepEqual(recorded([[0, -300], [1, -300], [2, -400]]), []));
test('bilježi se od točno 3 minute', () => {
  assert.deepEqual(recorded([[0, 179], [1, 179]]), []);
  assert.deepEqual(recorded([[0, 180], [1, 180]]), [180]);
});
test('sitna promjena kašnjenja ne puni bazu', () => assert.deepEqual(recorded([[0, 400], [1, 400], [2, 420], [3, 440]]), [400]));
test('jednako kašnjenje ponovno se zapiše nakon 5 minuta', () =>
  assert.deepEqual(recorded([[0, 400], [1, 400], [2, 400], [3, 400], [4, 400], [5, 400], [6, 400]]), [400, 400]));
test('isto očitanje dvaput nije potvrda kašnjenja', () => {
  const same = { lastUpdate: start };
  assert.deepEqual(recorded([[0, 600, same], [1, 600, same], [2, 600, same]]), []);
});
test('položaj stariji od 3 minute ne vrijedi', () => assert.deepEqual(recorded([[0, 600], [5, 600, { lastUpdate: start + 60_000 }]]), []));
test('položaj iz budućnosti ne vrijedi', () => assert.deepEqual(recorded([[0, 600], [1, 600, { lastUpdate: start + 600_000 }]]), []));
test('kašnjenje veće od 3 sata je greška u podacima', () => assert.deepEqual(recorded([[0, 20_000], [1, 20_000]]), []));
test('bilježi se i kad vozilo nadoknadi kašnjenje', () => assert.deepEqual(recorded([[0, 600], [1, 600], [2, 300], [3, 30]]), [600, 300, 30]));
test('dvije vožnje iste linije ne miješaju se', () => {
  const last = new Map(), other = { tripId: 'B' };
  let samples;
  for (const now of [start, start + 60_000]) samples = delaySamples([tram(600, now), tram(200, now, other)], last, now);
  assert.deepEqual(samples.map(({ tripId, point }) => [tripId, point[1]]), [['0_1_601_6_1', 600], ['B', 200]]);
});
test('završene vožnje ne ostaju u memoriji', () => {
  const last = new Map();
  delaySamples([tram(600, start)], last, start);
  delaySamples([], last, start + 4 * 3_600_000);
  assert.equal(last.size, 0);
});
test('neispravna oznaka linije ne ulazi u bazu', () => assert.deepEqual(recorded([[0, 600, { line: '$where' }], [1, 600, { line: '$where' }]]), []));
test('dan se mijenja u ponoć po zagrebačkom vremenu', () => {
  assert.deepEqual(recentDays(Date.parse('2027-01-04T22:59:00Z')), ['2027-01-04', '2027-01-03', '2027-01-02']);
  assert.deepEqual(recentDays(Date.parse('2027-01-04T23:01:00Z')), ['2027-01-05', '2027-01-04', '2027-01-03']);
});
test('pomicanje sata ne preskače nijedan dan', () => {
  assert.deepEqual(recentDays(Date.parse('2027-03-28T22:30:00Z')), ['2027-03-29', '2027-03-28', '2027-03-27']);
  assert.deepEqual(recentDays(Date.parse('2027-10-31T22:30:00Z')), ['2027-10-31', '2027-10-30', '2027-10-29']);
});
test('oznaka vožnje mora biti običan tekst', () => {
  assert.ok(validTripId('0_1_16101_161_10353'));
  for (const bad of [undefined, '', { $ne: 1 }, ['a'], 'a b', 'a'.repeat(81)]) assert.equal(validTripId(bad), false);
});
test('kod se smije upisati malim slovima i s razmacima', () => assert.equal(parseCode(' abcde 23456 '), 'ABCDE23456'));
test('stanica prije prvog zapisa i ona do koje vozilo još nije došlo nisu na potvrdi', () => {
  const stops = [{ name: 'prije', seconds: 7.5 * 3600 }, { name: 'sada', seconds: 7.95 * 3600 }, { name: 'poslije', seconds: 10 * 3600 }];
  assert.deepEqual(stopDelays(stops, [[start / 1000, 600], [start / 1000 + 300, 600]]).map(({ name }) => name), ['sada']);
});
test('vožnja preko ponoći ima točna vremena po stanicama', () => {
  const stops = [{ name: 'A', seconds: 23.9 * 3600 }, { name: 'B', seconds: 24.1 * 3600 }], midnight = Date.parse('2027-01-04T23:00:00Z') / 1000;
  assert.deepEqual(stopDelays(stops, [[midnight, 360], [midnight + 720, 360]]).map(({ name, actual }) => [name, actual]), [['A', '00:00'], ['B', '00:12']]);
});

const certificate = { _id: 'ABCDE23456', day: '2027-01-04', line: '109', type: 'bus', zetId: '403', direction: 'Dugave', delay: 300, at: '08:29', issuedAt: new Date(start) };
test('potvrda za autobus bez stanica nema praznu tablicu', () => {
  const html = renderCertificate(certificate);
  assert.match(html, /Autobus 109 kasnio je 5 min/);
  assert.doesNotMatch(html, /<table/);
});
test('potvrda jasno kaže što ne dokazuje', () => {
  const html = renderCertificate(certificate);
  assert.match(html, /nije službeni dokument ZET-a/);
  assert.match(html, /ne o tome tko je bio u vozilu/);
});
test('linija i broj vozila ne mogu ubaciti HTML', () => assert.doesNotMatch(renderCertificate({ ...certificate, line: '<img src=x>', zetId: '<img src=x>' }), /<img/));
test('nepoznat kod i prazan upis nude polje za novi pokušaj', () => {
  for (const given of [null, undefined]) assert.match(renderCertificate(given), /<form[^>]+action="\/potvrda"/);
});
