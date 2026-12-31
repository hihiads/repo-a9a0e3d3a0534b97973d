import { BUS_DRAWING, BUS_LOOKS, busLook, busMeters, type BusLook } from '../../services/autotrolejBuses.ts';
import { timetableCity } from '../../services/network.ts';
import type { FleetOptions } from './fleet.ts';
import { ModelPainter, Piece, type Builder, type Part, type Side } from './modelPainter.ts';
import { sketch } from './trainDrawing.ts';
import { cityTram } from './tramModels.ts';

// Vlastiti modeli Autotrolejevih buseva, nacrtani u kodu prema fotografijama: dizelaši su narančasti s krem krovom, plinski i električni svijetloplavi.
// Gradovi po voznom redu dobivaju neutralan bijeli bus s donjim dijelom u boji grada, jer model i boje vozila nisu poznati.

const HEIGHT = 3.8;
const ORANGE = '#e8622a', CREAM = '#f1dfae', BLUE = '#86bfe4', PLAIN = '#eef1f3', ACCENT = timetableCity?.accent ?? '#1f6fb5', GLASS = '#1a232d', BAND = '#14181d', DARK = '#23272c', GREEN = '#12c98a', LAMP = '#f3efdc', RED = '#c8221c';

interface Bus {
  /** Sredine vrata po dijelovima; `narrow` su jednokrilna prednja vrata */
  doors: number[][]; narrow?: boolean;
  wheels: number[][];
  /** Donji rub prozora i krov */
  sill: number; top: number; half: number;
  colors: 'orange' | 'blue' | 'plain';
  /** Mjere nadgrađa na krovu: spremnici plina, baterije ili klima [od, do, visina] */
  hump: [number, number, number][];
  /** Stariji modeli imaju odvojena stakla u krem okviru, noviji jednu tamnu plohu */
  framed?: boolean;
  /** Kose bočne linije novog MAN-a */
  slant?: boolean;
  plug?: boolean;
}
const CITY: Pick<Bus, 'sill' | 'top' | 'half'> = { sill: 1.25, top: 2.95, half: 1.27 };
const SOLO = { doors: [[1.05, 5.95]], wheels: [[2.8, 8.6]] }, LONG = { doors: [[1.05, 5.8], [1.3]], wheels: [[2.8, 8.5], [3.1]] }, FOUR = { ...LONG, doors: [[1.05, 5.8], [1.2, 5.1]] };
const AIR: Bus['hump'] = [[3.4, 5.6, 0.2]], TANKS: Bus['hump'] = [[2.2, 6.6, 0.42]];
const LIVERY = { orange: { base: CREAM, low: ORANGE, hatch: '#c44d1c' }, blue: { base: BLUE, low: BLUE, hatch: '#5f97bd' }, plain: { base: PLAIN, low: ACCENT, hatch: '#c9cfd4' } };
const BUSES: Record<Exclude<BusLook, 'cityTram'>, Bus> = {
  cityBus: { ...CITY, ...SOLO, colors: 'plain', hump: AIR },
  man12: { ...CITY, ...SOLO, colors: 'orange', hump: AIR },
  man18: { ...CITY, ...LONG, colors: 'orange', hump: AIR },
  man18gas: { ...CITY, ...FOUR, colors: 'blue', hump: TANKS },
  man12c: { ...CITY, ...SOLO, colors: 'orange', hump: AIR, slant: true },
  man18c: { ...CITY, ...LONG, colors: 'orange', hump: AIR, slant: true },
  conecto12: { ...CITY, doors: [[1.05, 5.9, 10.5]], wheels: [[2.8, 8.6]], colors: 'orange', hump: [], framed: true },
  conecto18: { ...CITY, ...FOUR, colors: 'orange', hump: AIR },
  citaro18: { ...CITY, ...FOUR, colors: 'orange', hump: AIR, framed: true },
  crossway: { ...CITY, sill: 1.6, top: 3.2, doors: [[0.85, 6.9]], narrow: true, wheels: [[2.75, 8.95]], colors: 'orange', hump: [[4.4, 6.4, 0.16]] },
  crosswayle: { ...CITY, top: 3.05, ...SOLO, colors: 'orange', hump: AIR },
  crosswaylegas: { ...CITY, top: 3.05, ...SOLO, colors: 'blue', hump: TANKS },
  urbanway10: { ...CITY, doors: [[1.05, 5, 9.1]], wheels: [[2.8, 7.4]], colors: 'blue', hump: TANKS },
  urbanway12: { ...CITY, doors: [[1.05, 5.9, 10.5]], wheels: [[2.8, 8.8]], colors: 'blue', hump: TANKS },
  urbanway18: { ...CITY, ...FOUR, colors: 'blue', hump: TANKS },
  mini: { sill: 1.3, top: 2.85, half: 1.14, doors: [[0.85, 4.5]], narrow: true, wheels: [[2.15, 6.3]], colors: 'orange', hump: [[3, 4.6, 0.18]] },
  karsan: { ...CITY, sill: 1.15, top: 3, doors: [[1.05, 5.1, 9.2]], wheels: [[2.75, 7.3]], colors: 'blue', hump: [[1, 9.6, 0.24]], plug: true }
};

