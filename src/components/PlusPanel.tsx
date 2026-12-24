import { Fragment, useEffect, useMemo, useState } from 'react';
import { X, Play, Pause } from 'lucide-react';
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { api } from '../api';
import { API_ROOT } from '../services/platform';
import { t } from '../services/i18n';
import { vehicleTypeColor } from '../services/vehicleType';
import { tileUrl } from './MapView';
import type { Departure, Stop } from '../types';
import { fetchLineStats, type LineStats as LineDetail } from '../services/lineStats';
import { collectionKey, readCollection } from '../services/rareCollection';
import { positionAt } from '../services/replayPosition';

/** Prosječno kašnjenje linije po satu dana (zadnjih 7 dana): crveno kasni, zeleno ranije */
function HourlyDelay({ line }: { line: string }) {
  const [stats, setStats] = useState<LineDetail | null | undefined>(undefined);
  useEffect(() => { void fetchLineStats(line).then(setStats); }, [line]);
  if (stats === undefined) return <p className="py-2 text-sm text-slate-600">{t("Učitavam…")}</p>;
  if (!stats?.hours.length) return <p className="py-2 text-sm text-slate-600">{t("Još nema dovoljno podataka po satu.")}</p>;
  const max = Math.max(60, ...stats.hours.map(item => Math.abs(item.avgDelay)));
  return <figure className="py-2">
    <figcaption className="mb-1 text-xs text-slate-600">{t("Prosječno kašnjenje po satu dana, zadnjih 7 dana")}</figcaption>
    <div className="flex h-24 items-end gap-0.5" role="img" aria-label={stats.hours.map(item => `${item.hour}h ${delayText(item.avgDelay)}`).join(', ')}>
      {stats.hours.map(item => <div key={item.hour} className="flex min-w-0 flex-1 flex-col items-center justify-end" title={`${item.hour}:00 ${delayText(item.avgDelay)}`}>
        <div className={item.avgDelay > 60 ? 'w-full bg-red-600' : item.avgDelay < -60 ? 'w-full bg-emerald-600' : 'w-full bg-slate-400'}
          style={{ height: `${Math.max(4, Math.abs(item.avgDelay) / max * 80)}px` }} />
        <span className="mt-0.5 text-[10px] tabular-nums text-slate-600">{item.hour}</span>
      </div>)}
    </div>
  </figure>;
}

type Tab = 'board' | 'punctuality' | 'replay' | 'collection' | 'day';
type DayVehicle = { z: string; t: string; p: [number, number, number][] };

/** Markeri svih vozila na canvasu; pomiču se izravno (setLatLng), bez React prikaza po vozilu */
function DayLayer({ vehicles, at, onCount }: { vehicles: DayVehicle[]; at: number; onCount: (count: number) => void }) {
  const map = useMap();
  const markers = useMemo(() => {
    const renderer = L.canvas({ padding: 0.2 });
    return vehicles.map(vehicle => L.circleMarker([0, 0], { renderer, radius: 3.5, weight: 0, fillOpacity: 0.9, fillColor: vehicle.t === 'tram' ? '#dc2626' : '#2563eb' }));
  }, [vehicles]);
  useEffect(() => () => { markers.forEach(marker => marker.remove()); }, [markers]);
  useEffect(() => {
    let count = 0;
    vehicles.forEach((vehicle, index) => {
      const position = positionAt(vehicle.p, at);
      const marker = markers[index];
      if (position) { marker.setLatLng(position); if (!map.hasLayer(marker)) marker.addTo(map); count++; }
      else if (map.hasLayer(marker)) marker.remove();
    });
    onCount(count);
  }, [at, markers, map, vehicles, onCount]);
  return null;
}

