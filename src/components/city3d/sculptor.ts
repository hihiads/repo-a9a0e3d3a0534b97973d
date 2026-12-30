// Alat za vlastite modele znamenitosti. Lokalne osi: u duž zgrade, v desno od nje (na karti prema jugu kad je kut 0), z gore; sve u metrima.

export type Vec = [u: number, v: number, z: number];
type Flat = [number, number];

/** Od čega je ploha; brojeve čita LANDMARK_FRAGMENT */
export const Stuff = { Plain: 0, Stone: 1, Glass: 2, Tiles: 3, Metal: 4, Bronze: 5, Lamp: 6, Gold: 7, Water: 8, Steel: 9 };
/** Ravnina zida: početak, smjer, vanjska normala i duljina */
export interface Wall { from: Flat; along: Flat; out: Flat; length: number }
interface Opening { arch?: 'round' | 'pointed'; trim?: string; stuff?: number; color?: string; bars?: boolean; border?: number }

export class Sculptor {
  readonly points: number[] = [];
  readonly colors: number[] = [];
  private cos = 1; private sin = 0; private x = 0; private y = 0;
  private paint = 0;
  /** Dodatni pomak točaka prije postavljanja na kartu (kipovi) */
  bend: (p: Vec) => Vec = p => p;

  /** Novo ishodište: metri u ravnini karte i zakret u stupnjevima */
  place(x: number, y: number, degrees = 0) { const a = degrees * Math.PI / 180; this.cos = Math.cos(a); this.sin = Math.sin(a); this.x = x; this.y = y; this.bend = p => p; return this; }
  use(color: string, stuff = Stuff.Stone) { const c = parseInt(color.slice(1), 16); this.paint = (c >> 16) | (c & 0xff00) | ((c & 0xff) << 16) | (stuff << 24); return this; }

  private put(p: Vec) {
    const [u, v, z] = this.bend(p);
    this.points.push(this.x + u * this.cos - v * this.sin, this.y + u * this.sin + v * this.cos, z);
    this.colors.push(this.paint >>> 0);
  }
  tri(a: Vec, b: Vec, c: Vec) { this.put(a); this.put(b); this.put(c); }
  quad(a: Vec, b: Vec, c: Vec, d: Vec) { this.tri(a, b, c); this.tri(a, c, d); }
  box(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number) {
    this.quad([u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]);
    this.quad([u0, v0, z0], [u1, v0, z0], [u1, v0, z1], [u0, v0, z1]); this.quad([u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]);
    this.quad([u0, v0, z0], [u0, v1, z0], [u0, v1, z1], [u0, v0, z1]); this.quad([u1, v0, z0], [u1, v1, z0], [u1, v1, z1], [u1, v0, z1]);
  }
  /** Vijenac: dvije stepenice koje strše oko pravokutnika */
  cornice(u0: number, u1: number, v0: number, v1: number, z: number, out = 0.5, high = 0.6) {
    this.box(u0 - out * 0.55, u1 + out * 0.55, v0 - out * 0.55, v1 + out * 0.55, z - high, z - high * 0.45);
    this.box(u0 - out, u1 + out, v0 - out, v1 + out, z - high * 0.45, z);
  }
  /** Rotacijsko tijelo iz profila [polumjer, visina]; 4 strane daju zašiljen ili četvrtast oblik */
  lathe(u: number, v: number, profile: [number, number][], sides = 12, turn = 0) {
    const at = (i: number, [r, z]: [number, number]): Vec => { const a = turn + (i / sides) * 2 * Math.PI; return [u + Math.cos(a) * r, v + Math.sin(a) * r, z]; };
    for (let k = 1; k < profile.length; k++) for (let i = 0; i < sides; i++) {
      const low = profile[k - 1], top = profile[k];
      if (low[0] > 0) this.tri(at(i, low), at(i + 1, low), at(i + 1, top));
      if (top[0] > 0) this.tri(at(i, low), at(i + 1, top), at(i, top));
    }
  }
  /** Četverostrani krov ili toranjski šiljak nad kvadratom; polovica stranice u `half` */
  pyramid(u: number, v: number, half: number, z0: number, z1: number, end = 0) { this.lathe(u, v, [[half * Math.SQRT2, z0], [end * Math.SQRT2, z1]], 4, Math.PI / 4); }
  /** Dvostrešan krov sa sljemenom duž osi u; `hip` skraćuje sljeme na krajevima (0 = zabati) */
  roof(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, hip0 = 0, hip1 = hip0) {
    const m = (v0 + v1) / 2, a: Vec = [u0 + hip0, m, z1], b: Vec = [u1 - hip1, m, z1];
    this.quad([u0, v0, z0], [u1, v0, z0], b, a); this.quad([u0, v1, z0], [u1, v1, z0], b, a);
    this.tri([u0, v0, z0], [u0, v1, z0], a); this.tri([u1, v0, z0], [u1, v1, z0], b);
  }
  /** Isto, sa sljemenom duž osi v */
  roofAcross(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, hip0 = 0, hip1 = hip0) {
    const m = (u0 + u1) / 2, a: Vec = [m, v0 + hip0, z1], b: Vec = [m, v1 - hip1, z1];
    this.quad([u0, v0, z0], [u0, v1, z0], b, a); this.quad([u1, v0, z0], [u1, v1, z0], b, a);
    this.tri([u0, v0, z0], [u1, v0, z0], a); this.tri([u0, v1, z0], [u1, v1, z0], b);
  }
  /** Zarubljeni krov: donji pravokutnik u manji gornji, s ravnim vrhom */
  mansard(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, inset: number) {
    const low: Vec[] = [[u0, v0, z0], [u1, v0, z0], [u1, v1, z0], [u0, v1, z0]];
    const top: Vec[] = [[u0 + inset, v0 + inset, z1], [u1 - inset, v0 + inset, z1], [u1 - inset, v1 - inset, z1], [u0 + inset, v1 - inset, z1]];
    for (let i = 0; i < 4; i++) this.quad(low[i], low[(i + 1) % 4], top[(i + 1) % 4], top[i]);
    this.quad(top[0], top[1], top[2], top[3]);
  }

