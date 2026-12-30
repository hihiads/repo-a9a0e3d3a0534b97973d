// Koja je mreža otvorena: stranica /praha/ je Prag (PID), /rijeka/ je Rijeka (Autotrolej), sve ostalo je Zagreb (ZET).
// Mreža se mijenja samo prelaskom na drugu stranicu, pa je dovoljno pročitati je jednom.
export type Network = 'zet' | 'praha' | 'rijeka';

export const network: Network = (/^\/(praha|rijeka)(\/|$)/.exec(globalThis.location?.pathname ?? '')?.[1] ?? 'zet') as Network;
export const isPrague = network === 'praha';
export const isRijeka = network === 'rijeka';
export const isZagreb = network === 'zet';
/** Grad iz /api/cities koji ova stranica prikazuje. */
export const networkCityId = isZagreb ? 'zagreb' : network;
/** Naslovnica otvorene mreže */
export const networkHome = isZagreb ? '/' : `/${network}/`;

/**
 * Prelazak na drugu mrežu iz izbornika. Izbor se pamti, pa posjetitelj iz Češke
 * koji odabere ZET više nije preusmjeren na /praha/.
 */
export function openNetwork(value: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `transitly-network=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  window.location.assign(({ hzpp: '/hzpp/', praha: '/praha/', rijeka: '/rijeka/' } as Record<string, string>)[value] ?? '/');
}

/** Područje koje pokriva Autotrolej (Rijeka, Opatija, Kastav, Bakar, Crikvenica) */
export const inRijekaArea = (lat: number, lon: number) => lat > 45.1 && lat < 45.52 && lon > 14.15 && lon < 14.85;

/** Korisnika u Rijeci prebacuje sa ZET-a na Autotrolej, osim ako je mrežu već sam odabrao u izborniku. Vraća je li prelazak počeo. */
export function followLocation(lat: number, lon: number) {
  if (!isZagreb || !inRijekaArea(lat, lon) || /(?:^|;\s*)transitly-network=/.test(document.cookie)) return false;
  window.location.replace('/rijeka/');
  return true;
}
