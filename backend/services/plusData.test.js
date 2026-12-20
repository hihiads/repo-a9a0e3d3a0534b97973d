import assert from 'node:assert/strict';
import { test } from 'node:test';
import { punctualitySample, summarize, trackPoints } from './plusData.js';

const now = Date.parse('2026-12-20T10:00:00Z');
const bus = { type: 'bus', zetId: '572', line: '109', lat: 45.8149, lon: 15.9338, lastUpdate: now - 20_000 };

test('punctuality sums live delays per line and ignores stale or unknown vehicles', () => {
  const lines = punctualitySample([
    { ...bus, delaySeconds: 240 },
    { ...bus, zetId: '573', delaySeconds: -90 },
    { ...bus, zetId: '574', delaySeconds: 30 },
    { ...bus, zetId: '575', delaySeconds: null },
    { ...bus, zetId: '576', delaySeconds: 600, lastUpdate: now - 600_000 },
    { ...bus, line: 'N/A', delaySeconds: 60 }
  ], now);
  assert.deepEqual(lines, new Map([['109', { n: 3, sum: 180, late: 1, early: 1 }]]));
  assert.deepEqual(summarize(lines.get('109')), { avgDelay: 60, latePct: 33, earlyPct: 33, samples: 3 });
  assert.equal(summarize({ n: 0, sum: 0, late: 0, early: 0 }), null);
});

test('track adds a point only when the vehicle moved or changed line', () => {
  const last = new Map();
  const first = trackPoints([bus], last, now);
  assert.deepEqual(first.map(point => point.point), [[Math.round((now - 20_000) / 1000), 45.8149, 15.9338, '109']]);
  assert.equal(first[0].day, '2026-12-20');
  assert.equal(trackPoints([{ ...bus, lat: 45.81495 }], last, now).length, 0, 'moved about 5 m');
  assert.equal(trackPoints([{ ...bus, lat: 45.8155 }], last, now).length, 1, 'moved about 67 m');
  assert.equal(trackPoints([{ ...bus, lat: 45.8155, line: '127' }], last, now).length, 1, 'same place, new line');
  assert.equal(trackPoints([{ ...bus, zetId: 'abc' }], last, now).length, 0);
});
