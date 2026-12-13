import { t } from './i18n';
import type { Vehicle } from '../types';

/** Naziv vrste vozila (tramvaj, autobus, trolejbus); za nepoznatu vrstu `fallback`. */
export function vehicleTypeLabel(type: Vehicle['type'] | undefined, fallback = t("Vozilo")) {
  return type === 'tram' ? t("Tramvaj") : type === 'bus' ? t("Autobus") : type === 'trolleybus' ? t("Trolejbus") : fallback;
}

/** Boja kružića s brojem linije: tramvaj crveno, trolejbus zeleno, autobus i ostalo plavo. */
export function vehicleTypeColor(type: Vehicle['type'] | undefined) {
  return type === 'tram' ? 'bg-red-600' : type === 'trolleybus' ? 'bg-green-600' : 'bg-blue-600';
}
