import { locate } from '../../services/routePath.ts';
import { isPrague } from '../../services/network.ts';
import { vehicleTramModel } from '../../services/zetTramModel.ts';
import type { TransitShape, Vehicle } from '../../types';
import { CITY, TILE_METERS, TILE_ZOOM, toTile } from './tile.ts';

// Vozila u ravnini karte: metri istočno i južno od ishodišta (iste jedinice kao zgrade).
const ORIGIN = toTile(...CITY.center);
export const ORIGIN_TILE = { x: Math.floor(ORIGIN.x), y: Math.floor(ORIGIN.y) };
export const toPlane = (lat: number, lon: number) => {
  const tile = toTile(lat, lon);
  return { x: (tile.x - ORIGIN_TILE.x) * TILE_METERS, y: (tile.y - ORIGIN_TILE.y) * TILE_METERS };
};
export function fromPlane(x: number, y: number) {
  const n = 2 ** TILE_ZOOM, tx = x / TILE_METERS + ORIGIN_TILE.x, ty = y / TILE_METERS + ORIGIN_TILE.y;
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI, lon: (tx / n) * 360 - 180 };
}

/** Podatak iz feeda stiže svakih ~10 s; klizimo malo kraće od toga (kao i 2D karta) */
const MOTION_MS = 9000;
const SNAP_METERS = 1200;
const MAX_OFF_ROUTE_METERS = 60;
/** GPS ZET-ovih vozila je unutar ~10 m od ceste; dalje od ovoga vozilo ne vozi tom trasom */
const ON_ROUTE_METERS = 25;
/** Toliko unatrag smatramo GPS šumom: vozilo pričeka umjesto da vozi unatrag */
const JITTER_METERS = 80;
/** Kad novi GPS pokaže da smo procijenili predaleko, vozilo pričeka da ga procjena stigne */
const ESTIMATE_JITTER_METERS = 300;
/** Zaostatak veći od ovoga vozilo ne bi dostiglo ni za nekoliko minuta, pa skoči */
const ESTIMATE_SNAP_METERS = 500;

/**
 * Put do idućeg osvježavanja: `ahead` je uobičajen put na tom mjestu u to doba dana (server ga uči iz vožnji).
 * Razliku do nove procjene hvata postupno, najviše 30 % brže od uobičajenog (ili 18 km/h dok bi inače stajalo),
 * umjesto da je cijelu prejuri u jednom klizanju. Izmjereno 28. 12. 2026.: brže od 60 km/h 2 % vremena umjesto 5,6 %.
 */
function usualPace(ahead: number, behind: number) {
  const seconds = MOTION_MS / 1000;
  return Math.max(0, Math.min(ahead + (behind * seconds) / 20, Math.max(ahead * 1.3, 5 * seconds)));
}

export type Point = { x: number; y: number };
type Lane = Point & { heading: number };
interface Path { points: Point[]; arcs: number[] }
interface Track { vehicle: Vehicle; seen: Point; path: Path; shaped: boolean; from: number; to: number; start: number; sections: number[]; gap: number; kinds?: number[] }
export interface FleetOptions {
  /** Koliko traje klizanje do novog položaja i koliki je najveći pomak koji se još klizi */
  motionMs?: number; snapMeters?: number;
  /** Toliko unatrag vozilo pričeka umjesto da skoči natrag */
  jitterMeters?: number;
  /** Dijelovi vozila; `kinds` ide u crtač modela umjesto vrste vozila */
  spec?: (vehicle: Vehicle) => { sections: number[]; gap: number; kinds?: number[] };
}
export interface Placed { vehicle: Vehicle; x: number; y: number; heading: number; length: number }

/** Praški tramvaji se po modelu razlikuju evidencijskim brojem */
function pragueSections(fleetNumber: number) {
  if (fleetNumber >= 9500) return { sections: [7.4, 5.4, 5.6, 5.4, 7.4], gap: 0.25 }; // 52T
  if (fleetNumber >= 9200) return { sections: [11, 8.9, 11], gap: 0.25 }; // 15T
  if (fleetNumber >= 9112) return { sections: [7, 5, 5.2, 5, 7], gap: 0.25 }; // 14T
  if (fleetNumber >= 9000) return { sections: [10.4, 9, 10.4], gap: 0.25 }; // KT8D5
  // shortcut: T3 crtamo uvijek kao dvojac jer feed javlja samo prva kola; promijeniti ako PID počne slati sastav
  return { sections: [14, 14], gap: 0.9 };
}

