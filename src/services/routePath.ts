import type { TransitShape } from '../types';

// Odstupanje GPS-a: dio trase do toliko dalji od najbližeg još je mogući položaj vozila
const GPS_TOLERANCE_METERS = 30;
// Vozilo na stanici smije GPS-om "skočiti" malo unatrag
const BACKWARD_JITTER_METERS = 20;

// Gdje se točka nalazi na trasi: duljina puta od početka trase i udaljenost od nje.
// S `fromArc` bira najbliži mogući položaj ispred vozila, ne globalno najbliži: trasa koja istom ulicom
// ide tamo i natrag, ima petlju na okretištu ili se križa sama sa sobom inače se prilijepi na krivi krak.
export function locate(xy: { x: number; y: number }[], cumulative: number[], p: { x: number; y: number }, fromArc?: number) {
  const candidates: { arc: number; off: number }[] = [];
  for (let i = 1; i < xy.length; i++) {
    const dx = xy[i].x - xy[i - 1].x, dy = xy[i].y - xy[i - 1].y;
    const lengthSquared = dx * dx + dy * dy;
    const f = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - xy[i - 1].x) * dx + (p.y - xy[i - 1].y) * dy) / lengthSquared));
    const off = Math.hypot(p.x - (xy[i - 1].x + dx * f), p.y - (xy[i - 1].y + dy * f));
    candidates.push({ arc: cumulative[i - 1] + f * Math.sqrt(lengthSquared), off });
  }
  const best = candidates.reduce((a, b) => (b.off < a.off ? b : a), { arc: 0, off: Infinity });
  if (fromArc === undefined) return best;
  const ahead = candidates
    .filter(c => c.off <= best.off + GPS_TOLERANCE_METERS && c.arc >= fromArc - BACKWARD_JITTER_METERS)
    .reduce<{ arc: number; off: number } | null>((a, b) => (!a || b.arc < a.arc ? b : a), null);
  return ahead ?? best;
}

/** Crta li se trasa uz odabranu liniju: vožnje iz spremišta i u njega samo dok je odabrano vozilo koje baš tako vozi */
export const drawnWithLine = (shape: TransitShape, routeIds: string[], ownShapeId?: string | null) =>
  routeIds.includes(shape.routeId) && shape.coordinates.length > 1 && (!shape.depot || shape.id === ownShapeId);
