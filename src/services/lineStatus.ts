import { useEffect, useState } from 'react';
import { API_ROOT } from './platform';
import { pollVisible } from './pollVisible';

export type LineStatus = { scheduled: number; live: number };
let cached: { at: number; data: Promise<Record<string, LineStatus> | null> } | null = null;

/** Vozila uživo i vožnje po voznom redu po liniji (Zagreb); dijeli se jedan zahtjev na minutu. */
function fetchLineStatus() {
  if (cached && Date.now() - cached.at < 60_000) return cached.data;
  const data = fetch(`${API_ROOT}/zagreb/line-status`).then(response => response.ok ? response.json() : null)
    .then(result => result?.realtime ? result.lines as Record<string, LineStatus> : null).catch(() => null);
  cached = { at: Date.now(), data };
  return data;
}

export function useLineStatus(line: string | undefined, enabled = true) {
  const [status, setStatus] = useState<LineStatus | null>(null);
  useEffect(() => {
    setStatus(null);
    if (!line || !enabled) return;
    let active = true;
    const load = () => void fetchLineStatus().then(lines => { if (active) setStatus(lines?.[line] ?? null); });
    load();
    const stop = pollVisible(load, 60_000);
    return () => { active = false; stop(); };
  }, [line, enabled]);
  return status;
}
