import { sectionsOf, type FleetOptions } from './fleet.ts';
import { ModelPainter, Piece, type Builder, type Part, type Side } from './modelPainter.ts';
import { vehicleTramModel } from '../../services/zetTramModel.ts';

// Vlastiti modeli ZET-ovih tramvaja, nacrtani u kodu prema fotografijama. Vrata su samo na desnom boku, kao u stvarnosti.
// Stražnji članak je okrenut unatrag, pa je njegov desni bok na strani `left`.

const HEIGHT = 3.8;
const GLASS = '#1a232d', BAND = '#15191e', DARK = '#23272c', WHITE = '#eef1f3';
type Station = [number, number, number];

const glazing = ({ glass }: Side, from: number, to: number, count: number, low: number, high: number, gap = 0.1) => {
  const pitch = (to - from) / count;
  for (let i = 0; i < count; i++) glass(from + i * pitch + gap / 2, from + (i + 1) * pitch - gap / 2, low, high, GLASS);
};
/** Dvokrilna vrata; `oval` su zaobljena dolje, kao na TMK 2200 */
const door = ({ paint, glass, shape }: Side, at: number, color: string, low: number, high: number, wide = 1.3, oval = false) => {
  const half = wide / 2;
  if (oval) {
    shape([[at - half, high], [at + half, high], [at + half, low + 0.7], [at + half * 0.75, low + 0.2], [at + half * 0.3, low], [at - half * 0.3, low], [at - half * 0.75, low + 0.2], [at - half, low + 0.7]], BAND);
    glass(at - half * 0.8, at - 0.04, low + 0.55, high - 0.1, GLASS); glass(at + 0.04, at + half * 0.8, low + 0.55, high - 0.1, GLASS);
    return;
  }
  paint(at - half - 0.06, at + half + 0.06, low, high + 0.06, DARK);
  for (const [from, to] of [[at - half, at - 0.03], [at + 0.03, at + half]]) { paint(from, to, low, high, color); glass(from + 0.1, to - 0.1, low + 0.45, high - 0.12, GLASS); }
};
/** Pokrov postolja niskopodnog tramvaja viri iz donjeg ruba */
const skirt = ({ paint }: Side, at: number, color: string) => {
  paint(at - 1.35, at + 1.35, 0.3, 0.86, DARK); paint(at - 1.27, at + 1.27, 0.36, 0.8, color); paint(at - 0.6, at + 0.6, 0.52, 0.58, DARK);
};
const rows = (front: Side, low: number, high: number, color: string, from = 0, to = front.length) => front.paint(from, to, low, high, color);
const lights = ({ paint }: Side, z: number, from: number, to: number, high = 0.16) => { for (const [a, b] of [[from, to], [2.6 - to, 2.6 - from]]) paint(a, b, z - high / 2, z + high / 2, '#f3efdc'); };

// --- TMK 2200 i 2300 ---------------------------------------------------------------------------------------------

