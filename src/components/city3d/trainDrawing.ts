import { Builder, Piece, type Paint, type Part } from './modelPainter.ts';
import { SHAPES, partOf, trainSpec } from './trainModels.ts';

// Bočni crtež vlaka iz istih vlastitih modela kao na 3D karti, pa ne trebamo tuđe slike vozila.

/** Metara iznad tračnice: pantograf mora stati */
const TOP = 5.75, BELOW = 0.2, SIDE = 0.4;
const ENGINES = ['electric', 'hood', 'shunter', 'cabs'];

/** Isti oblik koji 3D karta pretvara u trokute ovdje se crta sa strane. Karoserije idu prve, da ih podvozje ne sakrije */
class Sketch extends Builder {
  private g: CanvasRenderingContext2D;
  private part: Part;
  private bodies: boolean;
  private bogies: (at: number) => boolean;
  private lights: [string, string];
  constructor(g: CanvasRenderingContext2D, part: Part, bodies: boolean, bogies: (at: number) => boolean, lights: [string, string]) {
    super(part.length);
    this.g = g; this.part = part; this.bodies = bodies; this.bogies = bogies; this.lights = lights;
  }
  private fill(color: string | CanvasGradient, x0: number, x1: number, z0: number, z1: number) { this.g.fillStyle = color; this.g.fillRect(x0, z0, x1 - x0, z1 - z0); }
  private down(top: number, bottom: number, ...stops: [number, string][]) {
    const gradient = this.g.createLinearGradient(0, top, 0, bottom);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    return gradient;
  }
  private livery() {
    const { g } = this;
    const glass = (trace: () => void, top: number, bottom: number) => {
      g.fillStyle = this.down(top, bottom, [0, '#5d6f80'], [0.45, '#27333f'], [0.5, '#1a232c'], [1, '#121920']);
      trace();
    };
    const area = (clear: boolean): Paint => (from, to, low, high, color) => clear ? glass(() => g.fillRect(from, low, to - from, high - low), high, low) : this.fill(color, from, to, low, high);
    this.part.draw({
      length: this.length, paint: area(false), glass: area(true),
      shape: (points, color, clear = false) => {
        const trace = () => { g.beginPath(); points.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.closePath(); g.fill(); };
        if (clear) glass(trace, Math.max(...points.map(point => point[1])), Math.min(...points.map(point => point[1]))); else { g.fillStyle = color; trace(); }
      }
    });
  }
  override loft(stations: [number, number, number][], bottom: number, round = 1) {
    if (!this.bodies) return;
    const { g } = this, first = stations[0], last = stations[stations.length - 1], top = Math.max(...stations.map(station => station[2])), wide = Math.max(...stations.map(station => station[1]));
    g.save();
    const outline = new Path2D();
    outline.moveTo(first[0], bottom);
    for (const [x, , z] of stations) outline.lineTo(x, z);
    outline.lineTo(last[0], bottom); outline.closePath();
    g.clip(outline);
    this.livery();
    // Zaobljen krov hvata svjetlo, donji rub je u sjeni
    this.fill(this.down(top, bottom, [0, `rgba(20,28,36,${0.3 * round})`], [0.07, 'rgba(255,255,255,0.3)'], [0.16, 'rgba(255,255,255,0.05)'], [0.5, 'rgba(255,255,255,0)'], [0.8, 'rgba(10,16,24,0.08)'], [1, 'rgba(10,16,24,0.38)']), first[0], last[0], bottom, top);
    // Gdje se čelo sužava, bok se okreće od svjetla
    for (let i = 1; i < stations.length; i++) {
      const [from, a] = stations[i - 1], [to, b] = stations[i];
      if (a === wide && b === wide) continue;
      const turn = g.createLinearGradient(from, 0, to, 0), shade = (half: number) => `rgba(10,18,28,${((1 - half / wide) * 0.55).toFixed(3)})`;
      turn.addColorStop(0, shade(a)); turn.addColorStop(1, shade(b));
      this.fill(turn, from, to, bottom, top);
    }
    g.restore();
    g.strokeStyle = 'rgba(15,22,30,0.55)'; g.lineWidth = 0.05; g.stroke(outline);
  }
  override bogie(at: number, axles = 2) {
    if (this.bodies || !this.bogies(at)) return;
    const bus = this.part.shape === 'cabs' && this.length < 13;
    if (bus) axles = 1;
    const { g } = this, span = axles === 3 ? 1.85 : 2.5, first = at - span * (axles - 1) / 2, end = first + span * (axles - 1);
    const disc = (x: number, radius: number, color: string) => { g.fillStyle = color; g.beginPath(); g.arc(x, 0.46, radius, 0, Math.PI * 2); g.fill(); };
    for (let i = 0; i < axles; i++) for (const [radius, color] of [[0.46, '#1f2225'], [0.38, '#74797e'], [0.3, '#4a4e53'], [0.12, '#a5aaae']] as const) disc(first + i * span, radius, color);
    if (bus) return;
    this.fill(this.down(0.86, 0.5, [0, '#4b5056'], [1, '#26292d']), first - 0.7, end + 0.7, 0.56, 0.84);
    for (let i = 0; i < axles; i++) this.fill('#383c41', first + i * span - 0.2, first + i * span + 0.2, 0.34, 0.66);
    for (let i = 1; i < axles; i++) for (const x of [-0.28, 0.1]) this.fill('#8a9096', first + (i - 0.5) * span + x, first + (i - 0.5) * span + x + 0.18, 0.5, 0.92);
  }
  override axle(at: number) {
    if (this.bodies) return;
    for (const [radius, color] of [[0.47, '#1f2225'], [0.3, '#9aa0a5'], [0.22, '#5a5f64'], [0.1, '#c3c8cc']] as const) { this.g.fillStyle = color; this.g.beginPath(); this.g.arc(at, 0.47, radius, 0, Math.PI * 2); this.g.fill(); }
  }
  override box(piece: number, x0: number, x1: number, _y0: number, _y1: number, z0: number, z1: number) {
    if (this.bodies) return;
    if (piece === Piece.Pantograph) { this.fill('#8f3a34', x0, x1, z0, z1); return; }
    const roof = piece === Piece.Roof;
    this.fill(this.down(z1, z0, [0, roof ? '#c3c8cc' : '#50555b'], [1, roof ? '#80868c' : '#292c30']), x0, x1, z0, z1);
    this.g.globalAlpha = 0.35;
    for (let x = x0 + 0.6; x < x1 - 0.3; x += roof ? 0.6 : 1.3) this.fill('#1d2125', x, x + 0.05, z0, z1);
    this.g.globalAlpha = 1;
  }
  override pantograph(at: number, roof: number) {
    if (this.bodies) return;
    const { g } = this;
    this.box(Piece.Roof, at - 0.8, at + 0.8, 0, 0, roof, roof + 0.16);
    g.strokeStyle = '#8f2f2a'; g.lineWidth = 0.09; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(at + 0.6, roof + 0.18); g.lineTo(at - 0.75, roof + 0.85); g.lineTo(at + 0.35, roof + 1.6); g.stroke();
    this.fill('#3a3d41', at - 0.05, at + 0.75, roof + 1.56, roof + 1.66);
  }
  override lamps(piece: number, x: number, _half: number, z: number) {
    if (this.bodies) return;
    const color = this.lights[piece === Piece.FrontLamp ? 0 : 1], from = x < this.length / 2 ? x : x - 0.16;
    this.fill('#1d2125', from - 0.03, from + 0.19, z - 0.15, z + 0.15); this.fill(color, from, from + 0.16, z - 0.11, z + 0.11);
  }
}

