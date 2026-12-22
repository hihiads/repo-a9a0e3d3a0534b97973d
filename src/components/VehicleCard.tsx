import { useEffect, useState, type FormEvent } from 'react';
import { catchVehicle } from '../services/rareCollection';
import { vehicleTypeLabel } from '../services/vehicleType';
import { useAuth } from '../contexts/AuthContext';
import { reportVehicle } from '../services/auth';
import DelayBadge from './DelayBadge';
import RareVehicleFollows from './RareVehicleFollows';
import NextStops from './NextStops';
import { relativeUpdateTime, t } from '../services/i18n';
import { Vehicle } from '../types';
import { vehicleLowFloor } from '../services/lowFloor';
import { zetRunNumber } from '../services/runNumber';
import { API_ROOT, isNativeApp } from '../services/platform';
import { api } from '../api';
import { vehicleTramModel } from '../services/zetTramModel';
import { vehicleTypeColor } from '../services/vehicleType';
import { isPrague } from '../services/network';
import { Share2 } from 'lucide-react';
import { useLineStats, type LineStats } from '../services/lineStats';
import { useLineStatus } from '../services/lineStatus';
import { addRide, readRides } from '../services/myRides';
import { distanceMeters } from '../services/geo';

// Pozicija vozila kasni 10–20 s za stvarnom, pa je dopuštena razlika veća od same GPS greške
const ON_BOARD_METERS = 80;

/** Lokacija bez novog upita za dozvolu: svježa ako je dozvola već dana, inače zadnja poznata iz karte */
async function quietLocation(fallback?: [number, number]): Promise<[number, number] | undefined> {
  try {
    const permission = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (permission?.state === 'granted') {
      return await new Promise(resolve => navigator.geolocation.getCurrentPosition(
        position => resolve([position.coords.latitude, position.coords.longitude]), () => resolve(fallback),
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 30_000 }));
    }
  } catch { /* preglednik bez Permissions API-ja */ }
  return fallback;
}

type RunTrip = { tripId: string; line: string; type: Vehicle['type']; headsign: string; start: string; end: string; from: string; to: string };

/** Sve današnje vožnje voznog reda (npr. 161/1), i na drugim linijama; trenutna je istaknuta */
function RunSchedule({ tripId }: { tripId: string }) {
  const run = tripId.split('_')[2];
  const [trips, setTrips] = useState<RunTrip[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(`${API_ROOT}/zagreb/run/${encodeURIComponent(run)}`).then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then(result => setTrips(result.trips), () => setFailed(true));
  }, [run]);
  if (failed) return <p className="text-sm text-red-700">{t("Raspored voznog reda trenutačno nije dostupan.")}</p>;
  if (!trips) return <p className="text-sm text-slate-600">{t("Učitavam…")}</p>;
  if (!trips.length) return <p className="text-sm text-slate-600">{t("Za ovaj vozni red danas nema vožnji u voznom redu.")}</p>;
  const current = trips.findIndex(trip => trip.tripId === tripId);
  return <ol aria-label={t("Današnje vožnje voznog reda")} className="divide-y divide-slate-200 border border-slate-200">
    {trips.map((trip, index) => <li key={trip.tripId} aria-current={index === current ? 'true' : undefined}
      className={`flex items-center gap-2 px-2 py-1.5 text-sm ${index === current ? 'bg-amber-50 font-semibold' : current >= 0 && index < current ? 'text-slate-400' : ''}`}>
      <span className="tabular-nums w-24 shrink-0">{trip.start}–{trip.end}</span>
      <span className={`grid min-w-9 shrink-0 place-items-center px-1 text-xs font-bold text-white ${vehicleTypeColor(trip.type)}`}>{trip.line}</span>
      <span className="min-w-0 flex-1 truncate">{trip.from} → {trip.to}</span>
    </li>)}
  </ol>;
}

const delayMinutes = (seconds: number) => Math.max(1, Math.round(Math.abs(seconds) / 60));