const CROTRAM = '#2781d4';
/** Bok s tamnom trakom prozora; `cab` je članak s upravljačnicom, pred kojom traka završava lukom */
const crotram = (cab: boolean, doors: number[], bogie: number | null, joint: string, mirrored = false): Part['draw'] => side => {
  const { paint, glass, shape, length } = side, from = cab ? 1.75 : 0.12;
  paint(0, length, 0, HEIGHT, CROTRAM); paint(0, length, 3.16, HEIGHT, '#4a97dd');
  paint(cab ? 1.5 : 0, length, 2.98, 3.03, BAND);
  paint(from, length - 0.1, 1.12, 2.62, BAND);
  if (cab) {
    shape([[1.75, 2.62], [1.2, 2.55], [0.86, 2.3], [0.76, 1.9], [0.86, 1.45], [1.2, 1.18], [1.75, 1.12]], BAND);
    shape([[1.8, 2.52], [1.28, 2.46], [0.98, 2.22], [0.9, 1.9], [0.98, 1.52], [1.28, 1.28], [1.8, 1.22]], GLASS, true);
    paint(0, 0.4, 0.66, 0.86, BAND);
  }
  const start = cab ? 1.95 : 0.2;
  glazing(side, start, length - 0.2, Math.round((length - start) / 1.35), 1.22, 2.52);
  if (!!side.left === mirrored) for (const at of doors) door(side, at, CROTRAM, 0.36, 2.62, 1.3, true);
  if (bogie) skirt(side, bogie, CROTRAM);
  if (cab) glass(3.3, 4.3, 2.72, 2.92, '#3d4a1c');
  paint(length - 0.1, length, 0.3, 3.3, joint); if (!cab) paint(0, 0.1, 0.3, 3.3, joint);
};
const crotramFace: Part['face'] = front => {
  const { paint, shape } = front;
  rows(front, 0, HEIGHT, CROTRAM);
  // Vjetrobran je dolje zaobljen poput slova U
  const pane = (grow: number): [number, number][] => [[0.42 - grow, 2.86 + grow], [2.18 + grow, 2.86 + grow], [2.22 + grow, 2.0], [2.06 + grow, 1.55 - grow], [1.7 + grow / 2, 1.24 - grow], [1.3, 1.14 - grow], [0.9 - grow / 2, 1.24 - grow], [0.54 - grow, 1.55 - grow], [0.38 - grow, 2.0]];
  shape(pane(0.05), BAND); shape(pane(0), GLASS, true);
  paint(0.62, 1.98, 2.56, 2.8, '#28331a'); paint(0.78, 1.82, 2.61, 2.75, '#9fd02c');
  paint(0.85, 1.75, 2.98, 3.08, '#184f86');
  lights(front, 1.02, 0.36, 0.66, 0.13); paint(0.55, 2.05, 0.5, 0.7, BAND); paint(1.12, 1.48, 0.8, 0.9, WHITE);
};

// --- TMK 2400 ----------------------------------------------------------------------------------------------------

const KONCAR = '#2a80d6';
const koncar = (cab: boolean, doors: number[], bogie: number | null, mirrored = false): Part['draw'] => side => {
  const { paint, shape, length } = side, from = cab ? 2.1 : 0.12;
  paint(0, length, 0, HEIGHT, KONCAR);
  paint(cab ? 1.5 : 0, length, 2.66, 3.0, WHITE); paint(cab ? 1.6 : 0, length, 2.98, 3.04, BAND);
  paint(from, length - 0.1, 1.05, 2.66, BAND);
  if (cab) {
    // Crna kabina, bijela i tamna kosa crta iza nje
    shape([[0, 1.3], [0.7, 1.05], [1.5, 0.92], [1.75, 1.3], [1.75, 2.6], [1.3, 3.1], [0, 3.3]], BAND);
    shape([[0.75, 1.25], [1.45, 1.08], [1.62, 1.38], [1.62, 2.52], [1.25, 2.85], [0.75, 2.9]], GLASS, true);
    shape([[1.3, 3.1], [2.1, 3.1], [2.1, 2.66], [1.75, 2.6]], WHITE);
    shape([[1.75, 1.05], [2.0, 1.05], [2.3, 0.72], [2.05, 0.32], [1.8, 0.32], [2.02, 0.72]], BAND);
    paint(0, 1.2, 3.12, HEIGHT, DARK);
  }
  glazing(side, from + 0.1, length - 0.2, Math.round((length - from) / 1.4), 1.2, 2.56, 0.07);
  if (!!side.left === mirrored) for (const at of doors) door(side, at, '#20252b', 0.36, 2.6, 1.3);
  if (bogie) skirt(side, bogie, KONCAR);
  paint(length - 0.1, length, 0.3, 3.3, '#a9afb3'); if (!cab) paint(0, 0.1, 0.3, 3.3, '#a9afb3');
};
const koncarFace: Part['face'] = front => {
  const { paint, shape } = front;
  rows(front, 0, HEIGHT, KONCAR); rows(front, 1.28, HEIGHT, BAND);
  shape([[0.3, 2.95], [2.3, 2.95], [2.36, 1.55], [2.0, 1.4], [0.6, 1.4], [0.24, 1.55]], GLASS, true);
  shape([[0.2, 1.34], [2.4, 1.34], [2.0, 1.02], [0.6, 1.02]], WHITE);
  shape([[0.16, 1.32], [0.8, 1.1], [0.72, 1.0], [0.16, 1.08]], BAND); shape([[2.44, 1.32], [1.8, 1.1], [1.88, 1.0], [2.44, 1.08]], BAND);
  lights(front, 1.13, 0.24, 0.56, 0.11);
  paint(0.75, 1.85, 2.72, 2.9, '#28331a'); paint(0.9, 1.7, 2.76, 2.86, '#9fd02c'); paint(0.65, 1.95, 0.48, 0.68, DARK); paint(1.12, 1.48, 0.78, 0.9, WHITE);
};

