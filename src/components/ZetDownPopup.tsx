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

/** Prozor dok ZET ne šalje podatke: jednom po prekidu, a sam nestaje kad se vozila vrate. Nakon zatvaranja ostaje traka. */
export default function ZetDownPopup({ down, live }: { down: boolean; live: boolean }) {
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
    {down && closed && <p role="status" className="relative z-[1001] shrink-0 bg-amber-100 px-3 py-2 text-sm text-amber-950">{t("ZET trenutačno ne šalje podatke, pa vozila nisu na karti.")}</p>}
    <Presence>{open && (
      <div role="dialog" aria-modal="true" aria-labelledby="zet-down-title" onClick={close}
        className="anim-fade fixed inset-0 z-[2000] flex items-end justify-center bg-black/40 p-4 sm:items-center">
        <div className="anim-pop w-full max-w-sm rounded-2xl bg-white p-5 text-slate-900 shadow-xl" onClick={event => event.stopPropagation()}>
          <h2 id="zet-down-title" className="text-lg font-bold">{t("ZET-ov sustav trenutačno ne radi")}</h2>
          <p className="mt-2 text-sm text-slate-700">{t("ZET ne šalje položaje vozila, pa ih zasad nema na karti. Vratit će se sama čim ZET proradi.")}</p>
          <button type="button" autoFocus onClick={close} className="mt-4 w-full rounded-xl bg-primary px-3 py-2.5 text-sm font-semibold text-white">{t("U redu")}</button>
        </div>
      </div>
    )}</Presence>
  </>;
}