  /** Zid pravokutnika prema sjeveru (n), jugu (s), istoku (e) ili zapadu (w) u lokalnim osima */
  wall(u0: number, u1: number, v0: number, v1: number, side: 'n' | 's' | 'e' | 'w'): Wall {
    if (side === 'n') return { from: [u0, v0], along: [1, 0], out: [0, -1], length: u1 - u0 };
    if (side === 's') return { from: [u0, v1], along: [1, 0], out: [0, 1], length: u1 - u0 };
    return { from: [side === 'e' ? u1 : u0, v0], along: [0, 1], out: [side === 'e' ? 1 : -1, 0], length: v1 - v0 };
  }
  /** Zidovi pravilnog mnogokuta, vanjskog polumjera `r` */
  ring(u: number, v: number, r: number, sides: number, turn = 0): Wall[] {
    return Array.from({ length: sides }, (_, i) => {
      const a = turn + i / sides * 2 * Math.PI, b = turn + (i + 1) / sides * 2 * Math.PI, m = (a + b) / 2, length = 2 * r * Math.sin(Math.PI / sides);
      return { from: [u + Math.cos(a) * r, v + Math.sin(a) * r], along: [-Math.sin(m), Math.cos(m)], out: [Math.cos(m), Math.sin(m)], length };
    });
  }
  on({ from, along, out }: Wall, s: number, z: number, off: number): Vec { return [from[0] + along[0] * s + out[0] * off, from[1] + along[1] * s + out[1] * off, z]; }
  /** Izbočen kvadar na zidu: od s0 do s1, visine z0–z1, strši `off` metara */
  relief(wall: Wall, s0: number, s1: number, z0: number, z1: number, off: number) {
    const p = (s: number, z: number, o: number) => this.on(wall, s, z, o);
    this.quad(p(s0, z0, off), p(s1, z0, off), p(s1, z1, off), p(s0, z1, off));
    this.quad(p(s0, z1, 0), p(s1, z1, 0), p(s1, z1, off), p(s0, z1, off)); this.quad(p(s0, z0, 0), p(s1, z0, 0), p(s1, z0, off), p(s0, z0, off));
    this.quad(p(s0, z0, 0), p(s0, z1, 0), p(s0, z1, off), p(s0, z0, off)); this.quad(p(s1, z0, 0), p(s1, z1, 0), p(s1, z1, off), p(s1, z0, off));
  }
  /** Ravni lik na zidu, zadan točkama [s, z] */
  shape(wall: Wall, points: Flat[], off: number) { for (let i = 2; i < points.length; i++) this.tri(this.on(wall, ...points[0], off), this.on(wall, ...points[i - 1], off), this.on(wall, ...points[i], off)); }
  private arch(s: number, z: number, w: number, h: number, arch?: Opening['arch']): Flat[] {
    const r = w / 2, spring = arch ? h - (arch === 'round' ? r : w * 0.9) : h, out: Flat[] = [[s - r, z], [s + r, z], [s + r, z + spring]];
    if (arch === 'round') for (let i = 1; i < 7; i++) { const a = i / 7 * Math.PI; out.push([s + Math.cos(a) * r, z + spring + Math.sin(a) * r]); }
    if (arch === 'pointed') out.push([s + r * 0.72, z + spring + w * 0.42], [s, z + h], [s - r * 0.72, z + spring + w * 0.42]);
    out.push([s - r, z + spring]);
    return out;
  }
  window(wall: Wall, s: number, z: number, w: number, h: number, { arch, trim = '#f3eee2', stuff = Stuff.Glass, color = '#4d5d72', bars = true, border = 0.2 }: Opening = {}) {
    const kept = this.paint;
    if (border) { this.use(trim); this.shape(wall, this.arch(s, z - border, w + border * 2, h + border * 2, arch), 0.10); }
    this.use(color, stuff); this.shape(wall, this.arch(s, z, w, h, arch), 0.16);
    if (bars && stuff === Stuff.Glass) { this.use(trim); this.shape(wall, [[s - 0.05, z], [s + 0.05, z], [s + 0.05, z + h * 0.9], [s - 0.05, z + h * 0.9]], 0.20); this.shape(wall, [[s - w / 2, z + h * 0.6], [s + w / 2, z + h * 0.6], [s + w / 2, z + h * 0.6 + 0.1], [s - w / 2, z + h * 0.6 + 0.1]], 0.20); }
    this.paint = kept;
  }
  /** Red jednakih prozora između s0 i s1 */
  row(wall: Wall, count: number, z: number, w: number, h: number, options: Opening = {}, s0 = 0, s1 = wall.length) { for (let i = 0; i < count; i++) this.window(wall, s0 + (i + 0.5) * (s1 - s0) / count, z, w, h, options); }
  column(u: number, v: number, z0: number, z1: number, r = 0.4) {
    this.box(u - r * 1.35, u + r * 1.35, v - r * 1.35, v + r * 1.35, z0, z0 + r * 0.7);
    this.lathe(u, v, [[r, z0 + r * 0.7], [r * 0.84, z1 - r * 1.3], [r * 1.35, z1 - r * 0.6]], 10);
    this.box(u - r * 1.4, u + r * 1.4, v - r * 1.4, v + r * 1.4, z1 - r * 0.6, z1);
  }
  /** Zašiljeni tornjić s križem ili kuglom na vrhu */
  pinnacle(u: number, v: number, half: number, z0: number, z1: number, z2: number) { this.box(u - half, u + half, v - half, v + half, z0, z1); this.pyramid(u, v, half * 1.25, z1, z2); }