/** Duljine članaka u metrima, od čela prema kraju */
export function sectionsOf(vehicle: Pick<Vehicle, 'type' | 'zetId' | 'garageNumber'>): { sections: number[]; gap: number } {
  if (vehicle.type !== 'tram') return { sections: [12], gap: 0 };
  if (isPrague) return pragueSections(Number(vehicle.garageNumber));
  switch (vehicleTramModel(vehicle)) {
    case 'Končar TMK 2400': case 'Crotram TMK 2300': return { sections: [7.6, 5.5, 7.6], gap: 0.25 };
    case 'TMK 2100': return { sections: [10.3, 6.7, 10.3], gap: 0.25 };
    case 'Adtranz GT6M': return { sections: [9, 8.4, 9], gap: 0.25 };
    case 'Tatra KT4YU': return { sections: [9, 9], gap: 0.25 };
    case 'Tatra T4YU': return { sections: [14, 14], gap: 0.9 };
    default: return { sections: [7.6, 5.2, 6.4, 5.2, 7.6], gap: 0.25 };
  }
}

function makePath(points: Point[]): Path {
  const arcs = [0];
  for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return { points, arcs };
}

/** Točka na putu; prije početka i nakon kraja nastavlja ravno, da vozilo na okretištu ostane cijelo */
export function at(path: Path, arc: number): Point {
  const { points, arcs } = path;
  let low = 1, high = points.length - 1;
  while (low < high) { const middle = (low + high) >> 1; if (arcs[middle] < arc) low = middle + 1; else high = middle; }
  const a = points[low - 1], b = points[low], length = arcs[low] - arcs[low - 1] || 1;
  const f = (arc - arcs[low - 1]) / length;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

const CELL_METERS = 2;

/** Trase oko pogleda, uzorkovane u ćelije od 2 m: kamo ljudi na karti ne smiju stati */
export class Lanes {
  private cells = new Map<number, Lane>();
  add(lane: Lane) {
    const key = this.key(Math.floor(lane.x / CELL_METERS), Math.floor(lane.y / CELL_METERS));
    if (!this.cells.has(key)) this.cells.set(key, lane);
  }
  private key(x: number, y: number) { return x * 1e6 + y; }
  nearest({ x, y }: Point, radius: number) {
    const cx = Math.floor(x / CELL_METERS), cy = Math.floor(y / CELL_METERS), reach = Math.ceil(radius / CELL_METERS);
    let best: Lane | null = null, least = radius;
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cy - reach; j <= cy + reach; j++) {
      const lane = this.cells.get(this.key(i, j));
      if (!lane) continue;
      const far = Math.hypot(lane.x - x, lane.y - y);
      if (far < least) { least = far; best = lane; }
    }
    return best;
  }
  near(x: number, y: number, radius: number) { return this.nearest({ x, y }, radius) !== null; }
}

export class Fleet {
  private tracks = new Map<string, Track>();
  private paths = new Map<string, Path>();
  private shapes: TransitShape[] | null = null;
  private byId = new Map<string, TransitShape>();
  private boxes: { shape: TransitShape; south: number; north: number; west: number; east: number }[] = [];
  /** Vrsta vozila po liniji, naučena iz samih vozila: tramvaj smije samo na tramvajske trase */
  private types = new Map<string, Vehicle['type']>();

  private options: FleetOptions;

  constructor(options: FleetOptions = {}) { this.options = options; }

  setShapes(shapes: TransitShape[]) {
    if (shapes === this.shapes) return;
    this.shapes = shapes;
    this.byId = new Map(shapes.map(shape => [shape.id, shape]));
    this.paths.clear();
    this.boxes = shapes.filter(shape => shape.coordinates.length > 1).map(shape => {
      const box = { shape, south: 90, north: -90, west: 180, east: -180 };
      for (const [lat, lon] of shape.coordinates) {
        box.south = Math.min(box.south, lat); box.north = Math.max(box.north, lat); box.west = Math.min(box.west, lon); box.east = Math.max(box.east, lon);
      }
      return box;
    });
  }

