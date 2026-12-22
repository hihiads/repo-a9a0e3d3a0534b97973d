/** Položaj vozila u sekundi `at` (između dvije zabilježene točke), ili null ako tada nije bilo na cesti */
export function positionAt(points: [number, number, number][], at: number): [number, number] | null {
  if (!points.length || at < points[0][0] || at > points[points.length - 1][0] + 600) return null;
  let low = 0, high = points.length - 1;
  while (low < high) { const mid = (low + high + 1) >> 1; if (points[mid][0] <= at) low = mid; else high = mid - 1; }
  const a = points[low], b = points[low + 1];
  if (!b || b[0] - a[0] > 900) return [a[1], a[2]];
  const f = (at - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

