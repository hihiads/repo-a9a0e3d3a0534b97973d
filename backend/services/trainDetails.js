// Podaci o vlaku i vozilu koje HŽPP Live daje zasebnim upitima. Traže se tek kad netko otvori vlak,
// jedan po jedan, i pamte satima za sve korisnike, da izvor ne opterećujemo.
import { read as readSource } from './trains.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const MAX_ENTRIES = 800;
const MAX_WAITING = 40;
const PAUSE = MINUTE;

const text = (value, most = 80) => value === null || value === undefined ? null : String(value).slice(0, most);
const number = value => Number.isFinite(value) ? value : null;
const list = value => Array.isArray(value) ? value : [];
const link = value => /^https:\/\/www\.vagonweb\.cz\//.test(value) ? String(value).slice(0, 300) : null;

const compactStats = data => ({
  days: number(data.period?.days), from: text(data.period?.from), to: text(data.period?.to),
  runs: number(data.runs?.total), onTime: number(data.runs?.onTime), late: number(data.runs?.late), delayed: number(data.runs?.delayed), unknown: number(data.runs?.unknown),
  average: number(data.stats?.averageDelayMinutes), maximum: number(data.stats?.maximumDelayMinutes), punctuality: number(data.stats?.punctualityPercent), buses: number(data.stats?.busReplacements),
  daily: list(data.daily).slice(-31).map(day => ({ date: text(day.date), delay: number(day.allDelayMinutes) })),
  stations: list(data.stations).slice(0, 80).map(station => ({ name: text(station.entityName), average: number(station.averageDelayMinutes), maximum: number(station.maximumDelayMinutes) }))
});
const WEATHER = {
  temperature: 'temperatureC', feels: 'apparentTemperatureC', humidity: 'relativeHumidityPercent', chance: 'precipitationProbabilityPercent', rain: 'precipitationMm', snow: 'snowfallCm',
  wind: 'windSpeedKmh', direction: 'windDirectionDegrees', gust: 'windGustKmh', cloud: 'cloudCoverPercent'
};
const compactWeather = data => list(data.stops).slice(0, 80).filter(stop => stop.weather).map(stop => ({
  name: text(stop.entityName), icon: text(stop.weather.icon), at: text(stop.weather.validAt),
  ...Object.fromEntries(Object.entries(WEATHER).map(([key, field]) => [key, number(stop.weather[field])]))
}));
const compactCalendar = data => ({
  from: text(data.startDate), to: text(data.endDate),
  messages: [...new Set(list(data.trips).flatMap(trip => list(trip.operating?.messages)))].slice(0, 12).map(line => text(line, 1000))
});
const compactFormation = data => ({
  days: number(data.serviceDays), since: text(data.firstSeenAt), formations: number(data.distinctFormationCount),
  minimum: number(data.vehicleCount?.minimum), maximum: number(data.vehicleCount?.maximum), average: number(data.vehicleCount?.average)
});
const compactTrainSeries = data => list(data.series).slice(0, 12).map(({ group, metrics }) => ({ series: text(group?.name), percent: number(metrics?.presencePercent) }));
const compactTrain = data => ({ next: text(data.nextDepartureAt), vagonweb: link(data.vagonwebUrl) });
const compactHistory = data => list(data).map(ride => ({ date: text(ride.serviceDate), train: text(ride.trainNumber), category: text(ride.category), delay: number(ride.delayMinutes) }));
const compactVehicle = data => ({
  since: text(data.firstSeenAt), last: text(data.lastSeenAt), rides: number(data.appearanceCount), trains: number(data.distinctTrainNumbers), days: number(data.serviceDays)
});

