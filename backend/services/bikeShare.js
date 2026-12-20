// Bajs Zagreb (nextbike): stanice javnih bicikala iz GBFS feeda, licenca CC0-1.0 (system_information.license_id).
// Poslužitelj dohvaća feed i šalje sažetak, jer stranica smije zvati samo vlastiti API (CSP).

const BASE = 'https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_hd/hr';
const INFO_TTL = 60 * 60_000;
const STATUS_TTL = 60_000;

/** Spaja station_information i station_status u [{ id, name, lat, lon, bikes, docks }] (samo stanice u radu). */
export function mergeStations(information, status) {
  const byId = new Map((status ?? []).map(entry => [String(entry.station_id), entry]));
  return (information ?? []).flatMap(station => {
    const live = byId.get(String(station.station_id));
    const lat = Number(station.lat), lon = Number(station.lon);
    if (!live || live.is_installed === false || live.is_renting === false || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    return [{
      id: String(station.station_id), name: String(station.name ?? '').slice(0, 120), lat, lon,
      bikes: Math.max(0, Number(live.num_bikes_available) || 0), docks: Math.max(0, Number(live.num_docks_available) || 0)
    }];
  });
}

async function getJson(file) {
  const response = await fetch(`${BASE}/${file}.json`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`nextbike ${file} ${response.status}`);
  return (await response.json())?.data?.stations ?? [];
}

let info = { at: 0, stations: null };
let result = { at: 0, payload: null };
let pending = null;

/** Zadnji poznati sažetak; ako feed ne odgovara, vraća stari (ili null). */
export async function bikeStations(now = Date.now()) {
  if (result.payload && now - result.at < STATUS_TTL) return result.payload;
  pending ??= (async () => {
    try {
      if (!info.stations || now - info.at > INFO_TTL) info = { at: now, stations: await getJson('station_information') };
      result = { at: now, payload: { stations: mergeStations(info.stations, await getJson('station_status')), updatedAt: now } };
    } catch (error) {
      console.error('[Bajs]', error.message);
    } finally { pending = null; }
    return result.payload;
  })();
  return pending;
}
