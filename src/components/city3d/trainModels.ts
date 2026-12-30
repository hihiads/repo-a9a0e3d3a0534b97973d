import type { FleetOptions } from './fleet';
import type { Vehicle } from '../../types';
import { ModelPainter, Piece, type Builder, type Part as ModelPart, type Side } from './modelPainter.ts';

// Vlastiti modeli HŽPP vlakova: geometrija i oplata crtaju se u kodu, bez preuzetih modela i slika.
// Serije i sastav javlja HŽPP Live; mjere u metrima, x od čela prema kraju, z od tračnice.

type Shape = 'nose' | 'middle' | 'power' | 'cab' | 'cabs' | 'coach' | 'electric' | 'hood' | 'shunter' | 'motor';
export interface Part extends ModelPart { shape: Shape }
/** `flip`: upravljačnica mu je na stražnjem kraju */
interface Model { parts: Part[]; gap: number; flip?: boolean; trainset?: boolean }

const HEIGHT = 4.5;
const GLASS = '#1b242e', BAND = '#14171b', DARK = '#26282b';
const windows = ({ glass }: Side, from: number, to: number, pitch: number, wide: number, low: number, high: number, skip: number[] = []) => {
  const count = Math.floor((to - from) / pitch), start = from + (to - from - count * pitch) / 2;
  for (let i = 0; i < count; i++) {
    const x = start + i * pitch + (pitch - wide) / 2;
    if (!skip.some(door => x < door + 0.95 && x + wide > door - 0.95)) glass(x, x + wide, low, high, GLASS);
  }
};
const door = ({ paint, glass }: Side, at: number, color: string, low = 0.75, high = 3.05, frame = DARK) => {
  paint(at - 0.82, at + 0.82, low, high + 0.08, frame);
  paint(at - 0.74, at - 0.03, low, high, color); paint(at + 0.03, at + 0.74, low, high, color);
  glass(at - 0.56, at - 0.2, 1.7, 2.8, GLASS); glass(at + 0.2, at + 0.56, 1.7, 2.8, GLASS);
};

interface Livery { body: string; roof: string; line: string; low: string; under?: string; skirt?: string; door: string; frame?: string; top?: string; wave?: string }

/** Niskopodni vlakovi (Končar, Stadler): crna traka prozora, crte u boji i nagnuto čelo */
function trainset(lengths: number[], doors: number[][], look: Livery, power = 1): Model {
  const skin = (length: number, at: number[], end: boolean): Part['draw'] => side => {
    const { paint, shape } = side, start = end ? 3.4 : 0;
    paint(0, length, 0, HEIGHT, look.body);
    paint(0, length, 3.72, HEIGHT, look.top ?? look.roof);
    paint(0, length, 0, 0.78, look.skirt ?? '#a9abac');
    paint(start, length, 1.42, 3.1, BAND);
    if (end) {
      // Crna traka počinje lukom iza kabine, a vjetrobran prelazi preko cijelog kosog čela
      shape([[2.3, 1.42], [3.4, 1.42], [3.4, 3.1], [3.25, 3.1], [2.8, 2.6]], BAND);
      shape([[0.62, 1.98], [2.9, 2.5], [3.1, 3.2], [3.0, HEIGHT], [0.5, HEIGHT]], GLASS, true);
      paint(0, 0.35, 0.45, 0.95, DARK);
    }
    paint(end ? 1.6 : 0, length, 1.02, 1.42, look.low);
    if (look.under) paint(end ? 1.8 : 0, length, 0.86, 1.02, look.under);
    paint(end ? 2.6 : 0, length, 3.34, 3.46, look.line);
    if (look.wave) shape(end ? [[2.4, 1.0], [4.6, 1.0], [6.2, 3.1], [5.2, 3.1], [3.4, 2.4]] : [[2, 0.8], [6, 0.8], [8.4, 3.7], [4.4, 3.7]], look.wave);
    windows(side, start + 0.3, length - 0.4, 1.75, 1.5, 1.72, 2.82, at);
    for (const spot of at) door(side, spot, look.door, 0.62, 3.0, look.frame ?? DARK);
    paint(length - 0.14, length, 0.6, 3.9, DARK);
    if (!end) paint(0, 0.14, 0.6, 3.9, DARK);
  };
  // Jednaki dijelovi (dva čela, dva srednja) dijele istu oplatu
  const parts = new Map<string, Part>();
  const part = (length: number, at: number[], end: boolean, index: number): Part => {
    const shape = end ? 'nose' : index === power ? 'power' : 'middle', key = `${length} ${at} ${end}`, same = parts.get(key + shape);
    if (same) return same;
    const twin = [...parts].find(([other]) => other.startsWith(key))?.[1], made = { shape, length, draw: twin?.draw ?? skin(length, at, end) } as Part;
    parts.set(key + shape, made);
    return made;
  };
  const last = lengths.length - 1;
  return { parts: lengths.map((length, i) => part(length, doors[i], i === 0 || i === last, i)), gap: 0.12, trainset: true };
}

