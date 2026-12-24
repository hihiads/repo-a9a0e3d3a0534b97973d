import { useEffect, useRef, useState, type ReactNode } from 'react';

const EXIT_MS = 170;

/**
 * Zatvoreni prozor ostaje na zaslonu dok traje izlazna animacija (pravila [data-leaving] u index.css).
 * Za to vrijeme je inert, pa ne prima dodire ni fokus.
 */
export default function Presence({ children }: { children: ReactNode }) {
  const open = Boolean(children);
  const last = useRef<ReactNode>(null);
  const [, refresh] = useState(0);
  if (open) last.current = children;
  useEffect(() => {
    if (open || !last.current) return;
    const timer = window.setTimeout(() => { last.current = null; refresh(count => count + 1); }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  if (!last.current) return null;
  // React 18 nema svojstvo inert u tipovima, a prazan niz upisuje kao atribut
  return <div className="contents" {...(open ? {} : { 'data-leaving': '', inert: '' })}>{last.current}</div>;
}
