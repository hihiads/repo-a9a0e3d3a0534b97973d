import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../services/i18n';
import { safeHttpUrl } from '../services/safeUrl';
import { vehicleTramModel } from '../services/zetTramModel';
import { isPrague, isRijeka, isZagreb } from '../services/network';
import type { Vehicle } from '../types';

const VehiclePhotoGallery = lazy(() => import('./VehiclePhotoGallery'));

export const driveLabel = (drive: Vehicle['drive']) => drive && { diesel: t("Dizel"), CNG: t("Prirodni plin (CNG)"), electric: t("Električni") }[drive];

export function VehiclePhotos({ model, zetId }: { model?: string; zetId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-3 rounded-xl border border-slate-200" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold">{zetId ? t("Fotografije vozila") : t("Fotografije modela")}</summary>
      {open && <Suspense fallback={<p role="status" className="px-3 pb-2 text-xs text-slate-600">{t("Učitavam fotografije…")}</p>}>
        <VehiclePhotoGallery model={model} zetId={zetId} />
      </Suspense>}
    </details>
  );
}

export default function VehicleIdentifiers({ vehicle, showPhotos = false }: { vehicle: Vehicle; showPhotos?: boolean }) {
  const { id: liveId, registrationNumber, source, type } = vehicle;
  const [lookup, setLookup] = useState<{ id: string; plate: string | null; depot: string | null; model: string | null;
    operator?: string | null; airConditioned?: boolean | null; usbChargers?: boolean | null }>();
  // ZET: registracija i model autobusa (popis s autobusi.org); Prag: model, prijevoznik, klima i USB za svako vozilo (Golemio)
  const canLookUp = source === 'realtime' && !isRijeka && (isPrague || type === 'bus');

  useEffect(() => {
    if (!canLookUp) return;
    const controller = new AbortController();
    api.getVehicleRegistration(liveId, controller.signal)
      .then(result => { if (!controller.signal.aborted) setLookup({ id: liveId, plate: result.registrationNumber, depot: result.depot, model: result.model, operator: result.operator, airConditioned: result.airConditioned, usbChargers: result.usbChargers }); })
      .catch(() => { if (!controller.signal.aborted) setLookup({ id: liveId, plate: null, depot: null, model: null }); });
    return () => controller.abort();
  }, [canLookUp, liveId]);

  const result = canLookUp && lookup?.id === liveId ? lookup : undefined;
  const plate = registrationNumber || result?.plate;
  const id = vehicle.zetId || vehicle.garageNumber;
  const catalogModel = type === 'tram' && !isPrague ? vehicleTramModel(vehicle) : result?.model;
  const model = vehicle.model || catalogModel;
  // Učitane fotografije: ZET po ZET ID-u, Prag po "cz" + evidencijski broj
  const drive = driveLabel(vehicle.drive);
  const photoId = isRijeka ? undefined : isPrague ? (/^\d{1,8}$/.test(vehicle.garageNumber ?? '') ? `cz${vehicle.garageNumber}` : undefined)
    : vehicle.zetId && /^\d{1,8}$/.test(vehicle.zetId) ? vehicle.zetId : undefined;
  return (
    <>
      <dl className="flex flex-wrap gap-x-3 gap-y-1.5 text-sm text-slate-900 md:gap-x-5 md:gap-y-2">
        <div>
          <dt className="text-xs text-slate-600">{!isZagreb ? t("Garažni broj") : t("ZET ID")}</dt>
          <dd className="font-semibold">{id || '—'}</dd>
        </div>
        {vehicle.type === 'bus' && !isPrague && <div>
          <dt className="text-xs text-slate-600">{t("Registracija vozila")}</dt>
          <dd className="font-semibold" aria-live="polite">
            {plate || (canLookUp && !result ? t("Tražim registraciju…") : t("Nije dostupna"))}
          </dd>
        </div>}
        {drive && <div>
          <dt className="text-xs text-slate-600">{t("Pogon")}</dt>
          <dd className="font-semibold">{drive}</dd>
        </div>}
        {result?.operator && <div>
          <dt className="text-xs text-slate-600">{t("Prijevoznik")}</dt>
          <dd className="font-semibold">{result.operator}</dd>
        </div>}
        {result?.airConditioned != null && <div>
          <dt className="text-xs text-slate-600">{t("Klima")}</dt>
          <dd className="font-semibold">{result.airConditioned ? t("Da") : t("Ne")}</dd>
        </div>}
        {result?.usbChargers != null && <div>
          <dt className="text-xs text-slate-600">{t("USB punjači")}</dt>
          <dd className="font-semibold">{result.usbChargers ? t("Da") : t("Ne")}</dd>
        </div>}
        {result?.depot && <div>
          <dt className="text-xs text-slate-600">{t("Garaža")}</dt>
          <dd className="font-semibold">{result.depot}</dd>
        </div>}
        {model && <div className="min-w-0">
          <dt className={vehicle.rare ? "text-xs font-semibold text-amber-700" : "text-xs text-slate-600"}>{vehicle.rare ? t("Rijetko vozilo") : t("Model")}</dt>
          <dd className="break-words">{safeHttpUrl(vehicle.modelSource) ? <a href={safeHttpUrl(vehicle.modelSource)} target="_blank" rel="noopener noreferrer" className="underline">{model}</a> : model}</dd>
        </div>}
      </dl>
      {showPhotos && !isRijeka && (model || photoId) && <VehiclePhotos key={`${photoId ?? ''}:${model ?? ''}`} model={model ?? undefined} zetId={photoId} />}
    </>
  );
}