const ends = (lengths: number[], first: number[], middle: number[]) => lengths.map((_, i) => i === 0 || i === lengths.length - 1 ? first : middle);
const KONCAR = { body: '#f0f0ed', roof: '#d6d8d7' };
const REGIONAL = [20.9, 16.6, 16.6, 20.9];
const red6112 = trainset(REGIONAL, ends(REGIONAL, [9.6], [4.9]), { ...KONCAR, line: '#e0121a', low: '#e0121a', door: '#dc1118' });
const blue6112 = trainset(REGIONAL, ends(REGIONAL, [9.4, 16], [4.9, 11.4]), { ...KONCAR, line: '#1082ee', low: '#1082ee', under: '#0020a2', door: '#1b78dc' });
const city6112 = trainset(REGIONAL, ends(REGIONAL, [9.4, 16], [4.9, 11.4]), { ...KONCAR, line: '#0a10d8', low: '#0a10d8', under: '#0b83ed', door: '#0a10d8' });
const dark6112 = trainset(REGIONAL, ends(REGIONAL, [9.6], [4.9]), { ...KONCAR, line: '#a30a0a', low: '#a30a0a', under: '#ee0f18', door: '#8f0a0a' });
const grey6112 = trainset(REGIONAL, ends(REGIONAL, [9.6], [4.9]), { ...KONCAR, line: '#e6e4df', low: '#c4c4c2', under: '#d21c1c', door: '#3a3d40' });
const sky6112 = trainset(REGIONAL, ends(REGIONAL, [9.4, 16], [4.9, 11.4]), { ...KONCAR, line: '#4080e0', low: '#e4e2dc', under: '#4080e0', door: '#33373b', top: '#4080e0' });
const plain = trainset(REGIONAL, ends(REGIONAL, [9.6], [4.9]), { body: '#d9dcde', roof: '#a9adb0', line: '#8a9096', low: '#8a9096', door: '#6f767c' });

/** Sanduk s jednom ili dvije ravne upravljačnice, prozori jedan po jedan */
function railcar(shape: Shape, length: number, look: { body: string; low: string; lowTo: number; band?: string; bandFrom?: number; roof: string; door: string; doors: number[]; stripe?: string; window: [number, number]; front?: string }): Model {
  return {
    gap: 0.7,
    parts: [{ shape, length, draw: side => {
      const { paint, glass } = side, [low, high] = look.window;
      paint(0, length, 0, HEIGHT, look.body); paint(0, length, 3.42, HEIGHT, look.roof);
      paint(0, length, 0, look.lowTo, look.low); paint(0, length, 0, 0.8, DARK);
      if (look.band) paint(0, length, look.bandFrom ?? 1.9, 3.3, look.band);
      if (look.stripe) paint(0, length, look.lowTo, look.lowTo + 0.14, look.stripe);
      for (let x = 2.4; x < length - 1.6; x += 1.9) if (!look.doors.some(at => Math.abs(at - x - 0.6) < 1.5)) {
        paint(x - 0.07, x + 1.27, low - 0.07, high + 0.07, '#b9bdc0'); glass(x, x + 1.2, low, high, GLASS);
      }
      for (const at of look.doors) door(side, at, look.door, 0.8, 3.15, look.door);
      const front = (from: number, to: number) => { if (look.front) paint(from, to, 0.8, 2.1, look.front); glass(from, to, 2.1, 3.2, GLASS); };
      front(0, 0.42); if (shape === 'cabs') front(length - 0.42, length);
      if (shape === 'cab') paint(length - 0.1, length, 0.8, 3.4, DARK);
      if (shape !== 'middle') { glass(0.75, 1.5, 2.1, 2.95, GLASS); if (shape === 'cabs') glass(length - 1.5, length - 0.75, 2.1, 2.95, GLASS); }
    } }]
  };
}

