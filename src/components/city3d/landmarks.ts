import { Sculptor, Stuff, type Vec, type Wall } from './sculptor.ts';

// Znamenitosti Zagreba nacrtane u kodu. Položaj, tlocrt i visine su iz gradskog modela ZG3D, a pročelja su pojednostavljena.
// Karta je ravna, pa je i uspinjača na blagoj rampi umjesto na pravoj kosini Griča.

export interface Landmark { name: string; x: number; y: number; /** Do koje se udaljenosti crta, u metrima */ far: number; build: (s: Sculptor) => void }

const { Plain, Glass, Tiles, Metal, Bronze, Lamp, Gold, Water, Steel } = Stuff;
const STONE = '#ddd0b4', WHITE = '#f3eee2', YELLOW = '#e6bb5c', COPPER = '#7fa092', ROOF = '#a2533c', DARK_ROOF = '#5d5450', BRONZE = '#4c5a4d';
const SIDES = ['n', 's', 'e', 'w'] as const;

function cathedral(s: Sculptor) {
  s.place(436.8, -108.3, 13);
  const axis = -2.5, north = -14, south = 9;
  // Glavni brod sa svetištem i bočni brodovi
  s.use(STONE).box(-18, 37, axis - 6.3, axis + 6.3, 0, 32.5); s.lathe(37, axis, [[6.3, 0], [6.3, 31]], 10);
  s.box(-18, 24, axis - 15.5, axis + 15.5, 0, 20);
  s.use(DARK_ROOF, Metal).roof(-19, 38, axis - 7, axis + 7, 32.2, 44); s.lathe(37.5, axis, [[7, 31], [0, 43.8]], 10);
  for (const side of [-1, 1]) {
    const inner = axis + side * 6.3, outer = axis + side * 15.5;
    s.use(DARK_ROOF, Metal).quad([-18, outer, 20], [24, outer, 20], [24, inner, 27.5], [-18, inner, 27.5]);
    const low = s.wall(-18, 24, axis - 15.5, axis + 15.5, side < 0 ? 'n' : 's'), high = s.wall(-18, 37, axis - 6.3, axis + 6.3, side < 0 ? 'n' : 's');
    s.use(STONE);
    for (let i = 0; i <= 7; i++) {
      const u = -18 + i * 6;
      // Potpornjaci s tornjićima i lukovi prema glavnom brodu
      s.box(u - 0.6, u + 0.6, Math.min(outer, outer + side * 2.2), Math.max(outer, outer + side * 2.2), 0, 17); s.pinnacle(u, outer + side * 0.9, 0.6, 17, 23, 27.5);
      s.limb([u, outer, 20.5], [u, inner, 29.5], 0.35, 0.35, 4);
    }
    s.row(low, 7, 5, 2.4, 12.5, { arch: 'pointed', trim: '#cdbf9f' }); s.row(high, 9, 28, 1.5, 3.8, { arch: 'pointed', trim: '#cdbf9f', bars: false });
  }
  for (const wall of s.ring(37, axis, 6.3, 10).filter(w => w.out[0] > 0.1)) s.window(wall, wall.length / 2, 8, 1.7, 20, { arch: 'pointed', trim: '#cdbf9f', border: 0.15 });
  for (let i = 0; i < 24; i++) s.use('#8a7f74', Metal).pyramid(-17 + i * 2.3, axis, 0.14, 43.9, 45.1);
  // Pročelje između tornjeva: portal, rozeta i zabat
  s.use(STONE).box(-30.5, -18, axis - 6.5, axis + 6.5, 0, 38);
  const front = s.wall(-30.5, -18, axis - 6.5, axis + 6.5, 'w');
  s.shape(front, [[0, 38], [13, 38], [6.5, 50]], 0); s.use(DARK_ROOF, Metal).roof(-30.4, -18, axis - 6.5, axis + 6.5, 38, 50);
  s.use(STONE); s.relief(front, 1.5, 11.5, 0, 9.5, 1.6); s.use('#cdbf9f'); s.shape(front, [[1.2, 9.5], [11.8, 9.5], [6.5, 18]], 1.65);
  s.window(front, 6.5, 0.4, 5.4, 9, { arch: 'pointed', trim: '#b7a684', color: '#4a3a2c', stuff: Plain, bars: false, border: 0.9 });
  s.use('#4a3a2c', Plain).shape(front, [[4.4, 0.2], [8.6, 0.2], [8.6, 6.6], [6.5, 9.2], [4.4, 6.6]], 1.95);
  const rose = (r: number, color: string, stuff: number, off: number) => s.use(color, stuff).shape(front, Array.from({ length: 16 }, (_, i) => [6.5 + Math.cos(i / 8 * Math.PI) * r, 25.5 + Math.sin(i / 8 * Math.PI) * r] as [number, number]), off);
  rose(4.3, '#cdbf9f', Stuff.Stone, 0.12); rose(3.6, '#46587a', Glass, 0.2);
  s.use('#cdbf9f'); for (let i = 0; i < 8; i++) { const a = i / 4 * Math.PI, c = Math.cos(a), n = Math.sin(a); s.shape(front, [[6.5 - n * 0.12, 25.5 + c * 0.12], [6.5 + c * 3.6 - n * 0.12, 25.5 + n * 3.6 + c * 0.12], [6.5 + c * 3.6 + n * 0.12, 25.5 + n * 3.6 - c * 0.12], [6.5 + n * 0.12, 25.5 - c * 0.12]], 0.26); }
  s.row(front, 5, 32, 1.2, 4.2, { arch: 'pointed', trim: '#cdbf9f', bars: false, border: 0.12 }); s.row(front, 3, 39.5, 0.8, 3.6, { arch: 'pointed', bars: false }, 3.5, 9.5);
  s.use(STONE).relief(front, 0, 13, 37.4, 38.2, 0.5); s.relief(front, 0, 13, 19.4, 20, 0.4); s.pinnacle(-30, axis, 0.4, 49, 51, 54);
  // Dva tornja s osmerokutnim kamenim šiljcima do 104 m
  for (const v of [north, south]) {
    const u = -25.5, half = 5.4;
    s.use(STONE).box(u - half, u + half, v - half, v + half, 0, 60);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      s.use(STONE).box(u + a * half - 0.95, u + a * half + 0.95, v + b * half - 0.95, v + b * half + 0.95, 0, 58);
      s.box(u + a * half - 1.5, u + a * half + 1.5, v + b * half - 1.5, v + b * half + 1.5, 0, 22); s.pinnacle(u + a * half, v + b * half, 0.95, 58, 65, 74);
    }
    for (const side of SIDES) {
      const wall = s.wall(u - half, u + half, v - half, v + half, side);
      s.use(STONE);
      for (const z of [19.5, 37.5, 58.8]) s.relief(wall, 0, half * 2, z, z + 0.8, 0.55);
      s.window(wall, half, 6, 2.6, 11, { arch: 'pointed', trim: '#cdbf9f' }); s.row(wall, 2, 23, 1.5, 11.5, { arch: 'pointed', trim: '#cdbf9f', bars: false }, 1.6, half * 2 - 1.6);
      s.row(wall, 2, 40.5, 2.1, 16, { arch: 'pointed', trim: '#cdbf9f', color: '#3b3a3c' }, 1.2, half * 2 - 1.2);
      s.use('#cdbf9f').shape(wall, [[2.2, 59.6], [half * 2 - 2.2, 59.6], [half, 68]], 0.2);
      for (let i = 0; i < 9; i++) s.relief(wall, 0.6 + i * 1.15, 0.9 + i * 1.15, 59.6, 61, 0.3); s.relief(wall, 0, half * 2, 61, 61.3, 0.35);
    }
    s.use(STONE).lathe(u, v, [[4.6, 60], [4.6, 68], [0.25, 101]], 8, Math.PI / 8);
    for (const wall of s.ring(u, v, 4.6, 8, Math.PI / 8)) s.window(wall, wall.length / 2, 61.5, 1.5, 6, { arch: 'pointed', trim: '#cdbf9f', color: '#3b3a3c', bars: false, border: 0.12 });
    s.use('#c5b592');
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i / 4 * Math.PI; for (let k = 0; k < 9; k++) { const r = 4.6 - k * 0.47, z = 68.6 + k * 3.6; s.pyramid(u + Math.cos(a) * r, v + Math.sin(a) * r, 0.34, z, z + 1.3); } }
    s.lathe(u, v, [[0.25, 100], [0.75, 101], [0.2, 101.8]], 8); s.use('#c9a94d', Gold).box(u - 0.11, u + 0.11, v - 0.11, v + 0.11, 101.6, 104.6); s.box(u - 0.11, u + 0.11, v - 0.85, v + 0.85, 103.2, 103.45);
  }
}