/** "U ovo doba obično kasni 3 min. Danas 2 min više nego obično." iz zabilježene točnosti linije */
function usualDelayText(stats: LineStats | null) {
  if (!stats) return '';
  const parts: string[] = [];
  const usual = stats.hours.find(item => item.hour === stats.hour);
  if (usual && usual.samples >= 10) {
    parts.push(usual.avgDelay > 60 ? t("U ovo doba obično kasni {0} min.", delayMinutes(usual.avgDelay))
      : usual.avgDelay < -60 ? t("U ovo doba obično vozi {0} min ranije.", delayMinutes(usual.avgDelay))
      : t("U ovo doba obično vozi na vrijeme."));
  }
  if (stats.today && stats.week && stats.today.samples >= 10 && stats.week.samples > stats.today.samples) {
    const diff = stats.today.avgDelay - stats.week.avgDelay;
    parts.push(Math.abs(diff) < 45 ? t("Danas vozi kao i obično.")
      : diff > 0 ? t("Danas kasni {0} min više nego obično.", delayMinutes(diff)) : t("Danas kasni {0} min manje nego obično.", delayMinutes(diff)));
  }
  return parts.join(' ');
}

interface VehicleCardProps {
  vehicle: Vehicle;
  onClose: () => void;
  onViewProfile: () => void;
  onRequireLogin?: () => void;
  isFavoriteLine?: boolean;
  onToggleFavoriteLine?: () => void;
  /** Transitly Plus: otvara reprodukciju današnje vožnje ovog vozila */
  onReplay?: () => void;
  /** Zadnja poznata lokacija korisnika (ako ju je već tražio), za ponudu "Čini se da si u ovom vozilu" */
  userLocation?: [number, number];
}