  /** Vozi li vozilo po ovoj trasi prema naprijed (od `seen` do `point`)? Vraća koliko je daleko od nje, ili null */
  private follows(path: Path | undefined, point: Point, seen: Point | undefined) {
    if (!path) return null;
    const moved = seen ? Math.hypot(point.x - seen.x, point.y - seen.y) : 0;
    if (!seen || moved < 15) { const { off } = locate(path.points, path.arcs, point); return off <= ON_ROUTE_METERS ? off : null; }
    const before = locate(path.points, path.arcs, seen), now = locate(path.points, path.arcs, point, before.arc);
    const ahead = now.arc - before.arc;
    return before.off <= ON_ROUTE_METERS && now.off <= ON_ROUTE_METERS && ahead > 0 && ahead < 2 * moved + 60 ? before.off + now.off : null;
  }

  /** Trasa po kojoj vozilo stvarno vozi: svoja, a na obilasku ili putu u spremište bilo koja kojom ide ista vrsta vozila */
  private track(vehicle: Vehicle, point: Point, old: Track | undefined) {
    const own = this.route(vehicle.shapeId), current = old?.shaped ? old.path : undefined;
    if (own && vehicle.estimated) return own; // server ga je već stavio na njegovu trasu
    if (this.follows(own, point, old?.seen) !== null) return own;
    if (current && current !== own && this.follows(current, point, old?.seen) !== null) return current;
    let best: Path | undefined, least = Infinity;
    const north = 0.0003, east = 0.0004;
    for (const { shape, ...box } of this.boxes) {
      if (vehicle.lat < box.south - north || vehicle.lat > box.north + north || vehicle.lon < box.west - east || vehicle.lon > box.east + east) continue;
      if ((this.types.get(shape.routeId) === 'tram') !== (vehicle.type === 'tram')) continue;
      const path = this.route(shape.id), off = this.follows(path, point, old?.seen);
      if (off !== null && off < least) { least = off; best = path; }
    }
    if (best) return best;
    return own && locate(own.points, own.arcs, point).off <= MAX_OFF_ROUTE_METERS ? own : undefined;
  }

