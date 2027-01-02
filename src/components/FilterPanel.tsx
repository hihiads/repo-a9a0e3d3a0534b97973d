import { useState } from 'react';
import { useBackCloses } from '../services/backButton';
import { isPrague, isRijeka, onlyBuses, timetableCity } from '../services/network';
import { t } from '../services/i18n';
import { Route, Stop, Vehicle } from '../types';

type VehicleType = 'all' | 'bus' | 'tram' | 'trolleybus';

interface FilterPanelProps {
  vehicles: Vehicle[];
  routes: Route[];
  selectedType: VehicleType;
  selectedLine: string;
  onTypeChange: (type: VehicleType) => void;
  onLineChange: (line: string) => void;
  favoriteLines: string[];
  favoriteStops: Stop[];
  onlyFavorites: boolean;
  onOnlyFavoritesChange: (value: boolean) => void;
  onlyLowFloor: boolean;
  onOnlyLowFloorChange: (value: boolean) => void;
  onToggleFavoriteLine: (line: string) => void;
  onFavoriteStopSelect: (stop: Stop) => void;
  compact?: boolean;
}

const chipBase = 'rounded-lg px-2.5 py-1.5 text-sm font-semibold transition-colors';
const chipOff = 'bg-gray-100 text-slate-800 hover:bg-slate-200';
const chipOn = 'bg-teal-700 text-white shadow-sm';

function WheelchairIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="4" r="1.6" fill="currentColor" stroke="none" />
      <path d="M11 7.5v6h5l2.5 5" />
      <path d="M11 10.5h4.5" />
      <path d="M8.2 11.2a5 5 0 1 0 6.6 6.3" />
    </svg>
  );
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.8L12 3.5z" />
    </svg>
  );
}

interface LinePickerProps {
  lines: string[];
  selectedLine: string;
  favoriteLines: string[];
  favoriteStops: Stop[];
  onLineChange: (line: string) => void;
  onToggleFavoriteLine: (line: string) => void;
  onFavoriteStopSelect: (stop: Stop) => void;
  maxHeightClass: string;
}

