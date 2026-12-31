// Slaže trase za gradove čiji vozni red nema shapes.txt (Osijek, Šibenik): najkraći put ulicama ili tračnicama od stanice do stanice.
// Pokretanje: node scripts/routes/buildStops.mjs <mapa za pločice> <osijek|sibenik>=<vozni-red.zip> …
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { encode, offset } from '../../backend/services/routeShapes.js';
import { simplifyShape } from '../../backend/services/simplifyShape.js';
import { placeStops, stopsKey, TIMETABLE_CITIES } from '../../backend/services/timetableCities.js';
import { buildNetwork, EXTENT, METERS, project, unproject } from './network.mjs';

const REACH = { rails: 110, roads: 80 }, USUAL = 30; // koliko je stanica najviše i u prosjeku od svoje pruge ili ulice, m
const RIGHT = 5; // kolosijek za vožnju je desni; toliko je najviše udaljen usporedni, m
const [folder, ...feeds] = process.argv.slice(2);
const { tiles } = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const meters = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) * METERS;
const turn = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

/** Mali binarni red prednosti [vrijednost, …] */
class Queue {
  items = [];
  push(item) { const a = this.items; let i = a.push(item) - 1; while (i) { const up = (i - 1) >> 1; if (a[up][0] <= item[0]) break; a[i] = a[up]; i = up; } a[i] = item; }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) { let i = 0; for (;;) { let next = 2 * i + 1; if (next >= a.length) break; if (next + 1 < a.length && a[next + 1][0] < a[next][0]) next++; if (a[next][0] >= last[0]) break; a[i] = a[next]; i = next; } a[i] = last; }
    return top;
  }
}

