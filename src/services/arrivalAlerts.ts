import { useCallback, useEffect, useState } from 'react';
import { language, t } from './i18n';
import { API_ROOT, isNativeApp } from './platform';
import type { Departure } from '../types';

// Obavijest "vozilo stiže" preko Web Pusha: radi i kad je stranica zatvorena. Poslužitelj prati liniju na stanici
// i šalje jednu obavijest kad je vozilo zadani broj minuta daleko (vidi backend/services/arrivalAlerts.js).

export interface ArrivalWatch {
  id: string;
  stopId: string;
  stopName: string;
  route: string;
  tripId: string;
  direction: string | null;
  minutes: number;
  expiresAt: number;
}

export const ALERT_MINUTES = [2, 5, 10] as const;

export type PushSupport = 'supported' | 'ios-install' | 'unsupported';

/** iPhone podržava Web Push samo za stranicu dodanu na početni zaslon (iOS 16.4+). */
export function pushSupport(): PushSupport {
  if (isNativeApp() || typeof window === 'undefined') return 'unsupported';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !standalone ? 'ios-install' : 'unsupported';
  return 'supported';
}

const jsonHeaders = { 'Content-Type': 'application/json' };

export async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_ROOT}/push/${path}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || t("Obavijest nije postavljena. Pokušaj ponovno."));
  return data as T;
}

function base64UrlToBytes(value: string) {
  const padded = (value + '='.repeat((4 - value.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? navigator.serviceWorker.register('/sw.js');
}

/** Postojeća pretplata ovog preglednika (bez traženja dozvole), ako je ima. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported' || Notification.permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Traži dozvolu i pretplaćuje preglednik; ključ poslužitelja se uspoređuje da stara pretplata ne ostane neupotrebljiva. */
export async function subscribe(): Promise<PushSubscription> {
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') throw new Error(t("Obavijesti su blokirane u postavkama preglednika."));
  const keyResponse = await fetch(`${API_ROOT}/push/public-key`);
  if (!keyResponse.ok) throw new Error(t("Obavijesti trenutačno nisu dostupne."));
  const { publicKey } = await keyResponse.json() as { publicKey: string };
  const serverKey = base64UrlToBytes(publicKey);
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    const existingKey = existing.options.applicationServerKey;
    const same = existingKey && new Uint8Array(existingKey).every((byte, index) => byte === serverKey[index]);
    if (same) return existing;
    await existing.unsubscribe().catch(() => false);
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
}

export async function createArrivalWatch(stopId: string, stopName: string, departure: Departure, minutes: number) {
  const subscription = await subscribe();
  return post<{ watch: ArrivalWatch }>('watches', {
    subscription: subscription.toJSON(), stopId, stopName, tripId: departure.tripId, route: departure.route, direction: departure.direction,
    type: departure.type, minutes, language,
  });
}

export async function listArrivalWatches(): Promise<ArrivalWatch[]> {
  const subscription = await currentSubscription();
  if (!subscription) return [];
  return (await post<{ watches: ArrivalWatch[] }>('watches/list', { endpoint: subscription.endpoint })).watches;
}

export async function deleteArrivalWatch(id: string) {
  const subscription = await currentSubscription();
  if (subscription) await post('watches/delete', { endpoint: subscription.endpoint, id });
}

/** Praćenja ovog uređaja za stanicu; osvježava se kad obavijest stigne (praćenje tada nestaje i na poslužitelju). */
export function useArrivalWatches(stopId: string) {
  const [watches, setWatches] = useState<ArrivalWatch[]>([]);
  const refresh = useCallback(async () => {
    try { setWatches((await listArrivalWatches()).filter(watch => watch.stopId === stopId)); } catch { /* bez popisa zvona su prazna */ }
  }, [stopId]);
  useEffect(() => {
    if (pushSupport() !== 'supported') return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  return { watches, setWatches, refresh };
}
