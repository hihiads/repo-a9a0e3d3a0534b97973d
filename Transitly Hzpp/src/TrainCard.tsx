import { useState, type ReactNode } from 'react';
import { language, locale, t } from '../../src/services/i18n';
import { API_ORIGIN } from '../../src/services/platform';
import { specRows } from './trainSpecs';

type Stop = {
  name: string; at: number | null; passed: boolean; bus: boolean;
  arrival: number | null; departure: number | null; plannedArrival: number | null; plannedDeparture: number | null;
};
type Car = { number: string; name: string; series: string; type: string; others: string[]; from: string | null; to: string | null };
export type Train = {
  id: string; number: string; category: string; from: string; to: string;
  lat: number; lon: number; bearing: number | null; moving: boolean; delay: number | null;
  ahead: number; path: string | null; cars: string[]; stops: Stop[];
  state: string; speed: number | null; leg: { from: string | null; to: string | null; left: number | null }; progress: number | null; unsure: boolean; date: string;
  through: { name: string; position: string }[]; station: string | null; departed: number | false | null; finished: number | null;
  seen: { delay: number | null; position: number | null; vehicles: number | null; missingSince: number | null };
  vehicles: Car[];
  works: { title: string; from: string; to: string; bus: boolean; stations: string[]; texts: string[] }[];
  buses: { stations: string[]; numbers: string[]; hr: string; en: string }[];
};
type Weather = { name: string; icon: string | null; at: string | null } & Record<'temperature' | 'feels' | 'humidity' | 'chance' | 'rain' | 'snow' | 'wind' | 'direction' | 'gust' | 'cloud', number | null>;
type Details = {
  weather: Weather[] | null;
  stats: {
    days: number | null; runs: number | null; onTime: number | null; late: number | null; delayed: number | null; unknown: number | null; average: number | null; maximum: number | null; punctuality: number | null; buses: number | null;
    daily: { date: string; delay: number | null }[]; stations: { name: string; average: number | null; maximum: number | null }[];
  } | null;
  formation: { days: number | null; since: string | null; formations: number | null; minimum: number | null; maximum: number | null; average: number | null } | null;
  series: { series: string; percent: number | null }[] | null;
  calendar: { from: string | null; to: string | null; messages: string[] } | null;
  next?: string | null; vagonweb?: string | null;
};
type VehicleDetails = {
  group: { name: string; country: string | null; operator: string | null; units: number | null; specs: Record<string, string | boolean> } | null;
  stats: { since: string | null; last: string | null; rides: number | null; trains: number | null; days: number | null } | null;
  history: { date: string; train: string; category: string | null; delay: number | null }[] | null;
};

export const clock = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zagreb', day: 'numeric', month: 'numeric', year: 'numeric' });
const moment = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zagreb', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
/** Samo dan: vremena bez zone (radovi) inače bi prešla u idući dan */
const dayText = (value: string | null) => { const date = new Date((value ?? '').slice(0, 10)); return Number.isNaN(date.getTime()) ? '' : day.format(date); };

export const trainName = (train: Pick<Train, 'category' | 'number'>) => `${train.category === 'P' ? '' : `${train.category} `}${train.number}`.trim();
export function delayLabel(delay: number | null) {
  return delay === null ? t("Kašnjenje nije poznato") : delay > 0 ? t("Kasni {0} min", delay) : t("Na vrijeme");
}

