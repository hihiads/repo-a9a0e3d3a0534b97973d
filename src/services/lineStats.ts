import { useEffect, useState } from 'react';
import { API_ROOT } from './platform';

type Summary = { avgDelay: number; latePct: number; earlyPct: number; samples: number } | null;
export type LineStats = { line: string; hour: string; today: Summary; week: Summary; hours: { hour: string; avgDelay: number; samples: number }[] };

const cache = new Map<string, { at: number; data: Promise<LineStats | null> }>();

/** Točnost jedne linije (Transitly Plus); 5 minuta se ne traži ponovno. Bez pristupa ili podataka vraća null. */
export function fetchLineStats(line: string) {
  const cached = cache.get(line);
  if (cached && Date.now() - cached.at < 300_000) return cached.data;
  const data = fetch(`${API_ROOT}/plus/line/${encodeURIComponent(line)}`, { credentials: 'include' })
    .then(response => response.ok ? response.json() as Promise<LineStats> : null).catch(() => null);
  cache.set(line, { at: Date.now(), data });
  return data;
}

export function useLineStats(line: string | undefined, enabled = true) {
  const [stats, setStats] = useState<LineStats | null>(null);
  useEffect(() => {
    setStats(null);
    if (!line || !enabled) return;
    let active = true;
    void fetchLineStats(line).then(result => { if (active) setStats(result); });
    return () => { active = false; };
  }, [line, enabled]);
  return stats;
}
