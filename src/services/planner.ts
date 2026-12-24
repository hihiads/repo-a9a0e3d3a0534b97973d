import { API_ROOT, isNativeApp } from './platform';
import { language, locale, t } from './i18n';
import { currentSubscription, post, subscribe } from './arrivalAlerts';

export interface Place { name: string; lat: number; lon: number; kind?: string; near?: string }
export interface WalkLeg { kind: 'walk'; meters: number; seconds: number }
export interface RideLeg {
  kind: 'ride'; line: string; type: 'tram' | 'bus' | 'trolleybus' | 'train'; headsign: string; tripId: string;
  from: Place & { id: string }; to: Place & { id: string };
  departAt: number; arriveAt: number; scheduledDepartAt: number;
  /** Kašnjenje uživo; null kad vožnja još nema podatke uživo */
  delaySeconds: number | null; usualDelaySeconds: number | null;
  stops: string[]; tightTransfer: boolean; next: number[];
}
export interface Journey { leaveAt: number; arriveAt: number; transfers: number; walkMeters: number; legs: (WalkLeg | RideLeg)[] }
export interface PlanResult { journeys: Journey[]; walk: { meters: number; seconds: number } | null; live: boolean }
export type PlanMode = 'now' | 'depart' | 'arrive';
/** `at` je zagrebačko vrijeme "YYYY-MM-DDTHH:MM" (vrijednost polja datetime-local) */
export interface PlanDraft { from: Place | null; to: Place | null; mode: PlanMode; at: string }
export interface LeaveAlert { id: string; name: string; arriveBy: string; days: number[]; date: string | null }

const zagreb = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short', timeStyle: 'short' });
export const zagrebInput = (time: number) => zagreb.format(time).replace(' ', 'T');
const clockFormat = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const clock = (time: number) => clockFormat.format(time);
export const emptyDraft = (): PlanDraft => ({ from: null, to: null, mode: 'now', at: zagrebInput(Date.now() + 60 * 60_000) });

export async function searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const response = await fetch(`${API_ROOT}/places?q=${encodeURIComponent(query)}`, { signal });
  return response.ok ? (await response.json()).places : [];
}

export async function fetchPlan(draft: PlanDraft, signal: AbortSignal): Promise<PlanResult> {
  const point = (place: Place) => ({ lat: place.lat, lon: place.lon });
  const response = await fetch(`${API_ROOT}/plan`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ from: point(draft.from!), to: point(draft.to!), mode: draft.mode, ...(draft.mode === 'now' ? {} : { at: draft.at }) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(response.status === 400 ? t("Planer radi za Zagreb i okolicu. Provjeri polazište i odredište.")
      : response.status === 503 ? t("Vozni red se učitava. Pokušaj za minutu.") : t("Put trenutačno nije moguće izračunati."));
  }
  return data;
}

// Dom, posao ili škola i zadnja odredišta: samo na ovom uređaju
const SAVED_KEY = 'transit-places';
export interface SavedPlaces { home?: Place; work?: Place; recent: Place[] }
export function readPlaces(): SavedPlaces {
  try {
    const value = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '{}');
    return { ...value, recent: Array.isArray(value.recent) ? value.recent : [] };
  } catch { return { recent: [] }; }
}
export function writePlaces(places: SavedPlaces) {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(places)); } catch { /* vrijedi do zatvaranja */ }
}
export const samePlace = (a: Place | null | undefined, b: Place | null | undefined) => Boolean(a && b && a.lat === b.lat && a.lon === b.lon);

export const alertsAvailable = () => !isNativeApp();
export async function createLeaveAlert(draft: { from: Place; to: Place; arriveBy: string; days: number[]; date: string }) {
  const subscription = await subscribe();
  return (await post<{ alert: LeaveAlert }>('leave-alerts', { subscription: subscription.toJSON(), from: draft.from, to: draft.to, name: draft.to.name,
    arriveBy: draft.arriveBy, days: draft.days, date: draft.date, language })).alert;
}
export async function listLeaveAlerts(): Promise<LeaveAlert[]> {
  const subscription = await currentSubscription();
  return subscription ? (await post<{ alerts: LeaveAlert[] }>('leave-alerts/list', { endpoint: subscription.endpoint })).alerts : [];
}
export async function deleteLeaveAlert(id: string) {
  const subscription = await currentSubscription();
  if (subscription) await post('leave-alerts/delete', { endpoint: subscription.endpoint, id });
}
