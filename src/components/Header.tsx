import { Search } from 'lucide-react';
import { openNetwork } from '../services/backButton';
import { network, networkOptions } from '../services/network';
import { t } from '../services/i18n';
import { useAuth } from '../contexts/AuthContext';
import DeleteAccountDialog from './DeleteAccountDialog';
import { useState } from 'react';
import type { ReactNode } from 'react';
import Presence from './Presence';

export interface HeaderProps {
  vehicleCount: number;
  totalVehicles: number;
  dataStatus: 'demo' | 'live' | 'unavailable' | 'offline' | 'timetable';
  onAuthClick: () => void;
  loginEnabled: boolean;
  registrationEnabled: boolean;
  /** Dok status prijave nije poznat, gumb za prijavu se ne prikazuje (da ne treptne pa nestane) */
  authReady?: boolean;
  menuOpen: boolean;
  onMenuToggle: () => void;
  menuContent: ReactNode;
  /** Glavna radnja na mobitelu; prijava je ondje u izborniku */
  mobileAction: ReactNode;
  pragueAvailable?: boolean;
  searchOpen: boolean;
  onSearchToggle: () => void;
  searchContent: ReactNode;
}

export default function Header({
  vehicleCount,
  totalVehicles,
  dataStatus,
  onAuthClick,
  loginEnabled,
  registrationEnabled,
  authReady = true,
  menuOpen,
  onMenuToggle,
  menuContent,
  mobileAction,
  pragueAvailable = false,
  searchOpen,
  onSearchToggle,
  searchContent
}: HeaderProps) {
  const { user, logout } = useAuth();
  const [showDelete, setShowDelete] = useState(false);
  const openDeleteDialog = () => setShowDelete(true);

  const status = dataStatus === 'live'
    ? { label: t("Uživo"), style: 'bg-emerald-400/15 text-emerald-200', dot: 'bg-emerald-400' }
    : dataStatus === 'demo'
      ? { label: t("Demo podaci"), style: 'bg-amber-300/15 text-amber-100', dot: 'bg-amber-300' }
      : dataStatus === 'timetable' ? { label: t("Po voznom redu"), style: 'bg-sky-300/15 text-sky-100', dot: 'bg-sky-300' }
      : { label: dataStatus === 'offline' ? t("Nema veze") : t("Feed nedostupan"), style: 'bg-rose-300/15 text-rose-100', dot: 'bg-rose-300' };

  return (
    <header className="relative z-[1001] border-b border-white/10 bg-[#102638] text-white shadow-[0_8px_28px_rgba(15,35,50,0.18)]">
      <div className="mx-auto grid max-w-[1800px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 px-3 py-1.5 sm:flex sm:justify-between sm:gap-3 sm:px-5 sm:py-3.5">
        {/* Uz uvećan tekst na telefonu elementi prelaze u novi red umjesto da se preklapaju */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
          <div className="xmas-logo flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#a9f0d1] text-[#102638] shadow-inner shadow-white/30 sm:h-10 sm:w-10 sm:rounded-2xl">
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M7 3.75h10a2.25 2.25 0 0 1 2.25 2.25v9A2.25 2.25 0 0 1 17 17.25H7A2.25 2.25 0 0 1 4.75 15V6A2.25 2.25 0 0 1 7 3.75Z" stroke="currentColor" strokeWidth="1.8" />
              <path d="M7.5 7h9v5h-9zM8 20l2-2.75m6 2.75L14 17.25M8 14.5h.01m8-.01h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="shrink-0">
            <div className="flex items-center gap-2">
              <label className="sr-only" htmlFor="transit-provider">{t("Odaberi prijevoznika")}</label>
              <select id="transit-provider" aria-label={t("Odaberi prijevoznika")} value={network} onChange={event => openNetwork(event.target.value)} className="min-h-8 max-w-[6.75rem] rounded-lg border border-white/20 bg-[#19364a] px-2 text-xs font-bold text-white outline-none hover:bg-[#25475d] focus-visible:ring-2 focus-visible:ring-[#a9f0d1]">
                {networkOptions.map(([value, label]) => <option key={value} className="text-slate-900" value={value}>{label}</option>)}
                {pragueAvailable && <option className="text-slate-900" value="praha">PID</option>}
              </select>
              <span className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-flex ${status.style}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />{status.label}
              </span>
            </div>
          </div>
          <div className="shrink-0 sm:relative">
            <button type="button" aria-label={t("Izbornik")} aria-expanded={menuOpen} aria-controls="site-menu" onClick={onMenuToggle} className="flex min-h-10 items-center gap-1.5 rounded-xl border border-white/15 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-white/10 sm:gap-2 sm:px-3 sm:text-sm">
              <span aria-hidden="true" className="text-base leading-none">☰</span><span className="hidden min-[410px]:inline">{t("Izbornik")}</span>
            </button>
            <Presence>{menuOpen && <div id="site-menu" className="anim-drop absolute left-3 right-3 top-full z-[1200] mt-1 max-h-[min(75dvh,38rem)] overflow-y-auto rounded-2xl border border-white/70 bg-[#f3f7f6]/95 p-3 text-slate-800 shadow-2xl backdrop-blur sm:left-0 sm:right-auto sm:mt-2 sm:w-[21rem] sm:p-4">
              {menuContent}
              {user && <button type="button" onClick={() => { onMenuToggle(); openDeleteDialog(); }} className="mt-2 min-h-10 rounded-lg px-2 text-sm font-semibold text-red-800 underline underline-offset-2 hover:bg-white md:hidden">{t("Obriši račun")}</button>}
            </div>}</Presence>
          </div>
          <button type="button" aria-label={t("Pretraži vozila i stajališta")} aria-expanded={searchOpen} aria-controls="vehicle-search" onClick={onSearchToggle}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 hover:bg-white/10 aria-expanded:bg-white/15">
            <Search size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="col-start-1 row-start-2 flex items-center gap-1.5 sm:hidden">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-semibold ${status.style}`}><span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />{status.label}</span>
        </div>
        <div className="col-start-2 row-start-2 flex items-baseline justify-end gap-1.5 text-right sm:ml-auto sm:block sm:rounded-xl sm:border sm:border-white/10 sm:bg-white/[0.06] sm:px-3 sm:py-1.5">
          <div className="text-xs font-bold leading-4 tabular-nums sm:text-sm">{vehicleCount}<span className="font-normal text-slate-300"> / {totalVehicles}</span></div>
          <div className="text-[10px] uppercase tracking-wider text-slate-300 sm:mt-0.5">{t("vozila")}</div>
        </div>
        <div className="col-start-2 row-start-1 flex shrink-0 items-center justify-end">
          <div className="md:hidden">{mobileAction}</div>
          {user ? (
            <div className="hidden items-center gap-2 md:flex">
              <span className="hidden max-w-[160px] truncate text-xs text-slate-300 lg:inline">{user.email}</span>
              <button onClick={openDeleteDialog} className="rounded-xl border border-white/15 px-2.5 py-2 text-xs font-semibold underline underline-offset-2 transition hover:bg-white/10">{t("Obriši račun")}</button>
              <button onClick={logout} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold transition hover:bg-white/10 sm:text-sm">{t("Odjava")}</button>
            </div>
          ) : authReady && (loginEnabled || registrationEnabled) ? (
            <button onClick={onAuthClick} className="hidden md:block rounded-xl bg-[#a9f0d1] px-3 py-2 text-xs font-bold text-[#102638] shadow-sm transition hover:bg-[#c3f6df] sm:px-4 sm:text-sm">
              {loginEnabled ? t("Prijava") : t("Registracija")}
            </button>
          ) : null}
        </div>
      </div>
      <Presence>{searchOpen && searchContent}</Presence>
      <Presence>{showDelete && <DeleteAccountDialog onClose={() => setShowDelete(false)} />}</Presence>
    </header>
  );
}