/** Zdenac i zlatna Marija s anđelima pred katedralom */
function marianColumn(s: Sculptor) {
  s.place(351.1, -132.2, 13);
  s.use('#cfc8b8').lathe(0, 0, [[5.2, 0], [5.2, 0.75], [4.8, 0.75], [4.8, 0.4]], 16); s.use('#7fb2c9', Water).lathe(0, 0, [[4.8, 0.55], [0, 0.55]], 16);
  s.use('#cfc8b8').box(-1.7, 1.7, -1.7, 1.7, 0, 3.2); s.cornice(-1.5, 1.5, -1.5, 1.5, 3.7, 0.4, 0.6);
  s.lathe(0, 0, [[0.75, 3.7], [0.55, 4.6], [0.45, 11.6], [0.85, 12.4]], 12); s.box(-0.8, 0.8, -0.8, 0.8, 12.4, 12.7);
  s.use('#e0b23a', Gold).ball([0, 0, 13.1], 0.55); s.bend = ([u, v, z]) => [u * 1.5, v * 1.5, 13.4 + z * 1.5]; s.person(0, { robe: true, arm: [0.4, 0.1, 1.3] });
  for (let i = 0; i < 10; i++) { const a = i / 5 * Math.PI; s.pyramid(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.05, 1.98, 2.15); }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, c = Math.cos(a), n = Math.sin(a);
    s.bend = ([u, v, z]) => [c * (2.5 + u) - n * v, n * (2.5 + u) + c * v, 1.5 + z];
    s.person(0, { robe: true, arm: [0.5, 0.2, 1.6] });
    for (const side of [-1, 1]) s.quad([-0.15, side * 0.1, 1.5], [-0.4, side * 0.95, 2.0], [-0.45, side * 0.7, 1.0], [-0.2, side * 0.1, 0.8]);
    s.bend = p => p; s.box(c * 2.5 - 0.5, c * 2.5 + 0.5, n * 2.5 - 0.5, n * 2.5 + 0.5, 0, 1.5);
  }
}

function theatre(s: Sculptor) {
  s.place(-317.6, 448.7, -2);
  const windows = { trim: WHITE };
  const block = (u0: number, u1: number, v0: number, v1: number, top: number) => { s.use(YELLOW).box(u0, u1, v0, v1, 0, top); s.use(WHITE).cornice(u0, u1, v0, v1, top, 0.6, 1.1); s.box(u0 - 0.15, u1 + 0.15, v0 - 0.15, v1 + 0.15, 5.4, 5.9); s.use('#cfc6b2').box(u0 - 0.2, u1 + 0.2, v0 - 0.2, v1 + 0.2, 0, 1.1); };
  const dress = (wall: Wall, count: number, z = 1.7, top = 7.3) => {
    s.row(wall, count, z, 1.3, 2.9, { ...windows, arch: 'round' }); s.row(wall, count, top, 1.5, 4.2, { ...windows, arch: 'round' });
    s.use(WHITE); for (let i = 0; i <= count; i++) s.relief(wall, Math.max(0, i * wall.length / count - 0.35), Math.min(wall.length, i * wall.length / count + 0.35), 5.9, wall.length > 0 ? 14.6 : 0, 0.28);
  };
  block(-19, 19, -21, -5, 16); block(-16.5, 16.5, -5, 12, 11.4); block(-21, 21, 7.5, 40, 16); block(-12, 12, -24.8, -20, 16.4);
  for (const side of ['e', 'w'] as const) { dress(s.wall(-19, 19, -21, -5, side), 4); dress(s.wall(-21, 21, 7.5, 40, side), 8); s.row(s.wall(-16.5, 16.5, -5, 7.5, side), 3, 6.4, 1.4, 3.6, { ...windows, arch: 'round' }); }
  dress(s.wall(-21, 21, 7.5, 40, 's'), 11); dress(s.wall(-19, -12, -21, -5, 'n'), 2); dress(s.wall(12, 19, -21, -5, 'n'), 2);
  // Glavno pročelje: trijem s terasom i loggia s parovima stupova
  const front = s.wall(-12, 12, -24.8, -20, 'n');
  s.use(YELLOW).box(-7, 7, -30.5, -24.8, 0, 5.4); s.use(WHITE).cornice(-7, 7, -30.5, -24.8, 5.8, 0.4, 0.8);
  for (let i = 0; i < 15; i++) s.box(-6.8 + i * 0.96, -6.6 + i * 0.96, -30.6, -30.4, 5.8, 6.7); s.box(-7, 7, -30.7, -30.4, 6.7, 6.9);
  s.row(s.wall(-7, 7, -30.5, -24.8, 'n'), 3, 0.3, 3, 4.5, { arch: 'round', trim: WHITE, color: '#5a4a38' });
  s.row(front, 5, 7, 2.2, 6.4, { ...windows, arch: 'round' }, 2.5, 21.5);
  s.use(WHITE); for (let i = 0; i <= 5; i++) for (const d of [-0.5, 0.5]) s.column(-9.5 + i * 3.8 + d, -25.9, 6, 14.3, 0.36);
  s.box(-11, 11, -26.5, -24.8, 14.3, 15.6); s.shape({ from: [-6, -26.5], along: [1, 0], out: [0, -1], length: 12 }, [[0, 15.6], [12, 15.6], [6, 19]], 0.02);
  s.use(COPPER, Metal).roofAcross(-6.2, 6.2, -26.6, -14, 15.6, 19.2, 0, 0);
  s.use('#6d7a6a', Bronze); for (const u of [-10.5, -4, 4, 10.5]) { s.bend = ([a, b, z]) => [u + b * 1.3, -25.8 - a * 1.3, 16.3 + z * 1.3]; s.person(0, { robe: true, arm: [0.3, 0.4, 1.9] }); s.bend = p => p; }
  // Dva tornjića s kupolama
  for (const u of [-9.3, 9.3]) {
    s.use(YELLOW).box(u - 2.7, u + 2.7, -24, -18.6, 16, 20.4); s.use(WHITE).cornice(u - 2.7, u + 2.7, -24, -18.6, 21, 0.45, 0.8);
    for (const side of SIDES) s.window(s.wall(u - 2.7, u + 2.7, -24, -18.6, side), 2.7, 17.2, 1.4, 2.7, { ...windows, arch: 'round' });
    s.use(COPPER, Metal).lathe(u, -21.3, [[3.2, 21], [3.3, 22.2], [2.9, 23.8], [1.9, 25.2], [0.7, 25.9]], 12); s.use(WHITE).lathe(u, -21.3, [[0.6, 25.8], [0.6, 27.2]], 8); s.use(COPPER, Metal).lathe(u, -21.3, [[0.9, 27.2], [0.1, 28.6]], 8); s.use('#c9a94d', Gold).ball([u, -21.3, 28.8], 0.25);
  }
  // Kupola gledališta i visoka pozornica
  s.use(YELLOW).lathe(0.4, 1, [[12.9, 11], [12.9, 16.4]], 24); s.use(WHITE).lathe(0.4, 1, [[13.4, 15.7], [13.4, 16.6], [12.6, 16.6]], 24);
  s.use(COPPER, Metal).lathe(0.4, 1, [[12.8, 16.6], [11.6, 18.6], [8.6, 20.3], [4.6, 21.3], [1.6, 21.6]], 24); s.use(WHITE).lathe(0.4, 1, [[1.5, 21.3], [1.5, 23.4]], 10); s.use(COPPER, Metal).lathe(0.4, 1, [[1.9, 23.4], [0.1, 25.2]], 10);
  s.use(YELLOW).box(-13.2, 13.8, 11, 29.4, 16, 23.8); s.use(WHITE).cornice(-13.2, 13.8, 11, 29.4, 24.4, 0.5, 0.9);
  for (const side of SIDES) s.row(s.wall(-13.2, 13.8, 11, 29.4, side), side === 'n' || side === 's' ? 7 : 5, 18.4, 1.3, 3.4, { ...windows, arch: 'round' });
  s.use(COPPER, Metal).mansard(-13.4, 14, 10.8, 29.6, 24.4, 30.2, 4.2); s.mansard(-9.2, 9.8, 15, 25.4, 30.2, 31.7, 3); s.roofAcross(-8, 8, 29.6, 40.5, 16, 19.4, 0, 3);
  s.use(COPPER, Metal); for (const [a, b] of [[-21, -8], [8, 21]]) s.mansard(a, b, 7.5, 40, 16, 17.6, 2); s.mansard(-19, 19, -19, -5, 16, 17.2, 1.6);
}

