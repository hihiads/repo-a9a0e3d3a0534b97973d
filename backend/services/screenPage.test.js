import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderScreen, screenOptions, screenRows } from './screenPage.js';

const now = Date.parse('2026-12-25T10:00:00Z');
const departure = (route, minutes, extra) => ({ route, direction: 'Črnomerec', time: '11:00', timestamp: now + minutes * 60_000, source: 'realtime', ...extra });

test('invalid screen settings are ignored', () => {
  assert.deepEqual(screenOptions({ hod: '99', linije: '6, <b>,11', tema: 'x', naslov: ['a'] }), { walk: 0, lines: ['6', '11'], title: '', light: false, lang: 'hr' });
});

test('only departures the guest can still catch are shown', () => {
  const rows = screenRows([departure('6', 2), departure('6', 5), departure('11', 6)], screenOptions({ hod: '3', linije: '6' }), now);
  assert.deepEqual(rows.map(row => [row.route, row.minutes]), [['6', 5]]);
});

test('title is escaped and a cancelled departure has no minutes', () => {
  const html = renderScreen({ group: { name: 'Trg' }, departures: [departure('6', 5, { cancelled: true })], options: screenOptions({ naslov: '<script>x' }), now });
  assert.ok(html.includes('&lt;script&gt;x') && html.includes('neće doći') && !html.includes('5 min'));
});