// --- TMK 2100, GT6M, Tatra ---------------------------------------------------------------------------------------

const zagreb2100 = (cab: boolean, doors: number[], mirrored = false): Part['draw'] => side => {
  const { paint, glass, shape, length } = side, from = cab ? 1.7 : 0.15;
  paint(0, length, 0, HEIGHT, '#dfe4e8'); paint(0, length, 0.3, 1.3, '#1d57a8'); paint(0, length, 0, 0.52, '#40474f');
  paint(0, length, 0.7, 0.76, WHITE); paint(0, length, 1.24, 1.34, WHITE); paint(0, length, 2.72, 3.0, '#8e979f'); paint(0, length, 3.0, 3.1, '#1d57a8');
  paint(from, length - 0.15, 1.34, 2.72, '#59626b');
  if (cab) { shape([[0, 1.24], [1.5, 1.34], [1.5, 0.9], [0, 0.75]], WHITE); glass(0.35, 1.4, 1.45, 2.6, GLASS); }
  glazing(side, from + 0.1, length - 0.25, Math.round((length - from) / 1.5), 1.44, 2.64);
  if (!!side.left === mirrored) for (const at of doors) door(side, at, '#8b949c', 0.5, 2.68, 1.3);
  paint(length - 0.12, length, 0.4, 3.2, DARK); if (!cab) paint(0, 0.12, 0.4, 3.2, DARK);
};
const face2100: Part['face'] = front => {
  const { paint, glass } = front;
  rows(front, 0, HEIGHT, WHITE); rows(front, 0, 0.98, '#1d57a8');
  glass(0.28, 2.32, 1.42, 3.0, GLASS); paint(0.4, 2.2, 2.68, 2.94, '#28331a'); paint(0.6, 2.0, 2.73, 2.89, '#9fd02c');
  paint(0.4, 0.98, 1.02, 1.24, BAND); paint(1.62, 2.2, 1.02, 1.24, BAND); lights(front, 1.13, 0.48, 0.9, 0.14); paint(0.5, 2.1, 0.55, 0.76, BAND);
};

const AUGSBURG = '#1f7fe0';
const gt6m = (cab: boolean, doors: number[], mirrored = false): Part['draw'] => side => {
  const { paint, glass, length } = side, doorSide = !!side.left === mirrored, from = cab ? 1.75 : 0.35;
  paint(0, length, 0, HEIGHT, AUGSBURG); paint(0, length, 3.08, HEIGHT, '#2a69b4');
  if (cab) { paint(0.45, 1.45, 1.3, 2.62, BAND); glass(0.52, 1.38, 1.36, 2.56, GLASS); }
  const count = Math.round((length - from - 0.5) / 1.65), pitch = (length - from - 0.5) / count;
  for (let i = 0; i < count; i++) { const x = from + i * pitch; paint(x + 0.06, x + pitch - 0.06, 1.24, 2.54, BAND); glass(x + 0.13, x + pitch - 0.13, 1.3, 2.18, GLASS); glass(x + 0.13, x + pitch - 0.13, 2.24, 2.48, GLASS); }
  if (doorSide) for (const at of doors) door(side, at, AUGSBURG, 0.36, 2.6, 1.3);
  paint(0, length, 0.3, 0.38, DARK);
};
const gt6mFace: Part['face'] = front => {
  const { paint, glass } = front;
  rows(front, 0, HEIGHT, AUGSBURG); paint(0.22, 2.38, 1.22, 3.02, BAND); glass(0.3, 2.3, 1.3, 2.96, GLASS);
  paint(0.4, 2.2, 2.6, 2.9, '#28331a'); paint(0.55, 1.95, 2.67, 2.83, '#9fd02c');
  paint(0.3, 0.76, 0.86, 1.12, BAND); paint(1.84, 2.3, 0.86, 1.12, BAND); lights(front, 0.99, 0.42, 0.68, 0.18);
  rows(front, 0.4, 0.46, '#155fae'); rows(front, 0.68, 0.72, '#155fae'); paint(1.12, 1.48, 0.94, 1.04, WHITE);
};

