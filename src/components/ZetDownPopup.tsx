import { useEffect, useState } from 'react';
import { t } from '../services/i18n';
import Presence from './Presence';

const seenKey = 'transit-zet-down-seen';
function seen() {
  try { return sessionStorage.getItem(seenKey) === '1'; } catch { return false; }
}
function remember(value: boolean) {
  try { if (value) sessionStorage.setItem(seenKey, '1'); else sessionStorage.removeItem(seenKey); } catch { /* bez pohrane prozor se samo pokaže opet */ }
}

/** Prozor dok ZET-ovi podaci ne stižu do nas: jednom po prekidu, a sam nestaje kad se vozila vrate. Nakon zatvaranja ostaje traka. */
export default function ZetDownPopup({ down, live, predicted }: { down: boolean; live: boolean; predicted: boolean }) {
  const [closed, setClosed] = useState(seen);
  useEffect(() => { if (live) { remember(false); setClosed(false); } }, [live]);
  const close = () => { remember(true); setClosed(true); };
  const open = down && !closed;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return <>
    {(down ? closed : predicted) && <p role="status" className="relative z-[1001] shrink-0 bg-amber-100 px-3 py-2 text-sm text-amber-950">{predicted ? t("Nema podataka uživo. Položaji vozila predviđeni su po voznom redu.") : t("Nema podataka uživo, pa vozila nisu na karti.")}</p>}
    <Presence>{open && (
      <div role="dialog" aria-modal="true" aria-labelledby="zet-down-title" onClick={close}
        className="anim-fade fixed inset-0 z-[2000] flex items-end justify-center bg-black/40 p-4 sm:items-center">
        <div className="anim-pop w-full max-w-sm rounded-2xl bg-white p-5 text-slate-900 shadow-xl" onClick={event => event.stopPropagation()}>
          <h2 id="zet-down-title" className="text-lg font-bold">{t("Trenutačno nema ZET-ovih podataka uživo")}</h2>
          <p className="mt-2 text-sm text-slate-700">{predicted
            ? t("ZET-ovi položaji vozila sada ne stižu do nas. Dok se ne vrate, karta prikazuje gdje bi vozila trebala biti po voznom redu.")
            : t("ZET-ovi položaji vozila sada ne stižu do nas, pa ih zasad nema na karti. Vratit će se sami čim podaci opet stignu.")}</p>
          <button type="button" autoFocus onClick={close} className="mt-4 w-full rounded-xl bg-primary px-3 py-2.5 text-sm font-semibold text-white">{t("U redu")}</button>
        </div>
      </div>
    )}</Presence>
  </>;
}