  // Kipovi: udovi su stošci, a trupovi elipsoidi
  limb([au, av, az]: Vec, [bu, bv, bz]: Vec, ra: number, rb: number, sides = 7) {
    const d = [bu - au, bv - av, bz - az], l = Math.hypot(...d) || 1, w = d.map(value => value / l);
    const h = Math.abs(w[2]) > 0.8 ? [1, 0, 0] : [0, 0, 1], p = [w[1] * h[2] - w[2] * h[1], w[2] * h[0] - w[0] * h[2], w[0] * h[1] - w[1] * h[0]], pl = Math.hypot(...p);
    p.forEach((value, i) => { p[i] = value / pl; });
    const q = [w[1] * p[2] - w[2] * p[1], w[2] * p[0] - w[0] * p[2], w[0] * p[1] - w[1] * p[0]];
    const at = (c: Vec, r: number, i: number): Vec => { const a = i / sides * 2 * Math.PI, x = Math.cos(a) * r, y = Math.sin(a) * r; return [c[0] + p[0] * x + q[0] * y, c[1] + p[1] * x + q[1] * y, c[2] + p[2] * x + q[2] * y]; };
    const a: Vec = [au, av, az], b: Vec = [bu, bv, bz];
    for (let i = 0; i < sides; i++) { this.quad(at(a, ra, i), at(a, ra, i + 1), at(b, rb, i + 1), at(b, rb, i)); this.tri(b, at(b, rb, i), at(b, rb, i + 1)); }
  }
  ball([u, v, z]: Vec, ru: number, rv = ru, rz = ru, sides = 9, rows = 6) {
    const at = (i: number, k: number): Vec => { const a = i / sides * 2 * Math.PI, b = (k / rows - 0.5) * Math.PI; return [u + Math.cos(a) * Math.cos(b) * ru, v + Math.sin(a) * Math.cos(b) * rv, z + Math.sin(b) * rz]; };
    for (let k = 0; k < rows; k++) for (let i = 0; i < sides; i++) this.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1));
  }
  /** Ljudski lik visine 1,8 m; `arm` je vrh podignute desne ruke */
  person(z: number, { seated = false, robe = false, arm = [0.35, 0.35, 1.0] as Vec } = {}) {
    const hip = seated ? 0.55 : 0.95;
    if (robe) this.lathe(0, 0, [[0.42, z], [0.30, z + 0.8], [0.24, z + 1.15]], 8);
    else for (const side of [-0.13, 0.13]) {
      const knee: Vec = seated ? [0.5, side * 1.3, z + hip] : [0.05, side, z + 0.5];
      this.limb([0, side, z + hip], knee, 0.12, 0.10); this.limb(knee, [seated ? 0.52 : side * 0.6, side * 1.2, z], 0.10, 0.08);
    }
    this.limb([0, 0, z + hip - 0.05], [0, 0, z + hip + 0.55], 0.20, 0.24); this.ball([0, 0, z + hip + 0.56], 0.17, 0.26, 0.12);
    this.ball([0.02, 0, z + hip + 0.82], 0.125, 0.115, 0.15);
    const base = z + hip - 0.95;
    this.limb([0, 0.24, base + 1.48], [arm[0], arm[1], base + arm[2] + 0.2], 0.075, 0.055); this.limb([0, -0.24, base + 1.48], [0.18, -0.32, base + 1.0], 0.075, 0.055);
  }
  /** Konj s jahačem, gleda duž osi u; `rear` ga propinje na stražnje noge */
  rider(z: number, scale: number, { rear = 0, blade = false, scepter = false, plume = false } = {}) {
    const bend = this.bend, cos = Math.cos(rear), sin = Math.sin(rear);
    // Propinjanje se vrti oko stražnjih kopita
    this.bend = ([u, v, h]) => bend([((u + 0.7) * cos - h * sin - 0.7) * scale, v * scale, z + ((u + 0.7) * sin + h * cos) * scale]);
    this.ball([0, 0, 1.34], 0.92, 0.34, 0.38); this.ball([0.62, 0, 1.42], 0.38, 0.32, 0.42); this.ball([-0.62, 0, 1.42], 0.42, 0.36, 0.42);
    this.limb([0.72, 0, 1.5], [1.22, 0, 2.12], 0.29, 0.17); this.limb([1.12, 0, 2.18], [1.62, 0, 1.86], 0.18, 0.10);
    this.limb([0.62, 0, 1.75], [1.10, 0, 2.32], 0.10, 0.07, 5);
    for (const side of [-0.07, 0.07]) this.limb([1.14, side, 2.28], [1.12, side, 2.46], 0.04, 0.01, 4);
    this.limb([-0.95, 0, 1.6], [-1.28, 0, 1.15], 0.10, 0.13); this.limb([-1.28, 0, 1.15], [-1.30, 0, 0.6], 0.13, 0.03);
    const legs: [number, number, number, number][] = rear ? [[0.62, 0.2, 0.55, 0.45], [0.62, -0.2, 0.5, 0.2], [-0.66, 0.2, 0, 0], [-0.66, -0.2, 0, 0]] : [[0.62, 0.2, 0, 0], [0.62, -0.2, 0.42, 0.42], [-0.66, 0.2, -0.12, 0], [-0.66, -0.2, 0.14, 0]];
    for (const [u, v, reach, lift] of legs) { const knee: Vec = [u + reach, v, 0.66 + lift * 0.7]; this.limb([u, v, 1.22], knee, 0.16, 0.085); this.limb(knee, [u + reach * (lift ? 0.55 : 1), v, lift], 0.08, 0.07); this.limb([u + reach * (lift ? 0.55 : 1), v, lift + 0.08], [u + reach * (lift ? 0.55 : 1) + 0.05, v, lift], 0.09, 0.11); }
    this.limb([-0.05, 0, 1.62], [-0.02, 0, 2.38], 0.22, 0.25); this.ball([-0.02, 0, 2.38], 0.17, 0.28, 0.13); this.ball([0.02, 0, 2.68], 0.13, 0.12, 0.16);
    if (plume) { this.lathe(0.02, 0, [[0.17, 2.76], [0.13, 2.92], [0, 2.94]], 8); this.limb([0, 0, 2.92], [-0.12, 0, 3.14], 0.05, 0.03, 5); } else this.lathe(0.02, 0, [[0.14, 2.78], [0.17, 2.90]], 8);
    this.quad([-0.18, -0.3, 2.36], [-0.18, 0.3, 2.36], [-0.95, 0.42, 1.62], [-0.95, -0.42, 1.62]);
    for (const side of [-1, 1]) { this.limb([0, side * 0.24, 1.66], [0.36, side * 0.42, 1.22], 0.14, 0.10); this.limb([0.36, side * 0.42, 1.22], [0.24, side * 0.42, 0.74], 0.10, 0.09); }
    this.limb([0, -0.28, 2.34], [0.42, -0.16, 1.92], 0.08, 0.06);
    const hand: Vec = blade ? [0.72, 0.42, 2.72] : [0.42, 0.52, 2.55];
    this.limb([0, 0.28, 2.34], hand, 0.09, 0.06);
    if (blade) this.limb(hand, [1.85, 0.42, 3.15], 0.035, 0.012, 4);
    if (scepter) { this.limb([0.40, 0.52, 2.25], [0.48, 0.52, 3.25], 0.04, 0.03, 5); this.ball([0.48, 0.52, 3.3], 0.08); }
    this.bend = bend;
  }
}
