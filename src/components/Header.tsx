import { Search, X } from 'lucide-react';
import { isPrague, openNetwork } from '../services/network';
import { t } from '../services/i18n';
import { useAuth } from '../contexts/AuthContext';
import DeleteAccountDialog from './DeleteAccountDialog';
import { useState } from 'react';
import type { ReactNode } from 'react';

export interface HeaderProps {
  vehicleCount: number;
  totalVehicles: number;
  dataStatus: 'demo' | 'live' | 'unavailable';
  onAuthClick: () => void;
  loginEnabled: boolean;
  registrationEnabled: boolean;
  /** Dok status prijave nije poznat, gumb za prijavu se ne prikazuje (da ne treptne pa nestane) */
  authReady?: boolean;
  menuOpen: boolean;
  onMenuToggle: () => void;
  menuContent: ReactNode;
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
  pragueAvailable = false,
  searchOpen,
  onSearchToggle,
  searchContent
}: HeaderProps) {
  const { user, logout } = useAuth();
  const [showDelete, setShowDelete] = useState(false);
  const openDeleteDialog = () => setShowDelete(true);

  const status = dataStatus === 'live'
    ? { label: t("Uživo"), dot: 'bg-emerald-500' }
    : dataStatus === 'demo'
      ? { label: t("Demo podaci"), dot: 'bg-amber-400' }
      : { label: t("Feed nedostupan"), dot: 'bg-red-600' };
  const button = 'flex min-h-10 items-center gap-2 border border-[color:var(--ink)] px-3 text-xs font-bold uppercase transition-colors hover:bg-[color:var(--ink)] hover:text-[color:var(--paper)] aria-expanded:bg-[color:var(--ink)] aria-expanded:text-[color:var(--paper)]';

  return (
    <header className="relative z-[1001] border-b-2 border-[color:var(--ink)] bg-[color:var(--paper)] text-[color:var(--ink)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:flex-nowrap sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-3 shrink-0 bg-[color:var(--signal)] outline outline-1 outline-[color:var(--ink)]" />
          <span className="ui-mono text-sm font-bold tracking-[0.18em]">TRANSITLY</span>
          <label className="sr-only" htmlFor="transit-provider">{t("Odaberi prijevoznika")}</label>
          <select id="transit-provider" aria-label={t("Odaberi prijevoznika")} defaultValue={isPrague ? 'praha' : 'zet'} onChange={event => openNetwork(event.target.value)}
            className="ui-mono min-h-8 cursor-pointer border-0 border-b border-[color:var(--ink)] bg-transparent px-1 text-xs font-bold text-[color:var(--ink)] outline-none">
            <option value="zet">ZET</option>
            <option value="hzpp">HŽPP</option>
            {pragueAvailable && <option value="praha">PID</option>}
          </select>
        </div>

        <p className="ui-mono order-last flex w-full items-center gap-2 text-[11px] font-bold uppercase sm:order-none sm:w-auto" role="status">
          <span className={`size-2 rounded-full ${status.dot}`} aria-hidden="true" />{status.label}
          <span className="text-[color:var(--muted)]">·</span>
          <span className="tabular-nums">{vehicleCount}<span className="text-[color:var(--muted)]">/{totalVehicles}</span></span>
          <span className="text-[color:var(--muted)]">{t("vozila")}</span>
        </p>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button type="button" aria-label={t("Pretraži vozila i stajališta")} aria-expanded={searchOpen} aria-controls="vehicle-search" onClick={onSearchToggle} className={button}>
            <Search size={16} aria-hidden="true" /><span className="hidden sm:inline">{t("Traži")}</span>
          </button>
          <button type="button" aria-label={t("Izbornik")} aria-expanded={menuOpen} aria-controls="site-menu" onClick={onMenuToggle} className={button}>
            <span aria-hidden="true">≡</span><span className="hidden min-[380px]:inline">{t("Izbornik")}</span>
          </button>
          {!user && authReady && (loginEnabled || registrationEnabled) && (
            <button type="button" onClick={onAuthClick} className="min-h-10 bg-[color:var(--ink)] px-3 text-xs font-bold uppercase text-[color:var(--paper)] hover:bg-[color:var(--signal)] hover:text-black">
              {loginEnabled ? t("Prijava") : t("Registracija")}
            </button>
          )}
        </div>
      </div>
      {searchOpen && searchContent}
      {menuOpen && <>
        <div className="fixed inset-0 z-[1190] bg-black/30" onClick={onMenuToggle} aria-hidden="true" />
        <aside id="site-menu" aria-label={t("Izbornik")} onKeyDown={event => { if (event.key === 'Escape') onMenuToggle(); }}
          className="fixed inset-y-0 right-0 z-[1200] flex w-full flex-col border-l-2 border-[color:var(--ink)] bg-[color:var(--paper)] text-[color:var(--ink)] sm:w-[24rem]">
          <div className="flex items-center justify-between border-b-2 border-[color:var(--ink)] px-4 py-3">
            <span className="ui-mono text-sm font-bold uppercase tracking-[0.18em]">{t("Izbornik")}</span>
            <button type="button" autoFocus onClick={onMenuToggle} aria-label={t("Zatvori")} className="grid size-10 place-items-center border border-[color:var(--ink)] hover:bg-[color:var(--ink)] hover:text-[color:var(--paper)]"><X size={18} aria-hidden="true" /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {user && <div className="mb-4 border-b border-[color:var(--line)] pb-4">
              <p className="ui-mono truncate text-xs">{user.email}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => void logout()} className="min-h-10 border border-[color:var(--ink)] px-3 text-xs font-bold uppercase hover:bg-[color:var(--ink)] hover:text-[color:var(--paper)]">{t("Odjava")}</button>
                <button type="button" onClick={() => { onMenuToggle(); openDeleteDialog(); }} className="min-h-10 px-2 text-xs font-bold text-red-700 underline underline-offset-2">{t("Obriši račun")}</button>
              </div>
            </div>}
            {menuContent}
          </div>
        </aside>
      </>}
      {showDelete && <DeleteAccountDialog onClose={() => setShowDelete(false)} />}
    </header>
  );
}