function coach(look: { body: string; band: string; bandTo: number; stripe?: string; low?: string; roof?: string; top?: string }, length = 24.5): Model {
  return { gap: 0.75, parts: [{ shape: 'coach', length, draw: side => {
    const { paint, glass } = side;
    paint(0, length, 0, HEIGHT, look.body); paint(0, length, 3.5, HEIGHT, look.roof ?? '#8e9092');
    paint(2.4, length - 2.4, 1.95, look.bandTo, look.band);
    if (look.low) paint(0, length, 0.95, 1.95, look.low);
    if (look.stripe) { paint(0, length, 1.62, 1.74, look.stripe); paint(0, length, 1.42, 1.5, look.stripe); }
    if (look.top) paint(0, length, 3.32, 3.5, look.top);
    paint(0, length, 0, 0.95, '#5d6063');
    windows(side, 2.6, length - 2.6, 1.95, 1.4, 2.1, 3.0);
    for (const at of [1.25, length - 1.25]) { paint(at - 0.42, at + 0.42, 0.85, 3.2, '#e4e6e7'); paint(at - 0.45, at - 0.4, 0.85, 3.2, DARK); paint(at + 0.4, at + 0.45, 0.85, 3.2, DARK); glass(at - 0.24, at + 0.24, 2.05, 2.95, GLASS); }
    paint(0, 0.1, 0.8, 3.7, DARK); paint(length - 0.1, length, 0.8, 3.7, DARK);
  } }] };
}

function electric(length: number, look: { body: string; low: string; upper?: string; stripe: string; roof: string; plow: string; art?: string }): Model {
  return { gap: 0.75, parts: [{ shape: 'electric', length, draw: ({ paint, glass, shape }) => {
    paint(0, length, 0, HEIGHT, look.body); paint(0, length, 3.55, HEIGHT, look.roof);
    if (look.upper) paint(0, length, 2.45, 3.55, look.upper);
    if (look.art) shape([[2.2, 1.35], [length - 2.6, 1.35], [length - 3.6, 3.3], [3.2, 3.3]], look.art);
    paint(0, length, 0, 1.35, look.low);
    paint(1.8, length - 1.8, 1.72, 1.82, look.stripe);
    paint(2.6, length - 2.6, 3.28, 3.52, DARK); // rešetke za hlađenje
    for (let x = 4; x < length - 3; x += (length - 8) / 3) glass(x - 0.28, x + 0.28, 2.5, 3.06, GLASS);
    for (const [from, to, side] of [[0, 0.5, 1.0], [length - 0.5, length, length - 1.8]]) {
      paint(from, to, 0.35, 0.75, look.plow);
      glass(from, to, 2.3, 3.25, GLASS); glass(side, side + 0.8, 2.3, 3.1, GLASS);
    }
  } }] };
}

const GREY_COACH = { body: '#f1f3f2', band: '#949294', bandTo: 3.4, stripe: '#d3222a' };
const SLOVENIAN = { body: '#dfe2e3', band: '#8fa6b2', bandTo: 3.2, low: '#00678f', top: '#12a5e8', roof: '#a4a7a9' };
const BLUE_7121 = { body: '#efefef', low: '#1a84f0', lowTo: 1.28, band: '#1a84f0', bandFrom: 1.75, roof: '#a7a49c', door: '#0f6fd6', window: [2.15, 2.85] as [number, number], front: '#1a84f0' };
const GANZ = { body: '#e7e7e7', low: '#dcdcd8', lowTo: 1.0, band: '#00217b', bandFrom: 1.95, roof: '#8d8d8c', door: '#001a63', stripe: '#00217b', window: [2.2, 3.0] as [number, number], front: '#00217b' };

