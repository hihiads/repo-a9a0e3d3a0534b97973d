import { isNativeApp } from './platform';
import { isRijeka, timetableCity } from './network';
import { tileUrlFrom } from './tileJson';

/**
 * Podloga karte: OpenFreeMap (besplatan, bez ključa i ograničenja). Adresa pločica nosi datum izdanja pa je čitamo iz TileJSON-a.
 * Ako se ne javi, uzimamo Stadia Maps, koji koristi isti OpenMapTiles raspored podataka.
 */
// Stadia stranicu prepoznaje po domeni; aplikacija nema domenu pa šalje ključ
const stadiaKey = isNativeApp() ? import.meta.env.VITE_STADIA_API_KEY?.trim() : undefined;
const query = stadiaKey ? `?api_key=${encodeURIComponent(stadiaKey)}` : '';
// Otvoreni podaci Autotroleja traže navođenje izvora; ostali izvori su navedeni u Uvjetima
const source = isRijeka ? '© <a href="https://data.gov.hr/">Autotrolej</a>, <a href="https://transitous.org/">Transitous</a> (CC BY 4.0) '
  : timetableCity ? `Vozni red: ${timetableCity.operator}, <a href="https://transitous.org/">Transitous</a>, kašnjenja: pirnet.si (neslužbeno) ` : '';
const osm = source + '© <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
export const STADIA_ATTRIBUTION = `© <a href="https://stadiamaps.com/">Stadia Maps</a> ${osm}`;
export const stadiaRasterUrl = (minimal: boolean) => `https://tiles.stadiamaps.com/tiles/${minimal ? 'alidade_smooth' : 'osm_bright'}/{z}/{x}/{y}{r}.png${query}`;

const stadia = { url: `https://tiles.stadiamaps.com/data/openmaptiles/{z}/{x}/{y}.pbf${query}`, attribution: STADIA_ATTRIBUTION };

/** Vrijedi nakon loadBaseTiles() */
export let baseTiles = stadia;
let loading: Promise<void> | null = null;

export function loadBaseTiles() {
  return loading ??= fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout?.(5000) })
    .then(response => response.ok ? response.json() : null)
    .then(body => { const url = tileUrlFrom(body); baseTiles = url ? { url, attribution: `<a href="https://openfreemap.org/">OpenFreeMap</a> ${osm}` } : stadia; })
    .catch(() => { baseTiles = stadia; });
}
