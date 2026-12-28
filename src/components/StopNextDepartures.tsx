import { useEffect, useState } from 'react';
import { vehicleTypeColor } from '../services/vehicleType';
import { api } from '../api';
import { language, t } from '../services/i18n';
import { pollVisible } from '../services/pollVisible';
import { Volume2 } from 'lucide-react';
import { croatianMinutes } from '../services/croatianMinutes';
import { Departure } from '../types';
import DelayBadge from './DelayBadge';
import { ALERT_MINUTES, createArrivalWatch, deleteArrivalWatch, pushSupport, useArrivalWatches, type ArrivalWatch } from '../services/arrivalAlerts';

function BellIcon({ active }: { active: boolean }) {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

/** Izbor koliko minuta prije dolaska stiže obavijest, ili uklanjanje postojeće. */
function ArrivalAlertPanel({ departure, watch, stopId, stopName, onDone }: {
  departure: Departure; watch: ArrivalWatch | undefined; stopId: string; stopName: string;
  onDone: (change: { added?: ArrivalWatch; removed?: string; message: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const vehicle = departure.type === 'tram' ? t("tramvaj") : departure.type === 'bus' ? t("autobus") : departure.type === 'trolleybus' ? t("trolejbus") : t("vozilo");
  // Samo vremena koja su još pred nama (inače bi obavijest stigla odmah)
  const choices = ALERT_MINUTES.filter(minutes => departure.timestamp - Date.now() > minutes * 60_000);

  async function add(minutes: number) {
    setBusy(true); setError('');
    try {
      const { watch: added } = await createArrivalWatch(stopId, stopName, departure, minutes);
      onDone({ added, message: t("Javit ću ti kad je {0} {1} ({2}) {3} min od stanice, i kad je stranica zatvorena.", vehicle, departure.route, departure.time, minutes) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("Obavijest nije postavljena. Pokušaj ponovno."));
    } finally { setBusy(false); }
  }
  async function remove() {
    if (!watch) return;
    setBusy(true); setError('');
    try {
      await deleteArrivalWatch(watch.id);
      onDone({ removed: watch.id, message: t("Obavijest je uklonjena.") });
    } catch { setError(t("Uklanjanje nije uspjelo. Pokušaj ponovno.")); } finally { setBusy(false); }
  }

  return (
    <div className="border-t border-slate-200 bg-slate-50 px-3 py-2">
      {watch ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-sm text-slate-800">{t("Obavijest {0} min prije dolaska.", watch.minutes)}</p>
          <button type="button" disabled={busy} onClick={() => void remove()} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 disabled:opacity-60">{t("Ukloni")}</button>
        </div>
      ) : (
        <>
          {choices.length ? <>
            <p className="mb-1.5 text-sm text-slate-800">{t("Javi mi kad je linija {0} ({1}, {2}) udaljena:", departure.route, departure.direction, departure.time)}</p>
            <div role="group" aria-label={t("Minuta prije dolaska")} className="flex gap-1.5">
              {choices.map(minutes => (
                <button key={minutes} type="button" disabled={busy} onClick={() => void add(minutes)}
                  className="min-h-10 flex-1 rounded-lg bg-teal-700 px-2 text-sm font-semibold text-white disabled:opacity-60">{t("{0} min", minutes)}</button>
              ))}
            </div>
          </> : <p className="text-sm text-slate-800">{t("Vozilo stiže za manje od {0} min.", ALERT_MINUTES[0])}</p>}
        </>
      )}
      {error && <p role="alert" className="mt-1.5 text-sm text-red-700">{error}</p>}
    </div>
  );
}

const REFRESH_MS = 30_000;
const SHOWN = 3;

/** Iduća tri polaska sa stajališta, osvježavaju se dok je prikazano. */
const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

const minutesSpoken = (count: number) => language === 'hr' ? croatianMinutes(count) : t("{0} min", count);

/** Čita polaske naglas (sintetizator govora preglednika ili telefona), za slabovidne i kad je zaslon teško čitati. */
function speakDepartures(stopName: string, departures: Departure[]) {
  const lines = departures.map(departure => {
    const minutes = Math.ceil((departure.timestamp - Date.now()) / 60000);
    if (departure.cancelled) return t("Linija {0} prema {1} neće doći.", departure.route, departure.direction);
    return minutes <= 0 ? t("Linija {0} prema {1} stiže sada.", departure.route, departure.direction)
      : t("Linija {0} prema {1} za {2}.", departure.route, departure.direction, minutesSpoken(minutes));
  });
  const utterance = new SpeechSynthesisUtterance([t("Stanica {0}.", stopName), ...lines].join(' '));
  utterance.lang = language === 'en' ? 'en-GB' : language === 'cs' ? 'cs-CZ' : 'hr-HR';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

export default function StopNextDepartures({ cityId, stopId, stopName }: { cityId: string; stopId: string; stopName: string }) {
  const [departures, setDepartures] = useState<Departure[] | null>(null);
  const support = cityId === 'zagreb' ? pushSupport() : 'unsupported';
  const { watches, setWatches } = useArrivalWatches(stopId);
  const [openAlert, setOpenAlert] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setDepartures(null);
    setFailed(false);
    const load = async () => {
      try {
        const response = await api.getStopDepartures(cityId, stopId);
        if (cancelled) return;
        setDepartures(response.departures.filter(departure => departure.timestamp > Date.now()).slice(0, SHOWN));
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    const stop = pollVisible(() => void load(), REFRESH_MS);
    // Brojač minuta se preračunava češće nego što se podaci dohvaćaju
    const clock = window.setInterval(() => tick(count => count + 1), 15_000);
    return () => { cancelled = true; controller.abort(); stop(); window.clearInterval(clock); };
  }, [cityId, stopId]);

  if (failed && !departures) return <p className="mb-3 text-sm text-slate-600" role="status">{t("Polasci trenutačno nisu dostupni.")}</p>;
  if (!departures) return <p className="mb-3 text-sm text-slate-600" role="status">{t("Učitavam polaske…")}</p>;
  if (departures.length === 0) return <p className="mb-3 text-sm text-slate-600" role="status">{t("Nema polazaka u idućem razdoblju.")}</p>;

  const watchFor = (departure: Departure) => watches.find(watch => watch.tripId === departure.tripId);

  return (
    <div className="mb-3">
    {canSpeak && <button type="button" onClick={() => speakDepartures(stopName, departures)}
      className="mb-2 flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
      <Volume2 size={18} aria-hidden="true" />{t("Pročitaj naglas")}
    </button>}
    <ul aria-label={t("Iduća tri polaska")} className="divide-y divide-slate-200 rounded-xl border border-slate-200">
      {departures.map(departure => {
        const minutes = Math.ceil((departure.timestamp - Date.now()) / 60000);
        const watch = watchFor(departure);
        const open = openAlert === departure.tripId;
        return (
          <li key={`${departure.tripId}-${departure.timestamp}`}>
            <div className="flex items-center gap-3 px-3 py-2">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${vehicleTypeColor(departure.type)}`}>{departure.route}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-800">{departure.direction}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                  <span className={departure.cancelled ? 'line-through' : undefined}>{departure.time}</span>
                  {departure.source !== 'scheduled' && <DelayBadge seconds={departure.delaySeconds} approximate={departure.source === 'estimated'} />}
                </span>
              </span>
              {departure.cancelled
                ? <span className="shrink-0 text-right text-sm font-bold text-red-700">{t("Neće doći")}</span>
                : <span className="shrink-0 text-right text-base font-bold text-slate-800">{minutes <= 0 ? t("sada") : t("{0} min", minutes)}</span>}
              {support !== 'unsupported' && !departure.cancelled && (
                <button type="button" aria-expanded={open} onClick={() => { setNotice(''); setOpenAlert(open ? null : departure.tripId); }}
                  aria-label={watch ? t("Obavijest za liniju {0} je uključena", departure.route) : t("Obavijesti me kad linija {0} stiže", departure.route)}
                  title={watch ? t("Obavijest je uključena") : t("Obavijesti me kad stiže")}
                  className={`grid size-10 shrink-0 place-items-center rounded-lg ${watch ? 'bg-amber-400 text-black' : 'text-slate-700 hover:bg-slate-100'}`}>
                  <BellIcon active={Boolean(watch)} />
                </button>
              )}
            </div>
            {open && (support === 'ios-install' ? (
              <p className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">{t("Na iPhoneu obavijesti rade kad Transitly dodaš na početni zaslon: Dijeli → Dodaj na početni zaslon, pa otvori Transitly s početnog zaslona.")}</p>
            ) : (
              <ArrivalAlertPanel departure={departure} watch={watch} stopId={stopId} stopName={stopName}
                onDone={({ added, removed, message }) => {
                  setWatches(current => [...current.filter(item => item.id !== removed && item.id !== added?.id), ...(added ? [added] : [])]);
                  setOpenAlert(null);
                  setNotice(message);
                }} />
            ))}
          </li>
        );
      })}
    </ul>
    {notice && <p role="status" className="mt-1.5 text-sm text-slate-700">{notice}</p>}
    </div>
  );
}
