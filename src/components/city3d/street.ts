import type { Point } from './fleet.ts';
import { Sculptor, Stuff } from './sculptor.ts';

// Ulična oprema je ukras, kao i ljudi: tračnice, ulice, trgovi i stanice su stvarni, a lampe i stupovi raspoređeni su uz njih pravilnim razmakom.

export type Outline = Point[][];
export interface StreetPlan { eye: Point; radius: number; tracks: Point[][]; roads: { line: Point[]; side: number }[]; squares: Outline[]; buildings: Outline[]; stops: Point[]; limit: number }
export interface Street { model: Sculptor; /** x, y, z svake žarulje */ lamps: Float32Array; /** x, y, z krajeva svake žice */ wires: Float32Array }

const LAMP_STEP = 26, SPAN_STEP = 34, WIRE = 5.6, LAMP_HEIGHT = 5.2, LAMP_GAP = 13;

function within(x: number, y: number, rings: Outline) {
  let inside = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
const box = (rings: Outline) => { const xs = rings[0].map(p => p.x), ys = rings[0].map(p => p.y); return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), rings }; };

/** Točke svakih `step` metara duž crte, sa smjerom */
function* along(line: Point[], step: number) {
  let left = step / 2;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const cos = (b.x - a.x) / length, sin = (b.y - a.y) / length;
    for (; left < length; left += step) yield { x: a.x + cos * left, y: a.y + sin * left, cos, sin };
    left -= length;
  }
}

