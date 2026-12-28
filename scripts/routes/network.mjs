// Mreža ulica i tramvajskih tračnica iz istih pločica koje karta crta (OpenFreeMap, zoom 14).
// Koordinate su cijeli brojevi: broj pločice * 4096 + položaj u pločici (oko 0,42 m u Zagrebu).
import { readFileSync, readdirSync } from 'node:fs';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

export const EXTENT = 4096, ZOOM = 14, WORLD = 2 ** ZOOM * EXTENT;
export const METERS = 40_075_016.7 * Math.cos(45.8 * Math.PI / 180) / WORLD;
export const project = ([lat, lon]) => { const r = lat * Math.PI / 180; return [(lon + 180) / 360 * WORLD, (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * WORLD]; };
export const unproject = ([x, y]) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) * 180 / Math.PI, x / WORLD * 360 - 180];

const ROADS = { motorway: 0, trunk: 0, primary: 0, secondary: 0, tertiary: 0, minor: 0, busway: 0, service: 1, track: 3, path: 4 };
const JOIN = 2.5; // koliko kraj crte smije biti od druge crte da se smatra spojem (1 m)
const CELL = 64;

function clip([ax, ay], [bx, by]) {
  let from = 0, to = 1;
  for (const [p, d] of [[ax, bx - ax], [ay, by - ay]]) {
    if (d === 0) { if (p < 0 || p > EXTENT) return null; continue; }
    const s = -p / d, e = (EXTENT - p) / d;
    from = Math.max(from, Math.min(s, e)); to = Math.min(to, Math.max(s, e));
  }
  return from < to ? [from, to].map(f => [ax + (bx - ax) * f, ay + (by - ay) * f]) : null;
}

function readLines(folder, rails) {
  const lines = [];
  for (const file of readdirSync(folder)) {
    const [tx, ty] = file.replace('.pbf', '').split('_').map(Number);
    const layer = new VectorTile(new PbfReader(readFileSync(`${folder}/${file}`))).layers.transportation;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i), { class: kind, subclass, oneway = 0, brunnel = '', layer: level = 0, service } = feature.properties;
      if (feature.type !== 2) continue;
      const name = String(kind).replace('_construction', '');
      if (rails ? !(kind === 'transit' && subclass === 'tram') : !(name in ROADS) || (name === 'path' && subclass !== 'pedestrian')) continue;
      const cost = rails ? 0 : ROADS[name] + (service === 'driveway' || service === 'parking_aisle' ? 2 : 0);
      for (const ring of feature.loadGeometry()) {
        let current = null;
        for (let k = 1; k < ring.length; k++) {
          const part = clip([ring[k - 1].x, ring[k - 1].y], [ring[k].x, ring[k].y]);
          if (!part) { current = null; continue; }
          const [a, b] = part.map(([x, y]) => [Math.round(x + tx * EXTENT), Math.round(y + ty * EXTENT)]);
          if (a[0] === b[0] && a[1] === b[1]) continue;
          const last = current?.points.at(-1);
          if (!last || last[0] !== a[0] || last[1] !== a[1]) lines.push(current = { points: [a], oneway: rails ? 0 : oneway, level: `${brunnel}${level}`, cost });
          current.points.push(b);
        }
      }
    }
  }
  return lines;
}