function LinePicker({ lines, selectedLine, favoriteLines, favoriteStops, onLineChange, onToggleFavoriteLine, onFavoriteStopSelect, maxHeightClass }: LinePickerProps) {
  const selectedIsFavorite = favoriteLines.includes(selectedLine);
  const sectionLabel = 'mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500';
  return (
    <div className={`${maxHeightClass} space-y-3 overflow-y-auto overscroll-contain`}>
      {selectedLine && (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{t("Linija") + " "}{selectedLine}</span>
          <button type="button" onClick={() => onToggleFavoriteLine(selectedLine)} aria-pressed={selectedIsFavorite}
            className={`inline-flex min-h-9 items-center gap-1 ${chipBase} ${selectedIsFavorite ? 'bg-amber-400 text-black' : chipOff}`}>
            <StarIcon filled={selectedIsFavorite} />{selectedIsFavorite ? t("Omiljena") : t("Dodaj u omiljene")}
          </button>
          <button type="button" onClick={() => onLineChange('')} className={`min-h-9 ${chipBase} ${chipOff}`}>{t("Očisti")}</button>
        </div>
      )}

      {favoriteStops.length > 0 && (
        <div>
          <p className={sectionLabel}>{t("Omiljene stanice")}</p>
          <div className="flex flex-wrap gap-1.5">
            {favoriteStops.map(stop => (
              <button key={stop.id} type="button" onClick={() => onFavoriteStopSelect(stop)} className={`max-w-full truncate ${chipBase} ${chipOff}`}>{stop.name}</button>
            ))}
          </div>
        </div>
      )}

      {favoriteLines.length > 0 ? (
        <div>
          <p className={sectionLabel}>{t("Omiljene linije")}</p>
          <div className="flex flex-wrap gap-1.5">
            {favoriteLines.map(line => (
              <button key={line} type="button" onClick={() => onLineChange(line === selectedLine ? '' : line)} aria-pressed={line === selectedLine}
                className={`min-w-11 ${chipBase} ${line === selectedLine ? chipOn : 'bg-amber-200 text-black hover:bg-amber-300'}`}>{line}</button>
            ))}
          </div>
        </div>
      ) : favoriteStops.length === 0 && (
        <p className="text-xs leading-snug text-slate-600">{t("Odaberi liniju ili stanicu i označi je zvjezdicom da je brzo pronađeš.")}</p>
      )}

      <div>
        <p className={sectionLabel}>{t("Sve linije")}</p>
        <div className="flex flex-wrap gap-1.5">
          {lines.map(line => (
            <button key={line} type="button" onClick={() => onLineChange(line === selectedLine ? '' : line)} aria-pressed={line === selectedLine}
              className={`min-w-11 ${chipBase} ${line === selectedLine ? chipOn : chipOff}`}>{line}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

const collapsedKey = 'transit-filters-collapsed';
/**
 * Filteri na mobitelu kreću sklopljeni kad bi zauzeli velik dio karte: uvećan tekst (pristupačnost/zoom)
 * ili nizak ekran. Izbor korisnika (sklopi/otvori) pamti se i ima prednost.
 */
function startCollapsed() {
  try {
    const saved = localStorage.getItem(collapsedKey);
    if (saved !== null) return saved === '1';
  } catch { /* bez pohrane odlučuje ekran */ }
  const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return rootFontSize > 18 || window.innerHeight < 600;
}

export default function FilterPanel({
  vehicles,
  routes,
  selectedType,
  selectedLine,
  onTypeChange,
  onLineChange,
  favoriteLines,
  favoriteStops,
  onlyFavorites,
  onOnlyFavoritesChange,
  onlyLowFloor,
  onOnlyLowFloorChange,
  onToggleFavoriteLine,
  onFavoriteStopSelect,
  compact = false
}: FilterPanelProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  useBackCloses(pickerOpen, () => setPickerOpen(false));
  const [collapsed, setCollapsed] = useState(startCollapsed);
  function toggleCollapsed(next: boolean) {
    setCollapsed(next);
    setPickerOpen(false);
    try { localStorage.setItem(collapsedKey, next ? '1' : '0'); } catch { /* privatni način: vrijedi do zatvaranja */ }
  }
  const routeLines = routes
    .filter(route => selectedType === 'all' || route.type === selectedType)
    .map(route => route.shortName);
  const vehicleLines = vehicles
    .filter(vehicle => selectedType === 'all' || vehicle.type === selectedType)
    .map(vehicle => vehicle.line);
  const lines = Array.from(new Set([...routeLines, ...vehicleLines].filter(Boolean))).sort((a, b) => {
    const aNum = parseInt(a);
    const bNum = parseInt(b);
    if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
    return a.localeCompare(b);
  });

  // Gdje voze samo autobusi, se vrsta ne bira
  const typeOptions: { value: VehicleType; label: string }[] = onlyBuses ? [] : [
    { value: 'all', label: t("Sve") },
    { value: 'tram', label: t("Tramvaji") },
    { value: 'bus', label: t("Autobusi") },
    ...(isPrague ? [{ value: 'trolleybus' as const, label: t("Trolejbusi") }] : []),
  ];
  // Na uskom ekranu stanu samo kratke oznake
  const compactTypeOptions: { value: VehicleType; label: string }[] = onlyBuses ? [] : [
    { value: 'all', label: t("Sve") },
    { value: 'tram', label: t("Tramvaj") },
    { value: 'bus', label: t("Autobus") },
    ...(isPrague ? [{ value: 'trolleybus' as const, label: t("Trolejbus") }] : []),
  ];
  const favoritesActive = onlyFavorites && favoriteLines.length > 0;
  const pickerProps = { lines, selectedLine, favoriteLines, favoriteStops, onToggleFavoriteLine, onFavoriteStopSelect };

  // Zvjezdica: uključuje prikaz samo omiljenih linija; bez omiljenih otvara popis s uputom
  function toggleFavorites() {
    if (favoriteLines.length === 0) { setPickerOpen(open => !open); return; }
    onOnlyFavoritesChange(!onlyFavorites);
  }

  if (compact && collapsed) {
    const active = [selectedType !== 'all' && compactTypeOptions.find(option => option.value === selectedType)?.label,
      selectedLine && `${t("Linija")} ${selectedLine}`, onlyLowFloor && '♿', favoritesActive && '★'].filter(Boolean).join(' · ');
    return (
      <div className="flex justify-end">
        <button type="button" aria-expanded={false} onClick={() => toggleCollapsed(false)}
          className="ui-float min-h-10 max-w-full truncate rounded-xl border border-white/70 bg-white px-3 text-xs font-semibold text-slate-800 shadow-[0_8px_30px_rgba(22,45,58,0.14)]">
          {t("Filteri")}{active && `: ${active}`} ▾
        </button>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="ui-float rounded-2xl border border-white/70 bg-white p-2 shadow-[0_8px_30px_rgba(22,45,58,0.14)] backdrop-blur">
        <div className="flex flex-wrap items-center gap-1.5">
          {!onlyBuses && <div role="group" aria-label={t("Vrsta vozila")} className="flex w-full min-w-0 gap-1 min-[480px]:w-auto min-[480px]:flex-1">
            {compactTypeOptions.map(option => (
              <button key={option.value} type="button" aria-pressed={selectedType === option.value}
                onClick={() => onTypeChange(option.value)}
                className={`min-h-10 min-w-0 flex-auto rounded-xl px-2 text-xs font-semibold transition-colors ${selectedType === option.value ? chipOn : chipOff}`}>{option.label}</button>
            ))}
          </div>}
          {/* Izvori za Rijeku i gradove po voznom redu ne kažu koja su vozila niskopodna */}
          {!isRijeka && !timetableCity && <button type="button" onClick={() => onOnlyLowFloorChange(!onlyLowFloor)} aria-pressed={onlyLowFloor}
            aria-label={t("Samo niskopodna vozila")} title={t("Samo niskopodna vozila")}
            className={`grid size-10 shrink-0 place-items-center rounded-xl transition-colors ${onlyLowFloor ? chipOn : chipOff}`}>
            <WheelchairIcon />
          </button>}
          <button type="button" onClick={toggleFavorites} aria-pressed={favoritesActive}
            aria-label={t("Samo omiljene linije")} title={t("Samo omiljene linije")}
            className={`grid size-10 shrink-0 place-items-center rounded-xl transition-colors ${favoritesActive ? 'bg-amber-400 text-black' : chipOff}`}>
            <StarIcon filled={favoritesActive} />
          </button>
          <button type="button" onClick={() => setPickerOpen(open => !open)} aria-expanded={pickerOpen}
            className={`min-h-10 min-w-0 flex-1 rounded-xl px-2 text-xs font-semibold transition-colors min-[480px]:flex-none min-[480px]:shrink-0 ${selectedLine ? chipOn : chipOff}`}>
            {selectedLine ? `${t("Linija")} ${selectedLine}` : t("Linije")} {pickerOpen ? '▴' : '▾'}
          </button>
          <button type="button" onClick={() => toggleCollapsed(true)} aria-label={t("Sakrij filtere")} title={t("Sakrij filtere")}
            className={`grid size-10 shrink-0 place-items-center rounded-xl text-base ${chipOff}`}>▴</button>
        </div>
        {pickerOpen && (
          <div className="mt-2 border-t border-slate-200 pt-2">
            <LinePicker {...pickerProps} maxHeightClass="max-h-[42dvh]"
              onLineChange={line => { onLineChange(line); setPickerOpen(false); }}
              onFavoriteStopSelect={stop => { onFavoriteStopSelect(stop); setPickerOpen(false); }} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-[0_8px_28px_rgba(22,45,58,0.06)] md:mb-0">
      <div className="mb-4 flex items-center justify-between">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-700">{t("Karta")}</p><h3 className="mt-1 text-lg font-bold tracking-tight text-slate-900">{t("Pronađi liniju")}</h3></div>
        <span className="rounded-xl bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800">{vehicles.length}{" " + t("vozila")}</span>
      </div>

      <div className="space-y-4">
        <div>
          <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">{onlyBuses ? t("Omiljene linije") : t("Vrsta prijevoza")}</label>
          {/* Prag ima i trolejbuse: gumbi prelaze u novi red umjesto da izlaze iz okvira */}
          <div className="flex flex-wrap gap-2">
            {typeOptions.map(option => (
              <button key={option.value} type="button" aria-pressed={selectedType === option.value}
                onClick={() => onTypeChange(option.value)}
                className={`flex-auto rounded-lg px-3 py-2 text-sm font-medium transition-colors ${selectedType === option.value ? chipOn : chipOff}`}>{option.label}</button>
            ))}
            <button type="button" onClick={toggleFavorites} aria-pressed={favoritesActive}
              aria-label={t("Samo omiljene linije")} title={t("Samo omiljene linije")}
              className={`grid size-10 shrink-0 place-items-center rounded-lg transition-colors ${favoritesActive ? 'bg-amber-400 text-black' : chipOff}`}>
              <StarIcon filled={favoritesActive} />
            </button>
          </div>
          {!isRijeka && !timetableCity && <button type="button" onClick={() => onOnlyLowFloorChange(!onlyLowFloor)} aria-pressed={onlyLowFloor}
            className={`mt-2 inline-flex min-h-10 items-center gap-2 ${chipBase} ${onlyLowFloor ? chipOn : chipOff}`}>
            <WheelchairIcon />{t("Samo niskopodna vozila")}
          </button>}
          {onlyLowFloor && <p className="mt-1.5 text-xs leading-snug text-slate-600">{isPrague ? t("Prikazana su vozila na vožnjama koje PID označava kao niskopodne.") : t("Prikazani su niskopodni tramvaji (TMK 2100 samo na srednjim vratima) i svi autobusi. Tramvaji nepoznatog modela su skriveni.")}</p>}
        </div>

        <div>
          <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Linija")}</label>
          <LinePicker {...pickerProps} maxHeightClass="max-h-[46dvh]" onLineChange={onLineChange} />
        </div>
      </div>
    </div>
  );
}
