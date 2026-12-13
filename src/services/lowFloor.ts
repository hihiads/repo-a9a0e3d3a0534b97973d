import type { Vehicle } from '../types';
import { vehicleTramModel } from './zetTramModel';

/** Niskopodnost vozila: 'full' cijelom duljinom, 'partial' samo dio (npr. srednja vrata), 'none' visokopodno, null nepoznato. */
export type LowFloorLevel = 'full' | 'partial' | 'none' | null;

/**
 * Određuje niskopodnost iz vrste i modela vozila. Tramvaji se razlikuju po modelu (iz garažnog broja),
 * a ZET-ova gradska autobusna flota je niskopodna ili niskoulazna.
 */
export function lowFloorLevel(type: Vehicle['type'], tramModel: string | null): LowFloorLevel {
  if (type === 'bus') return 'full';
  if (type !== 'tram' || !tramModel) return null;
  if (/TMK 2[234]00|GT6M/.test(tramModel)) return 'full';
  if (/TMK 2100/.test(tramModel)) return 'partial';
  if (/Tatra/.test(tramModel)) return 'none';
  return null;
}

export function vehicleLowFloor(vehicle: Pick<Vehicle, 'type' | 'zetId' | 'garageNumber' | 'lowFloor'>): LowFloorLevel {
  // Feed koji sam javlja niskopodnost (Prag) ima prednost pred modelom iz garažnog broja
  if (vehicle.lowFloor != null) return vehicle.lowFloor ? 'full' : 'none';
  return lowFloorLevel(vehicle.type, vehicle.type === 'tram' ? vehicleTramModel(vehicle) : null);
}

/** Za filtar "niskopodna vozila": vozila u koja se može ući bez stepenica bar na jednim vratima. */
export function isStepFree(vehicle: Pick<Vehicle, 'type' | 'zetId' | 'garageNumber' | 'lowFloor'>) {
  const level = vehicleLowFloor(vehicle);
  return level === 'full' || level === 'partial';
}
