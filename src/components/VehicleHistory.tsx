import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { locale, t } from '../services/i18n';
import { zetTramModel } from '../services/zetTramModel';
import { isPrague, isRijeka, isZagreb, networkHome } from '../services/network';
import { vehicleTypeLabel } from '../services/vehicleType';
import type { Vehicle, VehicleHistoryDay } from '../types';
import { driveLabel, VehiclePhotos } from './VehicleIdentifiers';

const time = new Intl.DateTimeFormat(locale, {
  timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const types = { all: 'Sve', bus: 'Autobusi', ...(!isRijeka && { tram: 'Tramvaji' }), ...(isPrague && { trolleybus: 'Trolejbusi' }) } as const;

type HistoryVehicle = VehicleHistoryDay['vehicles'][number];
type FleetEntry = { registrationNumber: string | null; depot: string | null; model: string | null; drive?: Vehicle['drive'] };

function VehicleDetails({ id, vehicle }: { id: string; vehicle: HistoryVehicle }) {
  // Registracije i modeli postoje za ZET (popis autobusa i rasponi brojeva tramvaja) i Autotrolej
  const bus = !isPrague && vehicle.type === 'bus';
  const [fleet, setFleet] = useState<FleetEntry | null>();
  useEffect(() => {
    if (!bus) return;
    const controller = new AbortController();
    api.getVehicleFleet(vehicle.zetId, controller.signal)
      .then(entry => { if (!controller.signal.aborted) setFleet(entry); })
      .catch(() => { if (!controller.signal.aborted) setFleet(null); });
    return () => controller.abort();
  }, [bus, vehicle.zetId]);

  const model = isPrague ? null : bus ? fleet?.model : zetTramModel(vehicle.zetId);
  return (
    <div id={id} className="mt-2 space-y-3 rounded-xl bg-slate-50 p-3">
      <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-slate-600">{!isZagreb ? t("Garažni broj") : t("ZET ID")}</dt>
          <dd className="font-semibold">{vehicle.zetId}</dd>
        </div>
        {bus && <div>
          <dt className="text-xs text-slate-600">{t("Registracija vozila")}</dt>
          <dd className="font-semibold" aria-live="polite">{fleet === undefined ? t("Tražim registraciju…") : fleet?.registrationNumber ?? t("Nije dostupna")}</dd>
        </div>}
        {fleet?.drive && <div>
          <dt className="text-xs text-slate-600">{t("Pogon")}</dt>
          <dd className="font-semibold">{driveLabel(fleet.drive)}</dd>
        </div>}
        {fleet?.depot && <div>
          <dt className="text-xs text-slate-600">{t("Garaža")}</dt>
          <dd className="font-semibold">{fleet.depot}</dd>
        </div>}
        {model && <div>
          <dt className="text-xs text-slate-600">{t("Model")}</dt>
          <dd className="font-semibold">{model}</dd>
        </div>}
      </dl>
      {isZagreb && <VehiclePhotos model={model ?? undefined} zetId={vehicle.zetId} />}
      <div>
        <h2 className="mb-1 text-sm font-semibold">{t("Linije ovog dana")}</h2>
        <ul className="space-y-0.5 text-sm text-slate-700">
          {vehicle.lines.map(({ line, firstSeenAt }) => <li key={line}>{line} · {t("Prvi put viđeno u {0}", time.format(firstSeenAt))}</li>)}
        </ul>
      </div>
    </div>
  );
}

export default function VehicleHistory() {
  const [date, setDate] = useState('');
  const [type, setType] = useState<keyof typeof types>('all');
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<VehicleHistoryDay>();
  const [failedDate, setFailedDate] = useState<string>();
  const [openKey, setOpenKey] = useState<string>();

  useEffect(() => { document.title = `${t("Povijest vozila")} – Transitly`; }, []);

  useEffect(() => {
    const controller = new AbortController();
    setFailedDate(undefined);
    api.getVehicleHistory(date, controller.signal)
      .then(day => { if (!controller.signal.aborted) setHistory(day); })
      .catch(() => { if (!controller.signal.aborted) setFailedDate(date); });
    return () => controller.abort();
  }, [date]);

  const day = history && history.date === (date || history.today) ? history : undefined;
  const search = query.trim().toLowerCase();
  const vehicles = day?.vehicles.filter(vehicle =>
    (type === 'all' || vehicle.type === type) &&
    (!search || vehicle.zetId.includes(search) || vehicle.lines.some(({ line }) => line.toLowerCase() === search))
  ) ?? [];
  const changeDate = (event: FormEvent<HTMLInputElement>) => setDate(event.currentTarget.value);

  return (
    <main className="h-full overflow-y-auto bg-slate-50 px-4 py-5 text-slate-900 sm:py-8">
      <article className="mx-auto max-w-3xl">
        <a href={networkHome} className="text-sm font-semibold text-blue-800 underline">{t("← Natrag na Transitly")}</a>
        <h1 className="mt-4 text-2xl font-bold">{t("Povijest vozila")}</h1>
        <p className="mt-1 text-sm text-slate-600">{isPrague ? t("Vozila PID-a zabilježena od 00:00 do 23:59 po praškom vremenu.") : isRijeka ? t("Autotrolejevi autobusi zabilježeni od 00:00 do 23:59.") : t("ZET vozila zabilježena od 00:00 do 23:59 po zagrebačkom vremenu.")}{' '}
          {t("Bilježenje traje dok je servis aktivan.")}</p>

        <div className="my-4 flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-3">
          <label className="min-w-0 text-sm font-medium">
            {t("Datum")}
            <input type="date" value={date || history?.today || ''} min={history?.earliest} max={history?.today}
              disabled={!history} onChange={changeDate} onInput={changeDate}
              className="mt-1 block min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-base" />
          </label>
          <label className="text-sm font-medium">
            {t("Vrsta vozila")}
            <select value={type} onChange={event => setType(event.target.value as keyof typeof types)}
              className="mt-1 block min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-base">
              {Object.entries(types).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
          <label className="min-w-32 flex-1 text-sm font-medium">
            {!isZagreb ? t("Broj linije ili garažni broj") : t("Broj linije ili ZET ID")}
            <input type="search" value={query} onChange={event => setQuery(event.target.value)}
              className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-base" />
          </label>
        </div>

        {failedDate === date || day?.available === false
          ? <p role="status" className="text-sm text-slate-600">{t("Povijest vozila trenutačno nije dostupna.")}</p>
          : !day ? <p role="status" className="text-sm text-slate-600">{t("Učitavam povijest vozila…")}</p>
          : vehicles.length === 0 ? <p role="status" className="text-sm text-slate-600">
            {day.vehicles.length ? t("Nema vozila za odabrane filtre.") : t("Za taj dan još nema zabilježenih vozila.")}
          </p> : <>
            <p role="status" className="mb-2 text-sm font-medium text-slate-700">{t("Broj vozila: {0}", vehicles.length)}</p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3">
              {vehicles.map(vehicle => {
                const key = `${vehicle.type}-${vehicle.zetId}`;
                const open = openKey === key;
                const tramModel = isZagreb && vehicle.type === 'tram' ? zetTramModel(vehicle.zetId) : null;
                return <li key={key} className="py-2.5 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <button type="button" aria-expanded={open} aria-controls={`vehicle-${key}`}
                      onClick={() => setOpenKey(open ? undefined : key)}
                      className="min-h-11 text-left font-semibold text-blue-800 underline">
                      {vehicleTypeLabel(vehicle.type)} · {vehicle.zetId}{tramModel ? ` · ${tramModel}` : ''}
                    </button>
                    <span className="flex-1 text-slate-700">{t("Linije")} {vehicle.lines.map(({ line }) => line).join(', ')}</span>
                    <span className="text-slate-600">{t("Prvi put viđeno u {0}", time.format(vehicle.firstSeenAt))}</span>
                  </div>
                  {open && <VehicleDetails id={`vehicle-${key}`} vehicle={vehicle} />}
                </li>;
              })}
            </ul>
          </>}
      </article>
    </main>
  );
}
