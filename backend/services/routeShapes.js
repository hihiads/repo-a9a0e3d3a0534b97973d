// ZET-ove trase kod svake stanice skrenu do točke stanice i natrag, a često idu i pokraj ulice. Zato svaku trasu unaprijed
// slažemo na ulice i tračnice karte (scripts/routes/build.mjs). Trasa koju još nismo složili ostaje ZET-ova, bez izleta.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SPIKE = 20; // toliko najviše trasa skrene do točke stanice i natrag, m
const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const turn = (a, b, c) => {
  const angle = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]));
  return angle > Math.PI ? 2 * Math.PI - angle : angle;
};

/** Koliko je točka p daleko od dužine ab */
export function offset(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], square = dx * dx + dy * dy;
  const f = square ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / square)) : 0;
  return { f, off: Math.hypot(p[0] - a[0] - dx * f, p[1] - a[1] - dy * f) };
}

/**
 * Makne vrhove koji trasu skrenu i odmah vrate; točke su u metrima, a ostale vrijednosti u njima ostaju.
 * `sharpest` je najmanji kut koji se smatra izletom. Pravo skretanje i okretište ostaju: bez njihova vrha trasa ne postane ravnija, samo se kut premjesti na susjede.
 */
export function withoutSpikes(points, sharpest = Math.PI / 6) {
  const kept = points.filter((p, i) => !i || span(p, points[i - 1]) > 0.5);
  const bend = (...list) => { let sum = 0; for (let i = 1; i < list.length - 1; i++) if (list[i - 1] && list[i + 1]) sum += turn(list[i - 1], list[i], list[i + 1]); return sum; };
  // Koliko trasa postane ravnija bez vrha i (0 ako vrh nije izlet)
  const gain = i => {
    const [before, a, b, c, after] = [kept[i - 2], kept[i - 1], kept[i], kept[i + 1], kept[i + 2]];
    if (Math.min(span(a, b), span(b, c)) > SPIKE || offset(b, a, c).off > SPIKE || turn(a, b, c) < sharpest) return 0;
    const less = bend(before, a, b, c, after) - bend(before, a, c, after);
    return less < Math.PI / 3 ? 0 : less;
  };
  for (;;) {
    let worst = 0, most = 0;
    for (let i = 1; i < kept.length - 1; i++) { const less = gain(i); if (less > most) { most = less; worst = i; } }
    if (!worst) break;
    kept.splice(worst, 1);
  }
  return kept;
}

export const shapeKey = coordinates => createHash('sha1').update(JSON.stringify(coordinates)).digest('base64url').slice(0, 12);

/** Zapis trase kao Googleov "encoded polyline", na 6 decimala */
export function encode(coordinates) {
  let text = '', previous = [0, 0];
  for (const point of coordinates) {
    const now = point.map(value => Math.round(value * 1e6));
    now.forEach((value, i) => {
      let rest = value - previous[i];
      for (rest = rest < 0 ? ~(rest << 1) : rest << 1; rest >= 32; rest >>= 5) text += String.fromCharCode((32 | (rest & 31)) + 63);
      text += String.fromCharCode(rest + 63);
    });
    previous = now;
  }
  return text;
}
export function decode(text) {
  const coordinates = [], now = [0, 0];
  for (let at = 0; at < text.length;) {
    for (let i = 0; i < 2; i++) {
      let value = 0, shift = 0, byte;
      do { byte = text.charCodeAt(at++) - 63; value |= (byte & 31) << shift; shift += 5; } while (byte >= 32);
      now[i] += value & 1 ? ~(value >> 1) : value >> 1;
    }
    coordinates.push([now[0] / 1e6, now[1] / 1e6]);
  }
  return coordinates;
}

const EAST = 111_320 * Math.cos(45.8 * Math.PI / 180), NORTH = 110_540;
const plane = point => [point[1] * EAST, point[0] * NORTH, point];
const DEPOT_SHARE = 0.15, SAME_END = 150;

/**
 * Tramvajske vožnje iz spremišta i u njega ZET vodi pod brojem linije, pa bi se crtale kao krak linije. Prepoznajemo ih po
 * naslovu („Spr. Trešnj.”) ili po tome što su rijetke, a počinju ili završavaju drugdje nego većina vožnji tog smjera.
 */
export function depotShapes(shapes, trips, trams) {
  const byId = new Map(shapes.map(shape => [shape.id, shape])), directions = new Map(), depot = new Set();
  for (const { route_id, direction_id, shape_id, trip_headsign } of trips) {
    if (!trams.has(String(route_id)) || !byId.has(String(shape_id))) continue;
    if (/^spr\b/i.test(trip_headsign ?? '')) { depot.add(String(shape_id)); continue; }
    const key = `${route_id}:${direction_id}`, counts = directions.get(key) ?? directions.set(key, new Map()).get(key);
    counts.set(String(shape_id), (counts.get(String(shape_id)) ?? 0) + 1);
  }
  for (const counts of directions.values()) {
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0), [main] = [...counts].sort((a, b) => b[1] - a[1])[0];
    const ends = id => [byId.get(id).coordinates[0], byId.get(id).coordinates.at(-1)].map(plane), usual = ends(main);
    for (const [id, count] of counts) if (count < total * DEPOT_SHARE && ends(id).some((end, i) => span(end, usual[i]) > SAME_END)) depot.add(id);
  }
  return depot;
}

/** Sprema u `shapes` trase za kartu: složene na ulice, a one koje još ne poznajemo samo bez izleta do stanica (`pending` je ključ za build.mjs). Vraća broj takvih. */
export function drawShapes(shapes, trips, trams, file = new URL('../data/zet-shapes.json', import.meta.url)) {
  let matched = {}, pending = 0;
  try { matched = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { console.error('[Trase]', error.message); }
  const depot = depotShapes(shapes, trips, trams);
  for (const shape of shapes) {
    const key = shapeKey(shape.coordinates);
    if (depot.has(shape.id)) shape.depot = true;
    if (matched[key]) { shape.coordinates = decode(matched[key]); continue; }
    pending++;
    shape.pending = key;
    shape.coordinates = withoutSpikes(shape.coordinates.map(plane)).map(([, , point]) => point);
  }
  return pending;
}