/** edges: usmjereni bridovi { points, arcs, from, to, reverse, cost, wrong }; `wrong` je vožnja protiv jednosmjerne ulice */
export function buildNetwork(folder, rails) {
  const lines = readLines(folder, rails);
  const grid = new Map(), key = (x, y) => `${x},${y}`;
  const cellsOf = ([ax, ay], [bx, by], pad = 0) => {
    const cells = [];
    for (let x = Math.floor((Math.min(ax, bx) - pad) / CELL); x <= Math.floor((Math.max(ax, bx) + pad) / CELL); x++)
      for (let y = Math.floor((Math.min(ay, by) - pad) / CELL); y <= Math.floor((Math.max(ay, by) + pad) / CELL); y++) cells.push(key(x, y));
    return cells;
  };
  const segments = [];
  for (const line of lines) {
    line.cuts = line.points.map(() => []);
    for (let k = 1; k < line.points.length; k++) {
      const segment = { line, k, a: line.points[k - 1], b: line.points[k], id: segments.length };
      segments.push(segment);
      for (const cell of cellsOf(segment.a, segment.b)) (grid.get(cell) ?? grid.set(cell, []).get(cell)).push(segment);
    }
  }
  const cut = (segment, f, node) => { segment.line.cuts[segment.k].push({ f, node }); };
  // Isti vrh na dvije crte, ili kraj crte, je čvor
  const uses = new Map();
  for (const line of lines) line.points.forEach(([x, y], i) => { const id = key(x, y); uses.set(id, (uses.get(id) ?? 0) + (i === 0 || i === line.points.length - 1 ? 2 : 1)); });
  // Kraj crte koji samo dodiruje drugu crtu (rub pločice, zaokruživanje)
  for (const line of lines) for (const end of [line.points[0], line.points.at(-1)]) {
    const tried = new Set();
    for (const cell of cellsOf(end, end, JOIN)) for (const segment of grid.get(cell) ?? []) {
      if (segment.line === line || tried.has(segment.id)) continue;
      tried.add(segment.id);
      const { a, b } = segment, dx = b[0] - a[0], dy = b[1] - a[1], f = ((end[0] - a[0]) * dx + (end[1] - a[1]) * dy) / (dx * dx + dy * dy);
      const g = Math.max(0, Math.min(1, f)), off = Math.hypot(a[0] + dx * g - end[0], a[1] + dy * g - end[1]);
      if (off <= JOIN) cut(segment, g, key(...end));
    }
  }
  // Križanja bez zajedničkog vrha, osim nadvožnjaka i podvožnjaka
  for (const list of grid.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const s = list[i], t = list[j];
    if (s.line === t.line || s.line.level !== t.line.level) continue;
    const rx = s.b[0] - s.a[0], ry = s.b[1] - s.a[1], qx = t.b[0] - t.a[0], qy = t.b[1] - t.a[1], den = rx * qy - ry * qx;
    if (!den) continue;
    const ox = t.a[0] - s.a[0], oy = t.a[1] - s.a[1], f = (ox * qy - oy * qx) / den, g = (ox * ry - oy * rx) / den;
    if (f <= 0 || f >= 1 || g <= 0 || g >= 1) continue;
    const node = key(Math.round(s.a[0] + rx * f), Math.round(s.a[1] + ry * f));
    cut(s, f, node); cut(t, g, node);
  }
  const edges = [], out = new Map(), at = node => node.split(',').map(Number);
  // Krajevi unutar JOIN jedan od drugoga isti su čvor
  const parent = new Map(), find = n => { while (parent.has(n)) n = parent.get(n); return n; };
  const ends = new Map();
  for (const line of lines) for (const cuts of line.cuts) for (const { node } of cuts) ends.set(node, at(node));
  for (const [id, count] of uses) if (count > 1) ends.set(id, at(id));
  const buckets = new Map();
  for (const [id, p] of ends) for (const cell of cellsOf(p, p, JOIN)) {
    for (const other of buckets.get(cell) ?? []) {
      const q = ends.get(other);
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= JOIN && find(id) !== find(other)) parent.set(find(id), find(other));
    }
    (buckets.get(cell) ?? buckets.set(cell, []).get(cell)).push(id);
  }
  const add = (points, from, to, line) => {
    const clean = points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
    if (clean.length < 2) return;
    const arcs = [0];
    for (let i = 1; i < clean.length; i++) arcs.push(arcs[i - 1] + Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]) * METERS);
    const total = arcs.at(-1), id = edges.length;
    edges.push({ id, points: clean, arcs, length: total, from, to, reverse: id + 1, cost: line.cost, wrong: line.oneway === -1 });
    edges.push({ id: id + 1, points: [...clean].reverse(), arcs: arcs.map(a => total - a).reverse(), length: total, from: to, to: from, reverse: id, cost: line.cost, wrong: line.oneway === 1 });
  };
  for (const line of lines) {
    let points = [at(find(key(...line.points[0])))], from = find(key(...line.points[0]));
    for (let k = 1; k < line.points.length; k++) {
      const a = line.points[k - 1], b = line.points[k], stops = line.cuts[k].sort((x, y) => x.f - y.f).map(c => find(c.node));
      if (uses.get(key(...b)) > 1) stops.push(find(key(...b)));
      for (const node of stops) {
        if (node === from) continue;
        points.push(at(node)); add(points, from, node, line); points = [at(node)]; from = node;
      }
      if (!(uses.get(key(...b)) > 1)) points.push(b);
    }
  }
  for (const edge of edges) (out.get(edge.from) ?? out.set(edge.from, []).get(edge.from)).push(edge.id);
  const heading = (points, arcs, end) => {
    // Smjer na ~6 m od čvora, da zaokruživanje ne izgleda kao zavoj
    if (end) { let i = points.length - 2; while (i > 0 && arcs.at(-1) - arcs[i] < 6) i--; return Math.atan2(points.at(-1)[1] - points[i][1], points.at(-1)[0] - points[i][0]); }
    let i = 1; while (i < points.length - 1 && arcs[i] < 6) i++;
    return Math.atan2(points[i][1] - points[0][1], points[i][0] - points[0][0]);
  };
  for (const edge of edges) { edge.first = heading(edge.points, edge.arcs, false); edge.last = heading(edge.points, edge.arcs, true); }
  const cells = new Map();
  for (const edge of edges) for (let i = 1; i < edge.points.length; i++) for (const cell of cellsOf(edge.points[i - 1], edge.points[i])) {
    const list = cells.get(cell) ?? cells.set(cell, new Set()).get(cell);
    list.add(edge.id);
  }
  return { edges, out, near: (p, meters) => { const found = new Set(); for (const cell of cellsOf(p, p, meters / METERS)) for (const id of cells.get(cell) ?? []) found.add(id); return found; } };
}
