import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDownUp, BellRing, Briefcase, Bus, ChevronDown, Clock, Footprints, Home, LocateFixed, MapPin, Share2, Store, TrainFront, TramFront, Trash2, TriangleAlert, X } from 'lucide-react';
import { t } from '../services/i18n';
import { getDevicePosition } from '../services/deviceLocation';
import {
  alertsAvailable, clock, createLeaveAlert, deleteLeaveAlert, fetchPlan, listLeaveAlerts, readPlaces, samePlace, searchPlaces, writePlaces, zagrebInput,
  type Journey, type LeaveAlert, type Place, type PlanDraft, type PlanMode, type PlanResult, type RideLeg
} from '../services/planner';
import DelayBadge from './DelayBadge';

const REFRESH_MS = 30_000;
const VEHICLE_ICONS = { tram: TramFront, bus: Bus, trolleybus: Bus, train: TrainFront };
const VEHICLE_COLORS = { tram: 'bg-red-700', bus: 'bg-blue-700', trolleybus: 'bg-green-700', train: 'bg-slate-700' };
const minutes = (milliseconds: number) => Math.max(0, Math.round(milliseconds / 60_000));
const distance = (meters: number) => meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
const isRide = (leg: Journey['legs'][number]): leg is RideLeg => leg.kind === 'ride';
const lineName = (leg: RideLeg) => leg.type === 'train' ? t("Vlak {0}", leg.line) : leg.line;