/** Zagreb u 24 sata: ubrzani prikaz svih vozila kroz dan iz zabilježenih tragova */
function DayReplay({ minimal }: { minimal: boolean }) {
  const days = useMemo(() => [0, 1, 2].map(offset => zagrebDay.format(Date.now() - offset * 86_400_000)), []);
  const [day, setDay] = useState(days[1]);
  const [vehicles, setVehicles] = useState<DayVehicle[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => {
    setVehicles(null); setFailed(false); setPlaying(false);
    plusFetch<{ vehicles: DayVehicle[] }>(`day?day=${day}`).then(result => {
      const list = result.vehicles.filter(vehicle => vehicle.p.length);
      setVehicles(list);
      setAt(Math.min(...list.map(vehicle => vehicle.p[0][0])));
    }, () => setFailed(true));
  }, [day]);
  const range = useMemo(() => vehicles?.length ? [Math.min(...vehicles.map(v => v.p[0][0])), Math.max(...vehicles.map(v => v.p[v.p.length - 1][0]))] : [0, 0], [vehicles]);
  // Cijeli dan za oko minutu: 10 koraka u sekundi
  useEffect(() => {
    if (!playing) return;
    const step = Math.max(60, (range[1] - range[0]) / 600);
    const timer = window.setInterval(() => setAt(current => {
      if (current + step >= range[1]) { setPlaying(false); return range[1]; }
      return current + step;
    }), 100);
    return () => window.clearInterval(timer);
  }, [playing, range]);
  return <div className="space-y-3">
    <p className="text-sm text-slate-700">{t("Sva vozila kroz cijeli dan, ubrzano: cijeli dan u otprilike minutu. Crveno su tramvaji, plavo autobusi.")}</p>
    <label className="grid gap-1 text-xs font-bold uppercase text-slate-600">{t("Dan")}
      <select value={day} onChange={event => setDay(event.target.value)} className="min-h-11 w-40 border border-slate-300 bg-white px-2 text-base font-normal text-slate-900">
        {days.map((value, offset) => <option key={value} value={value}>{offset === 0 ? t("Danas") : offset === 1 ? t("Jučer") : value}</option>)}
      </select>
    </label>
    {failed ? <p role="alert" className="text-sm text-red-700">{t("Vožnju nije moguće učitati. Pokušajte ponovno.")}</p>
      : !vehicles ? <p className="text-sm text-slate-600">{t("Učitavam…")}</p>
      : !vehicles.length ? <p className="text-sm text-slate-600">{t("Za ovaj dan nema zabilježenih vožnji.")}</p>
      : <>
        <div className="h-[55dvh] min-h-64 border border-slate-300">
          <MapContainer center={[45.8075, 15.98]} zoom={12} preferCanvas className="h-full w-full">
            <TileLayer url={tileUrl(minimal)} attribution='&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
            <DayLayer vehicles={vehicles} at={at} onCount={setCount} />
          </MapContainer>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => { if (at >= range[1]) setAt(range[0]); setPlaying(value => !value); }}
            aria-label={playing ? t("Pauziraj") : t("Pokreni")} className="grid size-11 shrink-0 place-items-center bg-slate-800 text-white">
            {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
          </button>
          <input type="range" min={range[0]} max={range[1]} step={60} value={at} onChange={event => { setPlaying(false); setAt(Number(event.target.value)); }}
            aria-label={t("Vrijeme vožnje")} className="min-w-0 flex-1" />
          <span className="tabular-nums w-28 shrink-0 text-right text-sm font-bold">{clock.format(at * 1000)} · {count}</span>
        </div>
      </>}
  </div>;
}
type RareVehicle = { zetId: string; type: string; model: string | null };