function createRouter({ edges, out, near }, rails) {
  if (rails) for (const edge of edges) {
    const i = Math.ceil(edge.points.length / 2), a = edge.points[i - 1], b = edge.points[i], dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy), middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // Točka 3,2 m desno (y prema jugu): ako je ondje drugi kolosijek, ovaj je za suprotni smjer
    edge.left = [2.6, 3.2, 4].some(side => { const p = [middle[0] - dy / length * side / METERS, middle[1] + dx / length * side / METERS]; return [...near(p, RIGHT)].some(id => id !== edge.id && id !== edge.reverse && edges[id].points.some((q, k, line) => k && offset(p, line[k - 1], q).off * METERS < 0.7)); });
  }
  const price = edge => edge.length * (1 + edge.cost * 0.6 + (edge.left ? 1 : 0)) + (edge.wrong ? 300 + edge.length * 5 : 0);
  const known = new Map(), pairs = new Map();
  function candidates(p, reach = rails ? REACH.rails : REACH.roads) {
    if (known.has(String(p))) return known.get(String(p));
    const list = [];
    for (const id of near(p, reach)) {
      const edge = edges[id];
      let best = null;
      for (let i = 1; i < edge.points.length; i++) {
        const { f, off } = offset(p, edge.points[i - 1], edge.points[i]);
        const a = edge.points[i - 1], b = edge.points[i], side = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        if (!best || off < best.off) best = { id, off, side, arc: edge.arcs[i - 1] + f * (edge.arcs[i] - edge.arcs[i - 1]) };
      }
      best.off *= METERS;
      if (best.off > reach) continue;
      // Stajalište je s desne strane ulice
      best.cost = best.off * 4 + (!rails && best.side < 0 && best.off > 2 ? 60 : 0) + (edge.wrong ? 300 : 0) + edge.cost * 25 + (edge.left ? 60 : 0);
      list.push(best);
    }
    if (!list.length && !rails && reach < 250) return candidates(p, 250); // okretište bez ucrtane ulice
    known.set(String(p), list.sort((a, b) => a.cost - b.cost).splice(0, 10));
    return known.get(String(p));
  }
  /** Najkraći putovi od jednog položaja do svih kandidata iduće stanice */
  function between(from, targets, limit) {
    let paths = pairs.get(from) ?? pairs.set(from, new Map()).get(from);
    return paths.get(targets) ?? paths.set(targets, search(from, targets, limit)).get(targets);
  }
  function search(state, targets, limit) {
    const found = new Map(), best = new Map([[state.id, 0]]), previous = new Map(), queue = new Queue(), wanted = new Map();
    for (const target of targets) {
      (wanted.get(target.id) ?? wanted.set(target.id, []).get(target.id)).push(target);
      if (target.id === state.id && target.arc >= state.arc - 1) found.set(target, { price: target.arc - state.arc, route: [] });
    }
    const start = edges[state.id];
    queue.push([price(start) * (1 - state.arc / start.length), state.id]);
    const settled = new Set();
    while (queue.items.length) {
      const [spent, id] = queue.pop();
      if (spent > limit) break;
      if (settled.has(id)) continue;
      settled.add(id);
      for (const next of out.get(edges[id].to) ?? []) {
        const edge = edges[next], angle = turn(edges[id].last, edge.first);
        if (rails && (next === edges[id].reverse || angle > 1.2)) continue;
        const total = spent + (next === edges[id].reverse ? 250 : angle > 2.4 ? 120 : angle > 0.9 ? 15 : 0);
        for (const target of wanted.get(next) ?? []) {
          const cost = total + price(edge) * target.arc / edge.length;
          if (!found.has(target) || found.get(target).price > cost) { const route = []; for (let e = id; e !== state.id; e = previous.get(e)) route.unshift(e); found.set(target, { price: cost, route, crosses: true }); }
        }
        const through = total + price(edge);
        if (next === state.id || (best.get(next) ?? Infinity) <= through) continue;
        best.set(next, through); previous.set(next, id); queue.push([through, next]);
      }
    }
    return found;
  }
  const cut = (id, from, to) => {
    const { points, arcs } = edges[id], spot = arc => { let i = 1; while (i < arcs.length - 1 && arcs[i] < arc) i++; const f = (arc - arcs[i - 1]) / (arcs[i] - arcs[i - 1]); return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * f, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * f]; };
    return [spot(from), ...points.filter((_, i) => arcs[i] > from && arcs[i] < to), spot(to)];
  };
  /** null ako stanice nisu uz ovu mrežu ili ih ona ne povezuje */
  return function route(stops) {
    let layer = null;
    for (let i = 0; i < stops.length; i++) {
      const options = candidates(stops[i]);
      if (!options.length) return { failed: i };
      if (!layer) { layer = options.map(option => ({ ...option, option, total: option.cost, previous: null })); continue; }
      const straight = meters(stops[i - 1], stops[i]), next = new Map();
      for (const state of layer) for (const [option, found] of between(state.option, options, straight * 4 + 2500)) {
        const total = state.total + found.price + option.cost;
        if (!next.has(option) || next.get(option).total > total) next.set(option, { ...option, option, total, previous: state, route: found.route, crosses: found.crosses });
      }
      if (!next.size) return { failed: i };
      layer = [...next.values()];
    }
    const chain = [];
    for (let state = layer.reduce((a, b) => b.total < a.total ? b : a); state; state = state.previous) chain.unshift(state);
    const line = [];
    for (let i = 1; i < chain.length; i++) {
      const from = chain[i - 1], to = chain[i];
      if (!to.crosses) line.push(...cut(from.id, Math.min(from.arc, to.arc), to.arc));
      else line.push(...cut(from.id, from.arc, edges[from.id].length), ...to.route.flatMap(id => edges[id].points), ...cut(to.id, 0, to.arc));
    }
    return { points: line.filter((p, i) => !i || meters(p, line[i - 1]) > 0.05), off: Math.max(...chain.map(state => state.off)), usual: chain.reduce((sum, state) => sum + state.off, 0) / chain.length };
  };
}