function station(s: Sculptor) {
  s.place(361, 990, -4);
  const wall = '#ead9ab', roof = '#8d4a38';
  s.use(wall).box(-80, 84, -13.5, 0.5, 0, 12.6); s.use(WHITE).cornice(-80, 84, -13.5, 0.5, 12.9, 0.5, 0.9); s.box(-80, 84, -13.75, 0.7, 6.3, 6.8); s.use('#b9b0a0').box(-80, 84, -13.8, 0.8, 0, 1);
  s.use(roof, Tiles).roof(-80, 84, -14, 1, 12.9, 15.4);
  for (const [a, b, n] of [[-63, -14, 13], [14, 64, 13]]) for (const side of ['n', 's'] as const) {
    const w = s.wall(a, b, -13.5, 0.5, side);
    s.row(w, n, 1.3, 2, 4.3, { arch: 'round', trim: WHITE }); s.row(w, n, 7.6, 1.6, 3.6, { trim: WHITE });
    s.use(WHITE); for (let i = 0; i <= n; i++) s.relief(w, Math.max(0, i * (b - a) / n - 0.3), Math.min(b - a, i * (b - a) / n + 0.3), 6.8, 12.1, 0.22);
  }
  for (const [a, b] of [[-81, -64], [65, 82]]) {
    s.use(wall).box(a, b, -19.5, 2.5, 0, 15.2); s.use(WHITE).cornice(a, b, -19.5, 2.5, 15.6, 0.6, 1.1); s.box(a - 0.15, b + 0.15, -19.65, 2.65, 6.3, 6.8); s.use(roof, Metal).mansard(a - 0.3, b + 0.3, -19.8, 2.8, 15.6, 19.8, 4.5);
    for (const side of SIDES) { const w = s.wall(a, b, -19.5, 2.5, side); s.row(w, side === 'n' || side === 's' ? 3 : 4, 1.3, 2, 4.3, { arch: 'round', trim: WHITE }); s.row(w, side === 'n' || side === 's' ? 3 : 4, 7.8, 1.7, 4.8, { arch: 'round', trim: WHITE }); }
  }
  // Srednji dio: ulazni luk, stupovi, zabat s kipovima i sat
  s.use(wall).box(-13, 13, -23, 2.5, 0, 17); s.use(WHITE).cornice(-13, 13, -23, 2.5, 17.6, 0.8, 1.6); s.use(roof, Metal).mansard(-13.4, 13.4, -23.4, 2.9, 17.6, 25.4, 6.5);
  const front = s.wall(-13, 13, -23, 2.5, 'n');
  for (const side of ['e', 'w', 's'] as const) s.row(s.wall(-13, 13, -23, 2.5, side), 4, 7.8, 1.9, 5.4, { arch: 'round', trim: WHITE });
  s.window(front, 13, 0.4, 9.6, 14.2, { arch: 'round', trim: WHITE, border: 0.7 });
  s.use(WHITE); for (let i = 1; i < 6; i++) s.shape(front, [[8.2 + i * 1.6 - 0.09, 0.4], [8.2 + i * 1.6 + 0.09, 0.4], [8.2 + i * 1.6 + 0.09, 13], [8.2 + i * 1.6 - 0.09, 13]], 0.22);
  s.relief(front, 8.2, 17.8, 5.2, 5.8, 0.3);
  for (const u of [-11.3, -8.3, 8.3, 11.3]) { s.use('#cfc6b2').box(u - 0.9, u + 0.9, -25.2, -23, 0, 3); s.use(WHITE).column(u, -24.1, 3, 14.6, 0.62); }
  s.box(-13.3, 13.3, -25.2, -22.8, 14.6, 17.2); s.shape({ from: [-8.5, -25.2], along: [1, 0], out: [0, -1], length: 17 }, [[0, 17.2], [17, 17.2], [8.5, 21.8]], 0.02); s.use('#d9c48c').shape({ from: [-8.5, -25.2], along: [1, 0], out: [0, -1], length: 17 }, [[1.8, 17.6], [15.2, 17.6], [8.5, 21.1]], 0.08);
  s.use(roof, Metal).roofAcross(-8.7, 8.7, -25.3, -16, 17.2, 21.9); s.use('#f7f3e6', Lamp).shape({ from: [-8.5, -25.2], along: [1, 0], out: [0, -1], length: 17 }, Array.from({ length: 14 }, (_, i) => [8.5 + Math.cos(i / 7 * Math.PI) * 1.05, 18.95 + Math.sin(i / 7 * Math.PI) * 1.05] as [number, number]), 0.14);
  s.use('#8d8a80', Bronze); for (const u of [-11.4, 11.4]) { s.bend = ([a, b, z]) => [u + b * 1.7, -24.3 - a * 1.7, 17.2 + z * 1.7]; s.person(0, { robe: true, arm: [0.3, 0.4, 1.8] }); s.bend = p => p; }
  s.bend = ([a, b, z]) => [b * 1.8, -24.6 - a * 1.8, 21.6 + z * 1.8]; s.person(0, { robe: true, arm: [0.2, 0.5, 2.0] }); s.bend = p => p;
  // Nadstrešnica prvog perona
  s.use('#6d7378', Metal).box(-96, 90, 3.2, 10.4, 5.6, 5.9); s.use('#41514a', Steel); for (let i = 0; i < 24; i++) s.column(-93 + i * 8, 9.2, 0, 5.6, 0.14);
}

