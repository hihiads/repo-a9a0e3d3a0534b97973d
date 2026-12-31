import { useMemo, useState } from 'react';
import { voiceQuery } from '../services/voiceQuery';
import { language } from '../services/i18n';
import { vehicleTypeLabel } from '../services/vehicleType';
import { Mic, Search } from 'lucide-react';

type Recognition = { lang: string; interimResults: boolean; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void };
// Prepoznavanje govora preglednika (Chrome, Edge, Safari); gdje ga nema, mikrofon se ne prikazuje
const SpeechRecognition = typeof window !== 'undefined'
  ? (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition
  : undefined;
import RareVehicleFollows from './RareVehicleFollows';
import { t } from '../services/i18n';
import { isZagreb, timetableCity } from '../services/network';
import { nearestStop, searchStops } from '../services/stopSearch';
import type { Stop, Vehicle } from '../types';

export default function VehicleSearch({ vehicles, stops = [], origin, onSelect, onStopSelect, onClose }: {
  vehicles: Vehicle[];
  stops?: Stop[];
  /** Točka od koje se među stajalištima istog imena bira najbliže (korisnik ili središte karte) */
  origin?: [number, number];
  onSelect: (vehicle: Vehicle) => void;
  onStopSelect?: (stop: Stop) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [listening, setListening] = useState(false);
  function listen() {
    if (!SpeechRecognition || listening) return;
    const recognition = new SpeechRecognition();
    recognition.lang = language === 'en' ? 'en-GB' : language === 'cs' ? 'cs-CZ' : 'hr-HR';
    recognition.interimResults = false;
    recognition.onresult = event => setQuery(voiceQuery(event.results[0]?.[0]?.transcript ?? ''));
    recognition.onend = recognition.onerror = () => setListening(false);
    setListening(true);
    recognition.start();
  }
  const [showFollows, setShowFollows] = useState(false);
  const term = query.trim().toUpperCase();
  const matches = term ? vehicles.flatMap(vehicle => {
    const ids = [vehicle.zetId, vehicle.garageNumber, vehicle.id].flatMap(id => id ? [id.toUpperCase()] : []);
    if (ids.includes(term)) return [{ vehicle, rank: 0 }];
    if (vehicle.line.toUpperCase() === term) return [{ vehicle, rank: 1 }];
    if (vehicle.line.toUpperCase().startsWith(term) || ids.some(id => id.startsWith(term))) return [{ vehicle, rank: 2 }];
    if (vehicle.model?.toUpperCase().includes(term)) return [{ vehicle, rank: 2 }];
    return [];
  }).sort((a, b) => a.rank - b.rank) : [];

  const stopGroups = useMemo(() => onStopSelect ? searchStops(stops, query) : [], [stops, query, onStopSelect]);
  // Upit koji počinje brojem je linija ili ID vozila pa vozila idu prva; inače su prva stajališta
  const vehiclesFirst = /^\d/.test(query.trim());

  const vehicleResults = matches.length > 0 && <>
    <p className="px-3 pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{t("Vozila")}</p>
    <ul className="max-h-[35dvh] divide-y divide-slate-100 overflow-y-auto">
      {matches.slice(0, 24).map(({ vehicle }) => <li key={vehicle.id}>
        <button type="button" onClick={() => onSelect(vehicle)} className="block min-h-11 w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100">
          <span className="block text-sm font-bold">{t("Linija") + " "}{vehicle.line} · {vehicleTypeLabel(vehicle.type)}{vehicle.zetId && ` · ${vehicle.zetId}`}</span>
          <span className="block truncate text-xs text-slate-600">{vehicle.direction}{vehicle.rare && ` · ${t("Rijetko vozilo")}`}</span>
        </button>
      </li>)}
    </ul>
  </>;
  const stopResults = stopGroups.length > 0 && <>
    <p className="px-3 pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{t("Stajališta")}</p>
    <ul className="divide-y divide-slate-100">
      {stopGroups.map(group => <li key={group.name}>
        <button type="button" onClick={() => onStopSelect?.(nearestStop(group, origin ?? [group.stops[0].lat, group.stops[0].lon]))}
          className="block min-h-11 w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100">
          <span className="block truncate text-sm font-bold">{group.name}</span>
          <span className="block text-xs text-slate-600">{group.stops.length > 1 ? t("{0} stajališta", group.stops.length) : group.stops[0].code ? t("Kod:") + " " + group.stops[0].code : t("Stajalište")}</span>
        </button>
      </li>)}
    </ul>
  </>;

  const label = timetableCity ? (onStopSelect ? t("Linija ili stajalište") : t("Broj linije")) : !isZagreb ? (onStopSelect ? t("Linija, garažni broj ili stajalište") : t("Broj linije ili garažni broj"))
    : onStopSelect ? t("Linija, ZET ID ili stajalište") : t("Broj linije ili ZET ID");
  return (
    <section id="vehicle-search" aria-label={t("Pretraži vozila i stajališta")} onKeyDown={event => {
      if (event.key === 'Escape') onClose();
    }} className="absolute left-3 right-3 top-full z-[1200] mt-1 rounded-2xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xl sm:left-auto sm:right-5 sm:w-96">
      <label className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 focus-within:ring-2 focus-within:ring-teal-700">
        <Search size={17} aria-hidden="true" />
        <input autoFocus type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)}
          aria-label={label} placeholder={label}
          className="min-h-11 w-full min-w-0 rounded-lg bg-transparent px-1 text-base outline-none" />
        {SpeechRecognition && onStopSelect && <button type="button" onClick={listen} aria-pressed={listening}
          aria-label={listening ? t("Slušam…") : t("Pretraži glasom")} title={t("Pretraži glasom, npr. „kad ide šestica s Trga”")}
          className={`grid size-9 shrink-0 place-items-center rounded-lg ${listening ? 'bg-red-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
          <Mic size={18} aria-hidden="true" />
        </button>}
      </label>
      {term && matches.length === 0 && stopGroups.length === 0 && <p role="status" className="p-3 text-sm text-slate-600">{onStopSelect ? t("Nema rezultata.") : t("Nema vozila s tim brojem.")}</p>}
      {vehiclesFirst ? <>{vehicleResults}{stopResults}</> : <>{stopResults}{vehicleResults}</>}
      {!term && isZagreb && <details className="mt-2 border-t border-slate-200 pt-2" onToggle={event => setShowFollows(event.currentTarget.open)}>
        <summary className="cursor-pointer rounded-lg px-2 py-2 text-sm font-semibold">{t("Praćenje rijetkih vozila")}</summary>
        {showFollows && <RareVehicleFollows />}
      </details>}
      {matches.length > 24 && <p className="px-3 pt-2 text-xs text-slate-600">{t("Suzi pretragu za više rezultata.")}</p>}
    </section>
  );
}
