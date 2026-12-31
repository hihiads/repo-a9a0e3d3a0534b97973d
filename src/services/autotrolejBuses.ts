import type { Vehicle } from '../types';
import { timetableCity } from './network.ts';

/** Izgledi Autotrolejevih buseva: duljine dijelova u metrima od čela; ime je i ime sličice u /vehicle-icons/autotrolej/ */
export const BUS_LOOKS = {
  man12: { match: /A21 Lion/, sections: [12], gap: 0 },
  man18: { match: /A23 Lion.*NG363/, sections: [10.6, 6.5], gap: 0.9 },
  man18gas: { match: /A23 Lion.*CNG/, sections: [10.6, 6.5], gap: 0.9 },
  man12c: { match: /12C Lion/, sections: [12.2], gap: 0 },
  man18c: { match: /18C Lion/, sections: [10.7, 6.5], gap: 0.9 },
  conecto12: { match: /Conecto I C/, sections: [12], gap: 0 },
  conecto18: { match: /Conecto II G/, sections: [10.6, 6.5], gap: 0.9 },
  citaro18: { match: /Citaro G/, sections: [10.6, 6.5], gap: 0.9 },
  crossway: { match: /Crossway 12M|Arway/, sections: [12], gap: 0 },
  crosswayle: { match: /Crossway LE 12M$/, sections: [12], gap: 0 },
  crosswaylegas: { match: /Crossway LE 12M NP/, sections: [12], gap: 0 },
  urbanway10: { match: /Urbanway 10/, sections: [10.5], gap: 0 },
  urbanway12: { match: /Urbanway 12|Citelis/, sections: [12], gap: 0 },
  urbanway18: { match: /Urbanway 18/, sections: [10.6, 6.5], gap: 0.9 },
  mini: { match: /Navigo|Feniksbus/, sections: [8.3], gap: 0 },
  karsan: { match: /Karsan/, sections: [10.75], gap: 0 },
  // Gradovi po voznom redu: model vozila nije poznat, pa bus i tramvaj imaju neutralan izgled
  cityBus: { match: /(?!)/, sections: [12], gap: 0 },
  cityTram: { match: /(?!)/, sections: [14], gap: 0 }
} satisfies Record<string, { match: RegExp; sections: number[]; gap: number }>;
export type BusLook = keyof typeof BUS_LOOKS;

/** Bus bez poznatog modela dobiva boju po seriji: 3xx je električna, 8xx plinska, ostalo dizel */
export function busLook({ type, model, garageNumber }: Pick<Vehicle, 'model' | 'garageNumber'> & { type?: Vehicle['type'] }): BusLook {
  if (timetableCity) return type === 'tram' ? 'cityTram' : 'cityBus';
  const known = (Object.keys(BUS_LOOKS) as BusLook[]).find(look => BUS_LOOKS[look].match.test(model ?? ''));
  const series = garageNumber?.length === 3 ? garageNumber[0] : '';
  return known ?? (series === '3' ? 'karsan' : series === '8' ? 'urbanway12' : series === '1' ? 'mini' : 'man12');
}

/** Metara oko busa i iznad krova na bočnom crtežu */
export const BUS_DRAWING = { side: 0.35, height: 3.7 };
export const busMeters = (look: BusLook) => { const { sections, gap } = BUS_LOOKS[look]; return sections.reduce((sum, length) => sum + length + gap, BUS_DRAWING.side * 2 - gap); };