function LineChip({ leg }: { leg: RideLeg }) {
  const Icon = VEHICLE_ICONS[leg.type];
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-bold text-white ${VEHICLE_COLORS[leg.type]}`}><Icon size={14} aria-hidden="true" />{lineName(leg)}</span>;
}

/** Polje za polazište ili odredište s prijedlozima (stanice, mjesta, ulice), spremljenim mjestima i lokacijom. */
function PlaceField({ label, place, autoFocus, onChange, onPickOnMap }: {
  label: string; place: Place | null; autoFocus?: boolean; onChange: (place: Place | null) => void; onPickOnMap: () => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Place[] | null>(null);
  const [message, setMessage] = useState('');
  const saved = readPlaces();
  const typed = query.trim();
  useEffect(() => {
    if (typed.length < 2) { setResults(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchPlaces(typed, controller.signal).then(setResults).catch(() => { if (!controller.signal.aborted) setResults([]); });
    }, 200);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [typed]);

  const listId = useId();
  function choose(next: Place) {
    onChange(next);
    setQuery('');
    setOpen(false);
  }
  function locate() {
    setMessage(t("Tražim lokaciju…"));
    getDevicePosition(({ coords }) => { setMessage(''); choose({ name: t("Moja lokacija"), kind: 'me', lat: coords.latitude, lon: coords.longitude }); },
      () => setMessage(t("Lokacija nije dostupna. Upiši adresu ili stanicu.")), { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
  }
  const row = (key: string, icon: ReactNode, title: string, detail: string | undefined, onClick: () => void) => <li key={key}>
    <button type="button" onMouseDown={event => event.preventDefault()} onClick={onClick} className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-100">
      <span className="shrink-0 text-slate-600">{icon}</span>
      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{title}</span>{detail && <span className="block truncate text-xs text-slate-600">{detail}</span>}</span>
    </button>
  </li>;
  const icon = (kind?: string) => kind === 'street' ? <MapPin size={17} aria-hidden="true" /> : kind === 'stop' || kind === 'station' ? <TramFront size={17} aria-hidden="true" /> : <Store size={17} aria-hidden="true" />;

  return <div className="relative" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setQuery(''); } }}
    onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}>
    <label className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-teal-700">
      <span className="w-14 shrink-0 text-xs font-semibold text-slate-600">{label}</span>
      <input type="text" autoFocus={autoFocus} autoComplete="off" maxLength={80} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
        value={open ? query : place?.name ?? ''} placeholder={place && open ? place.name : t("Adresa, mjesto ili stanica")}
        onFocus={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={event => { if (event.key === 'Enter' && results?.[0]) { event.preventDefault(); choose(results[0]); (event.target as HTMLElement).blur(); } }}
        className="planner-input min-h-11 w-full min-w-0 bg-transparent text-base font-semibold" />
    </label>
    {message && <p role="status" className="px-1 pt-1 text-xs text-slate-600">{message}</p>}
    {open && <ul id={listId} className="anim-drop absolute inset-x-0 top-full z-20 mt-1 max-h-[50dvh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
      {results === null ? <>
        {row('me', <LocateFixed size={17} aria-hidden="true" />, t("Moja lokacija"), undefined, locate)}
        {saved.home && row('home', <Home size={17} aria-hidden="true" />, t("Dom"), saved.home.name, () => choose(saved.home!))}
        {saved.work && row('work', <Briefcase size={17} aria-hidden="true" />, t("Posao ili škola"), saved.work.name, () => choose(saved.work!))}
        {row('map', <MapPin size={17} aria-hidden="true" />, t("Odaberi na karti"), undefined, onPickOnMap)}
        {saved.recent.map(item => row(`${item.lat},${item.lon}`, <Clock size={17} aria-hidden="true" />, item.name, item.near && t("kod stanice {0}", item.near), () => choose(item)))}
      </> : results.length ? results.map(item => row(`${item.name}:${item.lat},${item.lon}`, icon(item.kind), item.name, item.kind === 'stop' ? t("Stanica") : item.near && t("kod stanice {0}", item.near), () => choose(item)))
        : <li className="p-3 text-sm text-slate-600">{t("Nema rezultata. Pokušaj s imenom ulice bez kućnog broja ili odaberi na karti.")}</li>}
    </ul>}
  </div>;
}

/** "Javi mi kad trebam krenuti": jednom za ovaj put ili svaki radni dan do istog vremena. */
function LeaveAlertForm({ from, to, target, onDone }: { from: Place; to: Place; target: string; onDone: (alert: LeaveAlert) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [date, arriveBy] = target.split('T');
  async function save(days: number[]) {
    setBusy(true);
    setError('');
    try { onDone(await createLeaveAlert({ from, to, arriveBy, days, date })); }
    catch (failure) { setError(failure instanceof Error ? failure.message : t("Obavijest nije postavljena. Pokušaj ponovno.")); setBusy(false); }
  }
  return <div className="anim-drop mt-3 rounded-xl bg-slate-100 p-3">
    <p className="text-sm text-slate-800">{t("Javit ćemo 5 minuta prije polaska, s kašnjenjima uživo, tako da stigneš do {0}.", arriveBy)}</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => void save([])} className="min-h-11 flex-1 rounded-lg bg-primary px-3 text-sm font-bold text-white disabled:opacity-60">{t("Samo ovaj put")}</button>
      <button type="button" disabled={busy} onClick={() => void save([1, 2, 3, 4, 5])} className="min-h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 disabled:opacity-60">{t("Svaki radni dan")}</button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    <p className="mt-2 text-xs text-slate-600">{t("Polazište i odredište spremaju se na poslužitelju zaokruženi na oko 100 m, bez imena i računa, dok ne ukloniš obavijest.")}</p>
  </div>;
}

function JourneyCard({ journey, draft, now, best, onShowVehicle, onAlert }: {
  journey: Journey; draft: PlanDraft; now: number; best: boolean; onShowVehicle: (tripId: string) => boolean; onAlert: (alert: LeaveAlert) => void;
}) {
  const [open, setOpen] = useState(best);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState('');
  const rides = journey.legs.filter(isRide);
  const wait = journey.leaveAt - now;
  const soon = wait < 60 * 60_000;
  const tight = rides.some(leg => leg.tightTransfer);

  async function share() {
    const text = t("Krećem u {0}, stižem u {1} ({2}). Planirano na Transitly.eu", clock(journey.leaveAt), clock(journey.arriveAt), rides.map(lineName).join(' → '));
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      setNotice(t("Kopirano."));
    } catch { /* korisnik je odustao */ }
  }

  return <li className={`rounded-2xl border bg-white p-4 ${best ? 'border-teal-700' : 'border-slate-200'}`}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="block w-full text-left">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-lg font-bold text-slate-900">{soon ? wait <= 30_000 ? t("Kreni sada") : t("Kreni za {0} min", minutes(wait)) : t("Kreni u {0}", clock(journey.leaveAt))}</span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-700">{t("{0} min", minutes(journey.arriveAt - journey.leaveAt))}</span>
      </span>
      <span className="mt-0.5 flex items-baseline justify-between gap-3 text-sm tabular-nums text-slate-600">
        <span>{clock(journey.leaveAt)} – <b className="text-slate-900">{clock(journey.arriveAt)}</b></span>
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 self-center transition-transform ${open ? 'rotate-180' : ''}`} />
      </span>
      <span className="mt-2 flex flex-wrap items-center gap-1.5">
        {journey.legs.map((leg, index) => isRide(leg) ? <LineChip key={index} leg={leg} /> :
          <span key={index} className="inline-flex items-center gap-0.5 text-xs font-semibold text-slate-600"><Footprints size={14} aria-hidden="true" />{t("{0} min", Math.max(1, Math.round(leg.seconds / 60)))}</span>)}
        {rides[0].delaySeconds !== null && <DelayBadge seconds={rides[0].delaySeconds} />}
        {tight && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900"><TriangleAlert size={12} aria-hidden="true" />{t("Kratko presjedanje")}</span>}
      </span>
    </button>
    {open && <div className="anim-drop">
      <ol className="mt-3 space-y-3 border-t border-slate-200 pt-3">
        {journey.legs.map((leg, index) => <li key={index} className="flex gap-3 text-sm">
          {isRide(leg) ? <>
            <span className="w-11 shrink-0 font-bold tabular-nums">{clock(leg.departAt)}</span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{leg.from.name}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><LineChip leg={leg} /><span className="text-slate-700">→ {leg.headsign}</span></p>
              <p className="mt-1 text-xs text-slate-600">{leg.delaySeconds !== null ? t("Uživo") : t("Po voznom redu")}
                {leg.usualDelaySeconds !== null && ` · ${t("u ovo doba obično kasni oko {0} min", Math.round(leg.usualDelaySeconds / 60))}`}
                {leg.next.length > 0 && ` · ${t("sljedeći {0}", leg.next.map(clock).join(', '))}`}</p>
              {leg.tightTransfer && <p className="mt-1 text-xs font-semibold text-amber-800">{leg.next.length ? t("Presjedanje je kratko. Ako ne stigneš, sljedeći je u {0}.", clock(leg.next[0])) : t("Presjedanje je kratko, a ovo je zadnji polazak.")}</p>}
              <details className="mt-1 text-xs text-slate-600"><summary className="cursor-pointer py-1 font-semibold">{t("Broj stanica: {0}", leg.stops.length)}</summary><ul className="mt-1 list-inside list-disc space-y-0.5">{leg.stops.map((stop, position) => <li key={position}>{stop}</li>)}</ul></details>
              {leg.delaySeconds !== null && <button type="button" onClick={() => { if (!onShowVehicle(leg.tripId)) setNotice(t("Vozilo trenutačno nije na karti.")); }} className="py-1 text-xs font-bold text-teal-700 underline underline-offset-2">{t("Prati vozilo na karti")}</button>}
              <p className="mt-1"><span className="font-bold tabular-nums">{clock(leg.arriveAt)}</span> {t("izađi na stanici {0}", leg.to.name)}</p>
            </div>
          </> : <><span className="grid w-11 shrink-0 place-items-start pt-0.5 text-slate-600"><Footprints size={17} aria-hidden="true" /></span>
            <p className="text-slate-700">{t("Pješice {0}, oko {1} min", distance(leg.meters), Math.max(1, Math.round(leg.seconds / 60)))}</p></>}
        </li>)}
      </ol>
      <div className="mt-3 flex gap-2">
        {alertsAvailable() && <button type="button" aria-expanded={asking} onClick={() => setAsking(value => !value)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-white"><BellRing size={17} aria-hidden="true" />{t("Javi mi kad trebam krenuti")}</button>}
        <button type="button" onClick={() => void share()} aria-label={t("Podijeli put")} title={t("Podijeli put")} className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-300"><Share2 size={17} aria-hidden="true" /></button>
      </div>
      {/* Bez zadanog dolaska cilj je dolazak ovog puta, zaokružen naviše da baš taj polazak i dalje stiže */}
      {asking && <LeaveAlertForm from={draft.from!} to={draft.to!}
        target={draft.mode === 'arrive' ? draft.at : zagrebInput(journey.arriveAt + 60_000)} onDone={alert => { setAsking(false); setNotice(t("Obavijest je postavljena.")); onAlert(alert); }} />}
      {notice && <p role="status" className="mt-2 text-sm text-slate-700">{notice}</p>}
    </div>}
  </li>;
}

export default function PlannerPanel({ draft, onDraft, onPickOnMap, onShowVehicle, onClose }: {
  draft: PlanDraft; onDraft: (draft: PlanDraft) => void; onPickOnMap: (field: 'from' | 'to') => void;
  /** Otvara vozilo vožnje na karti; false ako ga trenutačno nema */
  onShowVehicle: (tripId: string) => boolean; onClose: () => void;
}) {
  const [result, setResult] = useState<PlanResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [alerts, setAlerts] = useState<LeaveAlert[]>([]);
  const [saved, setSaved] = useState(readPlaces);
  const { from, to, mode, at } = draft;
  const latest = useRef(draft);
  latest.current = draft;

  // Bez polazišta kreni od lokacije uređaja; ako nije dopuštena, polje ostaje prazno za upis
  useEffect(() => {
    listLeaveAlerts().then(setAlerts).catch(() => {});
    if (latest.current.from) return;
    getDevicePosition(({ coords }) => {
      if (!latest.current.from) onDraft({ ...latest.current, from: { name: t("Moja lokacija"), kind: 'me', lat: coords.latitude, lon: coords.longitude } });
    }, () => {}, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
  }, []);

  useEffect(() => {
    if (!from || !to) { setResult(null); return; }
    const controller = new AbortController();
    const load = async () => {
      try {
        const next = await fetchPlan({ from, to, mode, at }, controller.signal);
        setResult(next);
        setError('');
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error && failure.name !== 'TypeError' ? failure.message : t("Nema veze s poslužiteljem."));
      } finally {
        if (!controller.signal.aborted) { setBusy(false); setNow(Date.now()); }
      }
    };
    setBusy(true);
    setResult(null);
    setError('');
    const start = window.setTimeout(() => void load(), 150);
    const refresh = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => { controller.abort(); window.clearTimeout(start); window.clearInterval(refresh); };
  }, [from, to, mode, at]);

  function choose(field: 'from' | 'to', place: Place | null) {
    onDraft({ ...draft, [field]: place });
    if (field !== 'to' || !place || place.kind === 'me') return;
    const current = readPlaces();
    const next = { ...current, recent: [place, ...current.recent.filter(item => !samePlace(item, place))].slice(0, 5) };
    writePlaces(next);
    setSaved(next);
  }
  function saveAs(kind: 'home' | 'work') {
    const next = { ...readPlaces(), [kind]: samePlace(saved[kind], to) ? undefined : to! };
    writePlaces(next);
    setSaved(next);
  }
  async function removeAlert(id: string) {
    try { await deleteLeaveAlert(id); setAlerts(current => current.filter(alert => alert.id !== id)); } catch { /* ostaje na popisu */ }
  }
  const modes: [PlanMode, string][] = [['now', t("Sada")], ['depart', t("Polazak u")], ['arrive', t("Dolazak do")]];
  const journeys = result?.journeys ?? [];
  // Kod željenog dolaska najkorisniji je najkasniji polazak koji još stiže
  const ordered = mode === 'arrive' ? [...journeys].reverse() : journeys;

  return <div role="dialog" aria-modal="true" aria-labelledby="planner-title" className="anim-panel fixed inset-0 z-[1500] flex flex-col bg-[#f3f7f6] text-slate-900"
    onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <header className="flex items-center justify-between gap-3 bg-slate-800 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
      <h1 id="planner-title" className="text-xl font-bold">{t("Kamo ideš?")}</h1>
      <button type="button" onClick={onClose} aria-label={t("Zatvori")} className="p-2 hover:bg-white/10"><X size={22} aria-hidden="true" /></button>
    </header>
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-xl space-y-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 space-y-2">
            <PlaceField label={t("Polazište")} place={from} onChange={place => choose('from', place)} onPickOnMap={() => onPickOnMap('from')} />
            <PlaceField label={t("Odredište")} place={to} autoFocus={!to} onChange={place => choose('to', place)} onPickOnMap={() => onPickOnMap('to')} />
          </div>
          <button type="button" onClick={() => onDraft({ ...draft, from: to, to: from })} aria-label={t("Zamijeni polazište i odredište")} title={t("Zamijeni polazište i odredište")}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-300 bg-white"><ArrowDownUp size={18} aria-hidden="true" /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t("Vrijeme puta")} className="flex rounded-xl bg-slate-200 p-1">
            {modes.map(([value, name]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => onDraft({ ...draft, mode: value })}
              className={`min-h-10 rounded-lg px-3 text-sm font-semibold ${mode === value ? 'bg-white shadow' : 'text-slate-700'}`}>{name}</button>)}
          </div>
          {mode !== 'now' && <input type="datetime-local" aria-label={t("Datum i vrijeme")} value={at} onChange={event => { if (event.target.value) onDraft({ ...draft, at: event.target.value.slice(0, 16) }); }}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold" />}
        </div>
        {to && to.kind !== 'me' && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">{t("Spremi odredište kao")}
          {([['home', t("Dom"), Home], ['work', t("Posao ili škola"), Briefcase]] as const).map(([kind, name, Icon]) => <button key={kind} type="button" aria-pressed={samePlace(saved[kind], to)} onClick={() => saveAs(kind)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 font-semibold ${samePlace(saved[kind], to) ? 'border-teal-700 bg-teal-50 text-teal-800' : 'border-slate-300 bg-white text-slate-800'}`}><Icon size={14} aria-hidden="true" />{name}</button>)}
        </div>}

        {busy && !result && <div role="status" aria-label={t("Tražim najbolji put…")} className="space-y-3">{[0, 1, 2].map(item => <div key={item} className="planner-skeleton h-24 rounded-2xl bg-white" />)}</div>}
        {error && <p role="alert" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-950">{error}</p>}
        {result?.walk && <p className="flex items-center gap-2 rounded-xl bg-white p-3 text-sm font-semibold text-slate-800"><Footprints size={17} aria-hidden="true" />{t("Pješice {0}, oko {1} min", distance(result.walk.meters), Math.max(1, Math.round(result.walk.seconds / 60)))}</p>}
        {result && !journeys.length && !error && <p className="rounded-xl bg-white p-4 text-sm text-slate-700">{mode === 'arrive' ? t("Do tada se javnim prijevozom ne može stići. Odaberi kasniji dolazak.") : t("U sljedeća tri sata nema prikladne vožnje. Provjeri je li stanica unutar 1 km od polazišta i odredišta.")}</p>}
        {ordered.length > 0 && <ul className="space-y-3">{ordered.map((journey, index) => <JourneyCard key={`${journey.legs.filter(isRide).map(leg => leg.tripId).join('|')}`} journey={journey} draft={draft} now={now} best={index === 0}
          onShowVehicle={onShowVehicle} onAlert={alert => setAlerts(current => [...current, alert])} />)}</ul>}
        {result && journeys.length > 0 && <p className="text-xs text-slate-600">{result.live ? t("Uračunata su kašnjenja uživo. Vlakovi su po voznom redu.") : t("Podaci uživo trenutačno nisu dostupni, vremena su po voznom redu.")}</p>}

        {alerts.length > 0 && <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold">{t("Obavijesti za polazak")}</h2>
          <ul className="mt-2 divide-y divide-slate-200">{alerts.map(alert => <li key={alert.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0"><span className="block truncate font-semibold">{alert.name}</span><span className="text-xs text-slate-600">{t("dolazak do {0}", alert.arriveBy)} · {alert.days.length ? t("radnim danom") : t("jednom")}</span></span>
            <button type="button" onClick={() => void removeAlert(alert.id)} aria-label={t("Ukloni obavijest za {0}", alert.name)} className="grid size-10 shrink-0 place-items-center rounded-lg text-red-700 hover:bg-red-50"><Trash2 size={17} aria-hidden="true" /></button>
          </li>)}</ul>
        </section>}
        <p className="text-xs text-slate-600">{t("Mjesta: Overture Maps. Ulice: © OpenStreetMap.")}</p>
      </div>
    </div>
  </div>;
}