function artPavilion(s: Sculptor) {
  s.place(349.6, 712.2, -2);
  const yellow = '#e9b94f', dome = '#8fa9a2';
  s.use(yellow).box(-26.5, 27.5, -6.3, 6.5, 0, 12.8); s.use(WHITE).cornice(-26.5, 27.5, -6.3, 6.5, 13.4, 0.6, 1.1); s.use('#cfc6b2').box(-26.8, 27.8, -6.6, 6.8, 0, 1.4);
  s.use(dome, Glass).roof(-26.5, 27.5, -6.3, 6.5, 13.4, 16.3, 5);
  for (const side of ['n', 's'] as const) for (const [a, b] of [[-26.5, -9], [10, 27.5]]) {
    const w = s.wall(a, b, -6.3, 6.5, side);
    s.row(w, 5, 2.6, 2, 6.4, { arch: 'round', trim: WHITE }); s.use(WHITE); for (let i = 0; i <= 5; i++) s.relief(w, Math.max(0, i * 3.5 - 0.35), Math.min(17.5, i * 3.5 + 0.35), 1.4, 12.2, 0.3);
    for (let i = 0; i < 5; i++) s.shape(w, [[0.9 + i * 3.5, 10.2], [2.6 + i * 3.5, 10.2], [2.6 + i * 3.5, 11.6], [0.9 + i * 3.5, 11.6]], 0.12);
  }
  for (const side of ['e', 'w'] as const) s.row(s.wall(-26.5, 27.5, -6.3, 6.5, side), 3, 2.6, 2, 6.4, { arch: 'round', trim: WHITE });
  s.use(yellow).box(-8, 9, -13.8, 15, 0, 13.6); s.use(WHITE).cornice(-8, 9, -13.8, 15, 14.3, 0.6, 1.2); s.use(dome, Metal).mansard(-8, 9, -13.8, 15, 14.3, 15.6, 2);
  for (const side of ['n', 's'] as const) {
    const w = s.wall(-8, 9, -13.8, 15, side), v = side === 'n' ? -14.7 : 15.9;
    s.window(w, 8.5, 1.2, 4.6, 9.6, { arch: 'round', trim: WHITE, border: 0.5 }); s.use(WHITE); for (const u of [-6.8, -4.6, 5.6, 7.8]) s.column(u, v, 1.6, 12.4, 0.5); s.box(-8, 9, Math.min(v, v + (v < 0 ? -0.8 : 0.8)), Math.max(v, 0) || v + 0.9, 12.4, 13.7);
    s.shape({ from: [-6, v + (v < 0 ? -0.8 : 0.8)], along: [1, 0], out: [0, v < 0 ? -1 : 1], length: 13 }, [[0, 13.7], [13, 13.7], [6.5, 17.4]], 0.02);
  }
  // Osmerokutni tambur i staklena kupola na željeznim rebrima
  s.use(yellow).lathe(0.5, 0, [[8.6, 13.6], [8.6, 21]], 8, Math.PI / 8); s.use(WHITE).lathe(0.5, 0, [[9.1, 20.4], [9.3, 21.6], [8.4, 21.6]], 8, Math.PI / 8);
  for (const w of s.ring(0.5, 0, 8.6, 8, Math.PI / 8)) s.row(w, 2, 15.6, 1.7, 4.2, { arch: 'round', trim: WHITE }, 0.7, w.length - 0.7);
  const shell: [number, number][] = [[8.4, 21.6], [8.2, 23.4], [7.2, 26], [5.4, 28.4], [3, 30], [1.6, 30.6]];
  s.use(dome, Glass).lathe(0.5, 0, shell, 16, Math.PI / 8); s.use('#5f7a73', Steel); for (let i = 0; i < 16; i++) { const a = Math.PI / 8 + i / 8 * Math.PI; for (let k = 1; k < shell.length; k++) s.limb([0.5 + Math.cos(a) * shell[k - 1][0], Math.sin(a) * shell[k - 1][0], shell[k - 1][1]], [0.5 + Math.cos(a) * shell[k][0], Math.sin(a) * shell[k][0], shell[k][1]], 0.14, 0.14, 4); }
  s.lathe(0.5, 0, [[1.6, 30.4], [1.5, 32], [1.9, 32.1], [0.1, 34]], 8);
}

/** Boja jednog crijepa na južnom krovu sv. Marka: lijevo grb Trojedne Kraljevine, desno grb Zagreba */
export function markTile(column: number, row: number) {
  const red = '#a8322b', white = '#efe9da', blue = '#2f5a94', brown = '#8b4a34', gold = '#e2b73c', green = '#4d8a55';
  const shield = (from: number) => { const x = column - from, y = row - 4; if (x < 0 || x > 15 || y < 0 || y > 17) return null; const edge = y < 11 ? 0 : (y - 10) * 0.95; return x < edge || x > 15 - edge ? null : { x, y, rim: x < edge + 1 || x > 14 - edge || y < 1 || y > 16 }; };
  const left = shield(7), right = shield(28);
  if (left) {
    if (left.rim) return white;
    if (left.y < 9 && left.x < 8) return (Math.floor((left.x - 1) / 1.4) + Math.floor((left.y - 1) / 1.6)) % 2 ? white : red;
    if (left.y < 9) return [[10, 3], [12, 3], [11, 6]].some(([x, y]) => Math.abs(left.x - x) < 1 && Math.abs(left.y - y) < 1.5) ? gold : blue;
    if (left.y === 9) return white;
    return left.y === 11 || left.y === 14 ? white : left.y > 11 && left.y < 14 ? (left.x > 5 && left.x < 10 && left.y === 13 ? '#3a2a22' : red) : left.y === 10 && left.x === 7 ? gold : left.y < 12 ? blue : green;
  }
  if (right) {
    if (right.rim) return white;
    const tower = (right.x >= 3 && right.x <= 4) || (right.x >= 7 && right.x <= 8) || (right.x >= 11 && right.x <= 12);
    if (right.y === 2 && (right.x === 3 || right.x === 12)) return gold;
    if (right.y > 14) return green;
    return right.y >= 9 && right.x >= 3 && right.x <= 12 ? (right.y > 11 && right.x >= 7 && right.x <= 8 ? '#3a2a22' : white) : tower && right.y >= 4 ? white : red;
  }
  const lattice = (column + row) % 8 === 0 || (((column - row) % 8) + 8) % 8 === 0;
  return lattice ? white : (((column + 4) % 8) === 0 && row % 8 === 0) || ((column % 8) === 0 && (row + 4) % 8 === 0) ? red : (column + row) % 2 ? brown : '#7d3f2d';
}

