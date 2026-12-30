import { readFileSync } from 'node:fs';

/**
 * Autotrolejevi busevi po garažnom broju: https://autobusi.org/forum/index.php?topic=21706.0 (stanje 1. 2. 2025.),
 * a električni Karsani s fotografija Autotroleja iz listopada 2026.
 * shortcut: popis je snimka teme; osvježiti datoteku kad forum objavi novo stanje.
 */
const fleet = JSON.parse(readFileSync(new URL('./rijekaFleet.json', import.meta.url), 'utf8'));

/** Registracija, model i pogon (diesel, CNG, electric); prazno za nepoznat broj */
export function rijekaBus(garageNumber) {
  const bus = Object.hasOwn(fleet, garageNumber) ? fleet[garageNumber] : null;
  return bus ? { registrationNumber: bus.registrationNumber ?? null, model: bus.model, drive: bus.drive } : {};
}
