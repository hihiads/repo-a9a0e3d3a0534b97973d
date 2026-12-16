import { Map as MapIcon, MapPin, Route, User } from 'lucide-react';
import { t } from '../services/i18n';

export type NativeTab = 'map' | 'lines' | 'stops' | 'me';

/** Donja traka aplikacije (Android/iOS): Karta, Linije, Stanice, Ja. */
export default function NativeTabBar({ tab, onChange }: { tab: NativeTab; onChange: (tab: NativeTab) => void }) {
  const tabs = [
    { id: 'map', label: t("Karta"), Icon: MapIcon },
    { id: 'lines', label: t("Linije"), Icon: Route },
    { id: 'stops', label: t("Stanice"), Icon: MapPin },
    { id: 'me', label: t("Ja"), Icon: User },
  ] as const;
  return (
    <nav aria-label={t("Glavna navigacija")} className="native-tabbar fixed inset-x-0 bottom-0 z-[1300] grid grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-700">
      {tabs.map(({ id, label, Icon }) => (
        <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onChange(id)}
          className={`flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${tab === id ? 'text-teal-700' : 'text-slate-500'}`}>
          <span className={`grid h-7 w-14 place-items-center rounded-full ${tab === id ? 'bg-teal-100' : ''}`}><Icon size={20} aria-hidden="true" /></span>
          {label}
        </button>
      ))}
    </nav>
  );
}
