// Slaže trase koje server još ne poznaje (`pending`) na ulice i tračnice karte i dodaje ih u backend/data/zet-shapes.json, a za ostale gradove u backend/data/shapes/<grad>.json.
// Pokretanje: node scripts/routes/build.mjs [stranica] [mapa za pločice] [zagreb|split|zadar|…]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decode, encode } from '../../backend/services/routeShapes.js';
import { simplifyShape } from '../../backend/services/simplifyShape.js';
import { createMatcher, offset, span, toCoordinates } from './match.mjs';
import { buildNetwork, EXTENT, project } from './network.mjs';

const [site = 'https://transitly.eu', folder = '/tmp/transitly-tiles', city = 'zagreb'] = process.argv.slice(2);
const json = async url => { const response = await fetch(url); if (!response.ok) throw new Error(`${url}: ${response.status}`); return response.json(); };
const [{ shapes: all }, { routes }, { tiles }] = await Promise.all([json(`${site}/api/shapes/${city}`), json(`${site}/api/routes/${city}`), json('https://tiles.openfreemap.org/planet')]);
const shapes = all.filter(shape => shape.pending);
if (!shapes.length) { console.log('Sve su trase već složene.'); process.exit(); }
const file = new URL(city === 'zagreb' ? '../../backend/data/zet-shapes.json' : `../../backend/data/shapes/${city}.json`, import.meta.url), saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const trams = new Set(routes.filter(route => route.type === 'tram').map(route => route.id));

mkdirSync(folder, { recursive: true });
const needed = new Set();
for (const { coordinates } of shapes) for (let i = 1; i < coordinates.length; i++) {
  const a = project(coordinates[i - 1]), b = project(coordinates[i]), steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 200) + 1;
  for (let k = 0; k <= steps; k++) for (const pad of [-200, 200]) {
    needed.add(`${Math.floor((a[0] + (b[0] - a[0]) * k / steps + pad) / EXTENT)}_${Math.floor((a[1] + (b[1] - a[1]) * k / steps + pad) / EXTENT)}`);
  }
}
const missing = [...needed].filter(tile => !existsSync(`${folder}/${tile}.pbf`));
for (let i = 0; i < missing.length; i += 6) await Promise.all(missing.slice(i, i + 6).map(async tile => {
  const [x, y] = tile.split('_'), response = await fetch(tiles[0].replace('{z}', 14).replace('{x}', x).replace('{y}', y));
  if (!response.ok) throw new Error(`pločica ${tile}: ${response.status}`);
  writeFileSync(`${folder}/${tile}.pbf`, Buffer.from(await response.arrayBuffer()));
}));
console.log(`${shapes.length} trasa, ${readdirSync(folder).length} pločica`);

const report = [], length = line => line.reduce((sum, p, i) => i ? sum + span(line[i - 1], p) : 0, 0);
const furthest = (from, to) => Math.max(...from.map(p => { let best = Infinity; for (let i = 1; i < to.length; i++) best = Math.min(best, offset(p, to[i - 1], to[i]).off); return best; }));
for (const rails of [true, false]) {
  const match = createMatcher(buildNetwork(folder, rails), rails);
  for (const { id, routeId, coordinates, pending } of shapes) {
    if (trams.has(routeId) !== rails) continue;
    const { points, source, own } = match(coordinates);
    // Tramvaj mora točno po tračnicama; busu je metar unutar trake nevidljiv, a odgovor je manji
    const drawn = simplifyShape(toCoordinates(points), rails ? { toleranceMeters: 0.4, decimals: 6 } : { toleranceMeters: 1, decimals: 6 }), text = encode(drawn);
    const line = decode(text).map(project);
    report.push({ id, tram: rails, ratio: length(line) / length(source), far: Math.max(furthest(source, line), furthest(line, source)), own, meters: length(source) });
    saved[pending] = city === 'zagreb' ? text : (rails ? 'T' : 'B') + text;
  }
}
writeFileSync(file, JSON.stringify(saved));
const sum = key => report.reduce((total, row) => total + row[key], 0);
console.log(`složeno ${report.length} trasa, ukupno spremljeno ${Object.keys(saved).length}; bez ulice u podacima ${(100 * sum('own') / sum('meters')).toFixed(2)} % puta`);
for (const row of report.filter(row => row.far > 25 || Math.abs(row.ratio - 1) > 0.04)) console.log('provjeri', row.id, `najdalje ${Math.round(row.far)} m, duljina ×${row.ratio.toFixed(3)}, izvorno ${row.own} m`);