function saintMark(s: Sculptor) {
  s.place(-38, -324, 6);
  const wall = '#ece5d3', stone = '#cdbf9f', u0 = -14.5, u1 = 10.5, ridge = 23.4, eaves = 13.4, middle = 2;
  s.use(wall).box(u0, u1, -6, 10, 0, eaves); for (const u of [u0, u1]) s.tri([u, -6.4, eaves], [u, 10.4, eaves], [u, middle, ridge]);
  s.box(-9, u1, -13, -6, 0, 9.2); s.use(ROOF, Tiles).quad([-9.2, -13.3, 9.1], [u1, -13.3, 9.1], [u1, -6, 13.2], [-9.2, -6, 13.2]); s.use(wall); s.tri([-9, -13, 9.1], [-9, -6, 9.1], [-9, -6, 13]);
  const columns = 52, rows = 25;
  for (const side of [-1, 1]) for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) {
    const at = (i: number, k: number): Vec => { const f = k / rows; return [u0 - 0.4 + (u1 - u0 + 0.8) * i / columns, middle + side * 8.9 * f, ridge + 0.1 - (ridge - eaves + 0.6) * f]; };
    s.use(side > 0 ? markTile(c, r) : (c + r) % 8 === 0 || (((c - r) % 8) + 8) % 8 === 0 ? '#efe9da' : (c + r) % 2 ? '#8b4a34' : '#7d3f2d', Plain).quad(at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r + 1));
  }
  // Svetište, južni portal, potpornjaci i gotički prozori
  s.use(wall).box(u1, 16.5, -2.6, 6.6, 0, 14.4); s.lathe(16.5, middle, [[4.6, 0], [4.6, 14.4]], 8, Math.PI / 8); s.use(ROOF, Tiles).roof(u1 - 1, 16.5, -3, 7, 14.3, 20.4); s.lathe(16.5, middle, [[5.1, 14.3], [0, 20.4]], 8, Math.PI / 8);
  const south = s.wall(u0, u1, -6, 10, 's');
  s.use(stone); for (const at of [0.4, 6.5, 18, 24.6]) { s.box(u0 + at - 0.5, u0 + at + 0.5, 10, 11.7, 0, 9); s.quad([u0 + at - 0.5, 10, 11], [u0 + at + 0.5, 10, 11], [u0 + at + 0.5, 11.7, 9], [u0 + at - 0.5, 11.7, 9]); }
  for (const at of [3.4, 21.3]) s.window(south, at, 3.6, 1.7, 7.4, { arch: 'pointed', trim: stone });
  s.use(wall).box(-6.6, -1, 10, 12.4, 0, 8.6); s.use(ROOF, Tiles).roofAcross(-6.9, -0.7, 8, 12.7, 8.5, 12); const porch = s.wall(-6.6, -1, 10, 12.4, 's');
  s.window(porch, 2.8, 0.2, 3, 6.4, { arch: 'pointed', trim: stone, color: '#51402f', stuff: Plain, bars: false, border: 0.7 }); s.use(stone); for (const at of [0.3, 5.3]) for (let k = 0; k < 3; k++) s.relief(porch, at - 0.25, at + 0.25, 1 + k * 2.3, 2.6 + k * 2.3, 0.35);
  const west = s.wall(u0, u1, -6, 10, 'w'); s.window(west, 8, 0.2, 2.2, 4.6, { arch: 'pointed', trim: stone, color: '#51402f', stuff: Plain, bars: false }); s.window(west, 8, 8, 1.8, 6, { arch: 'pointed', trim: stone });
  for (const w of s.ring(16.5, middle, 4.6, 8, Math.PI / 8).filter(w => w.out[0] > 0.1)) s.window(w, w.length / 2, 3.4, 1.4, 8.6, { arch: 'pointed', trim: stone });
  // Zvonik s baroknom lukovicom
  const u = 14.2, v = -10.4, h = 3.6;
  s.use(wall).box(u - h, u + h, v - h, v + h, 0, 37.4); s.use(stone); for (const z of [12, 24, 37]) s.cornice(u - h, u + h, v - h, v + h, z + 0.6, 0.45, 0.7);
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (let k = 0; k < 18; k++) s.box(u + a * h - 0.42, u + a * h + 0.42, v + b * h - 0.42, v + b * h + 0.42, k * 2.05, k * 2.05 + 1);
  for (const side of SIDES) { const w = s.wall(u - h, u + h, v - h, v + h, side); s.window(w, h, 28, 1.9, 5.6, { arch: 'round', trim: stone, color: '#3b3a3c' }); s.window(w, h, 15.5, 0.9, 2.8, { arch: 'round', trim: stone, bars: false }); s.use(stone).shape(w, Array.from({ length: 14 }, (_, i) => [h + Math.cos(i / 7 * Math.PI) * 1.35, 35.4 + Math.sin(i / 7 * Math.PI) * 1.35] as [number, number]), 0.25); s.use('#f7f3e6', Lamp).shape(w, Array.from({ length: 14 }, (_, i) => [h + Math.cos(i / 7 * Math.PI) * 1.1, 35.4 + Math.sin(i / 7 * Math.PI) * 1.1] as [number, number]), 0.32); }
  s.use('#5d6f68', Metal).lathe(u, v, [[5.2, 37.6], [4.5, 38.6], [4.6, 40], [3.8, 41.8], [2, 43], [1.5, 43.6], [1.5, 45.4], [2, 45.9], [1.7, 46.8], [0.5, 47.8], [0.1, 50]], 8, Math.PI / 8); s.use('#c9a94d', Gold).ball([u, v, 50.2], 0.3); s.box(u - 0.06, u + 0.06, v - 0.06, v + 0.06, 50.2, 52); s.box(u - 0.5, u + 0.5, v - 0.06, v + 0.06, 51.2, 51.35);
}

function lotrscak(s: Sculptor) {
  s.place(-66.4, -126, 4);
  s.use('#efe8d6').box(-5.2, 5.2, -5.2, 5.2, 0, 20); s.use('#c9bda3').box(-5.5, 5.5, -5.5, 5.5, 0, 1.6); s.cornice(-5.2, 5.2, -5.2, 5.2, 20.3, 0.5, 0.7);
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (let k = 0; k < 10; k++) s.box(a * 5.2 - (k % 2 ? 0.5 : 0.75), a * 5.2 + (k % 2 ? 0.5 : 0.75) * 0.2 + 0.05, b * 5.2 - 0.12, b * 5.2 + 0.12, 1.6 + k * 1.8, 2.5 + k * 1.8);
  for (const side of SIDES) {
    const w = s.wall(-5.2, 5.2, -5.2, 5.2, side), trim = '#c9bda3';
    s.row(w, 2, 16.4, 1.1, 1.9, { trim }, 1, 9.4); s.row(w, 2, 11.8, 0.95, 1.7, { trim }, 1, 9.4); s.row(w, 2, 7.2, 0.8, 1.4, { trim, bars: false }, 1, 9.4);
    if (side === 's' || side === 'n') s.window(w, 5.2, 0.2, 1.8, 3.3, { arch: 'round', trim, color: '#4a3626', stuff: Plain, bars: false, border: 0.35 });
  }
  // Prozor s gričkim topom, okrenut prema jugu
  const south = s.wall(-5.2, 5.2, -5.2, 5.2, 's'); s.window(south, 5.2, 16.2, 1.5, 2.2, { trim: '#8a7f6a', color: '#2b2622', stuff: Plain, bars: false }); s.use('#3d4240', Bronze).limb([0, 4.8, 17], [0, 6.6, 17.2], 0.17, 0.12);
  // Strmi krov i drveni vidikovac sa šiljkom
  s.use(ROOF, Tiles).pyramid(0, 0, 5.8, 20.3, 24.4, 1.9); s.use('#f1ebdc').box(-1.8, 1.8, -1.8, 1.8, 24.2, 27.4); for (const side of SIDES) s.row(s.wall(-1.8, 1.8, -1.8, 1.8, side), 2, 25, 1.1, 1.7, { trim: '#8a6b4a', bars: false, border: 0.12 });
  s.use(ROOF, Tiles).pyramid(0, 0, 2.2, 27.4, 30.6); s.use('#c9a94d', Gold).ball([0, 0, 30.8], 0.18); s.limb([0, 0, 30.8], [0, 0, 32], 0.04, 0.02, 4);
}