  private route(id: string | null | undefined) {
    if (!id) return undefined;
    let path = this.paths.get(id);
    const shape = this.byId.get(id);
    if (!path && shape) {
      const points: Point[] = [];
      for (const [lat, lon] of shape.coordinates) {
        const point = toPlane(lat, lon), last = points[points.length - 1];
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.3) points.push(point);
      }
      if (points.length > 1) { path = makePath(points); this.paths.set(id, path); }
    }
    return path;
  }

  update(vehicles: Vehicle[], bearing: (id: string) => number | null, now: number, animate = true) {
    const seen = new Set<string>(), { snapMeters = SNAP_METERS, jitterMeters = JITTER_METERS, spec: parts = sectionsOf } = this.options;
    for (const { routeId, type } of vehicles) if (routeId) this.types.set(routeId, type);
    for (const vehicle of vehicles) {
      seen.add(vehicle.id);
      const old = this.tracks.get(vehicle.id), spec = parts(vehicle), point = toPlane(vehicle.lat, vehicle.lon);
      if (old && old.seen.x === point.x && old.seen.y === point.y && old.shaped && !vehicle.estimated) { old.vehicle = vehicle; continue; }
      const path = this.track(vehicle, point, old);
      if (path) {
        // Nastavlja od mjesta na kojem je nacrtano; prelazak na drugu trasu samo ako i ona prolazi tuda
        let from: number | undefined;
        if (old?.path === path) from = this.arc(old, now);
        else if (old) {
          const place = locate(path.points, path.arcs, at(old.path, this.arc(old, now)));
          if (place.off <= ON_ROUTE_METERS) from = place.arc;
        }
        let { arc } = locate(path.points, path.arcs, point, from);
        const straight = from === undefined ? 0 : Math.hypot(at(path, from).x - point.x, at(path, from).y - point.y);
        const real = arc;
        if (animate) arc += vehicle.ahead ?? 0;
        if (from !== undefined && arc < from && from - arc <= (vehicle.estimated ? ESTIMATE_JITTER_METERS : jitterMeters)) arc = from;
        const jump = from === undefined || !animate || arc < from || arc - from > (vehicle.estimated ? ESTIMATE_SNAP_METERS : Math.min(snapMeters, 2 * straight + 300 + (vehicle.ahead ?? 0)));
        if (vehicle.estimated && !jump) arc = from! + usualPace(vehicle.ahead ?? 0, real - from!);
        this.tracks.set(vehicle.id, { vehicle, ...spec, seen: point, path, shaped: true, from: jump ? Math.min(real, arc) : from!, to: arc, start: now });
        continue;
      }
      // Ni jedna trasa ne prolazi ovuda (spremište, rub grada): ravno od zadnjeg položaja, a dok stoji u smjeru koji znamo
      const from = old ? at(old.path, this.arc(old, now)) : point;
      const distance = Math.hypot(point.x - from.x, point.y - from.y);
      if (old && !old.shaped && distance < 3) { old.vehicle = vehicle; old.seen = point; continue; }
      const angle = distance >= 3 ? Math.atan2(point.y - from.y, point.x - from.x) : (((bearing(vehicle.id) ?? 90) - 90) * Math.PI) / 180;
      const back = { x: point.x - Math.cos(angle) * Math.max(distance, 1), y: point.y - Math.sin(angle) * Math.max(distance, 1) };
      const straight = makePath([back, point]);
      const moves = animate && distance >= 3 && distance <= snapMeters;
      this.tracks.set(vehicle.id, { vehicle, ...spec, seen: point, path: straight, shaped: false, from: moves ? 0 : straight.arcs[1], to: straight.arcs[1], start: now });
    }
    for (const id of this.tracks.keys()) if (!seen.has(id)) this.tracks.delete(id);
  }

  private arc(track: Track, now: number) {
    return track.from + (track.to - track.from) * Math.min(1, Math.max(0, (now - track.start) / (this.options.motionMs ?? MOTION_MS)));
  }

  moving(now: number) {
    for (const track of this.tracks.values()) if (track.from !== track.to && now - track.start < (this.options.motionMs ?? MOTION_MS)) return true;
    return false;
  }

  /** Sredina i smjer vozila; `scale` povećava vozila na udaljenoj karti. Trase su već na pravom kolosijeku, pa nema pomaka u stranu. `reach`: na koliko metara puta ispred i iza gleda smjer */
  place(id: string, now: number, scale = 1, reach?: number): Placed | null {
    const track = this.tracks.get(id);
    if (!track) return null;
    const length = (track.sections.reduce((sum, part) => sum + part, 0) + track.gap * (track.sections.length - 1)) * scale;
    const arc = this.arc(track, now), half = reach ?? length / 4, front = at(track.path, arc + half), rear = at(track.path, arc - half);
    const heading = Math.atan2(front.y - rear.y, front.x - rear.x);
    return { vehicle: track.vehicle, ...at(track.path, arc), heading, length };
  }

  /** Upisuje članke vozila: x, y, cos, sin, duljina, mjerilo, vrsta (0 tram, 1 bus, ili `kinds`), položaj (1 čelo, 2 kraj, 3 oboje) */
  write(id: string, now: number, scale: number, out: Float32Array, offset: number) {
    const track = this.tracks.get(id);
    if (!track) return offset;
    const { sections, gap, path, vehicle, kinds } = track;
    const total = (sections.reduce((sum, part) => sum + part, 0) + gap * (sections.length - 1)) * scale;
    let head = this.arc(track, now) + total / 2;
    for (let i = 0; i < sections.length && offset + 8 <= out.length; i++) {
      const length = sections[i] * scale, front = at(path, head), rear = at(path, head - length);
      const heading = Math.atan2(front.y - rear.y, front.x - rear.x), cos = Math.cos(heading), sin = Math.sin(heading);
      out.set([(front.x + rear.x) / 2, (front.y + rear.y) / 2, cos, sin, sections[i], scale, kinds ? kinds[i] : vehicle.type === 'tram' ? 0 : 1,
        (i === 0 ? 1 : 0) + (i === sections.length - 1 ? 2 : 0)], offset);
      offset += 8;
      head -= length + gap * scale;
    }
    return offset;
  }

  ids() { return this.tracks.keys(); }

  lanes(eye: Point, radius: number) {
    const lanes = new Lanes(), { lat, lon } = fromPlane(eye.x, eye.y), north = radius / 111_000, east = radius / 71_000;
    for (const box of this.boxes) {
      if (lat < box.south - north || lat > box.north + north || lon < box.west - east || lon > box.east + east) continue;
      const points = this.route(box.shape.id)?.points ?? [];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.y - a.y);
        if (Math.hypot(a.x - eye.x, a.y - eye.y) > radius + length) continue;
        const heading = Math.atan2(b.y - a.y, b.x - a.x);
        for (let d = 0; d < length; d += CELL_METERS / 2) lanes.add({ x: a.x + Math.cos(heading) * d, y: a.y + Math.sin(heading) * d, heading });
      }
    }
    return lanes;
  }
}
