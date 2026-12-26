import type { Lanes, Point } from './fleet.ts';

// Ljudi su ukras karte, a ne podatak: stoje na pravim stanicama i hodaju pravim pločnicima, ali ih nitko ne broji.

/** Po osobi: početak x, y i kraj x, y njezine šetnje (isti kad stoji), smjer gledanja i sjeme za boje i korak */
export const PERSON_FLOATS = 6;
/** Toliko od sredine tračnica ili voznog traka nema nikoga (pola tramvaja i malo prostora) */
const CLEAR_METERS = 2.5;
const MIN_WALK_METERS = 12;

const hash = (x: number, y: number, n = 0) => { const v = Math.sin(Math.round(x) * 12.9898 + Math.round(y) * 78.233 + n * 37.719) * 43758.5453; return v - Math.floor(v); };

/** Raspored ljudi oko `eye`, najbliži prvi. Isto mjesto uvijek dobije iste ljude, pa se pri pomicanju karte ne premeću. */
export function crowd(eye: Point, radius: number, limit: number, stops: Point[], paths: Point[][], lanes: Lanes) {
  const found: { far: number; person: number[] }[] = [];
  const add = (person: number[], x: number, y: number) => { const far = Math.hypot(x - eye.x, y - eye.y); if (far <= radius) found.push({ far, person }); };
  for (const stop of stops) {
    if (Math.hypot(stop.x - eye.x, stop.y - eye.y) > radius) continue;
    const lane = lanes.nearest(stop, 14);
    if (!lane) continue;
    const cos = Math.cos(lane.heading), sin = Math.sin(lane.heading);
    // Os y gleda na jug, pa je (-sin, cos) desno od smjera vožnje; vrata su uvijek desno, i kad je točka stanice ucrtana lijevo
    const edge = Math.max((stop.x - lane.x) * -sin + (stop.y - lane.y) * cos, CLEAR_METERS + 0.4);
    const count = 2 + Math.floor(hash(stop.x, stop.y) * 5);
    for (let i = 0; i < count; i++) {
      const along = (hash(stop.x, stop.y, i + 1) - 0.5) * 15, out = edge + hash(stop.x, stop.y, i + 20) * 1.8;
      const x = lane.x + cos * along - sin * out, y = lane.y + sin * along + cos * out;
      if (lanes.near(x, y, CLEAR_METERS)) continue;
      const facing = Math.atan2(-cos, sin) + (hash(stop.x, stop.y, i + 40) - 0.5) * 2.4;
      add([x, y, x, y, facing, hash(stop.x, stop.y, i + 60)], x, y);
    }
  }
  const walked = new Set<string>();
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], length = Math.hypot(b.x - a.x, b.y - a.y), key = [a.x, a.y, b.x, b.y].map(Math.round).join();
    if (length < MIN_WALK_METERS || walked.has(key) || Math.hypot((a.x + b.x) / 2 - eye.x, (a.y + b.y) / 2 - eye.y) > radius + length / 2) continue;
    walked.add(key);
    const nx = (a.y - b.y) / length, ny = (b.x - a.x) / length;
    let clear = true;
    for (let d = 0; d <= length && clear; d += 2) clear = !lanes.near(a.x + ny * d, a.y - nx * d, CLEAR_METERS + 0.7);
    if (!clear) continue;
    const count = Math.min(6, Math.floor(length / 28 + hash(a.x, a.y)));
    for (let n = 0; n < count; n++) {
      const seed = hash(a.x + b.x, a.y + b.y, n), shift = (hash(a.x, b.y, n) - 0.5) * 1.4;
      add([a.x + nx * shift, a.y + ny * shift, b.x + nx * shift, b.y + ny * shift, 0, seed], a.x + (b.x - a.x) * seed, a.y + (b.y - a.y) * seed);
    }
  }
  return new Float32Array(found.sort((a, b) => a.far - b.far).slice(0, limit).flatMap(({ person }) => person));
}

/** Čovječuljak visok 1,75 m; x gleda naprijed. Četvrti broj je dio tijela: 0/1 noge, 2 trup, 3/4 ruke, 5 glava, 6 kosa */
export function personMesh() {
  const out: number[] = [];
  const prism = (part: number, sides: number, x: number, y: number, rings: [number, number, number][]) => {
    const corner = ([z, deep, wide]: [number, number, number], i: number) => { const turn = ((i + 0.5) / sides) * 2 * Math.PI; return [x + Math.cos(turn) * deep, y + Math.sin(turn) * wide, z, part]; };
    for (let i = 0; i < sides; i++) {
      for (let r = 1; r < rings.length; r++) {
        const a = corner(rings[r - 1], i), b = corner(rings[r - 1], i + 1), c = corner(rings[r], i + 1), d = corner(rings[r], i);
        out.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
      const top = rings[rings.length - 1];
      out.push(...corner(top, i), ...corner(top, i + 1), x, y, top[0], part);
    }
  };
  for (const side of [0, 1]) prism(side, 4, 0, side ? 0.1 : -0.1, [[0, 0.11, 0.09], [0.8, 0.12, 0.11]]);
  prism(2, 8, 0, 0, [[0.72, 0.15, 0.21], [1.0, 0.16, 0.2], [1.36, 0.16, 0.26], [1.46, 0.08, 0.12]]);
  for (const side of [3, 4]) prism(side, 6, 0, side === 4 ? 0.27 : -0.27, [[0.76, 0.05, 0.045], [1.3, 0.075, 0.065], [1.4, 0.05, 0.045]]);
  prism(5, 8, 0, 0, [[1.44, 0.07, 0.07], [1.52, 0.12, 0.11], [1.62, 0.135, 0.12]]);
  prism(6, 8, -0.015, 0, [[1.6, 0.145, 0.135], [1.7, 0.13, 0.12], [1.76, 0.06, 0.06]]);
  return new Float32Array(out);
}
