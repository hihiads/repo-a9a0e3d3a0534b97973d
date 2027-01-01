// Gradovi po voznom redu; oni s `live` imaju i kašnjenja uživo (bez GPS-a); poslužiteljski dio je u backend/services/timetableCities.js.
export interface TimetableCity {
  name: string; operator: string;
  /** Vrijednost LAT kojom su izrađene 3D pločice i središte stare jezgre (scripts/city3d) */
  latitude: number; center: [lat: number, lon: number];
  /** Područje grada: [[zapad, jug], [istok, sjever]] */
  bounds: [[number, number], [number, number]];
  /** Boja kojom se u ovom gradu crta neutralni bus; nije boja prijevoznika */
  accent: string;
  trams?: boolean;
  /** Ima kašnjenja uživo, pa je u probi na proba.transitly.eu */
  live?: boolean;
}
export const TIMETABLE_CITIES = {
  split: { name: 'Split', operator: 'Promet Split', latitude: 43.51, center: [43.5081, 16.4402], bounds: [[16.37, 43.48], [16.56, 43.56]], accent: '#1f6fb5', live: true },
  osijek: { name: 'Osijek', operator: 'GPP Osijek', latitude: 45.56, center: [45.56, 18.68], bounds: [[18.58, 45.52], [18.78, 45.585]], accent: '#1c4f9c', trams: true },
  zadar: { name: 'Zadar', operator: 'Liburnija', latitude: 44.12, center: [44.1157, 15.2241], bounds: [[15.19, 44.08], [15.29, 44.16]], accent: '#2a7f8e', live: true },
  pula: { name: 'Pula', operator: 'Pulapromet', latitude: 44.87, center: [44.869, 13.847], bounds: [[13.8, 44.835], [13.9, 44.91]], accent: '#d9a21b', live: true },
  dubrovnik: { name: 'Dubrovnik', operator: 'Libertas', latitude: 42.65, center: [42.641, 18.1105], bounds: [[18.05, 42.625], [18.14, 42.685]], accent: '#d8772a' },
  sibenik: { name: 'Šibenik', operator: 'Gradski parking', latitude: 43.73, center: [43.735, 15.89], bounds: [[15.86, 43.7], [15.945, 43.76]], accent: '#2c8a57', live: true },
  karlovac: { name: 'Karlovac', operator: 'Autotransport', latitude: 45.49, center: [45.491, 15.555], bounds: [[15.51, 45.455], [15.6, 45.52]], accent: '#3b6ea8' },
  sisak: { name: 'Sisak', operator: 'Auto promet', latitude: 45.48, center: [45.485, 16.373], bounds: [[16.33, 45.43], [16.42, 45.51]], accent: '#b23a3a', live: true }
} satisfies Record<string, TimetableCity>;
export type TimetableCityId = keyof typeof TIMETABLE_CITIES;
