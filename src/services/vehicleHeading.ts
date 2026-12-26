import { TransitShape, Vehicle } from '../types';

// Vozilo se mora pomaknuti barem toliko metara da njegov smjer smatramo pouzdanim (GPS šum)
const MIN_MOVE_METERS = 15;
const FORGET_AFTER_MS = 10 * 60 * 1000;
const EARTH_RADIUS = 6371000;
// Vozilo dalje od trase od toga smatramo izvan trase pa smjer ne uzimamo s nje
const MAX_SHAPE_DISTANCE_METERS = 80;

const METERS_PER_DEGREE = 111320;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const normalize = (deg: number) => ((deg % 360) + 360) % 360;

export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1) * Math.cos(toRad((lat1 + lat2) / 2));
  return Math.hypot(dLat, dLon) * EARTH_RADIUS;
}

/** Početni smjer od točke 1 prema točki 2 (0 = sjever, 90 = istok) */
export function bearingBetween(lat1: number, lon1: number, lat2: number, lon2: number) {
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return normalize((Math.atan2(y, x) * 180) / Math.PI);
}

/**
 * Smjer kretanja vozila na trasi: smjer segmenta trase najbližeg vozilu.
 * Trasa je zadana u smjeru vožnje, pa to radi i kad vozilo stoji.
 */
export function bearingOnShape(coordinates: [number, number][], lat: number, lon: number, maxMeters = MAX_SHAPE_DISTANCE_METERS) {
  const k = Math.cos(toRad(lat));
  let bestDistance = Infinity;
  let bestBearing: number | null = null;
  for (let i = 1; i < coordinates.length; i++) {
    const [aLat, aLon] = coordinates[i - 1];
    const [bLat, bLon] = coordinates[i];
    // Lokalna ravna aproksimacija u metrima, s ishodištem u vozilu
    const ax = (aLon - lon) * k * METERS_PER_DEGREE, ay = (aLat - lat) * METERS_PER_DEGREE;
    const bx = (bLon - lon) * k * METERS_PER_DEGREE, by = (bLat - lat) * METERS_PER_DEGREE;
    const dx = bx - ax, dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1) continue;
    const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    const distance = Math.hypot(ax + dx * f, ay + dy * f);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestBearing = bearingBetween(aLat, aLon, bLat, bLon);
    }
  }
  return bestDistance <= maxMeters ? bestBearing : null;
}

interface Track { lat: number; lon: number; bearing: number | null; seenAt: number; }

/**
 * Pamti zadnji poznati smjer svakog vozila. Ako feed šalje bearing, koristi njega;
 * inače smjer računa iz pomaka između dva osvježavanja, a dok vozilo stoji zadržava stari smjer.
 */
export class HeadingTracker {
  private tracks = new Map<string, Track>();
  private shapes: TransitShape[] | null = null;
  private shapesById = new Map<string, [number, number][]>();

  setShapes(shapes: TransitShape[]) {
    if (shapes === this.shapes) return;
    this.shapes = shapes;
    this.shapesById = new Map(shapes.map(shape => [shape.id, shape.coordinates]));
  }

  update(vehicles: Vehicle[], now = Date.now()) {
    for (const vehicle of vehicles) {
      const track = this.tracks.get(vehicle.id);
      const feedBearing = typeof vehicle.bearing === 'number' && Number.isFinite(vehicle.bearing) ? normalize(vehicle.bearing) : null;
      // Prvo smjer iz feeda, zatim smjer trase, a tek onda smjer iz pomaka između dva osvježavanja
      const shape = vehicle.shapeId ? this.shapesById.get(vehicle.shapeId) : undefined;
      const knownBearing = feedBearing ?? (shape ? bearingOnShape(shape, vehicle.lat, vehicle.lon) : null);
      if (!track) {
        this.tracks.set(vehicle.id, { lat: vehicle.lat, lon: vehicle.lon, bearing: knownBearing, seenAt: now });
        continue;
      }
      track.seenAt = now;
      if (knownBearing !== null) {
        track.bearing = knownBearing;
        track.lat = vehicle.lat;
        track.lon = vehicle.lon;
      } else if (distanceMeters(track.lat, track.lon, vehicle.lat, vehicle.lon) >= MIN_MOVE_METERS) {
        track.bearing = bearingBetween(track.lat, track.lon, vehicle.lat, vehicle.lon);
        track.lat = vehicle.lat;
        track.lon = vehicle.lon;
      }
    }
    for (const [id, track] of this.tracks) if (now - track.seenAt > FORGET_AFTER_MS) this.tracks.delete(id);
  }

  get(id: string) {
    return this.tracks.get(id)?.bearing ?? null;
  }
}

/**
 * Slike vozila su bokocrt. Vozilo zato nikad ne okrećemo naopako: za smjerove prema zapadu
 * sliku zrcalimo, a rotacijom je nagnemo prema stvarnom smjeru (sjever = vozilo gleda prema gore).
 */
export function vehicleImagePose(bearing: number | null, step = 5) {
  if (bearing === null) return { flip: false, rotation: 0 };
  let angle = normalize(bearing - 90);
  if (angle > 180) angle -= 360;
  let flip = false;
  if (Math.abs(angle) > 90) {
    flip = true;
    angle = angle > 0 ? angle - 180 : angle + 180;
  }
  return { flip, rotation: Math.round(angle / step) * step };
}