/** Pruga uspinjače: od donje postaje (Tomićeva) do Strossmayerova šetališta */
const RAIL = { low: [-79.2, -63] as const, top: [-81.2, -104] as const, z0: 0.35, z1: 6.6, gap: 1.75 };
export const FUNICULAR = { from: [RAIL.low[0], RAIL.low[1] - 3.2, RAIL.z0] as Vec, to: [RAIL.top[0], RAIL.top[1] + 3.2, RAIL.z1] as Vec, gap: RAIL.gap };
const slope = (y: number) => RAIL.z0 + (RAIL.z1 - RAIL.z0) * Math.max(0, Math.min(1, (RAIL.low[1] - y) / (RAIL.low[1] - RAIL.top[1])));

function funicularTrack(s: Sculptor) {
  s.place(0, 0);
  const x = (y: number) => RAIL.low[0] + (RAIL.top[0] - RAIL.low[0]) * (RAIL.low[1] - y) / (RAIL.low[1] - RAIL.top[1]), wide = 3.7, bottom = -56, top = -106;
  const steps = 25;
  for (let i = 0; i < steps; i++) {
    const a = bottom + (top - bottom) * i / steps, b = bottom + (top - bottom) * (i + 1) / steps, za = slope(a), zb = slope(b);
    s.use('#a59d8e').quad([x(a) - wide, a, za], [x(a) + wide, a, za], [x(b) + wide, b, zb], [x(b) - wide, b, zb]);
    for (const side of [-1, 1]) {
      s.use('#b3a78f').quad([x(a) + side * wide, a, 0], [x(b) + side * wide, b, 0], [x(b) + side * wide, b, zb], [x(a) + side * wide, a, za]);
      s.use('#2f4a3d', Steel).limb([x(a) + side * wide, a, za + 1], [x(b) + side * wide, b, zb + 1], 0.05, 0.05, 4); s.limb([x(a) + side * wide, a, za], [x(a) + side * wide, a, za + 1], 0.04, 0.04, 4);
      for (const rail of [-0.6, 0.6]) s.use('#5c5f63', Metal).limb([x(a) + side * RAIL.gap + rail, a, za + 0.1], [x(b) + side * RAIL.gap + rail, b, zb + 0.1], 0.06, 0.06, 4);
      for (let k = 0; k < 3; k++) { const y = a + (b - a) * k / 3, z = slope(y); s.use('#6b5a48', Plain).quad([x(y) + side * RAIL.gap - 1, y, z + 0.04], [x(y) + side * RAIL.gap + 1, y, z + 0.04], [x(y) + side * RAIL.gap + 1, y - 0.25, z + 0.06], [x(y) + side * RAIL.gap - 1, y - 0.25, z + 0.06]); }
    }
  }
  // Slijepi lukovi na potpornim zidovima
  for (const side of ['e', 'w'] as const) { const w: Wall = { from: [x(-80) + (side === 'e' ? wide : -wide), -80], along: [-0.048, -1], out: [side === 'e' ? 1 : -1, 0], length: 24 }; for (let i = 0; i < 6; i++) s.window(w, 2 + i * 4, 0.1, 2.4, 1.6 + i * 0.55, { arch: 'round', trim: '#9b8f78', color: '#5f5749', stuff: Plain, bars: false, border: 0.3 }); }
}

/** Jedno vozilo uspinjače oko ishodišta, prednji kraj uzbrdo (prema sjeveru); tri stepenasta odjeljka */
export function funicularCar(s: Sculptor) {
  const lean = (RAIL.z1 - RAIL.z0) / (RAIL.low[1] - RAIL.top[1]);
  s.place(0, 0); s.use('#2b2f33', Metal).box(-1.1, 1.1, -3, 3, 0.15, 0.6);
  for (let i = -1; i <= 1; i++) {
    const v0 = -i * 2 - 1, v1 = v0 + 2, z = 0.6 + i * 2 * lean;
    s.use('#1f62b5', Plain).box(-1.25, 1.25, v0, v1, z - 0.1, z + 2.5); s.use('#f1f3f5', Plain).box(-1.3, 1.3, v0 - 0.02, v1 + 0.02, z + 0.95, z + 1.08); s.use('#dfe5ea', Metal).box(-1.35, 1.35, v0 - 0.08, v1 + 0.08, z + 2.5, z + 2.68);
    for (const side of ['e', 'w'] as const) s.window(s.wall(-1.3, 1.3, v0, v1, side), 1, z + 1.2, 1.5, 1.05, { trim: '#f1f3f5', bars: false, border: 0.07 });
    if (i) { const w = s.wall(-1.25, 1.25, v0, v1, i > 0 ? 'n' : 's'); s.window(w, 1.25, z + 1.15, 1.9, 1.1, { trim: '#f1f3f5', bars: false, border: 0.07 }); s.use('#fff3cf', Lamp); for (const at of [0.35, 2.15]) s.relief(w, at - 0.12, at + 0.12, z + 0.45, z + 0.65, 0.1); }
  }
}

function mestrovic(s: Sculptor) {
  s.place(1012.4, 393.3);
  const stone = '#ece8dd';
  s.use('#d5d0c2').lathe(0, 0, [[22.5, 0], [22.5, 0.5], [21.6, 0.5], [21.6, 1], [20.7, 1], [20.7, 1.5], [0, 1.5]], 48); s.use(stone).lathe(0, 0, [[14.6, 1.5], [14.6, 14]], 40);
  for (let i = 0; i < 36; i++) { const a = i / 18 * Math.PI, c = Math.cos(a), n = Math.sin(a); s.bend = ([u, v, z]) => [c * (18.6 + u) - n * v, n * (18.6 + u) + c * v, z]; s.box(-0.55, 0.55, -0.55, 0.55, 1.5, 12.3); s.box(-0.7, 0.7, -0.7, 0.7, 12, 12.5); }
  s.bend = p => p; s.lathe(0, 0, [[17.6, 12.4], [19.6, 12.4], [19.6, 14.9], [18.9, 15.1], [9, 15.4]], 48);
  s.use('#9fb4bd', Glass).lathe(0, 0, [[9, 15.3], [6.5, 16.8], [0, 17.8]], 24);
  for (const [i, w] of s.ring(0, 0, 14.6, 40).entries()) if (i % 10 === 0) s.window(w, w.length / 2, 1.6, 2, 5.4, { trim: '#bdb6a5', color: '#3f3a33', stuff: Plain, bars: false });
}

