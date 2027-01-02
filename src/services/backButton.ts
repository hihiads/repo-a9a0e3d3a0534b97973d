import { useEffect, useRef } from 'react';

/** Tipka „natrag” zatvara otvorene prozore umjesto da napusti kartu (npr. s Rijeke na Zagreb). */
export function useBackCloses(open: boolean, close: () => void) {
  const entry = useRef(false), current = useRef({ open, close });
  current.current = { open, close };
  useEffect(() => {
    if (!open || entry.current) return;
    window.history.pushState(null, '', window.location.href);
    entry.current = true;
  }, [open]);
  useEffect(() => {
    const onBack = () => {
      if (!entry.current) return;
      entry.current = false;
      if (current.current.open) current.current.close();
      // Prozor je već zatvoren gumbom: „natrag” radi kao da ga nije ni bilo
      else window.history.back();
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
}
