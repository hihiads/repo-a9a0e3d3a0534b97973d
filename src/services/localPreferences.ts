export function readStoredStringList(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Čitanje i pisanje postavki koje ne ruši stranicu kad preglednik blokira pohranu ili je ona puna. */
export function readPreference(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* postavka vrijedi samo za ovaj posjet */ }
}