const arch = ({ shape }: Side, at: number, color: string, radius: number) =>
  shape(Array.from({ length: 13 }, (_, i): [number, number] => [at + Math.cos(i * Math.PI / 12) * radius, 0.46 + Math.sin(i * Math.PI / 12) * radius]).concat([[at - radius, 0.2], [at + radius, 0.2]]), color);
const door = ({ paint, glass }: Side, at: number, wide: number, high: number) => {
  paint(at - wide / 2 - 0.05, at + wide / 2 + 0.05, 0.36, high, DARK);
  const leaves = wide > 1 ? 2 : 1, leaf = wide / leaves;
  for (let i = 0; i < leaves; i++) glass(at - wide / 2 + i * leaf + 0.07, at - wide / 2 + (i + 1) * leaf - 0.07, 0.48, high - 0.1, '#2b3946');
};
/** Bok jednog dijela: `first` nosi vozačko mjesto, `last` stražnji kraj */
const flank = (bus: Bus, index: number, first: boolean, last: boolean): Part['draw'] => side => {
  const { paint, glass, shape, length } = side, { sill, top, colors, framed, slant } = bus, high = top - 0.27, blue = colors === 'blue', { base, low: lower } = LIVERY[colors];
  const from = first ? 0 : 0.1, low = slant ? sill - 0.35 : sill, to = last ? length - 0.3 : length - 0.1;
  paint(0, length, 0, HEIGHT, base);
  if (blue) paint(0, length, top + 0.12, HEIGHT, bus.plug ? BLUE : '#e9edf0');
  if (!blue) paint(0, length, 0.5, slant ? low : sill - 0.16, lower); else paint(0, length, 0.28, 0.42, '#5f97bd');
  if (framed) for (let count = Math.round((to - from) / 1.4), i = 0, wide = (to - from) / count; i < count; i++) { paint(from + i * wide + 0.05, from + (i + 1) * wide - 0.05, sill, high, BAND); glass(from + i * wide + 0.09, from + (i + 1) * wide - 0.09, sill + 0.04, high - 0.04, GLASS); }
  else {
    paint(from, to, low - 0.04, high, BAND);
    for (let count = Math.round((to - from) / 1.45), i = 0, wide = (to - from) / count; i < count; i++) glass(from + i * wide + 0.03, from + (i + 1) * wide - 0.03, low + 0.04, high - 0.2, GLASS);
  }
  if (last && colors === 'orange' && !framed && !bus.doors[index].some(at => at > length - 2.6)) shape([[length - 1.9, high], [length - 1.35, high], [length - 0.35, sill - 0.1], [length - 0.95, sill - 0.1]], ORANGE); // kosa traka s gradskim tornjem na boku
  if (first && !framed) glass(0.02, 0.4, sill - 0.05, high, GLASS);
  if (!side.left) for (const [i, at] of bus.doors[index].entries()) door(side, at, first && bus.narrow && !i ? 0.85 : 1.25, high - 0.08);
  if (first) paint(2.3, 3.7, high - 0.17, high - 0.04, '#e58a1f');
  for (const at of bus.wheels[index]) {
    if (slant) shape([[at - 1, 0.4], [at - 0.62, sill + 0.02], [at + 0.62, sill + 0.02], [at + 1, 0.4]], ORANGE);
    arch(side, at, BAND, 0.6);
  }
  if (bus.plug) { // zeleni utikač preko stakla
    const x = 3.95; shape([[x - 0.32, 2.15], [x + 0.32, 2.15], [x + 0.3, 1.65], [x, 1.42], [x - 0.3, 1.65]], GREEN); for (const at of [x - 0.18, x + 0.18]) paint(at - 0.05, at + 0.05, 2.15, 2.42, GREEN); paint(x - 0.05, x + 0.05, 0.5, 1.45, GREEN);
  }
  if (last) paint(length - 0.08, length, 0.95, 1.2, RED);
};
const front = ({ top, colors, sill }: Bus): Part['face'] => face => {
  const { paint, shape } = face, { base, low } = LIVERY[colors];
  paint(0, 2.6, 0, HEIGHT, base); paint(0, 2.6, 0.62, Math.min(sill, 1.3) - 0.2, low);
  shape([[0.12, top - 0.1], [2.48, top - 0.1], [2.5, 1.35], [2.3, 1.1], [0.3, 1.1], [0.1, 1.35]], BAND);
  shape([[0.2, top - 0.42], [2.4, top - 0.42], [2.42, 1.4], [2.24, 1.18], [0.36, 1.18], [0.18, 1.4]], GLASS, true);
  paint(0.5, 2.1, top - 0.36, top - 0.16, '#3a240c'); paint(0.65, 1.95, top - 0.31, top - 0.21, '#f39a1d');
  paint(0.75, 1.85, 0.72, 0.84, BAND); paint(1.05, 1.55, 0.46, 0.57, '#f4f6f7');
  for (const at of [0.22, 1.98]) paint(at, at + 0.4, 0.72, 0.88, LAMP);
};
const rear = ({ top, colors }: Bus): Part['back'] => face => {
  const { paint, glass } = face, { base, low, hatch } = LIVERY[colors];
  paint(0, 2.6, 0, HEIGHT, base); if (low !== base) paint(0, 2.6, 0.5, 1.55, low);
  paint(0.3, 2.3, 1.72, top - 0.16, BAND); glass(0.4, 2.2, 1.95, top - 0.42, GLASS); paint(0.8, 1.8, top - 0.36, top - 0.22, '#f39a1d');
  paint(0.55, 2.05, 0.62, 0.92, hatch); paint(1.05, 1.55, 0.98, 1.09, '#f4f6f7');
  for (const at of [0.14, 2.24]) paint(at, at + 0.22, 0.85, 1.5, RED);
};

