import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight, LockKeyhole, Moon, Palette, Settings, Sun, X, Map, Type, Snowflake } from 'lucide-react';
import { christmasSeason } from '../services/christmas';
import { useAuth } from '../contexts/AuthContext';
import { t } from '../services/i18n';
import { beginDesignCheckout, type useSiteDesign } from '../services/siteDesign';
import { isNativeApp } from '../services/platform';
import LanguageSelect from './LanguageSelect';
import InstallAppButton from './InstallAppButton';

type SettingsProps = {
  onClose: () => void;
  darkMode: boolean;
  onThemeToggle: () => void;
  appearance: ReturnType<typeof useSiteDesign>;
  mapSettings?: ReactNode;
  onRequireLogin?: () => void;
};

export function SettingsEntry({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} className="transit-menu-row">
    <Settings size={19} aria-hidden="true" /><span>{t("Postavke")}</span><ChevronRight size={17} aria-hidden="true" />
  </button>;
}

function DesignSample({ minimal }: { minimal?: boolean }) {
  return <span aria-hidden="true" className={`design-sample ${minimal ? 'design-sample-minimal' : 'design-sample-classic'}`}>
    <span><i /><b>Transitly</b><i /></span>
    <span><span><i /><i /><i /></span><span><i /><i /><i /></span></span>
  </span>;
}

