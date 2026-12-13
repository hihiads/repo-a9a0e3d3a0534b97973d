// Koja je mreža otvorena: stranica /praha/ je Prag (PID), sve ostalo je Zagreb (ZET).
// Mreža se mijenja samo prelaskom na drugu stranicu, pa je dovoljno pročitati je jednom.
export type Network = 'zet' | 'praha';

export const network: Network = /^\/praha(\/|$)/.test(window.location.pathname) ? 'praha' : 'zet';
export const isPrague = network === 'praha';
/** Grad iz /api/cities koji ova stranica prikazuje. */
export const networkCityId = isPrague ? 'praha' : 'zagreb';
