import { t } from '../services/i18n';
import { VehicleIconStyle } from '../services/vehicleIconStyle';
import { VEHICLE_IMAGES } from './vehicleIcon';

interface VehicleIconPickerProps {
  value: VehicleIconStyle;
  onChange: (style: VehicleIconStyle) => void;
}

function Preview({ style }: { style: VehicleIconStyle }) {
  if (style === 'circles') {
    return (
      <span className="flex items-center gap-1.5" aria-hidden="true">
        <span className="size-6 rounded-full border-2 border-white bg-red-600 shadow" />
        <span className="size-6 rounded-full border-2 border-white bg-blue-600 shadow" />
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5" aria-hidden="true">
      <img src={VEHICLE_IMAGES.tram?.src} alt="" className="h-5 w-auto max-w-none" draggable={false} />
      <img src={VEHICLE_IMAGES.bus?.src} alt="" className="h-4 w-auto max-w-none" draggable={false} />
    </span>
  );
}

export default function VehicleIconPicker({ value, onChange }: VehicleIconPickerProps) {
  const options: { style: VehicleIconStyle; label: string }[] = [
    { style: 'basic', label: t("Osnovne") },
    { style: 'circles', label: t("Krugovi") },
  ];
  return (
    <fieldset className="mb-2 rounded-xl border border-slate-200 bg-white p-2">
      <legend className="px-1 text-sm font-semibold text-slate-800">{t("Izgled vozila na karti")}</legend>
      <div role="radiogroup" aria-label={t("Izgled vozila na karti")} className="grid grid-cols-2 gap-2">
        {options.map(option => (
          <button
            key={option.style}
            type="button"
            role="radio"
            aria-checked={value === option.style}
            onClick={() => onChange(option.style)}
            className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-lg border-2 px-2 py-2 text-xs font-semibold text-slate-800 transition-colors ${value === option.style ? 'border-teal-600 bg-gray-100' : 'border-transparent bg-gray-50 hover:bg-gray-100'}`}
          >
            <Preview style={option.style} />
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