const CATEGORIES: Record<string, string> = { P: t("Putnički vlak"), B: t("Brzi vlak"), UB: t("Ubrzani vlak"), IC: 'InterCity', EN: 'EuroNight', EC: 'EuroCity', NJ: 'Nightjet' };
const TYPES: Record<string, string> = {
  electricLocomotive: t("električna lokomotiva"), dieselLocomotive: t("dizelska lokomotiva"), dieselShuntingEngine: t("dizelska manevarka"), electricShuntingEngine: t("električna manevarka"), passengerVehicle: t("putnički vagon"),
  electricMotorUnit: t("elektromotorni vlak"), electricMultipleUnit: t("elektromotorni vlak"), highSpeedElectricMultipleUnit: t("elektromotorni vlak"), dieselMotorUnit: t("dizelski motorni vlak"), dieselMultipleUnit: t("dizelski motorni vlak"),
  electroDieselMotorUnit: t("elektrodizelski vlak"), batteryMotorUnit: t("baterijski vlak"), batteryElectricMotorUnit: t("baterijsko-električni vlak"), freightOrServiceWagon: t("službeni vagon"), specializedTrailer: t("prikolica"), specialVehicle: t("posebno vozilo")
};
const SKY: Record<string, string> = {
  clear: t("vedro"), mostlyClear: t("pretežno vedro"), partlyCloudy: t("djelomice oblačno"), cloudy: t("oblačno"), fog: t("magla"), drizzle: t("rosulja"), freezingDrizzle: t("ledena rosulja"), rain: t("kiša"), freezingRain: t("ledena kiša"),
  snow: t("snijeg"), snowGrains: t("zrnati snijeg"), rainShowers: t("pljuskovi"), snowShowers: t("snježni pljuskovi"), thunderstorm: t("grmljavina"), thunderstormHail: t("grmljavina s tučom")
};
const WINDS = [t("S"), t("SI"), t("I"), t("JI"), t("J"), t("JZ"), t("Z"), t("SZ")];

function stateText({ state, speed, station }: Train) {
  if (state === 'replacement_bus') return t("Vozi zamjenski autobus");
  if (state === 'stopped') return station ? t("Stoji u stanici {0}", station) : t("Stoji");
  return state === 'moving' && speed ? t("Vozi oko {0} km/h", speed) : '';
}
function weatherText({ at, temperature, feels, chance, rain, snow, wind, direction, gust, humidity, cloud }: Weather) {
  return [
    at && t("za {0}", clock.format(new Date(at))), feels !== null && feels !== temperature && t("osjeća se {0} °C", decimal.format(feels)),
    chance !== null && t("vjerojatnost oborina {0} %", chance), rain ? t("oborine {0} mm", decimal.format(rain)) : '', snow ? t("snijeg {0} cm", decimal.format(snow)) : '',
    wind !== null && `${t("vjetar {0} km/h", decimal.format(wind))}${direction === null ? '' : ` ${WINDS[Math.round(direction / 45) % 8]}`}`, gust !== null && t("udari {0} km/h", decimal.format(gust)),
    humidity !== null && t("vlaga {0} %", humidity), cloud !== null && t("naoblaka {0} %", cloud)
  ].filter(Boolean).join(' · ');
}

/** Dodatni podaci traže se tek kad se otvori prva sekcija kojoj trebaju */
function useOnce<T>(path: string) {
  const [state, setState] = useState<{ data?: T; status: 'idle' | 'loading' | 'failed' | 'ready' }>({ status: 'idle' });
  const load = async () => {
    if (state.status === 'loading' || state.status === 'ready') return;
    setState({ status: 'loading' });
    try {
      const response = await fetch(`${API_ORIGIN}/api/trains/${path}`);
      if (!response.ok) throw new Error(String(response.status));
      setState({ status: 'ready', data: await response.json() });
    } catch { setState({ status: 'failed' }); }
  };
  return { ...state, load };
}

