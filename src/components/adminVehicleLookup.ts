import { useEffect, useRef, useState } from 'react';
import { zetTramModel, zetTramNumber } from '../services/zetTramModel';
import { API_ROOT } from '../services/platform';
import type { AdminRequest } from './AdminDashboard';

export interface VehicleLookup {
  type: 'bus' | 'tram';
  garageNumber: string;
  model: string;
  source: string;
}
type Fields = Omit<VehicleLookup, 'type'>;
const fields = ['garageNumber', 'model', 'source'] as const;

/** Every vehicle that uses this ZET ID: a tram from the model ranges, a bus from the forum fleet list. */
export async function lookupVehicle(request: AdminRequest, id: string, signal?: AbortSignal) {
  const found: VehicleLookup[] = [];
  // Trams are "10" + garage number (10482), so a bare 482 is only ever a bus.
  const tramModel = zetTramModel(id);
  if (tramModel) found.push({ type: 'tram', model: tramModel, source: '', garageNumber: String(zetTramNumber(id)) });
  const { bus } = await request<{ bus: Fields | null }>(`/vehicle-lookup/${id}`, { signal }).catch(() => ({ bus: null }));
  if (bus) found.push({ type: 'bus', garageNumber: bus.garageNumber, model: bus.model ?? '', source: bus.source });
  return found;
}

/** An Autotrolej bus by its garage number, from the public fleet list. */
export async function lookupRijekaBus(_request: AdminRequest, id: string, signal?: AbortSignal): Promise<VehicleLookup[]> {
  const bus: { model: string | null } = await fetch(`${API_ROOT}/vehicle-history/fleet/${id}?city=rijeka`, { signal }).then(response => response.json()).catch(() => ({ model: null }));
  return bus.model ? [{ type: 'bus', garageNumber: id, model: bus.model, source: '' }] : [];
}

/** One match is used as is; when several match, only the preferred type is used. */
export function pickVehicle(found: VehicleLookup[], preferredType?: string) {
  return found.find(item => item.type === preferredType) ?? (found.length === 1 ? found[0] : undefined);
}

/**
 * The fields to change: only those still empty or holding the previous autofilled value.
 * An autofilled value the new vehicle lacks is cleared, so a bus's forum link never stays on a tram.
 */
export function autofillFields(found: VehicleLookup, current: Partial<Fields>, previous: Partial<Fields>) {
  const next: Partial<VehicleLookup> = { type: found.type };
  for (const key of fields) {
    if (found[key] ? !current[key] || current[key] === previous[key] : current[key] && current[key] === previous[key]) {
      next[key] = found[key];
    }
  }
  return next;
}

/**
 * Looks up a typed ZET ID and fills the form with the garage number, model and source.
 * Anything typed by hand is kept. `notFound` is true when no tram or bus uses the typed ID.
 */
export function useVehicleAutofill(request: AdminRequest, pick: (found: VehicleLookup[]) => VehicleLookup | undefined,
  apply: (fill: (current: Partial<Fields>) => Partial<VehicleLookup>, found: VehicleLookup) => void) {
  const filled = useRef<Partial<Fields>>({});
  const timer = useRef<number>();
  const active = useRef<AbortController>();
  const [notFound, setNotFound] = useState(false);
  const latest = useRef({ pick, apply });
  latest.current = { pick, apply };

  useEffect(() => () => { window.clearTimeout(timer.current); active.current?.abort(); }, []);

  const autofill = (id: string, lookup = lookupVehicle) => {
    window.clearTimeout(timer.current);
    active.current?.abort();
    setNotFound(false);
    if (!/^\d{1,8}$/.test(id)) return;
    timer.current = window.setTimeout(async () => {
      const controller = new AbortController();
      active.current = controller;
      const all = await lookup(request, id, controller.signal);
      if (controller.signal.aborted) return;
      setNotFound(!all.length);
      const found = latest.current.pick(all);
      if (!found) return;
      const previous = filled.current;
      filled.current = { garageNumber: found.garageNumber, model: found.model, source: found.source };
      latest.current.apply(current => autofillFields(found, current, previous), found);
    }, 400);
  };
  return [autofill, notFound] as const;
}
