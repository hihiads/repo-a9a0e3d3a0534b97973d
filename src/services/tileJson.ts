/** Adresa pločica iz OpenFreeMap TileJSON-a; null kad odgovor nije ispravan */
export function tileUrlFrom(body: unknown): string | null {
  const url = (body as { tiles?: unknown[] } | null)?.tiles?.[0];
  return typeof url === 'string' && url.startsWith('https://tiles.openfreemap.org/') && url.includes('{z}/{x}/{y}') ? url : null;
}
