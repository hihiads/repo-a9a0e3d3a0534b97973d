// Kolekcija rijetkih vozila: vozilo se "ulovi" kad korisnik otvori njegovu karticu dok je na liniji.
// Sprema se samo na ovom uređaju.

const KEY = 'transit-rare-collection';

export type CaughtVehicle = { zetId: string; type: string; model: string | null; line: string; at: number };

export const collectionKey = (vehicle: { zetId: string; type: string }) => `${vehicle.type}_${vehicle.zetId}`;

export function readCollection(): Record<string, CaughtVehicle> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

/** Dodaje vozilo u kolekciju; vraća true ako je novo. */
export function catchVehicle(vehicle: { zetId: string; type: string; model?: string | null; line: string }, now = Date.now()) {
  const collection = readCollection();
  const key = collectionKey(vehicle);
  if (collection[key]) return false;
  collection[key] = { zetId: vehicle.zetId, type: vehicle.type, model: vehicle.model ?? null, line: vehicle.line, at: now };
  try { localStorage.setItem(KEY, JSON.stringify(collection)); } catch { return false; }
  return true;
}
