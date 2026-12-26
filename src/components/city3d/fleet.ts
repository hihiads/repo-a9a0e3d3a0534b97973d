import { locate } from '../../services/routePath.ts';
import { vehicleTramModel } from '../../services/zetTramModel.ts';
import type { TransitShape, Vehicle } from '../../types';
import { TILE_METERS, toTile } from './tile.ts';

// Vozila u ravnini karte: metri istočno i južno od ishodišta (iste jedinice kao zgrade).
const ORIGIN = toTile(45.813, 15.977);
export const ORIGIN_TILE = { x: Math.floor(ORIGIN.x), y: Math.floor(ORIGIN.y) };
export const toPlane = (lat: number, lon: number) => {
  const tile = toTile(lat, lon);
  return { x: (tile.x - ORIGIN_TILE.x) * TILE_METERS, y: (tile.y - ORIGIN_TILE.y) * TILE_METERS };
};

/** Podatak iz feeda stiže svakih ~10 s; klizimo malo kraće od toga (kao i 2D karta) */
const MOTION_MS = 9000;
const SNAP_METERS = 1200;
const MAX_OFF_ROUTE_METERS = 60;

type Point = { x: number; y: number };
interface Path { points: Point[]; arcs: number[] }
interface Track { vehicle: Vehicle; path: Path; from: number; to: number; start: number; sections: number[]; gap: number }
export interface Placed { vehicle: Vehicle; x: number; y: number; heading: number; length: number }

/** Duljine članaka u metrima, od čela prema kraju */
export function sectionsOf(vehicle: Pick<Vehicle, 'type' | 'zetId' | 'garageNumber'>): { sections: number[]; gap: number } {
  if (vehicle.type !== 'tram') return { sections: [12], gap: 0 };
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

export class Fleet {
  private tracks = new Map<string, Track>();
  private paths = new Map<string, Path>();
  private shapes: TransitShape[] | null = null;
  private byId = new Map<string, TransitShape>();

  setShapes(shapes: TransitShape[]) {
    if (shapes === this.shapes) return;
    this.shapes = shapes;
    this.byId = new Map(shapes.map(shape => [shape.id, shape]));
    this.paths.clear();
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
    const seen = new Set<string>();
    for (const vehicle of vehicles) {
      seen.add(vehicle.id);
      const old = this.tracks.get(vehicle.id), spec = sectionsOf(vehicle), point = toPlane(vehicle.lat, vehicle.lon);
      const route = this.route(vehicle.shapeId);
      if (route) {
        const previous = old?.path === route ? this.arc(old, now) : undefined;
        const place = locate(route.points, route.arcs, point, previous);
        if (place.off <= MAX_OFF_ROUTE_METERS) {
          const jump = previous === undefined || !animate || Math.abs(place.arc - previous) > SNAP_METERS;
          this.tracks.set(vehicle.id, { vehicle, ...spec, path: route, from: jump ? place.arc : previous, to: place.arc, start: now });
          continue;
        }
      }
      // Izvan trase: ravno od zadnjeg položaja, a dok stoji u smjeru koji znamo
      const from = old ? at(old.path, this.arc(old, now)) : point;
      const distance = Math.hypot(point.x - from.x, point.y - from.y);
      if (old && old.path !== route && distance < 3) { old.vehicle = vehicle; continue; }
      const angle = distance >= 3 ? Math.atan2(point.y - from.y, point.x - from.x) : (((bearing(vehicle.id) ?? 90) - 90) * Math.PI) / 180;
      const back = { x: point.x - Math.cos(angle) * Math.max(distance, 1), y: point.y - Math.sin(angle) * Math.max(distance, 1) };
      const path = makePath([back, point]);
      const moves = animate && distance >= 3 && distance <= SNAP_METERS;
      this.tracks.set(vehicle.id, { vehicle, ...spec, path, from: moves ? 0 : path.arcs[1], to: path.arcs[1], start: now });
    }
    for (const id of this.tracks.keys()) if (!seen.has(id)) this.tracks.delete(id);
  }

  private arc(track: Track, now: number) {
    return track.from + (track.to - track.from) * Math.min(1, Math.max(0, (now - track.start) / MOTION_MS));
  }

  moving(now: number) {
    for (const track of this.tracks.values()) if (track.from !== track.to && now - track.start < MOTION_MS) return true;
    return false;
  }

  /** Sredina i smjer vozila; `scale` povećava vozila na udaljenoj karti, a desna strana kolnika razdvaja smjerove */
  place(id: string, now: number, scale = 1): Placed | null {
    const track = this.tracks.get(id);
    if (!track) return null;
    const length = (track.sections.reduce((sum, part) => sum + part, 0) + track.gap * (track.sections.length - 1)) * scale;
    const arc = this.arc(track, now), front = at(track.path, arc + length / 4), rear = at(track.path, arc - length / 4);
    const heading = Math.atan2(front.y - rear.y, front.x - rear.x), side = sideways(track.vehicle, scale), middle = at(track.path, arc);
    return { vehicle: track.vehicle, x: middle.x - Math.sin(heading) * side, y: middle.y + Math.cos(heading) * side, heading, length };
  }

  /** Upisuje članke vozila: x, y, cos, sin, duljina, mjerilo, vrsta (0 tram, 1 bus), položaj (1 čelo, 2 kraj, 3 oboje) */
  write(id: string, now: number, scale: number, out: Float32Array, offset: number) {
    const track = this.tracks.get(id);
    if (!track) return offset;
    const { sections, gap, path, vehicle } = track, side = sideways(vehicle, scale);
    const total = (sections.reduce((sum, part) => sum + part, 0) + gap * (sections.length - 1)) * scale;
    let head = this.arc(track, now) + total / 2;
    for (let i = 0; i < sections.length && offset + 8 <= out.length; i++) {
      const length = sections[i] * scale, front = at(path, head), rear = at(path, head - length);
      const heading = Math.atan2(front.y - rear.y, front.x - rear.x), cos = Math.cos(heading), sin = Math.sin(heading);
      out.set([(front.x + rear.x) / 2 - sin * side, (front.y + rear.y) / 2 + cos * side, cos, sin, sections[i], scale, vehicle.type === 'tram' ? 0 : 1,
        (i === 0 ? 1 : 0) + (i === sections.length - 1 ? 2 : 0)], offset);
      offset += 8;
      head -= length + gap * scale;
    }
    return offset;
  }

  ids() { return this.tracks.keys(); }
}

const sideways = (vehicle: Vehicle, scale: number) => (vehicle.type === 'tram' ? 1.6 : 2.4) * scale;
