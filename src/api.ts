import { Stop, City, VehicleResponse, VehicleProfile, VehicleHistoryDay, StopsResponse, RoutesResponse, StopDeparturesResponse, SystemStatus, TransitShape } from './types';
import { isZagreb, networkCityId } from './services/network';
import { API_ROOT } from './services/platform';
import { t } from './services/i18n';

/** One direction of a line: where it goes and its stops in order. */
export interface RouteDirection {
  headsign: string;
  stops: { id: string; name: string }[];
}

export interface AuthStatus {
  loginEnabled: boolean;
  registrationEnabled: boolean;
  authenticationActive: boolean;
}

// public/early.js već je počeo dohvaćati gradove i vozila dok se glavna skripta preuzimala; ovdje se ti odgovori koriste jednom
interface EarlyRequests { at: number; cities?: Promise<Response | null>; vehicles?: Promise<Response | null> }

async function fetchEarly(kind: 'cities' | 'vehicles', url: string) {
  const early = (window as unknown as { __transitlyEarly?: EarlyRequests }).__transitlyEarly;
  const pending = early?.[kind];
  if (early && pending && Date.now() - early.at < 30_000) {
    delete early[kind];
    const response = await pending;
    if (response?.ok) return response;
  }
  return fetch(url);
}

export const api = {
  async getAuthStatus(): Promise<AuthStatus> {
    const res = await fetch(`${API_ROOT}/auth/status`);
    if (!res.ok) throw new Error(t("Nije moguće učitati status prijave"));
    return res.json();
  },
  async getCities(): Promise<City[]> {
    const res = await fetchEarly('cities', `${API_ROOT}/cities`);
    if (!res.ok) throw new Error(t("Nije moguće učitati gradove"));
    return res.json();
  },

  async getVehicles(cityId: string): Promise<VehicleResponse> {
    const res = cityId === 'zagreb' ? await fetchEarly('vehicles', `${API_ROOT}/vehicles/${cityId}`) : await fetch(`${API_ROOT}/vehicles/${cityId}`);
    if (!res.ok) throw new Error(t("Nije moguće učitati vozila"));
    const answer: VehicleResponse = await res.json();
    return answer.predicted?.length ? { ...answer, vehicles: [...answer.vehicles, ...answer.predicted] } : answer;
  },

  async getStops(cityId: string): Promise<StopsResponse> {
    const res = await fetch(`${API_ROOT}/stops/${cityId}`);
    if (!res.ok) throw new Error(t("Nije moguće učitati stanice"));
    return res.json();
  },

  async getRoutes(cityId: string): Promise<RoutesResponse> {
    const res = await fetch(`${API_ROOT}/routes/${cityId}`);
    if (!res.ok) throw new Error(t("Nije moguće učitati linije"));
    return res.json();
  },

  async getShapes(cityId: string): Promise<{ shapes: TransitShape[]; status: 'loaded' | 'unavailable' }> {
    const res = await fetch(`${API_ROOT}/shapes/${cityId}`);
    if (!res.ok) throw new Error(t("Nije moguće učitati trase"));
    return res.json();
  },

  async getTripStops(cityId: string, tripId: string, signal?: AbortSignal): Promise<{ stops: Stop[] }> {
    const res = await fetch(`${API_ROOT}/${cityId}/trip/${encodeURIComponent(tripId)}/stops`, { signal });
    if (!res.ok) throw new Error(t("Nije moguće učitati stanice"));
    return res.json();
  },

  async getRouteStops(cityId: string, routeId: string, signal?: AbortSignal): Promise<{ directions: RouteDirection[] }> {
    const res = await fetch(`${API_ROOT}/${cityId}/route/${encodeURIComponent(routeId)}/stops`, { signal });
    if (!res.ok) throw new Error(t("Nije moguće učitati stanice"));
    return res.json();
  },

  async getStopDepartures(cityId: string, stopId: string): Promise<StopDeparturesResponse> {
    const res = await fetch(`${API_ROOT}/${cityId}/stop/${stopId}/departures`);
    if (!res.ok) throw new Error(t("Nije moguće učitati polaske sa stanice"));
    return res.json();
  },

  async getVehicleProfile(vehicleId: string, signal?: AbortSignal): Promise<VehicleProfile> {
    const res = await fetch(`${API_ROOT}/vehicle/${encodeURIComponent(vehicleId)}`, { signal });
    if (!res.ok) throw new Error(t("Nije moguće učitati profil vozila"));
    return res.json();
  },

  async hideJam(id: string, always: boolean): Promise<void> {
    const res = await fetch(`${API_ROOT}/auth/hidden-jams`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, always }) });
    if (!res.ok) throw new Error(t("Zastoj nije sakriven. Pokušaj ponovno."));
  },

  async getVehicleHistory(date: string, signal: AbortSignal): Promise<VehicleHistoryDay> {
    const params = new URLSearchParams({ ...(date && { date }), ...(!isZagreb && { city: networkCityId }) }).toString();
    const query = params ? `?${params}` : '';
    const res = await fetch(`${API_ROOT}/vehicle-history${query}`, { signal });
    if (!res.ok) throw new Error(t("Povijest vozila trenutačno nije dostupna."));
    return res.json();
  },

  async getVehicleFleet(zetId: string, signal: AbortSignal): Promise<{
    registrationNumber: string | null;
    depot: string | null;
    model: string | null;
  }> {
    const res = await fetch(`${API_ROOT}/vehicle-history/fleet/${encodeURIComponent(zetId)}${isZagreb ? '' : `?city=${networkCityId}`}`, { signal });
    if (!res.ok) throw new Error(t("Podaci o vozilu nisu dostupni."));
    return res.json();
  },

  async getVehicleRegistration(vehicleId: string, signal?: AbortSignal): Promise<{
    registrationNumber: string | null;
    depot: string | null;
    model: string | null;
    /** Samo Prag (Golemio) */
    operator?: string | null;
    airConditioned?: boolean | null;
    usbChargers?: boolean | null;
  }> {
    const res = await fetch(`${API_ROOT}/vehicle/${encodeURIComponent(vehicleId)}/registration`, { signal });
    if (!res.ok) throw new Error(t("Registracija nije dostupna."));
    return res.json();
  },

  async getSystemStatus(): Promise<SystemStatus> {
    const res = await fetch(`${API_ROOT}/system/status`);
    if (!res.ok) throw new Error(t("Nije moguće učitati status sustava"));
    return res.json();
  }
};
