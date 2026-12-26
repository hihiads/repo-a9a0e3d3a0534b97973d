import type L from 'leaflet';
import { applyVehiclePose } from '../components/vehicleIcon';
import { fromPlane, type Fleet } from '../components/city3d/fleet';
import type { Vehicle } from '../types';

// Markeri 2D karte prate isto kretanje kao 3D karta (Fleet): po trasi, okrenuti u smjeru ceste na kojoj upravo jesu.

interface Follower { marker: L.Marker; type: Vehicle['type']; x: number; y: number; heading: number }

/** Smjer uzimamo na ~120 m puta: slika vozila je na karti duža od samog vozila */
const REACH_METERS = 60;

const followers = new Map<string, Follower>();
let fleet: Fleet | null = null;
let frame = 0;
let lastFrame = 0;
let paused = false;

function put(id: string, follower: Follower, now: number) {
  const place = fleet?.place(id, now, 1, REACH_METERS);
  if (!place) return;
  if (Math.abs(place.x - follower.x) + Math.abs(place.y - follower.y) > 0.3) {
    follower.x = place.x; follower.y = place.y;
    const { lat, lon } = fromPlane(place.x, place.y);
    follower.marker.setLatLng([lat, lon]);
  }
  // U koracima od 5°: dovoljno fino, a stil se ne računa u svakoj slici
  const heading = Math.round((place.heading * 36) / Math.PI) * 5;
  const element = follower.marker.getElement();
  if (heading !== follower.heading && element) { follower.heading = heading; applyVehiclePose(element, follower.type, heading + 90); }
}

function tick(now: number) {
  frame = 0;
  if (paused || !fleet) return;
  // Provjera prije crtanja: nakon zadnjeg pomaka svi još jednom stanu točno na cilj
  const moving = fleet.moving(now);
  // S puno vozila rjeđe osvježavamo poziciju da se ne guši slabiji procesor
  if (!moving || now - lastFrame >= (followers.size > 200 ? 66 : 40)) {
    lastFrame = now;
    for (const [id, follower] of followers) put(id, follower, now);
  }
  if (moving) frame = requestAnimationFrame(tick);
}

/** Poziva se nakon svakog osvježavanja vozila */
export function followFleet(next: Fleet) {
  fleet = next;
  if (!frame && !paused) frame = requestAnimationFrame(tick);
}

/** Marker (ili njegova nova ikona) od sada prati vozilo; vraća funkciju koja prestaje */
export function followVehicle(id: string, type: Vehicle['type'], marker: L.Marker, source: Fleet) {
  const follower: Follower = { marker, type, x: Infinity, y: Infinity, heading: Infinity };
  fleet = source;
  followers.set(id, follower);
  put(id, follower, performance.now());
  return () => { if (followers.get(id) === follower) followers.delete(id); };
}

/**
 * Tijekom zooma Leaflet sam pomiče markere, pa naša animacija stoji.
 * Položaj se računa po vremenu, pa se nakon zooma vozila nastavljaju s ispravnog mjesta.
 */
export function setMotionPaused(value: boolean) {
  paused = value;
  if (!value && fleet) followFleet(fleet);
}