for (const feed of feeds) {
  const [city, zip] = feed.split('='), own = `${folder}/${city}`, read = name => parse(execFileSync('unzip', ['-p', zip, name], { maxBuffer: 1 << 29 }), { bom: true, columns: true, skip_empty_lines: true, relax_quotes: true });
  const file = new URL(`../../backend/data/shapes/${city}.json`, import.meta.url), saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const places = read('stops.txt');
  placeStops(places, TIMETABLE_CITIES.find(({ id }) => id === city));
  const stops = new Map(places.map(stop => [stop.stop_id, stop])), trips = new Map();
  for (const row of read('stop_times.txt')) (trips.get(row.trip_id) ?? trips.set(row.trip_id, []).get(row.trip_id)).push(row);
  const patterns = new Map();
  for (const rows of trips.values()) {
    const list = rows.sort((a, b) => a.stop_sequence - b.stop_sequence).map(row => stops.get(row.stop_id)), key = stopsKey(list);
    (patterns.get(key) ?? patterns.set(key, { list, trips: 0 }).get(key)).trips++;
  }
  mkdirSync(own, { recursive: true });
  const needed = new Set();
  for (const { list } of patterns.values()) for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]].map(stop => project([Number(stop.stop_lat), Number(stop.stop_lon)])), pad = 1500 / METERS;
    for (let x = Math.floor((Math.min(a[0], b[0]) - pad) / EXTENT); x <= Math.floor((Math.max(a[0], b[0]) + pad) / EXTENT); x++)
      for (let y = Math.floor((Math.min(a[1], b[1]) - pad) / EXTENT); y <= Math.floor((Math.max(a[1], b[1]) + pad) / EXTENT); y++) needed.add(`${x}_${y}`);
  }
  const missing = [...needed].filter(tile => !existsSync(`${own}/${tile}.pbf`));
  for (let i = 0; i < missing.length; i += 6) await Promise.all(missing.slice(i, i + 6).map(async tile => {
    const [x, y] = tile.split('_'), response = await fetch(tiles[0].replace('{z}', 14).replace('{x}', x).replace('{y}', y));
    if (!response.ok) throw new Error(`pločica ${tile}: ${response.status}`);
    writeFileSync(`${own}/${tile}.pbf`, Buffer.from(await response.arrayBuffer()));
  }));
  const rails = createRouter(buildNetwork(own, true), true), roads = createRouter(buildNetwork(own, false), false);
  let trams = 0, bad = 0;
  for (const [key, { list, trips: count }] of patterns) {
    const points = list.map(stop => project([Number(stop.stop_lat), Number(stop.stop_lon)])), straight = points.reduce((sum, p, i) => i ? sum + meters(points[i - 1], p) : 0, 0);
    let result = rails(points), tram = Boolean(result.points);
    if (tram && result.usual > USUAL) tram = false;
    if (tram && result.points.reduce((sum, p, i) => i ? sum + meters(result.points[i - 1], p) : 0, 0) > straight * 1.6 + 600) tram = false;
    if (!tram) result = roads(points);
    const name = `${list[0].stop_name} → ${list.at(-1).stop_name} (${list.length} st., ${count} vožnji)`;
    if (!result.points) { bad++; console.log(city, 'NEMA TRASE', name, 'kod', list[result.failed].stop_name); continue; }
    const length = result.points.reduce((sum, p, i) => i ? sum + meters(result.points[i - 1], p) : 0, 0);
    if (length > straight * 1.7 + 300 || result.off > 60) console.log(city, 'provjeri', name, tram ? 'tram' : 'bus', `×${(length / straight).toFixed(2)}, stanica najdalje ${Math.round(result.off)} m`);
    if (tram) trams++;
    saved[key] = (tram ? 'T' : 'B') + encode(simplifyShape(result.points.map(unproject), { toleranceMeters: tram ? 0.4 : 1, decimals: 6 }));
  }
  console.log(city, 'uzoraka', patterns.size, 'tramvajskih', trams, 'bez trase', bad);
  writeFileSync(file, JSON.stringify(saved));
}
