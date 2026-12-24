import { useState } from 'react';
import { X } from 'lucide-react';
import { t } from '../services/i18n';
import { clearRides, readRides } from '../services/myRides';
import { vehicleTypeLabel } from '../services/vehicleType';
import type { Vehicle } from '../types';

const when = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', dateStyle: 'short', timeStyle: 'short' });

/** Popis vožnji koje je korisnik zabilježio gumbom "Vozim se ovim" */
export default function MyRidesPanel({ onClose }: { onClose: () => void }) {
  const [rides, setRides] = useState(readRides);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="rides-title" className="anim-panel fixed inset-0 z-[1500] flex flex-col bg-white">
      <header className="flex items-center justify-between gap-3 bg-slate-800 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
        <h1 id="rides-title" className="text-xl font-bold">{t("Moje vožnje")}</h1>
        <button type="button" onClick={onClose} aria-label={t("Zatvori")} className="p-2 hover:bg-white/10"><X size={22} aria-hidden="true" /></button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <p className="text-sm text-slate-700">{t("Kad uđeš u vozilo, u njegovoj kartici dodirni „Vozim se ovim”. Ako nešto zaboraviš u vozilu, ZET-ovim izgubljenim stvarima javi ZET ID i vrijeme vožnje. Popis se sprema samo na ovom uređaju.")}</p>
        {!rides.length ? <p className="text-sm text-slate-600">{t("Još nema zabilježenih vožnji.")}</p> : <>
          <ul className="divide-y divide-slate-200 border border-slate-200">{rides.map(ride => <li key={`${ride.zetId}-${ride.at}`} className="px-3 py-2 text-sm">
            <p className="font-bold">{vehicleTypeLabel(ride.type as Vehicle['type'])} {ride.line} · {ride.direction}</p>
            <p className="text-slate-600"><span className="tabular-nums">{when.format(ride.at)}</span> · ZET {ride.zetId}{ride.model && ` · ${ride.model}`}</p>
          </li>)}</ul>
          <button type="button" onClick={() => { if (window.confirm(t("Obrisati sve zabilježene vožnje?"))) { clearRides(); setRides([]); } }}
            className="text-sm font-semibold text-red-700 underline underline-offset-2">{t("Obriši popis")}</button>
        </>}
      </div>
    </div>
  );
}