const TATRA = { body: '#2389cd', roof: '#3a93cc', line: '#1a6aa3', door: '#2f95d8' };
/** Tatre imaju visoki pod: prozori su manji i viši, a postolja se vide */
const tatra = (doors: number[], windows: [number, number, number], bogies: number[], ends: [boolean, boolean], mirrored = false, colors = TATRA): Part['draw'] => side => {
  const { paint, glass, length } = side, [from, to, count] = windows, pitch = (to - from) / count;
  paint(0, length, 0, HEIGHT, colors.body); paint(0, length, 2.86, HEIGHT, colors.roof); paint(0, length, 2.8, 2.85, colors.line); paint(0, length, 1.38, 1.42, colors.line);
  for (let i = 0; i < count; i++) { const x = from + i * pitch; paint(x + 0.05, x + pitch - 0.05, 1.5, 2.66, BAND); glass(x + 0.1, x + pitch - 0.1, 1.55, 2.28, GLASS); glass(x + 0.1, x + pitch - 0.1, 2.34, 2.61, GLASS); }
  if (ends[0]) glass(0.4, 1.05, 1.52, 2.6, GLASS); if (ends[1]) glass(length - 1.05, length - 0.4, 1.52, 2.6, GLASS);
  if (!!side.left === mirrored) for (const at of doors) door(side, at, colors.door, 0.55, 2.68, 1.3);
  for (const at of bogies) paint(at - 1.45, at + 1.45, 0, 0.7, DARK);
};
const tatraFace = (lamp: number, sign: boolean, colors = TATRA): Part['face'] => front => {
  const { paint, glass } = front;
  rows(front, 0, HEIGHT, colors.body); paint(0.36, 2.24, 1.42, 2.86, BAND); glass(0.44, 2.16, 1.5, 2.8, GLASS);
  if (sign) { paint(0.5, 2.1, 2.46, 2.76, '#28331a'); paint(0.7, 1.9, 2.53, 2.7, '#9fd02c'); }
  lights(front, 1.0, lamp, lamp + 0.2, 0.2); rows(front, 0.5, 0.58, colors.line); paint(0.7, 1.9, 0.36, 0.5, BAND); paint(1.12, 1.48, 0.98, 1.08, WHITE);
};

// --- Oblici ------------------------------------------------------------------------------------------------------

const body = (length: number, top: number, half = 1.15): Station[] => [[0, half, top], [length, half, top]];
/** Čela: [x, pola širine, visina] od branika do punog presjeka */
const NOSES: Record<string, Station[]> = {
  crotram: [[0, 0.82, 0.95], [0.1, 0.95, 1.45], [0.28, 1.03, 2.2], [0.5, 1.08, 2.85], [0.72, 1.11, 3.12], [1.15, 1.15, 3.34]],
  koncar: [[0, 0.8, 0.95], [0.12, 0.93, 1.35], [0.36, 1.02, 2.2], [0.6, 1.07, 2.95], [0.85, 1.11, 3.22], [1.4, 1.15, 3.4]],
  2100: [[0, 0.98, 1.25], [0.28, 1.04, 2.2], [0.5, 1.08, 3.0], [0.8, 1.13, 3.18], [1.3, 1.15, 3.22]],
  gt6m: [[0, 1.0, 1.15], [0.1, 1.06, 2.2], [0.22, 1.1, 2.95], [0.45, 1.13, 3.12], [0.9, 1.15, 3.18]],
  kt4: [[0, 0.88, 1.4], [0.16, 0.92, 2.2], [0.3, 0.95, 2.86], [0.5, 1.0, 3.02], [1.5, 1.1, 3.1]],
  t4: [[0, 0.76, 1.3], [0.08, 0.86, 1.42], [0.3, 0.95, 2.2], [0.52, 1.0, 2.8], [0.85, 1.05, 2.98], [1.5, 1.1, 3.06]]
};
const bellows = (b: Builder, length: number, top: number) => b.box(Piece.Bellows, length - 0.04, length + 0.26, -0.98, 0.98, 0.42, top - 0.16);
const lamps = (b: Builder, half: number, z: number) => b.lamps(Piece.FrontLamp, 0.04, half, z, 0.07);
const vents = (b: Builder, top: number, ...at: [number, number, number][]) => { for (const [from, to, high] of at) b.box(Piece.Roof, from, to, -0.72, 0.72, top - 0.08, top + high); };