/** Kolekcija rijetkih vozila: ulovljena (s datumom i linijom) i ona koja još treba uloviti */
function Collection() {
  const [all, setAll] = useState<RareVehicle[] | null>(null);
  const [failed, setFailed] = useState(false);
  const caught = useMemo(readCollection, []);
  useEffect(() => {
    fetch(`${API_ROOT}/rare-vehicles`).then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then(setAll, () => setFailed(true));
  }, []);
  if (failed) return <p className="text-sm text-red-700">{t("Popis rijetkih vozila trenutačno nije dostupan.")}</p>;
  if (!all) return <p className="text-sm text-slate-600">{t("Učitavam…")}</p>;
  const sorted = [...all].sort((a, b) => Number(Boolean(caught[collectionKey(b)])) - Number(Boolean(caught[collectionKey(a)])) || a.zetId.localeCompare(b.zetId, 'hr', { numeric: true }));
  const count = all.filter(vehicle => caught[collectionKey(vehicle)]).length;
  const day = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', dateStyle: 'short' });
  return <div className="space-y-4">
    <p className="text-sm text-slate-700">{t("Rijetko vozilo ulovit ćeš kad otvoriš njegovu karticu dok vozi na liniji. Kolekcija se sprema na ovom uređaju.")}</p>
    <div>
      <p className="text-2xl font-bold tabular-nums">{count}/{all.length}</p>
      <div className="mt-1 h-2 bg-slate-200"><div className="h-2 bg-amber-500" style={{ width: `${all.length ? count / all.length * 100 : 0}%` }} /></div>
    </div>
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{sorted.map(vehicle => {
      const entry = caught[collectionKey(vehicle)];
      return <li key={collectionKey(vehicle)} className={`border px-3 py-2 text-sm ${entry ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white text-slate-500'}`}>
        <p className="font-bold tabular-nums">{vehicle.type === 'tram' ? t("Tramvaj") : t("Autobus")} {vehicle.zetId}</p>
        <p className="truncate">{vehicle.model ?? '—'}</p>
        <p className="text-xs">{entry ? t("Ulovljeno {0} · linija {1}", day.format(entry.at), entry.line) : t("Još nije ulovljeno")}</p>
      </li>;
    })}</ul>
  </div>;
}
type Summary = { avgDelay: number; latePct: number; earlyPct: number; samples: number } | null;
type LineStats = { line: string; today: Summary; week: Summary };
type TrackPoint = [number, number, number, string];

const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const zagrebDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short' });