const diesel2044: Model = { gap: 0.75, parts: [{ shape: 'hood', length: 17, draw: ({ paint, glass }) => {
  paint(0, 17, 0, HEIGHT, '#2446ac'); paint(0, 17, 3.62, HEIGHT, '#17317f'); paint(0, 17, 0, 1.3, DARK);
  paint(0, 17, 1.3, 1.42, '#e8cf3a');
  paint(4.6, 16.4, 2.42, 2.52, '#cfd2d6'); paint(12.6, 15.4, 2.0, 3.3, '#15181d');
  for (let x = 5.4; x < 12; x += 1.1) paint(x, x + 0.05, 1.5, 3.5, '#17317f');
  glass(1.9, 2.25, 2.5, 3.5, GLASS); glass(2.5, 3.2, 2.45, 3.4, GLASS); glass(3.45, 4.0, 2.45, 3.4, GLASS);
} }] };
const shunter2132: Model = { gap: 0.75, parts: [{ shape: 'shunter', length: 10.5, draw: ({ paint, glass }) => {
  paint(0, 10.5, 0, HEIGHT, '#b32a1e'); paint(0, 10.5, 0, 1.25, DARK); paint(0, 0.2, 0.6, 1.3, '#e8cf3a');
  for (let x = 1.2; x < 5.6; x += 0.9) paint(x, x + 0.05, 1.4, 2.4, '#7f1b13');
  paint(6, 8.6, 3.55, HEIGHT, '#7f1b13'); glass(6.35, 7.15, 2.5, 3.4, GLASS); glass(7.45, 8.25, 2.5, 3.4, GLASS); glass(5.95, 6.1, 2.5, 3.4, GLASS); glass(8.5, 8.65, 2.5, 3.4, GLASS);
} }] };

const swinger: Model = { gap: 0.5, parts: [{ shape: 'nose', length: 25.8, draw: side => {
  const { paint, shape } = side;
  paint(0, 25.8, 0, HEIGHT, '#f6f7f7'); paint(0, 25.8, 0, 1.05, '#646668'); paint(0, 25.8, 3.75, HEIGHT, '#d5d8da');
  paint(2.2, 25.8, 1.45, 1.56, '#003584'); paint(2.6, 25.8, 3.38, 3.5, '#e0282e');
  shape([[0.6, 1.95], [2.9, 2.45], [3.1, HEIGHT], [0.5, HEIGHT]], GLASS, true);
  windows(side, 4.4, 24, 2, 1.35, 2.1, 2.9, [7.4]); door(side, 7.4, '#eceeef', 0.8, 3.1); door(side, 24.4, '#eceeef', 0.8, 3.1);
  paint(25.66, 25.8, 0.8, 3.8, DARK);
} }] };
const fiat = railcar('cabs', 24.4, { body: '#ededed', low: '#5f5f56', lowTo: 1.12, stripe: '#0020a2', band: '#ededed', roof: '#8d8f90', door: '#c9cccd', doors: [2.6, 21.8], window: [2.15, 2.95], front: '#dfe3e6' });

const turned = (model: Model): Model => ({ ...model, flip: true });
const blue7121 = railcar('cab', 21, { ...BLUE_7121, doors: [1.9, 9] }), ganz = railcar('cab', 22.6, { ...GANZ, doors: [8.3, 15.6] });
const grey = coach(GREY_COACH), longGrey = coach(GREY_COACH, 26.4), sleeper = coach({ body: '#f1f3f2', band: '#0a249a', bandTo: 3.4, low: '#0a249a', stripe: '#d3222a' });