export default function VehicleCard({ vehicle, onClose, onViewProfile, onRequireLogin, isFavoriteLine = false, onToggleFavoriteLine, onReplay, userLocation }: VehicleCardProps) {
  const { user } = useAuth();
  const [showReport, setShowReport] = useState(false);
  const [reason, setReason] = useState<'breakdown' | 'delay'>('breakdown');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  // Rijetko vozilo na liniji ide u kolekciju (samo prvi put)
  const [caught, setCaught] = useState(false);
  useEffect(() => {
    setCaught(Boolean(vehicle.rare && vehicle.zetId && vehicle.source === 'realtime' &&
      catchVehicle({ zetId: vehicle.zetId, type: vehicle.type, model: vehicle.model, line: vehicle.line })));
  }, [vehicle.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const usualText = usualDelayText(useLineStats(vehicle.line, vehicle.source === 'realtime' && !vehicle.id.startsWith('praha-')));

  // Link otvara kartu s ovim vozilom (App čita ?vozilo=ZET ID); u aplikaciji vodi na web-stranicu
  async function shareRide() {
    const url = `${isNativeApp() ? 'https://transitly.eu/' : window.location.origin + window.location.pathname}?vozilo=${encodeURIComponent(vehicle.zetId ?? '')}`;
    const text = t("{0} {1} prema {2}: prati vožnju uživo", vehicleTypeLabel(vehicle.type, t("Vozilo")), vehicle.line, vehicle.direction);
    try {
      if (navigator.share) { await navigator.share({ title: 'Transitly', text, url }); return; }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setMessage(t("Link je kopiran. Zalijepi ga u poruku."));
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setMessage(t("Link: {0}", url));
    }
  }
  const [reported, setReported] = useState(false);
  const lowFloor = vehicleLowFloor(vehicle);
  const runNumber = zetRunNumber(vehicle.tripId);
  const [showRun, setShowRun] = useState(false);
  const [riding, setRiding] = useState(false);
  // Ponuda "čini se da si u ovom vozilu" kad je korisnik blizu vozila; bilježi se tek na "Da"
  const [onBoard, setOnBoard] = useState(false);
  useEffect(() => {
    setOnBoard(false);
    if (!vehicle.zetId || vehicle.source !== 'realtime') return;
    const last = readRides()[0];
    if (last?.zetId === vehicle.zetId && Date.now() - last.at < 2 * 3600_000) return;
    let active = true;
    void quietLocation(userLocation).then(location => {
      if (active && location && distanceMeters(location[0], location[1], vehicle.lat, vehicle.lon) <= ON_BOARD_METERS) setOnBoard(true);
    });
    return () => { active = false; };
  }, [vehicle.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lineStatus = useLineStatus(vehicle.line, vehicle.source === 'realtime' && !isPrague);
  // ZET ID i model u kartici; model autobusa dolazi s popisa vozila (kao u punom profilu)
  const [busModel, setBusModel] = useState<string | null>(null);
  useEffect(() => {
    setBusModel(null);
    if (vehicle.type !== 'bus' || vehicle.model || vehicle.source !== 'realtime' || isPrague) return;
    const controller = new AbortController();
    api.getVehicleRegistration(vehicle.id, controller.signal).then(result => setBusModel(result.model), () => {});
    return () => controller.abort();
  }, [vehicle.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const model = vehicle.model || (vehicle.type === 'tram' ? vehicleTramModel(vehicle) : busModel);

  async function submitReport(event: FormEvent) {
    event.preventDefault();
    if (!user || !vehicle.tripId || submitting || reported) return;
    setSubmitting(true);
    setMessage('');
    try {
      const result = await reportVehicle(vehicle.id, vehicle.tripId, reason);
      setMessage(result.message);
      setReported(true);
      setShowReport(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("Slanje prijave nije uspjelo."));
    } finally {
      setSubmitting(false);
    }
  }
  const getSourceLabel = (source: string) => {
    if (source === 'demo') return t("Ogledni podaci");
    if (source === 'gtfs') return t("Raspored");
    if (source === 'realtime') return t("ZET · uživo");
    return source;
  };

  return (
    <div className="native-sheet-offset fixed bottom-0 left-0 right-0 z-[1000] max-h-[44dvh] overflow-y-auto rounded-t-2xl bg-white text-slate-900 shadow-2xl md:bottom-4 md:left-auto md:right-4 md:max-h-[80dvh] md:w-96 md:rounded-2xl">
      <div className="px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:px-4 md:pt-4 md:pb-4">
        <div className="mb-2 flex items-start justify-between gap-2 md:mb-3">
          <div>
            <div className="text-xs text-gray-500 uppercase tracking-wide">
              {vehicleTypeLabel(vehicle.type)}
            </div>
            <div className="text-lg font-bold leading-tight text-primary md:text-2xl">{t("Linija") + " "}{vehicle.line}{runNumber && <button type="button" aria-expanded={showRun} onClick={() => setShowRun(value => !value)}
              className="ml-2 text-sm font-semibold text-slate-600 underline decoration-dotted underline-offset-4 md:text-base">{t("Vozni red") + " "}{runNumber}</button>}</div>
            <p className="mt-0.5 text-sm font-medium leading-snug text-slate-700">{vehicle.direction}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
          {vehicle.zetId && <button type="button" onClick={() => void shareRide()} title={t("Podijeli vožnju")}
            className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-gray-600 hover:bg-slate-100">
            <Share2 size={18} aria-hidden="true" />{t("Podijeli")}
          </button>}
          {onToggleFavoriteLine && vehicle.line && (
            <button
              type="button"
              onClick={onToggleFavoriteLine}
              aria-pressed={isFavoriteLine}
              aria-label={isFavoriteLine ? t("Ukloni iz omiljenih") : t("Dodaj u omiljene")}
              title={isFavoriteLine ? t("Ukloni iz omiljenih") : t("Dodaj u omiljene")}
              className={`grid size-10 place-items-center rounded-lg ${isFavoriteLine ? 'bg-amber-400 text-black' : 'text-gray-600 hover:bg-slate-100'}`}
            >
              <svg className="size-6" viewBox="0 0 24 24" fill={isFavoriteLine ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.8L12 3.5z" /></svg>
            </button>
          )}
          <button
            onClick={onClose}
            aria-label={t("Zatvori")}
            className="grid size-10 shrink-0 place-items-center rounded-lg text-gray-600 hover:bg-slate-100"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          </div>
        </div>

        <div className="space-y-2 md:space-y-3">
          {vehicle.offRoute && <p role="status" className="border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">{t("Vozi izvan uobičajene trase. Moguć je obilazak, pa neke stanice možda preskače.")}</p>}
          {onBoard && !riding && <div role="status" className="flex flex-wrap items-center gap-2 border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <span className="min-w-0 flex-1 font-semibold">{t("Čini se da si u ovom vozilu. Zabilježiti vožnju?")}</span>
            <button type="button" onClick={() => {
              addRide({ zetId: vehicle.zetId!, type: vehicle.type, line: vehicle.line, direction: vehicle.direction, model: model ?? null, at: Date.now() });
              setRiding(true);
            }} className="min-h-9 bg-slate-900 px-3 font-semibold text-white">{t("Da")}</button>
            <button type="button" onClick={() => setOnBoard(false)} className="min-h-9 px-2 font-semibold underline">{t("Ne")}</button>
          </div>}
          <NextStops vehicle={vehicle} />
          {caught && <p role="status" className="border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">{t("Ulovio si rijetko vozilo! Dodano je u tvoju kolekciju (Transitly Plus → Kolekcija).")}</p>}
          {vehicle.rare && vehicle.zetId && <RareVehicleFollows vehicleId={vehicle.zetId} onRequireLogin={onRequireLogin} />}

          {showRun && vehicle.tripId && !isPrague && <RunSchedule tripId={vehicle.tripId} />}
          {vehicle.zetId && <p className="text-sm text-slate-700"><span className="font-semibold tabular-nums">ZET {vehicle.zetId}</span>{model && ` · ${model}`}</p>}
          {/* Većina voznog parka je niskopodna: oznaka samo kad vozilo nije potpuno niskopodno */}
          {lowFloor && lowFloor !== 'full' && (
            <div className={`flex items-center gap-2 text-sm ${lowFloor === 'none' ? 'text-slate-600' : 'text-green-700'}`}>
              <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="4" r="1.6" fill="currentColor" stroke="none" /><path d="M11 7.5v6h5l2.5 5" /><path d="M11 10.5h4.5" /><path d="M8.2 11.2a5 5 0 1 0 6.6 6.3" />
              </svg>
              {lowFloor === 'partial' ? t("Djelomično niskopodno (srednja vrata)") : t("Visokopodno vozilo (stepenice)")}
            </div>
          )}

          {vehicle.source === 'realtime' && vehicle.delaySeconds != null && (
            <div className="flex items-center gap-2 text-sm text-slate-700">{t("Kašnjenje") + ":"} <DelayBadge seconds={vehicle.delaySeconds} /></div>
          )}
          {usualText && <p className="text-sm text-slate-600">{usualText}</p>}
          {lineStatus && lineStatus.scheduled > 0 && <p className={`text-sm ${lineStatus.live < lineStatus.scheduled ? 'text-amber-800' : 'text-slate-600'}`}>
            {t("Na liniji {0} sada vozi {1} od {2} vozila po voznom redu.", vehicle.line, lineStatus.live, lineStatus.scheduled)}
          </p>}

          <p className="border-t border-gray-200 pt-2 text-xs text-gray-600">
            {getSourceLabel(vehicle.source)} · {relativeUpdateTime(vehicle.lastUpdate)}
          </p>

          <div className="flex flex-wrap items-stretch gap-2">
          {vehicle.source === 'realtime' && vehicle.tripId && vehicle.type !== 'unknown' && !reported && (user || onRequireLogin) &&
            (showReport && user ? <form onSubmit={submitReport} className="flex w-full flex-wrap items-end gap-2 border-t border-slate-200 pt-2">
              <label className="min-w-0 flex-1 text-xs font-medium text-slate-700">
                {t("Razlog prijave")}
                <select value={reason} onChange={event => setReason(event.target.value === 'delay' ? 'delay' : 'breakdown')}
                  className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-base" disabled={submitting}>
                  <option value="breakdown">{t("Kvar vozila")}</option>
                  <option value="delay">{t("Kašnjenje")}</option>
                </select>
              </label>
              <button type="submit" disabled={submitting} className="min-h-11 rounded-lg bg-[#102638] px-3 text-sm font-semibold text-white disabled:opacity-60">{submitting ? t("Šaljem…") : t("Pošalji prijavu")}</button>
              <button type="button" disabled={submitting} aria-label={t("Odustani")} onClick={() => { setShowReport(false); setMessage(''); }} className="min-h-11 px-2 text-sm underline">{t("Odustani")}</button>
            </form> : <button type="button" onClick={() => user ? setShowReport(true) : onRequireLogin?.()}
              className="min-h-10 flex-1 rounded-lg border border-slate-300 px-2 text-xs font-semibold md:text-sm">
              {user ? t("Prijavi problem") : t("Prijavi se za dojavu")}
            </button>)}
          <button
            onClick={onViewProfile}
            className="min-h-10 flex-1 rounded-lg bg-primary px-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 md:text-sm"
          >{t("Otvori puni profil")}</button>
          {onReplay && vehicle.zetId && <button type="button" onClick={onReplay}
            className="min-h-10 flex-1 rounded-lg border border-slate-300 px-2 text-xs font-semibold md:text-sm">{t("Reprodukcija vožnje")}</button>}
          {vehicle.zetId && <button type="button" disabled={riding} onClick={() => {
            addRide({ zetId: vehicle.zetId!, type: vehicle.type, line: vehicle.line, direction: vehicle.direction, model: model ?? null, at: Date.now() });
            setRiding(true);
          }} className="min-h-10 flex-1 rounded-lg border border-slate-300 px-2 text-xs font-semibold disabled:opacity-70 md:text-sm">
            {riding ? t("Zabilježeno u Moje vožnje") : t("Vozim se ovim")}
          </button>}
          </div>
          {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
        </div>
      </div>
    </div>
  );
}