function Section({ title, onOpen, warn, children }: { title: string; onOpen?: () => void; warn?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className={warn ? 'warn' : undefined} onToggle={event => { setOpen(event.currentTarget.open); if (event.currentTarget.open) onOpen?.(); event.stopPropagation(); }}>
    <summary>{title}</summary>{open && <div>{children}</div>}
  </details>;
}
const Rows = ({ rows }: { rows: (readonly [string, ReactNode] | false)[] }) => <dl>{rows.filter(row => row !== false).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
const known = (name: string, value: number | null | undefined, unit = '') => value !== null && value !== undefined && [name, `${decimal.format(value)}${unit}`] as const;

function StopTimes({ stop }: { stop: Stop }) {
  const time = (planned: number | null, expected: number | null) => {
    if (!expected && !planned) return null;
    const now = clock.format((expected ?? planned)!), before = planned ? clock.format(planned) : now;
    return <>{before !== now && <s aria-label={t("po voznom redu {0}", before)}>{before}</s>} {now}</>;
  };
  const arrival = time(stop.plannedArrival, stop.arrival), departure = time(stop.plannedDeparture, stop.departure);
  const waits = stop.arrival && stop.departure && clock.format(stop.arrival) !== clock.format(stop.departure);
  return <b>{!arrival && !departure ? '—' : waits ? <>{arrival} – {departure}</> : arrival ?? departure}</b>;
}
const Stops = ({ stops }: { stops: Stop[] }) => <ol>{stops.map((stop, index) => <li key={`${stop.name}-${index}`}><span>{stop.name}{stop.bus && ` (${t("autobus")})`}</span><StopTimes stop={stop} /></li>)}</ol>;

/** HŽPP-ov opis autobusnog voznog reda: jedan redak po stanici, naziv i vrijeme odvojeni tabulatorom */
const BusTimes = ({ text }: { text: string }) => <ol>{text.split('\n').filter(line => line.trim()).map((line, index) => { const [name, ...time] = line.split('\t'); return <li key={index}><span>{name}</span><b>{time.join(' ')}</b></li>; })}</ol>;

function Vehicle({ car, train }: { car: Car; train: Train }) {
  const { data, status, load } = useOnce<VehicleDetails>(`vehicles/${encodeURIComponent(car.number)}`);
  const partly = car.from && car.to && (car.from !== train.from || car.to !== train.to);
  return <Section title={`${car.name || car.series}${TYPES[car.type] ? ` · ${TYPES[car.type]}` : ''}`} onOpen={car.number ? () => void load() : undefined}>
    <Rows rows={[
      !!car.number && [t("Broj vozila"), car.number] as const, !!car.others.length && [t("Ostali brojevi"), car.others.join(', ')] as const, !!car.series && [t("Serija"), car.series] as const,
      !!partly && [t("Vozi na dionici"), `${car.from} – ${car.to}`] as const,
      !!data?.group?.operator && [t("Prijevoznik"), `${data.group.operator}${data.group.country ? ` (${data.group.country})` : ''}`] as const, known(t("Vozila u seriji"), data?.group?.units),
      known(t("Zabilježenih vožnji"), data?.stats?.rides), known(t("Na različitim vlakovima"), data?.stats?.trains), known(t("Dana u prometu"), data?.stats?.days),
      !!data?.stats?.since && [t("Prvi put zabilježeno"), dayText(data.stats.since)] as const, !!data?.stats?.last && [t("Zadnji put zabilježeno"), dayText(data.stats.last)] as const
    ]} />
    <Status status={status} />
    {specRows(data?.group?.specs ?? {}).map(({ title, rows }) => <div key={title}><h3>{title}</h3><Rows rows={rows} /></div>)}
    {!!data?.history?.length && <><h3>{t("Zadnje vožnje vozila")}</h3><ol>{data.history.map((ride, index) => <li key={index}><span>{dayText(ride.date)} · {trainName({ category: ride.category ?? '', number: ride.train })}</span><b>{ride.delay === null ? '' : delayLabel(ride.delay)}</b></li>)}</ol></>}
  </Section>;
}

const Status = ({ status, empty }: { status: string; empty?: boolean }) => status === 'loading' ? <p role="status">{t("Učitavam…")}</p>
  : status === 'failed' || (status === 'ready' && empty) ? <p role="status">{t("Podaci trenutačno nisu dostupni.")}</p> : null;

export default function TrainCard({ train, onClose, children }: { train: Train; onClose: () => void; children?: ReactNode }) {
  const { data, status, load } = useOnce<Details>(`details/${encodeURIComponent(train.id)}`);
  const open = () => void load();
  const { leg, seen, stops, works, buses, vehicles } = train, passed = stops.filter(stop => stop.passed), stats = data?.stats, formation = data?.formation;
  const state = stateText(train), worst = Math.max(1, ...(stats?.daily ?? []).map(({ delay }) => delay ?? 0));

  return <article className="train-card" aria-label={`${t("Vlak")} ${trainName(train)}`}>
    <button type="button" className="train-card-close" aria-label={t("Zatvori")} onClick={onClose}>×</button>
    <h2>{t("Vlak") + " "}{trainName(train)}</h2>
    <p>{CATEGORIES[train.category] && `${CATEGORIES[train.category]} · `}{train.from} → {train.to}</p>
    {train.through.map(({ name, position }) => <p key={name + position}>{position === 'end' ? t("Nastavlja do: {0}", name) : position === 'start' ? t("Dolazi iz: {0}", name) : t("Preko: {0}", name)}</p>)}
    <p className={`train-delay ${train.delay ? 'late' : ''}`}>{delayLabel(train.delay)}{state && ` · ${state}`}</p>
    {train.departed === false && passed.length < 2 && <p>{t("Polazak još nije potvrđen.")}</p>}
    {train.progress !== null && <div className="train-progress" role="progressbar" aria-label={t("Prijeđeni dio puta")} aria-valuenow={train.progress} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${train.progress}%` }} /></div>}
    <p className="train-leg">{leg.from && leg.to && leg.from !== leg.to && <>{leg.from} → {leg.to}{!!leg.left && `, ${t("još {0} km", decimal.format(leg.left / 1000))}`} · </>}{train.progress !== null && t("{0} % puta", train.progress)}</p>
    {children}
    {(!!works.length || !!buses.length) && <Section warn title={buses.length || works.some(work => work.bus) ? t("Radovi i zamjenski autobusi") : t("Radovi na pruzi")}>
      {buses.map((bus, index) => <div key={index}><h3>{t("Autobus umjesto vlaka")}</h3>
        {!!bus.numbers.length && <p>{t("Broj autobusa: {0}", bus.numbers.join(', '))}</p>}
        {bus.hr || bus.en ? <BusTimes text={(language === 'hr' ? bus.hr : bus.en) || bus.hr || bus.en} /> : <p>{bus.stations.join(' – ')}</p>}</div>)}
      {works.map((work, index) => <div key={index}><h3>{work.title}</h3>{work.from && <p>{dayText(work.from)} – {dayText(work.to)}</p>}{work.texts.map((text, line) => <p key={line}>{text}</p>)}{!!work.stations.length && <p>{t("Stanice: {0}", work.stations.join(', '))}</p>}</div>)}
    </Section>}
    <Stops stops={stops.filter(stop => !stop.passed)} />
    {!!passed.length && <Section title={t("Prošle stanice ({0})", passed.length)}><Stops stops={passed} /></Section>}
    <Section title={vehicles.length ? t("Vozila ({0})", vehicles.length) : t("Vozila")} onOpen={open}>
      {vehicles.length ? vehicles.map((car, index) => <Vehicle key={`${car.number}-${index}`} car={car} train={train} />) : <p>{t("Sastav vlaka nije poznat.")}</p>}
      <Status status={status} />
      <Rows rows={[
        !!data?.series?.length && [t("Najčešće serije (30 dana)"), data.series.map(({ series, percent }) => `${series}${percent === null ? '' : ` ${decimal.format(percent)} %`}`).join(', ')] as const,
        !!formation && formation.minimum !== null && [t("Uobičajen broj vozila"), `${formation.minimum}–${formation.maximum} (${t("prosjek {0}", decimal.format(formation.average ?? 0))})`] as const,
        known(t("Različitih sastava"), formation?.formations), known(t("Dana praćenja"), formation?.days)
      ]} />
      {data?.vagonweb && <p><a href={data.vagonweb} target="_blank" rel="noopener">{t("Sastav na vagonWEB-u")}</a></p>}
    </Section>
    <Section title={t("Koliko kasni inače")} onOpen={open}>
      <Status status={status} empty={!stats} />
      {stats && <>
        <Rows rows={[
          known(t("Točnost"), stats.punctuality, ' %'), known(t("Prosječno kašnjenje"), stats.average, ' min'), known(t("Najveće kašnjenje"), stats.maximum, ' min'),
          known(t("Praćenih vožnji ({0} dana)", stats.days ?? 30), stats.runs), known(t("Na vrijeme"), stats.onTime), known(t("Kasnio malo"), stats.late), known(t("Kasnio više"), stats.delayed),
          !!stats.unknown && known(t("Bez podatka"), stats.unknown), !!stats.buses && known(t("Zamjena autobusom"), stats.buses)
        ]} />
        <h3>{t("Po danima")}</h3>
        <ol className="train-days">{stats.daily.map(({ date, delay }) => <li key={date}><span>{dayText(date)}</span><span className="bar"><i style={{ width: `${(delay ?? 0) / worst * 100}%` }} /></span><b>{delay === null ? '—' : `${decimal.format(delay)} min`}</b></li>)}</ol>
        <h3>{t("Po stanicama: prosjek / najviše")}</h3>
        <ol>{stats.stations.map(({ name, average, maximum }, index) => <li key={index}><span>{name}</span><b>{average === null ? '—' : decimal.format(average)} / {maximum === null ? '—' : `${decimal.format(maximum)} min`}</b></li>)}</ol>
      </>}
    </Section>
    <Section title={t("Vrijeme na trasi")} onOpen={open}>
      <Status status={status} empty={!data?.weather?.length} />
      <ol>{data?.weather?.map((stop, index) => <li key={index} className="train-weather"><span>{stop.name}</span><b>{SKY[(stop.icon ?? '').replace(/(Day|Night)$/, '')]}{stop.temperature !== null && ` ${decimal.format(stop.temperature)} °C`}</b><small>{weatherText(stop)}</small></li>)}</ol>
    </Section>
    <Section title={t("Kada vozi")} onOpen={open}>
      <Status status={status} empty={!data?.calendar && !data?.next} />
      {data?.calendar?.messages.map(message => <p key={message}>{message}</p>)}
      <Rows rows={[
        !!data?.next && [t("Idući polazak"), moment.format(new Date(data.next))] as const,
        !!data?.calendar?.from && [t("Vozni red vrijedi"), `${dayText(data.calendar.from)} – ${dayText(data.calendar.to)}`] as const
      ]} />
    </Section>
    <Section title={t("O ovim podacima")}>
      <Rows rows={[
        !!train.date && [t("Vožnja za dan"), dayText(train.date)] as const, !!train.departed && [t("Polazak potvrđen"), clock.format(train.departed)] as const, !!train.finished && [t("Vožnja završena"), clock.format(train.finished)] as const,
        !!seen.position && [t("Položaj izračunat"), clock.format(seen.position)] as const, !!seen.delay && [t("Kašnjenje provjereno"), clock.format(seen.delay)] as const, !!seen.vehicles && [t("Sastav zabilježen"), moment.format(seen.vehicles)] as const,
        !!seen.missingSince && [t("Bez podatka o kašnjenju od"), clock.format(seen.missingSince)] as const
      ]} />
      {train.unsure && <p>{t("Vozni red i duljina dionice ne slažu se, pa je brzina manje pouzdana.")}</p>}
    </Section>
  </article>;
}