/** Skica jednog dijela za druga vozila (busevi) */
export const sketch = (g: CanvasRenderingContext2D, part: Part, bodies: boolean): Builder => new Sketch(g, part, bodies, () => true, ['#fff4cf', '#d3211c']);

/** Duljina crteža u metrima i samo crtanje; vozila su zapisana kao na 3D karti ("serija/slika/vrsta") */
export function trainDrawing(cars: string[]) {
  const { sections, kinds = [], gap } = trainSpec({ cars }), meters = sections.reduce((sum, length) => sum + length + gap, SIDE * 2 - gap);
  return {
    meters, height: TOP + BELOW,
    draw(g: CanvasRenderingContext2D, scale: number) {
      g.setTransform(scale, 0, 0, -scale, SIDE * scale, TOP * scale);
      g.clearRect(-SIDE, -BELOW, meters, TOP + BELOW);
      g.fillStyle = '#7d848a'; g.fillRect(-SIDE, -0.14, meters, 0.14);
      const bogies: number[] = [];
      for (const bodies of [true, false]) {
        let start = 0;
        sections.forEach((length, i) => {
          const part = partOf(kinds[i]), turned = kinds[i] < 0, close = gap < 0.2;
          if (bodies && i) { // prijelaz između vozila: mijeh, a kod vagona i odbojnici; lokomotiva prijelaza nema
            const walk = ![part, partOf(kinds[i - 1])].some(({ shape }) => ENGINES.includes(shape));
            if (walk) { g.fillStyle = '#1d2024'; g.fillRect(start - gap - 0.05, close ? 0.7 : 1.15, gap + 0.1, close ? 3 : 2.1); }
            if (!close) { g.fillStyle = '#565b60'; g.fillRect(start - gap, 0.98, gap, 0.16); }
          }
          g.save();
          g.translate(turned ? start + length : start, 0); if (turned) g.scale(-1, 1);
          // Članci dijele okretno postolje, a svaki ga model ima za sebe
          const free = (at: number) => { const x = turned ? start + length - at : start + at; return !bogies.some(other => Math.abs(other - x) < 2) && bogies.push(x) > 0; };
          const white = '#fff4cf', red = '#d3211c', off = '#cfd4d8', lead = i === 0, tail = i === sections.length - 1;
          const ends: [string, string] = [lead ? white : tail ? red : off, tail ? red : off];
          SHAPES[part.shape](new Sketch(g, part, bodies, free, turned ? [tail ? red : off, lead ? white : off] : ends), length);
          g.restore();
          start += length + gap;
        });
      }
    }
  };
}
