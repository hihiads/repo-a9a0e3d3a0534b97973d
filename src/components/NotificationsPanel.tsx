import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { API_ROOT } from '../services/platform';
import { language, t } from '../services/i18n';
import { isPrague } from '../services/network';
import { deleteArrivalWatch, listArrivalWatches, pushSupport, type ArrivalWatch } from '../services/arrivalAlerts';
import { bulletinText, vehicleNoticeText, type Announcement, type Bulletin, type VehicleNotice } from './SiteAnnouncement';

interface ZetNews { title: string; text: string; at: number | null; url: string | null }
const newsDate = new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'hr-HR', { timeZone: 'Europe/Zagreb', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Obavijesti o prometu (admin, ZET feed, dojave putnika) i praćenja dolazaka ovog uređaja na jednom mjestu. */
export default function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const [notices, setNotices] = useState<{ announcement: Announcement | null; bulletins: Bulletin[]; vehicleNotices: VehicleNotice[] } | null>(null);
  const [news, setNews] = useState<ZetNews[]>([]);
  const [failed, setFailed] = useState(false);
  const [watches, setWatches] = useState<ArrivalWatch[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(API_ROOT + '/announcement?audience=' + (isPrague ? 'praha' : 'zet'), { signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then(data => setNotices({ announcement: data.announcement ?? null, bulletins: data.bulletins ?? [], vehicleNotices: data.vehicleNotices ?? [] }))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    if (!isPrague) fetch(API_ROOT + '/zagreb/news', { signal: controller.signal })
      .then(response => response.ok ? response.json() : { items: [] }).then(({ items }) => setNews(items)).catch(() => undefined);
    if (pushSupport() === 'supported') listArrivalWatches().then(setWatches, () => setWatches([]));
    else setWatches([]);
    return () => controller.abort();
  }, []);

  const removeWatch = async (id: string) => {
    await deleteArrivalWatch(id).catch(() => undefined);
    setWatches(current => current?.filter(watch => watch.id !== id) ?? null);
  };

  const items = notices ? [
    ...(notices.announcement ? [{ key: 'announcement', level: notices.announcement.level, text: notices.announcement.text }] : []),
    ...notices.bulletins.map(entry => ({ key: entry._id, level: entry.level, text: bulletinText(entry) })),
    ...notices.vehicleNotices.map(notice => ({ key: notice.id, level: 'warning' as const, text: vehicleNoticeText(notice) }))
  ] : [];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="notifications-title" className="anim-panel fixed inset-0 z-[1500] flex flex-col bg-white">
      <header className="flex items-center justify-between gap-3 bg-slate-800 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
        <h1 id="notifications-title" className="text-xl font-bold">{t("Obavijesti")}</h1>
        <button type="button" onClick={onClose} aria-label={t("Zatvori")} className="rounded-lg p-2 hover:bg-white/10"><X size={22} aria-hidden="true" /></button>
      </header>
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        <section aria-labelledby="notices-title">
          <h2 id="notices-title" className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-600">{t("Obavijesti o prometu")}</h2>
          {failed ? <p className="text-sm text-red-700">{t("Obavijesti trenutačno nisu dostupne.")}</p>
            : !notices ? <p className="text-sm text-slate-600">{t("Učitavam…")}</p>
            : !items.length ? <p className="text-sm text-slate-600">{t("Trenutačno nema obavijesti.")}</p>
            : <ul className="space-y-2">{items.map(item => <li key={item.key}
                className={`whitespace-pre-wrap break-words rounded-xl border px-3 py-2 text-sm ${item.level === 'warning' ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-sky-300 bg-sky-50 text-sky-950'}`}>{item.text}</li>)}</ul>}
        </section>
        {news.length > 0 && <section aria-labelledby="zet-news-title">
          <h2 id="zet-news-title" className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-600">{t("ZET-ove obavijesti")}</h2>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">{news.map(item => <li key={item.url ?? item.title}>
            <details className="px-3 py-2 text-sm text-slate-800">
              <summary className="min-h-11 cursor-pointer content-center font-semibold">{item.title}{item.at && <span className="block text-xs font-normal text-slate-600">{newsDate.format(item.at)}</span>}</summary>
              {item.text && <p className="whitespace-pre-line break-words pb-2 pt-1">{item.text}</p>}
              {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-block py-2 font-semibold text-primary underline">{t("Otvori na zet.hr")}</a>}
            </details>
          </li>)}</ul>
          <p className="mt-1 text-xs text-slate-600">{t("Izvor: ZET")}</p>
        </section>}
        <section aria-labelledby="watches-title">
          <h2 id="watches-title" className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-600">{t("Moja praćenja")}</h2>
          {!watches ? <p className="text-sm text-slate-600">{t("Učitavam…")}</p>
            : !watches.length ? <p className="text-sm text-slate-600">{t("Nemaš uključenih obavijesti o dolasku. Uključi ih zvoncem uz polazak na stanici.")}</p>
            : <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">{watches.map(watch => <li key={watch.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 text-sm text-slate-800">
                  <span className="block font-semibold">{t("Linija")} {watch.route}{watch.direction ? ` · ${watch.direction}` : ''}</span>
                  <span className="block text-slate-600">{watch.stopName} · {t("{0} min prije dolaska", watch.minutes)}</span>
                </span>
                <button type="button" onClick={() => void removeWatch(watch.id)} className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">{t("Ukloni")}</button>
              </li>)}</ul>}
        </section>
      </div>
    </div>
  );
}