/** Izgled po broju slike u HŽPP Liveu; nepoznat broj uzima izgled svoje serije */
const LOOKS: Record<string, Model> = {
  2624: red6112, 2625: blue6112, 5294: city6112, 7380: dark6112, 705: grey6112, 706: sky6112,
  7379: trainset([20.9, 16.7, 20.9], [[9.6], [4.9, 11.6], [9.6]], { ...KONCAR, line: '#e0121a', low: '#e0121a', door: '#dc1118' }, -1),
  7503: trainset(REGIONAL, ends(REGIONAL, [14.8], [11.7]), { body: '#e4e5ea', roof: '#e9e9ea', line: '#00228c', low: '#00228c', skirt: '#d9d9da', door: '#123a9e', frame: '#d99a2b' }),
  4397: trainset([22.7, 17.5, 17.5, 22.9], [[9.8], [4.9], [12.4], [9.8]], { body: '#f3f3f3', roof: '#3f4143', line: '#f3f3f3', low: '#00aaff', skirt: '#f3f3f3', door: '#12a0ea', wave: '#00aaff' }),
  6149: trainset([20.9, 21], [[9.4], [9.4]], { ...KONCAR, line: '#dd1a1f', low: '#dd1a1f', under: '#4d7f24', door: '#cfd2d0', frame: '#4d7f24' }, -1),
  6040: trainset([21, 14.4, 20.8], [[9.4], [6.8], [9.4]], { ...KONCAR, line: '#b01217', low: '#b01217', under: '#4d7f24', door: '#cfd2d0', frame: '#4d7f24' }),
  2626: trainset([23.6, 22.9, 23.9], [[8.9], [7.2, 14.6], [8.9]], { body: '#b4b6b8', roof: '#8b8e91', line: '#de1f22', low: '#8f9294', under: '#de1f22', skirt: '#7d8083', door: '#e01a1c' }, -1),
  710: blue7121, '710-b': turned(blue7121), 1933: blue7121, 709: turned(blue7121), 2628: fiat, 713: swinger, 714: turned(swinger),
  7326: ganz, 7327: turned(ganz), 7328: railcar('motor', 21.1, { ...GANZ, doors: [6.7, 14.3] }),
  5793: electric(15.6, { body: '#01375f', low: '#2e3032', stripe: '#a5c8d1', roof: '#0a2c4a', plow: '#d99a2b' }),
  716: electric(15.6, { body: '#0a3a5e', low: '#2e302e', stripe: '#dfe9d2', roof: '#0a2c4a', plow: '#d99a2b', art: '#7db84a' }),
  717: electric(15.9, { body: '#ea1010', low: '#2a2e2d', stripe: '#ffffff', roof: '#5f6264', plow: '#d8c832' }),
  2629: electric(15.9, { body: '#ee3208', upper: '#ffd400', low: '#a01208', stripe: '#ee3208', roof: '#e0650f', plow: '#e8c800' }),
  7336: diesel2044, 719: shunter2132,
  696: grey, 695: grey, 7134: grey, 686: grey, 682: grey, 2402: grey, 7373: grey, 3659: grey, 690: longGrey, 691: longGrey,
  2431: coach(SLOVENIAN), 644: coach(SLOVENIAN, 26.4),
  698: coach({ body: '#f1f3f2', band: '#12308c', bandTo: 3.4, stripe: '#00217b' }), 3660: sleeper, 5663: sleeper
};
const BY_SERIES: Record<string, string> = { 6112: '2624', '6112.1': '706', 7023: '7379', 7024: '7503', 510: '4397', 6012: '6149', 6211: '6040', 7022: '2626', 7121: '710', 4121: '709', 7122: '2628', 7123: '713', 4111: '7326', 5111: '7327', 6111: '7328', 1141: '5793', 1142: '717', 2044: '7336', 2132: '719' };
const UNKNOWN: Record<string, Model> = {
  l: electric(15.9, { body: '#6d757c', low: '#33373a', stripe: '#cfd4d8', roof: '#4b5157', plow: '#4b5157' }),
  w: coach({ body: '#e3e6e8', band: '#8a9299', bandTo: 3.4 }), m: plain,
  // Zamjenski autobus na dionici zatvorenoj zbog radova
  b: railcar('cabs', 12, { body: '#f4f5f5', low: '#1b5fae', lowTo: 1.5, band: '#1b242e', bandFrom: 1.9, roof: '#d5d8da', door: '#1b5fae', doors: [2.4, 7.4], window: [2.0, 3.1], front: '#1b5fae' })
};
const own = <T,>(table: Record<string, T>, key: string): T | undefined => Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
const modelOf = (car: string) => { const [series, look, kind] = car.split('/'); return own(LOOKS, look) ?? own(LOOKS, own(BY_SERIES, series) ?? '') ?? own(UNKNOWN, kind) ?? plain; };