/** Zeleni željeznički most s natpisom HENDRIX */
function hendrixBridge(s: Sculptor) {
  const a = [-1347, 3306], b = [-1446, 3015], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  s.place((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI);
  const green = '#3f7f5a', half = length / 2, side = 4.9, deck = 0.35, top = 8.2, panels = 40, step = length / panels;
  s.use('#8b8579').box(-half, half, -side, side, 0.05, deck); s.use('#6b5a48', Plain); for (let i = 0; i < length / 1.6; i++) for (const v of [-2.05, 2.05]) s.box(-half + i * 1.6, -half + i * 1.6 + 0.4, v - 1.3, v + 1.3, deck, deck + 0.08);
  s.use('#74777b', Metal); for (const v of [-2.05, 2.05]) for (const r of [-0.72, 0.72]) s.box(-half, half, v + r - 0.05, v + r + 0.05, deck + 0.06, deck + 0.2);
  s.use(green, Steel);
  for (const v of [-side, side]) {
    s.box(-half, half, v - 0.3, v + 0.3, deck, deck + 1.1); s.box(-half + step, half - step, v - 0.3, v + 0.3, top - 0.6, top);
    for (let i = 0; i <= panels; i++) { const u = -half + i * step; if (i > 0 && i < panels) s.box(u - 0.16, u + 0.16, v - 0.2, v + 0.2, deck, top); if (i < panels) { const up = i % 2 === 0; s.limb([u, v, up ? deck + 0.6 : top - 0.3], [u + step, v, up ? top - 0.3 : deck + 0.6], 0.24, 0.24, 4); } }
  }
  for (let i = 1; i < panels; i++) { const u = -half + i * step; s.box(u - 0.16, u + 0.16, -side, side, top - 0.45, top - 0.05); if (i < panels - 1) { s.limb([u, -side, top - 0.2], [u + step, side, top - 0.2], 0.1, 0.1, 4); s.limb([u, side, top - 0.2], [u + step, -side, top - 0.2], 0.1, 0.1, 4); } }
  s.use('#a8a294'); for (const u of [-half, -half * 0.38, half * 0.38, half]) s.box(u - 1.6, u + 1.6, -side - 1.4, side + 1.4, 0, deck - 0.02);
  // Slova kao potezi od [x, y] do [x, y] u kvadratu 1 × 1
  const letters: Record<string, number[][]> = { H: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0.5, 1, 0.5]], E: [[0, 0, 0, 1], [0, 1, 0.9, 1], [0, 0.5, 0.75, 0.5], [0, 0, 0.9, 0]], N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]], D: [[0, 0, 0, 1], [0, 1, 0.7, 0.85], [0.7, 0.85, 1, 0.5], [1, 0.5, 0.7, 0.15], [0.7, 0.15, 0, 0]], R: [[0, 0, 0, 1], [0, 1, 0.9, 0.9], [0.9, 0.9, 0.9, 0.6], [0.9, 0.6, 0, 0.5], [0.35, 0.5, 1, 0]], I: [[0.5, 0, 0.5, 1]], X: [[0, 0, 1, 1], [0, 1, 1, 0]] };
  s.use('#2f6347', Steel); for (const v of [-side - 0.42, side + 0.42]) s.box(-21.5, 21.5, v - 0.06, v + 0.06, 1.2, 7.6);
  s.use('#f4f4ef', Lamp);
  for (const face of [-1, 1]) [...'HENDRIX'].forEach((letter, i) => { for (const [x0, y0, x1, y1] of letters[letter]) { const at = (x: number) => face * (-19.5 + i * 5.8 + x * 4), v = face * (side + 0.55); s.limb([at(x0), v, 1.9 + y0 * 5], [at(x1), v, 1.9 + y1 * 5], 0.4, 0.4, 4); } });
}

function plinth(s: Sculptor, half: number, wide: number, z: number, color = '#c9c2b2') { s.use(color).box(-half - 0.9, half + 0.9, -wide - 0.9, wide + 0.9, 0, 0.35); s.box(-half - 0.5, half + 0.5, -wide - 0.5, wide + 0.5, 0.35, 0.8); s.box(-half, half, -wide, wide, 0.8, z - 0.4); s.cornice(-half, half, -wide, wide, z, 0.25, 0.45); }