/** Ugniježđeni opis -> ravna tablica "skupina.polje", bez praznih polja */
function flat(value, path = '') {
  return Object.fromEntries(Object.entries(value ?? {}).flatMap(([key, item]) => {
    if (item === null || item === undefined || key === 'image') return [];
    if (typeof item === 'object') return Array.isArray(item) ? [] : Object.entries(flat(item, `${path}${key}.`));
    return [[path + key, typeof item === 'boolean' ? item : text(item, 300)]];
  }));
}
const compactGroups = data => list(data).map(group => {
  const { vehicleType, family, manufacturer, productionYears, seats, firstClassSeats, secondClassSeats, maximumSpeedKmh, lengthMeters, bogieType, brakeType } = group.specifications ?? {};
  return {
    id: text(group.id), series: text(group.series), look: text(group.image)?.split('/').pop(), name: text(group.name), country: text(group.country), operator: text(group.operator), units: number(group.unitCount),
    // Isti nazivi kao u opširnom opisu serije, koji postoji samo za domaća vozila
    specs: flat({
      vehicleType, family, manufacturing: { builder: manufacturer, constructionYears: productionYears }, dimensions: { length: lengthMeters && `${lengthMeters} m` },
      performance: { maxSpeed: maximumSpeedKmh && `${maximumSpeedKmh} km/h` }, runningGear: { bogieType }, brakes: { pneumaticBrakeType: brakeType }, capacity: { seats, firstClassSeats, secondClassSeats }
    })
  };
});
const compactPassenger = data => list(data).map(item => ({ id: text(item.seriesId), group: text(item.vehicleSeriesId) }));
const compactVariants = data => Object.fromEntries(list(data.variants).map(variant => [variant.vehicleSeriesId, flat(variant.specifications)]));

export function createTrainDetails({ read = readSource, gap = 250, clock = Date.now } = {}) {
  const cache = new Map();
  let last = Promise.resolve(), waiting = 0, pausedUntil = 0;

  const ask = path => {
    if (waiting >= MAX_WAITING) return Promise.reject(new Error('previše upita na čekanju'));
    waiting++;
    const job = last.then(async () => {
      if (clock() < pausedUntil) throw new Error('stanka nakon greške');
      try { return await read(path); } catch (error) {
        if (error.status === 404) return null;
        pausedUntil = clock() + PAUSE;
        console.error('[Vlakovi] detalji', error.message);
        throw error;
      }
    }).finally(() => { waiting--; });
    last = job.catch(() => {}).then(() => new Promise(resolve => { setTimeout(resolve, gap); }));
    return job;
  };

  /** null znači da podatka nema ili ga izvor trenutačno ne daje; to pamtimo samo minutu */
  const get = (path, ttl, compact) => {
    const kept = cache.get(path);
    if (kept && kept.until > clock()) return kept.value;
    const entry = { until: clock() + ttl, value: null };
    entry.value = ask(path).then(body => body?.data ? compact(body.data) : null).catch(() => { entry.until = clock() + PAUSE; return null; });
    cache.delete(path); cache.set(path, entry);
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
    return entry.value;
  };

  async function describe({ series, look }) {
    const groups = await get('/vehicle-series', 24 * HOUR, compactGroups) ?? [];
    const same = groups.filter(group => group.series === series), group = same.find(item => item.look === look) ?? same[0];
    if (!group) return null;
    const passenger = (await get('/passenger-series', 7 * 24 * HOUR, compactPassenger) ?? []).find(item => item.group === group.id);
    const more = passenger ? await get(`/passenger-series/${encodeURIComponent(passenger.id)}`, 7 * 24 * HOUR, compactVariants) : null;
    const { name, country, operator, units, specs } = group;
    return { name, country, operator, units, specs: { ...specs, ...more?.[group.id] } };
  }

  return {
    async train({ id, number: trainNumber }) {
      const name = encodeURIComponent(trainNumber);
      const [weather, stats, formation, series, calendar, more] = await Promise.all([
        get(`/runs/${encodeURIComponent(id)}/weather`, 45 * MINUTE, compactWeather),
        get(`/trains/${name}/stats`, 12 * HOUR, compactStats),
        get(`/compositions/${name}/stats`, 12 * HOUR, compactFormation),
        get(`/trains/${name}/vehicle-series`, 12 * HOUR, compactTrainSeries),
        get(`/trains/${name}/calendar`, 24 * HOUR, compactCalendar),
        get(`/trains/${name}`, 12 * HOUR, compactTrain)
      ]);
      return { weather, stats, formation, series, calendar, ...more };
    },
    async vehicle(vehicle) {
      const uic = encodeURIComponent(vehicle.number);
      const [group, stats, history] = await Promise.all([
        describe(vehicle),
        get(`/vehicles/${uic}/stats`, 24 * HOUR, compactVehicle),
        get(`/vehicles/${uic}/history?limit=10`, 6 * HOUR, compactHistory)
      ]);
      return { group, stats, history };
    }
  };
}