export function planStreet({ eye, radius, tracks, roads, squares, buildings, stops, limit }: StreetPlan): Street {
  const near = (x: number, y: number, more = 0) => Math.hypot(x - eye.x, y - eye.y) < radius + more;
  const segments = tracks.flatMap(line => line.slice(1).map((b, i) => ({ a: line[i], b }))).filter(({ a, b }) => near((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(b.x - a.x, b.y - a.y) / 2 + 20));
  /** Najbliža tračnica: udaljenost, točka i smjer */
  const track = (x: number, y: number) => {
    let far = Infinity, best = { x, y, cos: 1, sin: 0 };
    for (const { a, b } of segments) {
      const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy || 1, f = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length)), px = a.x + dx * f, py = a.y + dy * f, d = Math.hypot(px - x, py - y);
      if (d < far) { far = d; const l = Math.sqrt(length); best = { x: px, y: py, cos: dx / l, sin: dy / l }; }
    }
    return { far, ...best };
  };
  const houses = buildings.filter(rings => rings[0]?.length > 2).map(box);
  const built = (x: number, y: number) => houses.some(h => x > h.left && x < h.right && y > h.top && y < h.bottom && within(x, y, h.rings));

  const s = new Sculptor(), lamps: number[] = [], wires: number[] = [], placed = new Map<string, Point[]>();
  /** Susjedne pločice nose iste ulice, pa razmak među stupovima čuva mreža od LAMP_GAP metara */
  const crowded = (x: number, y: number, gap: number) => {
    const cx = Math.floor(x / LAMP_GAP), cy = Math.floor(y / LAMP_GAP);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) if (placed.get(`${cx + i},${cy + k}`)?.some(p => Math.hypot(p.x - x, p.y - y) < gap)) return true;
    const key = `${cx},${cy}`; placed.set(key, [...placed.get(key) ?? [], { x, y }]);
    return false;
  };

  // Kontaktna mreža: žica nad svakom tračnicom i poprečni nosači između stupova
  for (const { a, b } of segments) wires.push(a.x, a.y, WIRE, b.x, b.y, WIRE);
  for (const line of tracks) for (const { x, y, cos, sin } of along(line, SPAN_STEP)) {
    if (!near(x, y)) continue;
    const ends = [-1, 1].map(side => {
      for (const out of [3.4, 5, 7, 9]) { const px = x - sin * out * side, py = y + cos * out * side; if (track(px, py).far > 2.2) return { x: px, y: py }; }
      return null;
    });
    const [left, right] = ends;
    if (!left || !right || crowded((left.x + right.x) / 2, (left.y + right.y) / 2, 11)) continue;
    wires.push(left.x, left.y, 6.4, x, y, WIRE + 0.25, x, y, WIRE + 0.25, right.x, right.y, 6.4);
    for (const end of [left, right]) if (!built(end.x, end.y)) { s.place(end.x, end.y); s.use('#3f4a48', Stuff.Steel).lathe(0, 0, [[0.13, 0], [0.09, 6.7], [0, 6.8]], 5); }
  }

  const spots: Point[] = [];
  for (const { line, side } of roads) { let turn = 1; for (const { x, y, cos, sin } of along(line, LAMP_STEP)) { turn = -turn; spots.push({ x: x - sin * side * turn, y: y + cos * side * turn }); } }
  for (const rings of squares) {
    const b = box(rings);
    for (let x = Math.ceil(b.left / 21) * 21; x < b.right; x += 21) for (let y = Math.ceil(b.top / 21) * 21; y < b.bottom; y += 21) if (near(x, y) && within(x, y, rings)) spots.push({ x, y });
  }
  spots.sort((a, b) => Math.hypot(a.x - eye.x, a.y - eye.y) - Math.hypot(b.x - eye.x, b.y - eye.y));
  for (const { x, y } of spots) {
    if (lamps.length >= limit * 3 || !near(x, y)) break;
    if (track(x, y).far < 2.6 || built(x, y) || crowded(x, y, LAMP_GAP)) continue;
    s.place(x, y); s.use('#33403d', Stuff.Steel).lathe(0, 0, [[0.17, 0], [0.15, 0.7], [0.07, 0.9], [0.05, LAMP_HEIGHT - 0.35], [0.2, LAMP_HEIGHT - 0.28]], 6);
    s.use('#fff4d8', Stuff.Lamp).lathe(0, 0, [[0.14, LAMP_HEIGHT - 0.28], [0.24, LAMP_HEIGHT + 0.12]], 6); s.use('#33403d', Stuff.Steel).lathe(0, 0, [[0.3, LAMP_HEIGHT + 0.12], [0, LAMP_HEIGHT + 0.36]], 6);
    lamps.push(x, y, LAMP_HEIGHT);
  }

  // Tramvajske stanice: peron, nadstrešnica i stup s plavom pločom; na karti je y prema jugu, pa je (-sin, cos) desno od smjera
  for (const stop of stops) {
    if (!near(stop.x, stop.y)) continue;
    const lane = track(stop.x, stop.y);
    if (lane.far > 14) continue;
    const side = (stop.x - lane.x) * -lane.sin + (stop.y - lane.y) * lane.cos >= 0 ? 1 : -1;
    let out = 1.45;
    if (track(lane.x - lane.sin * side * 3, lane.y + lane.cos * side * 3).far < 1.4) out += Math.max(0, lane.far - 2.6);
    const degrees = Math.atan2(lane.sin, lane.cos) * 180 / Math.PI;
    s.place(lane.x - lane.sin * side * out, lane.y + lane.cos * side * out, degrees + (side < 0 ? 180 : 0));
    // Peron dijelimo na komade da se u zavoju ne nasloni na tračnice
    for (let u = -15; u < 15; u += 3) {
      const px = lane.x - lane.sin * side * (out + 0.3) + lane.cos * (u + 1.5) * side, py = lane.y + lane.cos * side * (out + 0.3) + lane.sin * (u + 1.5) * side;
      if (track(px, py).far < 1.35 || built(px, py)) continue;
      s.use('#b9b4aa').box(u, u + 3, 0, 2.3, 0, 0.2); s.use('#e8d9a0', Stuff.Plain).quad([u, 0.35, 0.215], [u + 3, 0.35, 0.215], [u + 3, 0.55, 0.215], [u, 0.55, 0.215]);
    }
    if (built(lane.x - lane.sin * side * (out + 1.8), lane.y + lane.cos * side * (out + 1.8))) continue;
    s.use('#3a4a5c', Stuff.Steel); for (const u of [-2.4, 2.4]) for (const v of [1.1, 2.1]) s.box(u - 0.05, u + 0.05, v - 0.05, v + 0.05, 0.2, 2.5);
    s.box(-2.7, 2.7, 0.7, 2.35, 2.5, 2.62); s.use('#9db4c4', Stuff.Glass).quad([-2.4, 2.12, 0.5], [2.4, 2.12, 0.5], [2.4, 2.12, 2.4], [-2.4, 2.12, 2.4]); s.use('#a9814f', Stuff.Plain).box(-1.6, 1.6, 1.6, 1.95, 0.6, 0.7);
    s.use('#3a4a5c', Stuff.Steel).box(5.95, 6.05, 0.95, 1.05, 0.2, 3.1); s.use('#1f62b5', Stuff.Lamp).box(5.6, 6.4, 0.94, 1.06, 2.5, 3.1);
  }
  return { model: s, lamps: new Float32Array(lamps), wires: new Float32Array(wires) };
}
