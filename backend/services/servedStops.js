// Stajališta koja imaju barem jedan polazak u voznom redu u idućih nekoliko dana.
// Stajalište bez ijedne vožnje, ili samo s vožnjama servisa koji se više ne voze, ne prikazuje se.

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const SERVED_HORIZON_DAYS = 14;

const pad = value => String(value).padStart(2, '0');

function dateKey(ms) {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

/**
 * Servisi (service_id) koji se voze barem jedan dan u razdoblju [today, today + days).
 * Isto pravilo kao pri računanju polazaka: calendar (raspon datuma + dan u tjednu),
 * zatim izuzeci iz calendar_dates (1 dodaje servis, 2 ga uklanja za taj dan).
 */
export function servicesRunningWithin(calendar, calendarDates, today, days = SERVED_HORIZON_DAYS) {
  const exceptionsByDate = new Map();
  for (const row of calendarDates) {
    const key = String(row.date);
    if (!exceptionsByDate.has(key)) exceptionsByDate.set(key, []);
    exceptionsByDate.get(key).push(row);
  }
  const running = new Set();
  const start = Date.UTC(today.year, today.month - 1, today.day);
  for (let offset = 0; offset < days; offset++) {
    const ms = start + offset * 86400000;
    const key = dateKey(ms);
    const weekday = WEEKDAYS[new Date(ms).getUTCDay()];
    const active = new Set();
    for (const service of calendar) {
      if (key >= String(service.start_date) && key <= String(service.end_date) && String(service[weekday]) === '1') {
        active.add(String(service.service_id));
      }
    }
    for (const row of exceptionsByDate.get(key) ?? []) {
      if (String(row.exception_type) === '1') active.add(String(row.service_id));
      else active.delete(String(row.service_id));
    }
    for (const id of active) running.add(id);
  }
  return running;
}

/** Kalendar i vožnje koje mogu voziti od jučer do `days` dana unaprijed (servisi samo iz calendar_dates ostaju). */
export function withinHorizon({ calendar, trips }, today, days) {
  const start = Date.UTC(today.year, today.month - 1, today.day);
  const from = dateKey(start - 86400000), to = dateKey(start + days * 86400000);
  const kept = calendar.filter(service => String(service.end_date) >= from && String(service.start_date) <= to);
  const dropped = new Set(calendar.map(service => String(service.service_id)));
  for (const service of kept) dropped.delete(String(service.service_id));
  return { calendar: kept, trips: trips.filter(trip => !dropped.has(String(trip.service_id))) };
}

/**
 * ID-jevi stajališta s barem jednom vožnjom koja se vozi u idućih `days` dana.
 * `data` je GTFS u memoriji: stops, trips, calendar, calendarDates te stopTimesByStop
 * (Map stop_id -> [tripIndex, sekunde, sequence, ...]) ili stopTimes (lista redaka).
 */
export function servedStopIds(data, today, days = SERVED_HORIZON_DAYS) {
  const running = servicesRunningWithin(data.calendar, data.calendarDates, today, days);
  const ids = new Set();
  if (data.stopTimesByStop instanceof Map) {
    for (const [stopId, entries] of data.stopTimesByStop) {
      for (let index = 0; index < entries.length; index += 3) {
        const trip = data.trips[entries[index]];
        if (trip && running.has(String(trip.service_id))) { ids.add(String(stopId)); break; }
      }
    }
  } else {
    const tripsById = new Map(data.trips.map(trip => [String(trip.trip_id), trip]));
    for (const row of data.stopTimes) {
      const trip = tripsById.get(String(row.trip_id));
      if (trip && running.has(String(trip.service_id))) ids.add(String(row.stop_id));
    }
  }
  return ids;
}

const servedCache = new WeakMap();
/**
 * servedStopIds za danas, izračunat jednom po danu i voznom redu.
 * stopTimes u ključu: zahtjev dok se vozni red još učitava ne smije zaključati prazan popis do sutra.
 */
export function cachedServedStopIds(data, today) {
  const todayKey = `${today.year}${String(today.month).padStart(2, '0')}${String(today.day).padStart(2, '0')}`;
  const cached = servedCache.get(data.stops);
  if (cached?.todayKey === todayKey && cached.trips === data.trips && cached.stopTimes === data.stopTimesByStop) return cached.ids;
  const ids = servedStopIds(data, today);
  servedCache.set(data.stops, { todayKey, trips: data.trips, stopTimes: data.stopTimesByStop, ids });
  return ids;
}
