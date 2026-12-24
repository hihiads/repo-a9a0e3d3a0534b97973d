import assert from 'node:assert/strict';
import { test } from 'node:test';
import { punctualityCsv, punctualityIndex, renderPunctualityPage } from './punctualityPage.js';

const entry = (n, late, early, avgSeconds) => ({ n, late, early, sum: n * avgSeconds });
const data = {
  from: '2026-12-18', to: '2026-12-24', days: 7, total: entry(4000, 800, 200, 90), before: entry(4000, 1000, 200, 120),
  lines: new Map([['6', entry(2000, 200, 100, 60)], ['109', entry(1900, 580, 100, 150)], ['999', entry(100, 90, 0, 900)]]),
  hours: new Map(Array.from({ length: 20 }, (_, hour) => [String(hour + 4).padStart(2, '0'), { n: 500, sum: 500 * hour * 10 }]))
};

test('lines are ranked by share on time and small samples are left out', () => {
  const index = punctualityIndex(data, new Map([['6', 'tram']]));
  assert.deepEqual(index.lines.map(item => item.line), ['6', '109']);
  assert.equal(index.lines[0].onTimePct, 85);
  assert.equal(index.city.onTimePct, 75);
  assert.equal(index.city.avgDelayMin, 1.5);
  assert.equal(punctualityCsv(index).split('\n')[1], '6,tram,85,10,5,1,2000,2026-12-18,2026-12-24');
});

test('page shows the change, the method and the licence in both languages', () => {
  const index = punctualityIndex(data);
  const html = renderPunctualityPage(index);
  assert.ok(html.includes('<strong>75 %</strong>') && html.includes('+5 postotnih bodova'));
  assert.ok(html.includes('Ovo nije službena statistika ZET-a') && html.includes('/tocnost.csv'));
  assert.ok(renderPunctualityPage(index, 'en').includes('not an official ZET statistic'));
  assert.equal(punctualityIndex({ ...data, total: entry(10, 0, 0, 0) }), null);
  assert.ok(renderPunctualityPage(null).includes('Indeks se puni'));
});
