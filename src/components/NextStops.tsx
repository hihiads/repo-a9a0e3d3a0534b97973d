import { useEffect, useState } from 'react';
import { api } from '../api';
import { locale, t } from '../services/i18n';
import type { Vehicle, VehicleProfile } from '../types';

type ProfileStop = VehicleProfile['stops'][number];

/** "za 3 min", "sada" ili sat dolaska kad je dalje od sat vremena */
export function etaLabel(eta: number, now = Date.now()) {
  const minutes = Math.round((eta - now) / 60_000);
  if (minutes <= 0) return t("sada");
  if (minutes < 60) return t("{0} min", minutes);
  return new Date(eta).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export function etaClock(eta: number) {
  return new Date(eta).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/** Sljedeće stanice odabranog vozila i za koliko stiže na njih; osvježava se svakih 15 s dok je kartica otvorena. */
export default function NextStops({ vehicle, count = 3 }: { vehicle: Vehicle; count?: number }) {
  const [stops, setStops] = useState<ProfileStop[] | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (vehicle.source === 'demo' || !vehicle.tripId) return;
    const controller = new AbortController();
    let timer = 0;
    setStops(null);
    async function refresh() {
      try {
        const profile = await api.getVehicleProfile(vehicle.id, controller.signal);
        if (!controller.signal.aborted) { setStops(profile.stops); setNow(Date.now()); }
      } catch { /* zadržava zadnje stanje; kartica i bez ovoga radi */ }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 15_000);
    }
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [vehicle.id, vehicle.tripId, vehicle.source]);

  const next = (stops ?? []).filter(stop => (stop.status === 'current' || stop.status === 'upcoming') && stop.etaSource !== 'skipped').slice(0, count);
  if (!next.length) return null;
  const last = stops![stops!.length - 1];
  const live = next.some(stop => stop.etaSource === 'live');

  return (
    <section aria-label={t("Sljedeće stanice")} className="rounded-xl bg-slate-50 px-3 py-2">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">{t("Sljedeće stanice")}</h3>
        <span className="text-[11px] text-slate-600">{live ? t("uživo") : vehicle.source === 'gtfs' ? t("po voznom redu") : t("procjena")}</span>
      </div>
      <ol className="space-y-1">
        {next.map(stop => (
          <li key={`${stop.sequence}:${stop.id}`} className="flex items-baseline justify-between gap-3 text-sm">
            <span className={`min-w-0 truncate ${stop.status === 'current' ? 'font-bold text-teal-800' : 'font-medium text-slate-900'}`}>{stop.name}</span>
            <span className="shrink-0 tabular-nums font-semibold text-slate-900" title={stop.eta ? etaClock(stop.eta) : undefined}>
              {stop.status === 'current' ? t("na stanici") : stop.eta ? `${stop.etaSource === 'live' ? '' : '≈ '}${etaLabel(stop.eta, now)}` : '—'}
            </span>
          </li>
        ))}
      </ol>
      {last && !next.includes(last) && <p className="mt-1 truncate text-[11px] text-slate-600">{t("Završna: {0}", last.name)}{last.eta ? ` · ${etaClock(last.eta)}` : ''}</p>}
    </section>
  );
}
