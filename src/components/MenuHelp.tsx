import { ChevronRight, CircleHelp } from 'lucide-react';
import { t } from '../services/i18n';
import { isPrague } from '../services/network';

export default function MenuHelp({ rail = false }: { rail?: boolean }) {
  const suffix = rail ? '?area=hzpp' : '';
  return <details className="transit-menu-help">
    <summary className="transit-menu-row"><CircleHelp size={19} aria-hidden="true" /><span>{t("Pomoć i informacije")}</span><ChevronRight size={17} aria-hidden="true" /></summary>
    <nav aria-label={t("Pomoć")} className="transit-help-links">
      {/* Ove stranice prikazuju samo ZET i HŽPP */}
      {!isPrague && <>
        <a href="/tocnost">{t("Točnost ZET-ovih linija")}</a>
        <a href="/za-firme">{t("Zaslon polazaka za firme")}</a>
        <a href={'/status' + suffix}>{t("Stanje usluga")}</a>
      </>}
      <a href={'/feedback' + suffix}>{t("Prijavi grešku")}</a>
      <a href="/about/">{t("O Transitlyju")}</a>
      <a href="mailto:info@transitly.eu">{t("Kontakt")}</a>
      <a href="/privacy">{t("Politika privatnosti")}</a>
      <a href="/terms">{t("Uvjeti korištenja")}</a>
      <a href="/cookies">{t("Politika kolačića")}</a>
    </nav>
  </details>;
}