/** Kipovi gledaju duž osi u; kut 90 znači prema jugu */
const STATUES: Landmark[] = [
  { name: 'Ban Josip Jelačić', x: 246.5, y: 32.8, far: 1300, build: s => { s.place(246.5, 32.8, 98); plinth(s, 2.6, 1.6, 4.2); s.use(BRONZE, Bronze).rider(4.2, 1.75, { blade: true, plume: true }); } },
  { name: 'Kralj Tomislav', x: 357.2, y: 872, far: 1300, build: s => { s.place(357.2, 872, 87); s.use('#d8d2c3').box(-6, 6, -5, 5, 0, 0.5); plinth(s, 3.2, 2, 8.6, '#e4ddcc'); s.use(BRONZE, Bronze).rider(8.6, 2.2, { scepter: true }); for (const v of [-2.6, 2.6]) { s.bend = ([a, b, z]) => [a * 1.6 + 0.6, v + b * 1.6, 0.8 + z * 1.6]; s.person(0, { arm: [0.5, 0.2, 1.2] }); s.bend = p => p; } } },
  { name: 'Sveti Juraj i zmaj', x: -396.3, y: 489.1, far: 900, build: s => { s.place(-396.3, 489.1, 0); plinth(s, 2, 1.2, 3); s.use(BRONZE, Bronze).rider(3, 1.4, { rear: 0.5, blade: true }); for (let i = 0; i < 9; i++) s.limb([1.6 - i * 0.36, Math.sin(i) * 0.4, 3.15 + (i === 0 ? 0.5 : 0)], [1.6 - (i + 1) * 0.36, Math.sin(i + 1) * 0.4, 3.15], 0.22 - i * 0.015, 0.2 - i * 0.02, 6); } },
  { name: 'Sveti Juraj kod Kamenitih vrata', x: 104.5, y: -283.5, far: 900, build: s => { s.place(104.5, -283.5, 90); plinth(s, 1.9, 1.1, 2.4, '#b9b2a2'); s.use('#4a4a45', Bronze).rider(2.4, 1.25, {}); s.ball([1.5, 0.9, 2.6], 0.6, 0.35, 0.25); s.limb([1.9, 0.9, 2.6], [2.5, 0.6, 2.9], 0.2, 0.08); } },
  { name: 'Nikola Tesla', x: 0.8, y: 249.8, far: 700, build: s => { s.place(0.8, 249.8, 90); s.use('#8d8a83').box(-1.4, 1.4, -1.3, 1.3, 0, 0.7); s.use('#5b584f', Bronze).ball([-0.3, 0, 1.0], 0.9, 1, 0.6, 8, 5); s.bend = ([u, v, z]) => [u * 1.8, v * 1.8, 0.8 + z * 1.8]; s.person(0.1, { seated: true, arm: [0.45, 0.1, 1.45] }); } },
  { name: 'Josip Juraj Strossmayer', x: 343.8, y: 523.6, far: 700, build: s => { s.place(343.8, 523.6, 270); plinth(s, 1.8, 1.6, 3.2, '#d9d3c4'); s.use(BRONZE, Bronze).box(-1.2, -0.7, -1, 1, 3.2, 6.2); s.bend = ([u, v, z]) => [u * 2, v * 2, 3.2 + z * 2]; s.person(0, { seated: true, robe: true, arm: [0.5, 0.45, 1.3] }); } },
  { name: 'Marija Jurić Zagorka', x: 170.7, y: -183.2, far: 600, build: s => { s.place(170.7, -183.2, 100); s.use('#b9b2a2').box(-0.7, 0.7, -0.7, 0.7, 0, 0.3); s.use('#4d5049', Bronze).person(0.3, { robe: true, arm: [0.4, 0.4, 0.9] }); s.limb([0.55, 0.55, 0.3], [0.45, 0.45, 1.6], 0.03, 0.03, 4); s.lathe(-0.0, 0, [[0.3, 2.12], [0.14, 2.2], [0.1, 2.36]], 8); } },
  { name: 'Prizemljeno sunce', x: 104.5, y: 144.9, far: 600, build: s => { s.place(104.5, 144.9); s.use('#a07a3f', Gold).ball([0, 0, 0.95], 1, 1, 1, 16, 12); } },
  { name: 'Meteorološki stup', x: 307.6, y: 244, far: 700, build: s => { s.place(307.6, 244, 0); s.use('#d9d3c4').box(-0.8, 0.8, -0.8, 0.8, 0, 1); s.box(-0.55, 0.55, -0.55, 0.55, 1, 3.4); s.cornice(-0.55, 0.55, -0.55, 0.55, 3.7, 0.25, 0.4); for (const side of SIDES) s.window(s.wall(-0.55, 0.55, -0.55, 0.55, side), 0.55, 1.5, 0.7, 1.5, { trim: '#8a7f6a', bars: false, border: 0.06 }); s.use('#5d6f68', Metal).pyramid(0, 0, 0.7, 3.7, 4.6); s.use('#c9a94d', Gold).ball([0, 0, 4.75], 0.16); } },
  { name: 'Zdenac života', x: -319.2, y: 384.2, far: 800, build: s => {
    s.place(-319.2, 384.2); s.use('#c9c2b2').lathe(0, 0, [[6.5, 0], [6.5, 0.3], [5.2, 0.3]], 24); s.use('#5b5a4e', Bronze).lathe(0, 0, [[2.9, 0.2], [2.9, 1.15], [2.5, 1.15], [2.5, 0.7]], 20); s.use('#7fb2c9', Water).lathe(0, 0, [[2.5, 0.85], [0, 0.85]], 20);
    // Meštrovićevi likovi nagnuti nad vodom
    for (let i = 0; i < 10; i++) { const a = i / 5 * Math.PI, c = Math.cos(a), n = Math.sin(a), low = i % 3 ? 0.9 : 0.6; s.use('#4b4a40', Bronze); s.bend = ([u, v, z]) => { const r = 3.5 - u * 0.9 - z * 0.42; return [c * r - n * v, n * r + c * v, 0.3 + z * low]; }; s.person(0, { arm: [0.7, 0.2, 1.1] }); } } },
  { name: 'Manduševac', x: 299.3, y: 56.4, far: 900, build: s => { s.place(299.3, 56.4); s.use('#cfc8b8').lathe(0, 0, [[6.4, 0], [6.4, 0.2], [5, 0.2], [5, 0.02]], 8, Math.PI / 8); s.lathe(0, 0, [[2.6, 0], [2.6, 0.75], [2.2, 0.75], [2.2, 0.4]], 16); s.use('#7fb2c9', Water).lathe(0, 0, [[4.9, 0.1], [2.6, 0.1]], 16); s.lathe(0, 0, [[2.2, 0.6], [0, 0.6]], 16); s.use('#cfc8b8').lathe(0, 0, [[0.4, 0.4], [0.25, 1.5], [1, 1.9], [0.9, 1.9]], 12); s.use('#dcecf2', Water).lathe(0, 0, [[0.12, 1.8], [0.05, 3]], 6); for (let i = 0; i < 10; i++) { const a = i / 5 * Math.PI; s.limb([Math.cos(a) * 0.9, Math.sin(a) * 0.9, 1.9], [Math.cos(a) * 1.5, Math.sin(a) * 1.5, 0.6], 0.04, 0.06, 4); } } },
  { name: 'Paviljon na Zrinjevcu', x: 329, y: 394, far: 1000, build: s => { s.place(329, 394, -2); s.use('#d9d3c4').lathe(0, 0, [[5, 0], [5, 0.9], [0, 0.9]], 8, Math.PI / 8); s.use('#ecefe8', Steel); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i / 4 * Math.PI, b = a + Math.PI / 4; s.column(Math.cos(a) * 4.4, Math.sin(a) * 4.4, 0.9, 5, 0.13); s.limb([Math.cos(a) * 4.4, Math.sin(a) * 4.4, 1.8], [Math.cos(b) * 4.4, Math.sin(b) * 4.4, 1.8], 0.05, 0.05, 4); s.limb([Math.cos(a) * 4.4, Math.sin(a) * 4.4, 4.9], [Math.cos(b) * 4.4, Math.sin(b) * 4.4, 4.9], 0.16, 0.16, 4); } s.use('#6f8f86', Metal).lathe(0, 0, [[5.1, 5], [3.8, 6.1], [2, 6.8], [1.2, 7], [1.2, 7.9], [1.5, 8], [0.1, 9.4]], 8, Math.PI / 8); } }
];

/** Crveni suncobrani tržnice Dolac */
function dolac(s: Sculptor) {
  s.place(240, -40, 5);
  for (let i = 0; i < 9; i++) for (let k = 0; k < 7; k++) {
    if ((i + k * 3) % 11 === 0) continue;
    const u = -26 + i * 5 + ((k * 7 + i * 3) % 5) * 0.22, v = -54 + k * 5.2 + ((i * 5 + k) % 4) * 0.25;
    s.use('#a9824f', Plain).box(u - 1, u + 1, v - 0.55, v + 0.55, 0.75, 0.9); s.use((i * k) % 3 ? '#6f9a45' : '#d07a35', Plain).box(u - 0.9, u + 0.9, v - 0.45, v + 0.45, 0.9, 1.08);
    s.use('#e8e4da', Plain).limb([u, v, 0], [u, v, 2.6], 0.04, 0.04, 4); s.use('#b8352f', Plain).lathe(u, v, [[1.95, 2.02], [1.9, 2.25], [0.1, 2.95]], 8, i); s.use('#f1ece0', Plain).lathe(u, v, [[1.98, 2.05], [1.94, 2.17]], 8, i);
  }
}

export const LANDMARKS: Landmark[] = [
  { name: 'Katedrala', x: 436.8, y: -108.3, far: 4000, build: cathedral }, { name: 'Marijin stup', x: 351.1, y: -132.2, far: 1000, build: marianColumn },
  { name: 'Hrvatsko narodno kazalište', x: -317.6, y: 448.7, far: 2600, build: theatre }, { name: 'Glavni kolodvor', x: 361, y: 990, far: 2600, build: station },
  { name: 'Umjetnički paviljon', x: 349.6, y: 712.2, far: 2200, build: artPavilion }, { name: 'Crkva sv. Marka', x: -38, y: -324, far: 2200, build: saintMark },
  { name: 'Kula Lotrščak', x: -66.4, y: -126, far: 2200, build: lotrscak }, { name: 'Uspinjača', x: -80, y: -83, far: 1200, build: funicularTrack },
  { name: 'Meštrovićev paviljon', x: 1012.4, y: 393.3, far: 2200, build: mestrovic }, { name: 'Hendrixov most', x: -1396, y: 3160, far: 2600, build: hendrixBridge },
  { name: 'Dolac', x: 235, y: -78, far: 1100, build: dolac }, ...STATUES
];