async function plusFetch<T>(path: string): Promise<T> {
  const response = await fetch(`${API_ROOT}/plus/${path}`, { credentials: 'include', cache: 'no-store' });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

/** Kašnjenje u minutama i sekundama: +2:10, −0:45 */
function delayText(seconds: number) {
  const sign = seconds > 0 ? '+' : seconds < 0 ? '−' : '';
  const abs = Math.abs(seconds);
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
}

function DepartureBoard({ cityId, stops }: { cityId: string; stops: Stop[] }) {
  const [boards, setBoards] = useState<Record<string, Departure[] | 'error'>>({});
  useEffect(() => {
    let active = true;
    const load = () => stops.slice(0, 6).forEach(stop => {
      api.getStopDepartures(cityId, stop.id)
        .then(result => { if (active) setBoards(current => ({ ...current, [stop.id]: result.departures.slice(0, 4) })); })
        .catch(() => { if (active) setBoards(current => ({ ...current, [stop.id]: current[stop.id] ?? 'error' })); });
    });
    load();
    const timer = window.setInterval(load, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cityId, stops]);

  if (!stops.length) return <p className="text-sm text-slate-600">{t("Označi stanice zvjezdicom pa ćeš ovdje vidjeti njihove polaske na jednom mjestu.")}</p>;
  return <div className="grid gap-4 md:grid-cols-2">
    {stops.slice(0, 6).map(stop => {
      const departures = boards[stop.id];
      return <section key={stop.id} aria-label={stop.name} className="border border-slate-300 bg-white">
        <h3 className="border-b border-slate-300 px-3 py-2 text-sm font-bold">{stop.name}{stop.code && <span className="ml-2 font-normal text-slate-600">{t("Kod:") + " "}{stop.code}</span>}</h3>
        {departures === undefined ? <p className="px-3 py-2 text-sm text-slate-600">{t("Učitavam…")}</p>
          : departures === 'error' ? <p className="px-3 py-2 text-sm text-red-700">{t("Nije moguće učitati polaske. Pokušajte ponovno.")}</p>
          : !departures.length ? <p className="px-3 py-2 text-sm text-slate-600">{t("Nema dostupnih polazaka za ovu stanicu.")}</p>
          : <ul className="divide-y divide-slate-200">{departures.map(departure => {
              const minutes = Math.ceil((departure.timestamp - Date.now()) / 60000);
              return <li key={`${departure.tripId}-${departure.timestamp}`} className="flex items-center gap-3 px-3 py-2">
                <span className={`grid size-8 shrink-0 place-items-center text-xs font-bold text-white ${vehicleTypeColor(departure.type)}`}>{departure.route}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{departure.direction}</span>
                {departure.cancelled
                  ? <span className="text-sm font-bold text-red-700">{t("Neće doći")}</span>
                  : <span className="tabular-nums text-sm font-bold">{minutes <= 0 ? t("sada") : t("{0} min", minutes)}</span>}
              </li>;
            })}</ul>}
      </section>;
    })}
  </div>;
}

function Punctuality() {
  const [data, setData] = useState<{ lines: LineStats[]; days: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [openLine, setOpenLine] = useState<string | null>(null);
  useEffect(() => { plusFetch<{ lines: LineStats[]; days: number }>('punctuality').then(setData, () => setFailed(true)); }, []);

  const lines = useMemo(() => (data?.lines ?? []).filter(item => item.week && item.week.samples >= 20)
    .sort((a, b) => a.line.localeCompare(b.line, 'hr', { numeric: true })), [data]);
  if (failed) return <p className="text-sm text-red-700">{t("Podaci o točnosti trenutačno nisu dostupni.")}</p>;
  if (!data) return <p className="text-sm text-slate-600">{t("Učitavam…")}</p>;
  if (!lines.length) return <p className="text-sm text-slate-600">{t("Podaci o točnosti skupljaju se iz vozila uživo. Prvi rezultati bit će ovdje za nekoliko sati.")}</p>;

  const ranked = [...lines].sort((a, b) => a.week!.avgDelay - b.week!.avgDelay);
  const shown = lines.filter(item => !query.trim() || item.line.toLowerCase().startsWith(query.trim().toLowerCase()));
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2">
      {[[t("Najtočnije linije"), ranked.slice(0, 3)], [t("Najviše kasne"), ranked.slice(-3).reverse()]].map(([title, items]) =>
        <section key={title as string} className="border border-slate-300 bg-white p-3">
          <h3 className="mb-2 text-xs font-bold uppercase text-slate-600">{title as string}</h3>
          <ol className="space-y-1">{(items as LineStats[]).map(item => <li key={item.line} className="flex justify-between text-sm">
            <span className="font-bold">{t("Linija") + " "}{item.line}</span><span className="tabular-nums">{delayText(item.week!.avgDelay)}</span>
          </li>)}</ol>
        </section>)}
    </div>
    <label className="block">
      <span className="sr-only">{t("Pretraži linije")}</span>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Pretraži linije...")} className="min-h-11 w-full border border-slate-300 bg-white px-3" />
    </label>
    <table className="w-full border-collapse text-sm">
      <caption className="mb-2 text-left text-xs text-slate-600">{t("Prosječno kašnjenje vozila uživo (min:s). Kasni znači više od 3 minute iza voznog reda. Tjedan je zadnjih {0} dana s podacima.", data.days)}</caption>
      <thead><tr className="border-b-2 border-slate-800 text-left text-xs uppercase text-slate-600">
        <th scope="col" className="py-2">{t("Linija")}</th><th scope="col" className="py-2 text-right">{t("Danas")}</th>
        <th scope="col" className="py-2 text-right">{t("Tjedan")}</th><th scope="col" className="py-2 text-right">{t("Kasni")}</th>
      </tr></thead>
      <tbody>{shown.map(item => <Fragment key={item.line}><tr className="border-b border-slate-200">
        <th scope="row" className="py-2 text-left font-bold">
          <button type="button" aria-expanded={openLine === item.line} onClick={() => setOpenLine(openLine === item.line ? null : item.line)} className="underline underline-offset-2">{item.line}</button>
        </th>
        <td className="py-2 text-right tabular-nums">{item.today ? delayText(item.today.avgDelay) : '–'}</td>
        <td className="py-2 text-right tabular-nums">{delayText(item.week!.avgDelay)}</td>
        <td className="py-2 text-right tabular-nums">{item.week!.latePct} %</td>
      </tr>
      {openLine === item.line && <tr className="border-b border-slate-200"><td colSpan={4}><HourlyDelay line={item.line} /></td></tr>}
      </Fragment>)}</tbody>
    </table>
  </div>;
}

function FitTrack({ points }: { points: TrackPoint[] }) {
  const map = useMap();
  useEffect(() => { if (points.length) map.fitBounds(points.map(point => [point[1], point[2]] as [number, number]), { padding: [24, 24] }); }, [map, points]);
  return null;
}

function Replay({ initialZetId, minimal }: { initialZetId: string; minimal: boolean }) {
  const days = useMemo(() => [0, 1, 2].map(offset => zagrebDay.format(Date.now() - offset * 86_400_000)), []);
  const [zetId, setZetId] = useState(initialZetId);
  const [day, setDay] = useState(days[0]);
  const [track, setTrack] = useState<{ points: TrackPoint[]; type: string | null } | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  async function load(event?: React.FormEvent) {
    event?.preventDefault();
    if (!/^\d{1,8}$/.test(zetId.trim())) return;
    setStatus('loading'); setPlaying(false);
    try {
      const result = await plusFetch<{ points: TrackPoint[]; type: string | null }>(`track/${zetId.trim()}?day=${day}`);
      setTrack(result); setIndex(0); setStatus('idle');
    } catch { setStatus('error'); }
  }
  useEffect(() => { if (initialZetId) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing || !track) return;
    const timer = window.setInterval(() => setIndex(current => {
      if (current >= track.points.length - 1) { setPlaying(false); return current; }
      return current + 1;
    }), 120);
    return () => window.clearInterval(timer);
  }, [playing, track]);

  const point = track?.points[index];
  const path = useMemo(() => track?.points.map(item => [item[1], item[2]] as [number, number]) ?? [], [track]);
  return <div className="space-y-3">
    <form onSubmit={load} className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-xs font-bold uppercase text-slate-600">{t("ZET ID")}
        <input inputMode="numeric" maxLength={8} value={zetId} onChange={event => setZetId(event.target.value.replace(/\D/g, ''))} className="min-h-11 w-28 border border-slate-300 bg-white px-3 text-base font-normal text-slate-900" />
      </label>
      <label className="grid gap-1 text-xs font-bold uppercase text-slate-600">{t("Dan")}
        <select value={day} onChange={event => setDay(event.target.value)} className="min-h-11 border border-slate-300 bg-white px-2 text-base font-normal text-slate-900">
          {days.map((value, offset) => <option key={value} value={value}>{offset === 0 ? t("Danas") : offset === 1 ? t("Jučer") : value}</option>)}
        </select>
      </label>
      <button type="submit" disabled={status === 'loading'} className="min-h-11 bg-slate-800 px-4 text-sm font-bold text-white disabled:opacity-60">{t("Prikaži vožnju")}</button>
    </form>
    {status === 'error' && <p role="alert" className="text-sm text-red-700">{t("Vožnju nije moguće učitati. Pokušajte ponovno.")}</p>}
    {track && !track.points.length && <p className="text-sm text-slate-600">{t("Za ovo vozilo i dan nema zabilježene vožnje. Trag se bilježi zadnja 3 dana.")}</p>}
    {track && track.points.length > 0 && point && <>
      <div className="h-[50dvh] min-h-64 border border-slate-300">
        <MapContainer center={[point[1], point[2]]} zoom={13} className="h-full w-full">
          <TileLayer url={tileUrl(minimal)} attribution='&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
          <FitTrack points={track.points} />
          <Polyline positions={path} pathOptions={{ color: '#111111', weight: 3, opacity: 0.55 }} />
          <Polyline positions={path.slice(0, index + 1)} pathOptions={{ color: track.type === 'tram' ? '#dc2626' : '#2563eb', weight: 4 }} />
          <CircleMarker center={[point[1], point[2]]} radius={8} pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#111111', fillOpacity: 1 }} />
        </MapContainer>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => { if (index >= track.points.length - 1) setIndex(0); setPlaying(value => !value); }}
          aria-label={playing ? t("Pauziraj") : t("Pokreni")} className="grid size-11 shrink-0 place-items-center bg-slate-800 text-white">
          {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
        </button>
        <input type="range" min={0} max={track.points.length - 1} value={index} onChange={event => { setPlaying(false); setIndex(Number(event.target.value)); }}
          aria-label={t("Vrijeme vožnje")} className="min-w-0 flex-1" />
        <span className="tabular-nums w-28 shrink-0 text-right text-sm font-bold">{clock.format(point[0] * 1000)} · {point[3]}</span>
      </div>
    </>}
  </div>;
}

export default function PlusPanel({ onClose, unlocked, free = false, cityId, favoriteStops, initialZetId = '', minimal, onUnlock }: {
  onClose: () => void; unlocked: boolean; free?: boolean; cityId: string; favoriteStops: Stop[]; initialZetId?: string; minimal: boolean; onUnlock: () => void;
}) {
  const [tab, setTab] = useState<Tab>(initialZetId ? 'replay' : 'board');
  const tabs: [Tab, string][] = [['board', t("Moja ploča")], ['punctuality', t("Točnost linija")], ['replay', t("Reprodukcija vožnje")], ['collection', t("Kolekcija")], ['day', t("Zagreb u 24 h")]];
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="plus-title" className="anim-panel fixed inset-0 z-[1500] flex flex-col bg-white">
      <header className="flex items-center justify-between gap-3 bg-slate-800 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
        <h1 id="plus-title" className="text-xl font-bold">Transitly Plus</h1>
        <button type="button" onClick={onClose} aria-label={t("Zatvori")} className="p-2 hover:bg-white/10"><X size={22} aria-hidden="true" /></button>
      </header>
      {unlocked ? <>
        <div role="tablist" aria-label="Transitly Plus" className="flex shrink-0 overflow-x-auto border-b border-slate-300">
          {tabs.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
            className={`min-h-12 shrink-0 px-4 text-sm font-bold ${tab === value ? 'border-b-2 border-slate-800 text-slate-900' : 'text-slate-600'}`}>{label}</button>)}
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {free && <p role="note" className="mb-4 border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">{t("Transitly Plus je trenutačno besplatan. Nakon nekog vremena bit će dostupan uz jednokratnu kupnju od 5,99 €.")}</p>}
          {tab === 'board' && <DepartureBoard cityId={cityId} stops={favoriteStops} />}
          {tab === 'punctuality' && <Punctuality />}
          {tab === 'replay' && <Replay initialZetId={initialZetId} minimal={minimal} />}
          {tab === 'collection' && <Collection />}
          {tab === 'day' && <DayReplay minimal={minimal} />}
        </div>
      </> : <div className="flex-1 overflow-y-auto p-4">
        <p className="mb-4 text-sm text-slate-700">{t("Jednokratna kupnja od 5,99 € trajno otključava na tvom računu:")}</p>
        <ul className="mb-5 divide-y divide-slate-200 border border-slate-300">
          {[[t("Moja ploča"), t("Polasci sa svih omiljenih stanica na jednom zaslonu, osvježeni svakih 30 sekundi.")],
            [t("Točnost linija"), t("Koliko svaka linija kasni danas i ovaj tjedan, te koje su najtočnije, a koje najviše kasne.")],
            [t("Reprodukcija vožnje"), t("Kojim je putem vozilo išlo kroz dan, korak po korak na karti, zadnja 3 dana.")],
            [t("Novi dizajn"), t("Minimalistički izgled Transitlyja.")]].map(([title, text]) =>
            <li key={title} className="px-3 py-3"><p className="text-sm font-bold">{title}</p><p className="text-sm text-slate-600">{text}</p></li>)}
        </ul>
        <button type="button" onClick={onUnlock} className="min-h-12 w-full bg-slate-800 px-4 text-sm font-bold text-white">{t("Otključaj za 5,99 €")}</button>
      </div>}
    </div>
  );
}
