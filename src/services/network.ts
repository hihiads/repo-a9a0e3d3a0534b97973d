// Koja je mreža otvorena: stranica /praha/ je Prag (PID), /rijeka/ je Rijeka (Autotrolej), /split/, /osijek/… su gradovi po voznom redu, sve ostalo je Zagreb (ZET).
// Mreža se mijenja samo prelaskom na drugu stranicu, pa je dovoljno pročitati je jednom.
import { TIMETABLE_CITIES, type TimetableCity, type TimetableCityId } from './cities.ts';

export type Network = 'zet' | 'praha' | 'rijeka' | TimetableCityId;

/** Probna adresa (i razvoj na računalu): samo se ovdje vide gradovi u probi; aplikacija na mobitelu je https://localhost pa ih nema */
export const trialSite = globalThis.location?.hostname === 'proba.transitly.eu' || globalThis.location?.hostname === 'localhost' && globalThis.location.protocol === 'http:';
const trialCities: [string, TimetableCity][] = trialSite ? Object.entries<TimetableCity>(TIMETABLE_CITIES).filter(([, { live }]) => live) : [];
// Bez prototipa, da /constructor/ ne bude grad
const cities: Record<string, TimetableCity> = Object.assign(Object.create(null), Object.fromEntries(trialCities));
const page = /^\/([a-z]+)(\/|$)/.exec(globalThis.location?.pathname ?? '')?.[1] ?? '';
export const network: Network = page === 'praha' || page === 'rijeka' || page in cities ? page as Network : 'zet';
export const isPrague = network === 'praha';
export const isRijeka = network === 'rijeka';
export const isZagreb = network === 'zet';
/** Otvoreni grad bez GPS položaja (Split, Zadar, Pula…) */
export const timetableCity: TimetableCity | null = cities[network] ?? null;
/** Mreža ima samo autobuse */
export const onlyBuses = isRijeka || Boolean(timetableCity && !timetableCity.trams);
/** Grad iz /api/cities koji ova stranica prikazuje. */
export const networkCityId = isZagreb ? 'zagreb' : network;
/** Naslovnica otvorene mreže */
export const networkHome = isZagreb ? '/' : `/${network}/`;
/** Ponuda u izborniku prijevoznika */
export const networkOptions: [value: string, label: string][] = [
  ['zet', 'ZET'], ['rijeka', 'Autotrolej'], ['hzpp', 'HŽPP'],
  ...trialCities.map(([id, { name }]): [string, string] => [id, name])
];

/**
 * Prelazak na drugu mrežu iz izbornika. Izbor se pamti, pa posjetitelj iz Češke
 * koji odabere ZET više nije preusmjeren na /praha/.
 */
export function openNetwork(value: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `transitly-network=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  window.location.assign(value === 'zet' ? '/' : `/${value}/`);
}

/** Područje koje pokriva Autotrolej (Rijeka, Opatija, Kastav, Bakar, Crikvenica) */
export const inRijekaArea = (lat: number, lon: number) => lat > 45.1 && lat < 45.52 && lon > 14.15 && lon < 14.85;
/** Grad čijem području mjesto pripada; null u Zagrebu i svugdje gdje nemamo vozni red */
export const cityAt = (lat: number, lon: number): string | null => inRijekaArea(lat, lon) ? 'rijeka'
  : trialCities.find(([, { bounds: [[west, south], [east, north]] }]) => lat > south && lat < north && lon > west && lon < east)?.[0] ?? null;

/** Korisnika u drugom gradu prebacuje sa ZET-a na njegov prijevoz, osim ako je mrežu već sam odabrao u izborniku. Vraća je li prelazak počeo. */
export function followLocation(lat: number, lon: number) {
  const city = isZagreb && cityAt(lat, lon);
  if (!city || /(?:^|;\s*)transitly-network=/.test(document.cookie)) return false;
  window.location.replace(`/${city}/`);
  return true;
}