const SHAPES: Record<string, (b: Builder, length: number) => void> = {
  crotramCab(b, length) { b.loft([...NOSES.crotram, [length, 1.15, 3.34]], 0.3, 0.75, true); lamps(b, 0.64, 1.02); b.tramBogie(4.4); vents(b, 3.34, [2.2, 5.2, 0.14]); bellows(b, length, 3.34); },
  crotramPower(b, length) { SHAPES.crotramCab(b, length); b.pantograph(length - 1.2, 3.36); },
  crotramMiddle(b, length) { b.loft(body(length, 3.34), 0.3, 0.75); vents(b, 3.34, [0.8, length - 0.8, 0.14]); bellows(b, length, 3.34); },
  crotramBogie(b, length) { SHAPES.crotramMiddle(b, length); b.tramBogie(length / 2); },
  koncarCab(b, length) { b.loft([...NOSES.koncar, [length, 1.15, 3.4]], 0.3, 0.8, true); lamps(b, 0.66, 1.13); b.tramBogie(4.6); bellows(b, length, 3.4); },
  koncarMiddle(b, length) { b.loft(body(length, 3.4), 0.3, 0.8); vents(b, 3.4, [0.6, 2.2, 0.1]); b.pantograph(length / 2 + 0.8, 3.42); bellows(b, length, 3.4); },
  zagreb2100Cab(b, length) { b.loft([...NOSES[2100], [length, 1.15, 3.22]], 0.4, 0.45, true); lamps(b, 0.62, 1.13); b.tramBogie(2.9); b.tramBogie(length - 1.6); vents(b, 3.22, [1.1, 2.3, 0.24], [4.2, 7, 0.2]); bellows(b, length, 3.22); },
  zagreb2100Power(b, length) { SHAPES.zagreb2100Cab(b, length); b.pantograph(3.4, 3.24); },
  zagreb2100Middle(b, length) { b.loft(body(length, 3.22), 0.4, 0.45); vents(b, 3.22, [1.4, length - 1.4, 0.2]); bellows(b, length, 3.22); },
  gt6mCab(b, length) { b.loft([...NOSES.gt6m, [length, 1.15, 3.18]], 0.32, 0.5, true); lamps(b, 0.76, 0.99); b.tramBogie(length / 2); vents(b, 3.18, [3.4, length - 1.2, 0.26]); bellows(b, length, 3.18); },
  gt6mPower(b, length) { SHAPES.gt6mCab(b, length); b.pantograph(2.4, 3.2); },
  gt6mMiddle(b, length) { b.loft(body(length, 3.18), 0.32, 0.5); b.tramBogie(length / 2); vents(b, 3.18, [1, 3.4, 0.26], [4.6, length - 1, 0.26]); bellows(b, length, 3.18); },
  kt4(b, length) { b.loft([...NOSES.kt4, [length, 1.1, 3.1]], 0.5, 0.6, true); lamps(b, 0.65, 1.0); b.tramBogie(4.6); vents(b, 3.1, [0.8, 2.2, 0.22]); bellows(b, length, 3.1); },
  kt4Power(b, length) { SHAPES.kt4(b, length); b.pantograph(3.6, 3.12); },
  t4(b, length) {
    const back = [...NOSES.t4].reverse().map(([x, half, top]): Station => [length - x, half, top]);
    b.loft([...NOSES.t4, ...back], 0.5, 0.75, true); lamps(b, 0.6, 1.0); b.lamps(Piece.RearLamp, length - 0.04, 0.6, 1.0, 0.07);
    b.tramBogie(3.4); b.tramBogie(length - 3.4); b.box(Piece.Under, length - 0.2, length + 0.95, -0.08, 0.08, 0.5, 0.62);
  },
  t4Power(b, length) { SHAPES.t4(b, length); b.pantograph(3.9, 3.08); vents(b, 3.06, [6, 8.6, 0.16]); }
};

// --- Modeli ------------------------------------------------------------------------------------------------------