const shape = (bus: Bus, index: number, first: boolean, last: boolean, gap: number) => (b: Builder, length: number) => {
  const { top, half } = bus;
  b.loft([
    ...(first ? [[0, half - 0.12, top - 0.2], [0.1, half - 0.05, top - 0.06], [0.4, half, top]] : [[0, half, top]]) as [number, number, number][],
    ...(last ? [[length - 0.25, half, top], [length, half - 0.07, top - 0.08]] : [[length, half, top]]) as [number, number, number][]
  ], 0.28, 0.4, first, last);
  if (first) {
    for (const [from, to, high] of bus.hump) b.loft([[from, half - 0.3, top + high * 0.4], [from + 0.35, half - 0.2, top + high], [to - 0.35, half - 0.2, top + high], [to, half - 0.3, top + high * 0.4]], top - 0.06, 0.6);
    b.lamps(Piece.FrontLamp, 0.03, half - 0.35, 0.8);
    for (const side of [-1, 1]) b.box(Piece.Under, -0.28, -0.02, side * (half + 0.08) - 0.07, side * (half + 0.08) + 0.07, top - 0.95, top - 0.45);
  }
  if (last) b.lamps(Piece.RearLamp, length - 0.02, half - 0.2, 1.15, 0.05); else b.box(Piece.Roof, length - 0.04, length + gap + 0.04, 0.12 - half, half - 0.12, 0.45, top - 0.08);
  for (const at of bus.wheels[index]) b.axle(at, half);
};

const SHAPES: Record<string, (b: Builder, length: number) => void> = {};
const PARTS: Part[] = [], KINDS = {} as Record<BusLook, number[]>;
for (const look of Object.keys(BUSES) as (keyof typeof BUSES)[]) {
  if ((look === 'cityBus') !== Boolean(timetableCity)) continue;
  const bus = BUSES[look], { sections, gap } = BUS_LOOKS[look];
  KINDS[look] = sections.map((length, i) => {
    const first = i === 0, last = i === sections.length - 1, name = `${look}-${i}`;
    SHAPES[name] = shape(bus, i, first, last, gap);
    return PARTS.push({ shape: name, length, draw: flank(bus, i, first, last), face: first ? front(bus) : undefined, back: last ? rear(bus) : undefined });
  });
}

if (timetableCity?.trams) {
  const { shape, part } = cityTram(ACCENT);
  SHAPES[part.shape] = shape;
  KINDS.cityTram = [PARTS.push(part)];
}

export const busSpec: NonNullable<FleetOptions['spec']> = vehicle => { const look = busLook(vehicle), { sections, gap } = BUS_LOOKS[look]; return { sections, gap, kinds: KINDS[look] }; };
export const busPainter = () => new ModelPainter(PARTS, SHAPES, { row: 80, height: HEIGHT, sides: true }); // 44 reda × 80 = 3520 px, ispod granice od 4096 na slabim uređajima

/** Desni bok, čelo desno: izvor sličica u public/vehicle-icons/autotrolej i /city (scripts/busIcons.mjs) */
export function drawBus(g: CanvasRenderingContext2D, look: BusLook, scale: number) {
  const { sections, gap } = BUS_LOOKS[look], { side, height } = BUS_DRAWING;
  g.setTransform(-scale, 0, 0, -scale, (busMeters(look) - side) * scale, (height - 0.05) * scale);
  for (const bodies of [true, false]) {
    let start = 0;
    sections.forEach((length, i) => {
      const part = PARTS[KINDS[look][i] - 1];
      g.save(); g.translate(start, 0); SHAPES[part.shape](sketch(g, part, bodies), length); g.restore();
      start += length + gap;
    });
  }
}
