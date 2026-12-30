import { useEffect, useState } from 'react';
import { t } from '../services/i18n';
import { safeHttpUrl } from '../services/safeUrl';
import { ownPhotoUrl, photosForModel } from '../services/vehiclePhotos';
import { API_ROOT } from '../services/platform';

type UploadedPhoto = { model: string; revision: string; revisions?: string[] };

export default function VehiclePhotoGallery({ model, zetId }: { model?: string; zetId?: string }) {
  const [uploaded, setUploaded] = useState<UploadedPhoto>();
  const [loading, setLoading] = useState(Boolean(zetId));
  const url = zetId ? `${API_ROOT}/vehicle-photos/${encodeURIComponent(zetId)}` : undefined;

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal }).then(response => response.ok ? response.json() as Promise<UploadedPhoto> : undefined)
      .then(photo => {
        if (!controller.signal.aborted) setUploaded(photo);
      }).catch(() => {}).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [url]);

  if (loading) return <p role="status" className="px-3 pb-2 text-xs text-slate-600">{t("Učitavam fotografije…")}</p>;
  const ownUrl = ownPhotoUrl(zetId);
  const uploadedUrls = uploaded ? (uploaded.revisions ?? [uploaded.revision]).map(revision => `${url}/${encodeURIComponent(revision)}.webp`) : [];
  const imageUrls = ownUrl ? [...uploadedUrls, ownUrl] : uploadedUrls;
  if (imageUrls.length) {
    const name = uploaded?.model ?? model;
    return <figure className="px-2 pb-2">
      <div className={imageUrls.length > 1 ? 'grid grid-cols-2 gap-2' : undefined}>
        {imageUrls.map((imageUrl, index) => <a key={imageUrl} href={imageUrl} target="_blank" rel="noopener noreferrer" aria-label={t("Otvori fotografiju vozila")}>
          <img src={imageUrl} alt={name ?? ''} decoding="async" loading={index ? 'lazy' : undefined}
            onError={() => uploadedUrls.length === 1 && imageUrl !== ownUrl && setUploaded(undefined)}
            className="aspect-[4/3] w-full rounded-lg bg-slate-100 object-contain" />
        </a>)}
      </div>
      <figcaption className="px-1 pt-1.5 text-xs text-slate-600">{name && `${name} · `}{zetId?.startsWith('cz') ? `PID ${zetId.slice(2)}` : zetId?.startsWith('ri') ? `Autotrolej ${zetId.slice(2)}` : `ZET ${zetId}`}</figcaption>
    </figure>;
  }

  const photos = photosForModel(model ?? '', zetId?.startsWith('ri') ? 'rijeka' : undefined);
  if (!photos.length) {
    return <p className="px-3 pb-2 text-xs text-slate-600">{t("Fotografije ovog modela još nisu dostupne.")}</p>;
  }

  return (
    <div className="grid grid-cols-2 gap-2 px-2 pb-2">
      {photos.map(photo => <figure key={photo.file} className="min-w-0 rounded-lg border border-slate-200">
        <a href={safeHttpUrl(photo.source)} target="_blank" rel="noopener noreferrer">
          <img src={`/vehicle-photos/${photo.file}`} alt={model} loading="lazy" decoding="async"
            className="aspect-[4/3] w-full rounded-t-lg bg-slate-100 object-contain" />
        </a>
        <figcaption className="break-words px-2 py-1.5 text-[11px] leading-snug text-slate-600">
          <a href={safeHttpUrl(photo.source)} target="_blank" rel="noopener noreferrer" className="underline">{photo.author}</a>
          {' · '}
          <a href={safeHttpUrl(photo.licenseUrl)} target="_blank" rel="noopener noreferrer" className="underline">{photo.license}</a>
          <span className="block">{t("Umanjena fotografija")}</span>
          {photo.example && <span className="block font-semibold">{t("Isti model kod drugog prijevoznika")}</span>}
        </figcaption>
      </figure>)}
    </div>
  );
}