const PARTS: Part[] = [...new Set([...Object.values(LOOKS), ...Object.values(UNKNOWN)].flatMap(model => model.parts))];
export const partOf = (kind: number) => PARTS[Math.abs(kind) - 1];

export type Train = Vehicle & { ahead: number; cars: string[]; category: string };

/** Vlak -> dijelovi od čela prema kraju. Kind je redni broj dijela + 1, negativan kad je okrenut unatrag */
export function trainSpec(vehicle: Pick<Train, 'cars'> | Vehicle): ReturnType<NonNullable<FleetOptions['spec']>> {
  const { cars } = vehicle as Train, models = (cars?.length ? cars : ['//m']).map(modelOf);
  const sections: number[] = [], kinds: number[] = [];
  for (const model of models) model.parts.forEach((part, i) => {
    const turned = model.trainset ? i > 0 && i === model.parts.length - 1 : model.flip;
    sections.push(part.length); kinds.push((PARTS.indexOf(part) + 1) * (turned ? -1 : 1));
  });
  return { sections, kinds, gap: Math.max(...models.map(model => model.gap)) };
}

// --- Geometrija ---------------------------------------------------------------------------------------------------

const flat = (length: number, half: number, top: number): [number, number, number][] => [[0, half, top], [length, half, top]];
/** Čelo upravljačnice: ravno dolje, gore vjetrobran blago nagnut */
const cab = (half: number, top: number): [number, number, number][] => [[0, half * 0.94, 2.1], [0.42, half * 0.99, top - 0.35], [0.8, half, top]];