export default function SettingsDialog({ onClose, darkMode, onThemeToggle, appearance, mapSettings, onRequireLogin }: SettingsProps) {
  const { user } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'general' | 'map'>('general');
  const [busy, setBusy] = useState(false);
  const purchaseReturn = new URLSearchParams(location.search).get('design-purchase');
  const [error, setError] = useState(false);
  const [largeText, setLargeText] = useState(() => document.documentElement.classList.contains('large-text'));
  const [christmas, setChristmas] = useState(() => document.documentElement.classList.contains('xmas'));
  function toggleChristmas() {
    const next = !christmas;
    setChristmas(next);
    document.documentElement.classList.toggle('xmas', next);
    try { localStorage.setItem('transit-xmas', next ? '1' : '0'); } catch { /* applies for this visit */ }
  }
  function toggleLargeText() {
    const next = !largeText;
    setLargeText(next);
    document.documentElement.classList.toggle('large-text', next);
    try { localStorage.setItem('transit-large-text', next ? '1' : '0'); } catch { /* applies for this visit */ }
  }

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function purchase() {
    if (!user) { onRequireLogin?.(); return; }
    setBusy(true);
    setError(false);
    try { await beginDesignCheckout(); }
    catch { setError(true); setBusy(false); }
  }

  return <dialog ref={dialog} className="transit-settings" aria-labelledby="transit-settings-title" onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === dialog.current) onClose(); }}>
    <div className="transit-settings-frame">
      <header className="transit-settings-heading">
        <h1 id="transit-settings-title">{t("Postavke")}</h1>
        <button type="button" onClick={onClose} aria-label={t("Zatvori")} className="transit-settings-close" autoFocus><X size={21} aria-hidden="true" /></button>
      </header>
      <div className="transit-settings-tabs" role="group" aria-label={t("Postavke")}>
        <button type="button" aria-pressed={tab === 'general'} onClick={() => setTab('general')}><Settings size={18} aria-hidden="true" />{t("Postavke Transitlyja")}</button>
        {mapSettings && <button type="button" aria-pressed={tab === 'map'} onClick={() => setTab('map')}><Map size={18} aria-hidden="true" />{t("Postavke karte")}</button>}
      </div>
      <div className="transit-settings-body">
        {tab === 'general' ? <>
          <section aria-labelledby="general-heading">
            <h2 id="general-heading">{t("Općenito")}</h2>
            <LanguageSelect />
            <button type="button" aria-pressed={darkMode} onClick={onThemeToggle} className="transit-setting-row">
              {darkMode ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
              <span>{t("Tamni način rada")}</span><span className="transit-switch" aria-hidden="true" />
            </button>
            <button type="button" aria-pressed={largeText} onClick={toggleLargeText} className="transit-setting-row">
              <Type size={18} aria-hidden="true" />
              <span>{t("Veliki tekst")}</span><span className="transit-switch" aria-hidden="true" />
            </button>
            {christmasSeason() && <button type="button" aria-pressed={christmas} onClick={toggleChristmas} className="transit-setting-row">
              <Snowflake size={18} aria-hidden="true" />
              <span>{t("Božićni ukras")}</span><span className="transit-switch" aria-hidden="true" />
            </button>}
          </section>
          <section aria-labelledby="design-heading">
            <div className="transit-section-title"><Palette size={18} aria-hidden="true" /><h2 id="design-heading">{t("Izgled Transitlyja")}</h2></div>
            <div className="transit-design-options">
              <button type="button" aria-pressed={appearance.design === 'classic'} onClick={() => appearance.selectDesign('classic')} className="transit-design-card">
                <DesignSample /><span>{t("Trenutni dizajn")}{appearance.design === 'classic' && <Check size={17} aria-hidden="true" />}</span>
                <small>{t("Besplatno")}</small>
              </button>
              <button type="button" aria-pressed={appearance.design === 'minimal'} disabled={!appearance.unlocked && !appearance.review} onClick={() => appearance.selectDesign('minimal')} className="transit-design-card">
                <DesignSample minimal /><span>{t("Novi dizajn")}{appearance.design === 'minimal' ? <Check size={17} aria-hidden="true" /> : !appearance.unlocked && <LockKeyhole size={15} aria-hidden="true" />}</span>
                <small>{appearance.free ? t("Besplatno zasad") : appearance.unlocked ? t("Otključano") : "5,99 €"}</small>
              </button>
            </div>
            {appearance.free && <p role="note" className="mt-3 text-sm text-slate-600">{t("Transitly Plus je trenutačno besplatan. Nakon nekog vremena bit će dostupan uz jednokratnu kupnju od 5,99 €.")}</p>}
            {purchaseReturn === 'complete' && <p role="status" className="mt-3 text-sm text-slate-600">{appearance.unlocked ? t("Pristup je otključan. Možeš odabrati novi dizajn.") : appearance.checkoutStatus === 'expired' || appearance.checkoutStatus === 'failed' ? t("Plaćanje nije dovršeno. Pokušaj ponovno.") : t("Plaćanje se obrađuje.")}</p>}
            {purchaseReturn === 'cancelled' && !appearance.unlocked && <p role="status" className="mt-3 text-sm text-slate-600">{t("Plaćanje nije dovršeno. Pokušaj ponovno.")}</p>}
            {!appearance.unlocked && <div className="transit-design-offer">
              <div><h3>Transitly Plus</h3><p>{t("Novi dizajn, moja ploča polazaka, točnost linija i reprodukcija vožnje.")} {t("Jednokratno plaćanje, bez mjesečne obnove.")}</p></div>
              <strong>5,99 €</strong>
              {appearance.review ? <>
                <button type="button" className="transit-purchase" disabled>{t("Kupi za 5,99 €")}</button>
                <p className="col-span-2 text-sm text-slate-600">{t("Ovo je pregled. Kupnja još nije aktivna; isprobaj oba izgleda iznad.")}</p>
              </> :
                isNativeApp() ? <p className="col-span-2 text-sm text-slate-600">{t("Kupnja je dostupna na web-stranici Transitlyja.")}</p> :
                <button type="button" disabled={busy || !appearance.checkoutEnabled || (!user && !onRequireLogin)} onClick={() => void purchase()} className="transit-purchase">
                  {busy ? t("Učitavam…") : !appearance.checkoutEnabled ? t("Kupnja trenutačno nije dostupna") : user ? t("Kupi za 5,99 €") : t("Prijavi se za kupnju")}
                </button>}
              {!isNativeApp() && (appearance.checkoutEnabled || appearance.review) && <p className="col-span-2 text-sm text-slate-600">{t("Google Pay dostupan je na podržanim uređajima.")}</p>}
              {error && <p role="alert" className="col-span-2 text-sm text-red-700">{t("Kupnju nije moguće pokrenuti. Pokušajte kasnije.")}</p>}
            </div>}
          </section>
          <InstallAppButton />
        </> : mapSettings}
      </div>
    </div>
  </dialog>;
}
