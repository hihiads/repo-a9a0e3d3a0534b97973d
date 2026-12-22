import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeoIndex, renderStopPage, renderSitemap, slugify } from './seoPages.js';

test('slugs fold Croatian letters and join platforms of the same stop', () => {
  assert.equal(slugify('Trg bana Jelačića'), 'trg-bana-jelacica');
  assert.equal(slugify('Đure Đakovića / Šubićeva'), 'dure-dakovica-subiceva');
  const { groups, lines } = buildSeoIndex(
    [{ stop_id: '1', stop_name: 'Črnomerec', stop_lat: '45.8', stop_lon: '15.9' }, { stop_id: '2', stop_name: 'Črnomerec', stop_lat: '45.8', stop_lon: '15.9' }],
    [{ route_id: 'r6', route_short_name: '6', route_long_name: 'Črnomerec - Sopot', route_type: '0' }, { route_id: 'x', route_short_name: '<script>', route_type: '3' }]
  );
  assert.deepEqual(groups.get('crnomerec').stopIds, ['1', '2']);
  assert.deepEqual([...lines.keys()], ['6']);
});

test('stop page escapes data and marks cancelled departures', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const html = renderStopPage({
    group: { slug: 'crnomerec', name: 'Črnomerec <b>', stopIds: ['99_26'], lat: 45.8, lon: 15.9 },
    lines: [{ short: '109', type: 'bus' }],
    departures: [
      { route: '109', direction: 'Dugave', time: '11:05', timestamp: now + 300_000, source: 'live' },
      { route: '109', direction: 'Dugave', time: '11:20', timestamp: now + 1_200_000, source: 'scheduled', cancelled: true }
    ],
    now
  });
  assert.ok(html.includes('Črnomerec &lt;b&gt;'));
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('5 min'));
  assert.ok(html.includes('Neće doći'));
  assert.ok(html.includes('href="/?stop=99_26"'));
  assert.ok(html.includes('<link rel="canonical" href="https://transitly.eu/stanica/crnomerec">'));
});

test('sitemap lists index, line and stop pages', () => {
  const xml = renderSitemap([{ slug: 'crnomerec' }], [{ short: '6' }], '2026-12-20');
  for (const url of ['/stanice', '/linije', '/linija/6', '/stanica/crnomerec']) assert.ok(xml.includes(`<loc>https://transitly.eu${url}</loc>`), url);
});

test('English pages: tourist landing with FAQ data and English line pages linked to the Croatian ones', async () => {
  const { renderEnglishLanding, renderLinePage } = await import('./seoPages.js');
  const landing = renderEnglishLanding({ lineCount: 150, stopCount: 1350, liveVehicles: 300 });
  assert.ok(landing.includes('<html lang="en">'));
  assert.ok(landing.includes('"@type":"FAQPage"'));
  assert.ok(landing.includes('How can I see Zagreb trams in real time?'));
  assert.ok(landing.includes('Right now 300 ZET vehicles'));
  const line = renderLinePage({ line: { short: '6', type: 'tram', longName: 'Črnomerec-Sopot' }, directions: [], lang: 'en' });
  assert.ok(line.includes('<link rel="canonical" href="https://transitly.eu/en/line/6">'));
  assert.ok(line.includes('hreflang="hr" href="https://transitly.eu/linija/6"'));
  assert.ok(line.includes('/?linija=6&lang=en'));
  assert.ok(line.includes('Zagreb tram 6'));
});
