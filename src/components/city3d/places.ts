import { isPrague, isZagreb, timetableCity } from '../../services/network.ts';
import { toPlane } from './fleet.ts';
import { CITY, type Place, type Town } from './tile.ts';

// Metri u ravnini 3D karte (toPlane): x prema istoku, y prema jugu.

/** Zgrade iz gradskog modela umjesto kojih crtamo vlastite modele (landmarks.ts) */
const HIDDEN: Place[] = !isZagreb ? [] : [
  { x: 442.4, y: -111.2, radius: 4 },                                                                           // katedrala
  { x: -317, y: 451, radius: 36 },                                                                              // HNK
  { x: 360.6, y: 985, radius: 16 }, { x: 289, y: 990, radius: 12 }, { x: 433, y: 978, radius: 12 },             // Glavni kolodvor
  { x: 349.6, y: 712.2, radius: 28 },                                                                           // Umjetnički paviljon
  { x: -40, y: -324.9, radius: 5 }, { x: -25.1, y: -326.5, radius: 4 }, { x: -22.8, y: -333, radius: 6 },       // sv. Marko i zvonik
  { x: -66.4, y: -126.8, radius: 4 },                                                                           // Lotrščak
  { x: 1012.4, y: 393.3, radius: 5 },                                                                           // Meštrovićev paviljon
  { x: 246.5, y: 32.8, radius: 5 }, { x: 357.2, y: 872, radius: 5 }                                             // postolja kipova
];

const LOOKS: Town['looks'] = !isZagreb ? [] : [
  { x: -826, y: 1151, radius: 25, style: 1 },  // Cibonin toranj
  { x: -940, y: 1520, radius: 45, style: 2 },  // Zagrepčanka
  { x: 134, y: 72, radius: 16, style: 3 },     // Ilički neboder
  { x: -612, y: 735, radius: 22, style: 4 }    // Westin
];

/** Karta ga šalje radniku uz svaku pločicu, jer radnik po svojoj adresi ne zna koji je grad otvoren */
export const TOWN: Town = { old: { ...toPlane(...CITY.center), radius: isPrague ? 2600 : isZagreb ? 1500 : timetableCity ? 700 : 1100 }, hidden: HIDDEN, looks: LOOKS };
