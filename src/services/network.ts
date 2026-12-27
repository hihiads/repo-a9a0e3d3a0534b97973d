// Koja je mreža otvorena: stranica /praha/ je Prag (PID), sve ostalo je Zagreb (ZET).
// Mreža se mijenja samo prelaskom na drugu stranicu, pa je dovoljno pročitati je jednom.
export type Network = 'zet' | 'praha';

export const network: Network = /^\/praha(\/|$)/.test(globalThis.location?.pathname ?? '') ? 'praha' : 'zet';
export const isPrague = network === 'praha';
/** Grad iz /api/cities koji ova stranica prikazuje. */
export const networkCityId = isPrague ? 'praha' : 'zagreb';

/**
 * Prelazak na drugu mrežu iz izbornika. Izbor se pamti, pa posjetitelj iz Češke
 * koji odabere ZET više nije preusmjeren na /praha/.
 */
export function openNetwork(value: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `transitly-network=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  window.location.assign(({ hzpp: '/hzpp/', praha: '/praha/' } as Record<string, string>)[value] ?? '/');
}
