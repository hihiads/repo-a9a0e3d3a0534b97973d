import rijekaPhotos from '../data/rijekaPhotos.json';
import vehiclePhotos from '../data/vehiclePhotos.json';

export interface ModelPhoto {
  file: string;
  author: string;
  license: string;
  licenseUrl: string;
  source: string;
  /** Isti model kod drugog prijevoznika */
  example?: boolean;
}

const models: [keyof typeof vehiclePhotos, RegExp][] = [
  ['tmk-2400', /\b(?:tmk|nt) 2400\b/],
  ['tmk-2300', /\b(?:tmk|nt) (?:2300|2200 k)\b/],
  ['tmk-2200', /\b(?:tmk|nt) 2200\b/],
  ['tmk-2100', /\btmk 2100\b/],
  ['tatra-kt4yu', /\bkt4\s*yu\b/],
  ['tatra-t4yu', /\bt4\s*yu\b/],
  ['adtranz-gt6m', /\bgt6m\b/],
  ['crossway-electric', /\bcrossway le(?: city)? (?:elec|electric)\b/],
  ['crossway-le', /\bcrossway le\b/],
  ['crossway-line', /\bcrossway line\b/],
  ['urbanway-cng', /\burbanway 12\s*m? cng\b/],
  ['urbanway-diesel', /\burbanway 12\s*m\b(?! (?:cng|elec|electric|hybrid)\b)/],
  ['feniks-fbi83m', /\bfbi 83\s*m\b(?! e\b)/],
  ['man-nl313', /\bman\b.*\bnl\s*313\b/],
  ['man-ng363', /\bman\b.*\bng\s*363\b/],
  ['man-nl363', /\bman\b.*\bnl\s*363\b/],
  ['man-nl323', /\bman\b.*\bnl\s*323\b/],
  ['man-nl360', /\bman\b.*\bnl\s*360\b/],
  ['man-12c-hybrid', /\blions city 12\s*c efficienthybrid\b/],
  ['man-12e', /\blions city 12\s*e\b/],
  ['man-18e', /\blions city 18\s*e\b/],
  ['citaro-facelift-g', /\bcitaro g facelift\b/],
  ['citaro-c2-g', /\bcitaro c2\s*g\b/],
  ['citaro-c2', /\bcitaro c2\b/]
];

/** Autotrolejevi modeli imaju svoje slike, po točnom nazivu modela, jer su ZET-ovi busevi druge boje */
export function photosForModel(model: string, city?: 'rijeka'): ModelPhoto[] {
  if (city) return (rijekaPhotos as Record<string, ModelPhoto[]>)[model] ?? [];
  const normalized = model.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const match = models.find(([, pattern]) => pattern.test(normalized));
  return match ? vehiclePhotos[match[0]] : [];
}

/** Vozila (ZET ID) s vlastitom fotografijom u public/vehicle-photos/zet; tramvaj je "10" + garažni broj */
const ownPhotos = ['255', '561', '605', '651', '655', '10485', '102217'];

export const ownPhotoUrl = (zetId?: string) => zetId && ownPhotos.includes(zetId) ? `/vehicle-photos/zet/${zetId}.webp` : undefined;
