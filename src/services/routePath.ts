export interface LatLon { lat: number; lon: number }

// Vozilo dalje od trase od toga pa je ne slijedimo (ravna linija, kao prije)
const MAX_OFF_ROUTE_METERS = 80;
const METERS_PER_DEGREE = 111320;

// Ravna aproksimacija u metrima; dovoljno točno na gradskim udaljenostima
function toXY(point: LatLon, cosLat: number) {
  return { x: point.lon * cosLat * METERS_PER_DEGREE, y: point.lat * METERS_PER_DEGREE };
}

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

/**
 * Točke puta od `from` do `to` koje slijede trasu (uključujući njezine vrhove između njih).
 * Vraća null kad vozilo nije na trasi ili se skok ne slaže s trasom; tada se kreće ravno.
 */
export function pathAlongShape(shape: [number, number][], from: LatLon, to: LatLon): LatLon[] | null {
  if (shape.length < 2) return null;
  const cosLat = Math.cos((from.lat * Math.PI) / 180);
  const xy = shape.map(([lat, lon]) => toXY({ lat, lon }, cosLat));
  const cumulative = [0];
  for (let i = 1; i < xy.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));

  const fromXY = toXY(from, cosLat), toXYpoint = toXY(to, cosLat);
  const a = locate(xy, cumulative, fromXY);
  const b = locate(xy, cumulative, toXYpoint, a.arc);
  if (a.off > MAX_OFF_ROUTE_METERS || b.off > MAX_OFF_ROUTE_METERS) return null;
  // Put po trasi ne smije biti znatno dulji od ravne linije (npr. vozilo je preskočilo petlju)
  const straight = Math.hypot(toXYpoint.x - fromXY.x, toXYpoint.y - fromXY.y);
  const along = b.arc - a.arc;
  if (Math.abs(along) > 2 * straight + 300) return null;

  const low = Math.min(a.arc, b.arc), high = Math.max(a.arc, b.arc);
  const vertices = shape
    .map(([lat, lon], i) => ({ lat, lon, arc: cumulative[i] }))
    .filter(vertex => vertex.arc > low && vertex.arc < high)
    .sort((p, q) => (along >= 0 ? p.arc - q.arc : q.arc - p.arc))
    .map(({ lat, lon }) => ({ lat, lon }));
  return [from, ...vertices, to];
}

// GPS do toliko daleko od trase crta se na trasi: vozilo je na cesti/tračnici, a ne u travi ili zgradi.
// Dalje od toga (obilazak, garaža) ostaje stvarni GPS položaj.
const SNAP_TO_ROUTE_METERS = 60;

/** Najbliža točka trase ako je GPS do 60 m od nje, inače sama točka. */
export function snapToShape(shape: [number, number][], point: LatLon): LatLon {
  if (shape.length < 2) return point;
  const cosLat = Math.cos((point.lat * Math.PI) / 180);
  const p = toXY(point, cosLat);
  let best = { off: Infinity, lat: point.lat, lon: point.lon };
  for (let i = 1; i < shape.length; i++) {
    const a = toXY({ lat: shape[i - 1][0], lon: shape[i - 1][1] }, cosLat), b = toXY({ lat: shape[i][0], lon: shape[i][1] }, cosLat);
    const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
    const f = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
    const off = Math.hypot(p.x - (a.x + dx * f), p.y - (a.y + dy * f));
    if (off < best.off) best = { off, lat: shape[i - 1][0] + (shape[i][0] - shape[i - 1][0]) * f, lon: shape[i - 1][1] + (shape[i][1] - shape[i - 1][1]) * f };
  }
  return best.off <= SNAP_TO_ROUTE_METERS ? { lat: best.lat, lon: best.lon } : point;
}

/** Točka na putu nakon `fraction` (0–1) ukupne duljine puta. */
export function pointAlong(path: LatLon[], fraction: number): LatLon {
  if (fraction <= 0 || path.length < 2) return path[0];
  const cosLat = Math.cos((path[0].lat * Math.PI) / 180);
  const xy = path.map(point => toXY(point, cosLat));
  const lengths = xy.slice(1).map((point, i) => Math.hypot(point.x - xy[i].x, point.y - xy[i].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (fraction >= 1 || total === 0) return path[path.length - 1];
  let remaining = fraction * total;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const f = lengths[i] === 0 ? 0 : remaining / lengths[i];
      return {
        lat: path[i].lat + (path[i + 1].lat - path[i].lat) * f,
        lon: path[i].lon + (path[i + 1].lon - path[i].lon) * f,
      };
    }
    remaining -= lengths[i];
  }
  return path[path.length - 1];
}