export const SHAPES: Record<Shape, (b: Builder, length: number) => void> = {
  nose(b, length) {
    b.loft([[0, 0.72, 1.35], [0.35, 0.98, 1.95], [1, 1.2, 2.55], [2, 1.35, 3.15], [3.1, 1.42, 3.62], [4.4, 1.44, 3.86], [5.6, 1.44, 3.92], [length, 1.44, 3.92]], 0.42);
    b.lamps(Piece.FrontLamp, 0.42, 0.78, 1.32, 0.1); b.bogie(4.6); b.bogie(length - 0.6);
    b.box(Piece.Roof, 7, 10.5, -0.95, 0.95, 3.86, 4.16); b.box(Piece.Roof, 12.5, 15.5, -0.95, 0.95, 3.86, 4.12);
  },
  middle(b, length) { b.loft(flat(length, 1.44, 3.92), 0.42); b.bogie(length - 0.6); b.box(Piece.Roof, 2.5, 6.5, -0.95, 0.95, 3.86, 4.14); b.box(Piece.Roof, 9, 12, -0.95, 0.95, 3.86, 4.1); },
  power(b, length) { b.loft(flat(length, 1.44, 3.92), 0.42); b.bogie(length - 0.6); b.box(Piece.Roof, 1.5, 6, -0.95, 0.95, 3.86, 4.14); b.pantograph(length - 3.5, 3.9); },
  cab(b, length) { b.loft([...cab(1.42, 3.7), [length, 1.42, 3.7]], 0.75); b.lamps(Piece.FrontLamp, 0, 0.85, 1.4); b.bogie(3.9); b.bogie(length - 3.9); b.box(Piece.Under, 7, length - 7, -1.1, 1.1, 0.4, 0.8); b.box(Piece.Roof, 0.9, 2.3, -0.8, 0.8, 3.66, 3.98); },
  cabs(b, length) {
    const front = cab(1.42, 3.75), back = cab(1.42, 3.75).reverse().map(([x, half, top]): [number, number, number] => [length - x, half, top]);
    b.loft([...front, ...back], 0.75); b.lamps(Piece.FrontLamp, 0, 0.85, 1.4); b.lamps(Piece.RearLamp, length, 0.85, 1.4);
    const axle = Math.min(3.9, length / 4), edge = Math.min(7, length / 3);
    b.bogie(axle); b.bogie(length - axle); b.box(Piece.Under, edge, length - edge, -1.1, 1.1, 0.4, 0.8); b.box(Piece.Roof, length * 0.37, length * 0.61, -0.7, 0.7, 3.7, 3.95);
  },
  motor(b, length) { b.loft(flat(length, 1.44, 3.75), 0.75); b.bogie(3.6); b.bogie(length - 3.6); b.pantograph(3.6, 3.72); b.pantograph(length - 3.6, 3.72); b.box(Piece.Roof, 6.5, length - 6.5, -0.5, 0.5, 3.7, 3.95); },
  coach(b, length) { b.loft(flat(length, 1.41, 3.98), 0.85); b.bogie(3.2); b.bogie(length - 3.2); b.box(Piece.Under, 7, 11, -1.15, 1.15, 0.42, 0.9); b.box(Piece.Under, 13, length - 7, -1.15, 1.15, 0.42, 0.9); b.lamps(Piece.RearLamp, length, 1.05, 1.5, 0.04); },
  electric(b, length) {
    const front = cab(1.46, 3.72), back = cab(1.46, 3.72).reverse().map(([x, half, top]): [number, number, number] => [length - x, half, top]);
    b.loft([...front, ...back], 0.95, 0.8); b.box(Piece.Under, 0.05, 0.4, -1.3, 1.3, 0.35, 0.95); b.box(Piece.Under, length - 0.4, length - 0.05, -1.3, 1.3, 0.35, 0.95);
    b.lamps(Piece.FrontLamp, 0, 0.95, 1.55); b.lamps(Piece.RearLamp, length, 0.95, 1.55);
    b.bogie(3.9); b.bogie(length - 3.9); b.box(Piece.Under, 6.4, length - 6.4, -1.1, 1.1, 0.35, 0.95);
    b.box(Piece.Roof, 5.2, length - 5.2, -0.7, 0.7, 3.68, 4.0); b.pantograph(3.1, 3.7); b.pantograph(length - 3.1, 3.7);
  },
  hood(b, length) {
    b.loft(flat(length, 1.42, 1.42), 0.9, 0.1); b.loft([[0.9, 0.95, 2.7], [1.95, 0.95, 2.85]], 1.4, 0.5); b.loft([[1.95, 1.4, 3.85], [2.05, 1.4, 4.02], [4.3, 1.4, 4.02]], 1.4, 0.7); b.loft([[4.3, 0.98, 3.78], [length - 0.7, 0.98, 3.78]], 1.4, 0.5);
    for (const side of [-1.38, 1.36]) { b.box(Piece.Pantograph, 4.5, length - 0.5, side, side + 0.03, 2.36, 2.41); for (let x = 4.6; x < length; x += 2.9) b.box(Piece.Pantograph, x, x + 0.04, side, side + 0.03, 1.42, 2.4); }
    b.lamps(Piece.FrontLamp, 0.9, 0.55, 2.35); b.lamps(Piece.RearLamp, length - 0.7, 0.55, 3.2);
    b.bogie(4, 3); b.bogie(length - 4, 3); b.box(Piece.Under, 6.8, length - 6.8, -1.15, 1.15, 0.35, 0.95); b.box(Piece.Roof, 13, 15.2, -0.7, 0.7, 3.75, 3.95); b.box(Piece.Roof, 8, 8.8, -0.25, 0.25, 3.75, 4.15);
  },
  shunter(b, length) {
    b.loft(flat(length, 1.4, 1.35), 0.8, 0.1); b.loft([[0.7, 0.95, 2.55], [6, 0.95, 2.65]], 1.3, 0.4); b.loft([[6, 1.38, 3.95], [8.6, 1.38, 3.95]], 1.3, 0.5); b.loft([[8.6, 0.95, 2.3], [length - 0.4, 0.95, 2.3]], 1.3, 0.4);
    b.lamps(Piece.FrontLamp, 0.7, 0.6, 2.1); b.lamps(Piece.RearLamp, length - 0.4, 0.6, 1.9); b.bogie(3); b.bogie(length - 3);
  }
};

/** Crta vlakove umjesto tramvaja i buseva u CityLayeru */
export const trainPainter = () => new ModelPainter(PARTS, SHAPES, { row: 64, height: HEIGHT });
