import { useEffect, useRef } from 'react';

// Jedan zapis u povijesti preglednika za sve otvorene prozore, i kad ih otvara više komponenti
const closers = new Set<() => void>();
let entry = false;

window.addEventListener('popstate', () => {
  if (!entry) return;
  entry = false;
  if (closers.size) for (const close of [...closers]) close();
  // Prozor je već zatvoren gumbom: „natrag” radi kao da ga nije ni bilo
  else window.history.back();
});

/** Tipka „natrag” zatvara otvorene prozore umjesto da napusti kartu (npr. s Rijeke na Zagreb). */
export function useBackCloses(open: boolean, close: () => void) {
  const current = useRef(close);
  current.current = close;
  useEffect(() => {
    if (!open) return;
    const run = () => current.current();
    closers.add(run);
    if (!entry) window.history.pushState(null, '', window.location.href);
    entry = true;
    return () => { closers.delete(run); };
  }, [open]);
}