/** Dijelovi od čela prema kraju; zadnji članak zglobnog tramvaja ima isto čelo, ali okrenuto unatrag */
type Model = { part: Part; turned?: boolean }[];
const part = (shape: string, length: number, draw: Part['draw'], face?: Part['face']): Part => ({ shape, length, draw, face });
const crotramModel = (joint: string, lengths: number[]): Model => {
  const cab = lengths[0], last = lengths.length - 1, inner = part('crotramMiddle', lengths[1], crotram(false, [lengths[1] / 2], null, joint));
  return lengths.map((length, i) => i === 0 ? { part: part('crotramPower', cab, crotram(true, [2.65, 6.6], 4.4, joint), crotramFace) }
    : i === last ? { part: part('crotramCab', cab, crotram(true, [2.65, 6.6], 4.4, joint, true), crotramFace), turned: true }
    : { part: length === inner.length ? inner : part('crotramBogie', length, crotram(false, [], length / 2, joint)) });
};
const TMK2200 = crotramModel('#3d4146', [7.6, 5.2, 6.4, 5.2, 7.6]);
const MODELS: Record<string, Model> = {
  'Crotram TMK 2200': TMK2200,
  'Crotram TMK 2300': crotramModel('#a5a9a6', [7.6, 5.5, 7.6]),
  'Končar TMK 2400': [
    { part: part('koncarCab', 7.6, koncar(true, [2.85, 6.7], 4.6), koncarFace) },
    { part: part('koncarMiddle', 5.5, koncar(false, [2.75], null)) },
    { part: part('koncarCab', 7.6, koncar(true, [2.85, 6.7], 4.6, true), koncarFace), turned: true }
  ],
  'TMK 2100': [
    { part: part('zagreb2100Power', 10.3, zagreb2100(true, [2.2, 8.8]), face2100) },
    { part: part('zagreb2100Middle', 6.7, zagreb2100(false, [3.35])) },
    { part: part('zagreb2100Cab', 10.3, zagreb2100(true, [2.6, 8.8], true), face2100), turned: true }
  ],
  'Adtranz GT6M': [
    { part: part('gt6mPower', 9, gt6m(true, [2.4, 7.2]), gt6mFace) },
    { part: part('gt6mMiddle', 8.4, gt6m(false, [2, 6.4])) },
    { part: part('gt6mCab', 9, gt6m(true, [7.2], true), gt6mFace), turned: true }
  ],
  'Tatra KT4YU': [
    { part: part('kt4Power', 9, tatra([1.95, 7.5], [1.2, 8.8, 5], [4.6], [true, false]), tatraFace(0.5, true)) },
    { part: part('kt4', 9, tatra([2.4, 7.5], [1.2, 8.8, 5], [4.6], [true, false], true), tatraFace(0.5, false)), turned: true }
  ],
  'Tatra T4YU': [
    { part: part('t4Power', 14, tatra([1.95, 7, 12.1], [1.3, 12.7, 8], [3.4, 10.6], [true, true]), tatraFace(0.6, true)) },
    { part: part('t4', 14, tatra([1.95, 7, 12.1], [1.3, 12.7, 8], [3.4, 10.6], [true, true]), tatraFace(0.6, false)) }
  ]
};
const PARTS = [...new Set(Object.values(MODELS).flatMap(model => model.map(({ part }) => part)))];

/** Tramvaj nepoznatog modela dobiva TMK 2200, najčešći u floti; busevi ostaju na zajedničkoj karoseriji */
export const tramSpec: NonNullable<FleetOptions['spec']> = vehicle => {
  const spec = sectionsOf(vehicle);
  if (vehicle.type !== 'tram') return spec;
  const model = MODELS[vehicleTramModel(vehicle) ?? ''] ?? TMK2200;
  return { ...spec, kinds: model.map(({ part, turned }) => (PARTS.indexOf(part) + 1) * (turned ? -1 : 1)) };
};
export const tramPainter = () => new ModelPainter(PARTS, SHAPES, { row: 96, height: HEIGHT, sides: true });

/** Tramvaj grada bez podataka o modelima (Osijek): jednodijelna Tatra bijele oplate s trakom u boji grada */
export const cityTram = (accent: string) => {
  const colors = { body: WHITE, roof: '#d5dade', line: accent, door: accent };
  return { shape: SHAPES.t4Power, part: part('cityTram-0', 14, tatra([1.95, 7, 12.1], [1.3, 12.7, 8], [3.4, 10.6], [true, true], false, colors), tatraFace(0.6, true, colors)) };
};
