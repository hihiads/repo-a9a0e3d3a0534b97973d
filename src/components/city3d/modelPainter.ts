import { MODEL_FRAGMENT, MODEL_VERTEX } from './modelShaders.ts';

// Zajedničko crtanje vlastitih modela vlakova i tramvaja. Mjere u metrima, x od čela prema kraju, z od tračnice.

export type Paint = (from: number, to: number, low: number, high: number, color: string) => void;
export type Side = { paint: Paint; glass: Paint; shape: (points: [number, number][], color: string, glass?: boolean) => void; length: number; left?: boolean };
/** `face` crta čelo gledano sprijeda, širine FACE_METERS, a `back` stražnji kraj (samo uz `sides`) */
export interface Part { shape: string; length: number; draw: (side: Side) => void; face?: (front: Side) => void; back?: (rear: Side) => void }
export const FACE_METERS = 2.6;

/** Dio modela koji vrh nosi: 0 oplata, 1 podvozje, 2 oprema na krovu, 3 pantograf, 4 svjetlo na čelu, 5 na stražnjem kraju, 6 čelo gledano sprijeda, 7 mijeh, 8 stražnji kraj */
export const Piece = { Skin: 0, Under: 1, Roof: 2, Pantograph: 3, FrontLamp: 4, RearLamp: 5, Face: 6, Bellows: 7, Back: 8 };
const FLOATS = 4;

/** Koliko ploha gleda naprijed: 0 bok ili krov, 1 ravno čelo */
function facing(a: number[], b: number[], c: number[]) {
  const [u, v] = [b, c].map(p => p.map((value, i) => value - a[i]));
  const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0];
  return Math.abs(x) / (Math.hypot(x, y, z) || 1);
}

export class Builder {
  readonly out: number[] = [];
  length: number;
  constructor(length: number) { this.length = length; }
  /** x od čela -> model gledan iz sredine, čelo naprijed */
  private put(piece: number, ...points: number[][]) { for (const [x, y, z] of points) this.out.push(this.length / 2 - x, y, z, piece); }
  quad(piece: number, a: number[], b: number[], c: number[], d: number[]) { this.put(piece, a, b, c, a, c, d); }
  box(piece: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const p = (x: number, y: number, z: number) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
    this.quad(piece, p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1));
    this.quad(piece, p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)); this.quad(piece, p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1));
    this.quad(piece, p(0, 0, 0), p(0, 1, 0), p(0, 1, 1), p(0, 0, 1)); this.quad(piece, p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1));
  }
  /** Sanduk provučen kroz presjeke [x, pola širine, visina]; `round` zaobljuje krov, `face` i `back` daju krajnjim plohama sliku čela i stražnjeg kraja */
  loft(stations: [number, number, number][], bottom: number, round = 1, face = false, back = false) {
    const profile = [[0.96, 0], [1, 0.16], [1, 0.66], [1 - 0.05 * round, 1 - 0.16 * round], [1 - 0.24 * round, 1 - 0.05 * round], [1 - 0.6 * round, 1]];
    const outline = [...profile.map(([y, z]) => [-y, z]), ...[...profile].reverse()];
    const ring = ([x, half, top]: [number, number, number]) => outline.map(([y, z]) => [x, y * half, bottom + z * (top - bottom)]);
    const rings = stations.map(ring), last = outline.length - 1;
    for (let r = 1; r < rings.length; r++) for (let i = 1; i <= last; i++) {
      const a = rings[r - 1][i - 1], b = rings[r][i - 1], c = rings[r][i];
      const steep = facing(a, b, c) > 0.6, ahead = r * 2 < rings.length;
      this.quad(steep && face && (ahead || !back) ? Piece.Face : steep && back && !ahead ? Piece.Back : Piece.Skin, a, b, c, rings[r - 1][i]);
    }
    for (const end of [rings[0], rings[rings.length - 1]]) for (let i = 1; i <= last / 2; i++) this.quad(face && end === rings[0] ? Piece.Face : back && end !== rings[0] ? Piece.Back : Piece.Skin, end[i - 1], end[i], end[last - i], end[last - i + 1]);
  }
  /** Tramvajsko postolje za prugu od 1000 mm */
  tramBogie(at: number) {
    for (const side of [-1, 1]) {
      this.box(Piece.Under, at - 1.35, at + 1.35, side * 0.78 - 0.07, side * 0.78 + 0.07, 0.3, 0.56);
      for (const axle of [-0.9, 0.9]) this.wheel(at + axle, side * 0.88, 0.34);
    }
  }
  bogie(at: number, axles = 2) {
    const span = axles === 3 ? 1.85 : 2.5, first = at - span * (axles - 1) / 2;
    for (const side of [-1, 1]) this.box(Piece.Under, first - 0.7, at + span * (axles - 1) / 2 + 0.7, side * 1.02 - 0.09, side * 1.02 + 0.09, 0.42, 0.86);
    for (let i = 0; i < axles; i++) for (const side of [-1, 1]) this.wheel(first + i * span, side * 0.8);
  }
  /** Osovina busa: guma i svjetliji naplatak uz bok */
  axle(at: number, half: number) {
    for (const side of [-1, 1]) {
      this.box(Piece.Under, at - 0.4, at + 0.4, side * (half - 0.15) - 0.14, side * (half - 0.15) + 0.14, 0.02, 0.6);
      this.wheel(at, side * (half + 0.01), 0.47); this.wheel(at, side * (half + 0.02), 0.27, 0.47, Piece.Roof);
    }
  }
  private wheel(x: number, y: number, radius = 0.46, middle = radius, piece: number = Piece.Under) {
    const at = (i: number) => [x + Math.cos(i * Math.PI / 4) * radius, y, middle + Math.sin(i * Math.PI / 4) * radius];
    for (let i = 0; i < 8; i++) this.put(piece, [x, y, middle], at(i), at(i + 1));
  }
  private beam([x0, z0]: number[], [x1, z1]: number[], wide: number) {
    const t = 0.05;
    this.quad(Piece.Pantograph, [x0, -wide, z0], [x1, -wide, z1], [x1, wide, z1], [x0, wide, z0]);
    for (const y of [-wide, wide]) this.quad(Piece.Pantograph, [x0, y, z0 - t], [x1, y, z1 - t], [x1, y, z1 + t], [x0, y, z0 + t]);
  }
  pantograph(at: number, roof: number) {
    this.box(Piece.Roof, at - 0.8, at + 0.8, -0.6, 0.6, roof, roof + 0.16);
    this.beam([at + 0.6, roof + 0.18], [at - 0.75, roof + 0.85], 0.07); this.beam([at - 0.75, roof + 0.85], [at + 0.35, roof + 1.6], 0.05);
    this.box(Piece.Pantograph, at + 0.2, at + 0.5, -0.8, 0.8, roof + 1.58, roof + 1.66);
  }
  lamps(piece: number, x: number, half: number, z: number, out = 0.06) {
    for (const side of [-1, 1]) this.box(piece, x - out, x + out, side * half - 0.13, side * half + 0.13, z - 0.09, z + 0.09);
  }
}

/** Red teksture: 640 piksela boka i 64 piksela čela */
const WIDTH = 640, FACE = 64, INSTANCE = 8;
type Program = { program: WebGLProgram; at: Record<string, WebGLUniformLocation | null> };
interface Mesh { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; vertices: number; first: number; count: number }

export interface PainterOptions {
  /** Visina reda teksture u pikselima i u metrima */
  row: number; height: number;
  /** Lijevi bok ima vlastitu sliku (tramvaji imaju vrata samo zdesna) */
  sides?: boolean;
}

/** Crta vozila po modelima; prima iste zapise koje piše Fleet. Vrsta u zapisu je redni broj dijela + 1, negativna kad je okrenut unatrag */
export class ModelPainter {
  private parts: Part[];
  private shapes: Record<string, (b: Builder, length: number) => void>;
  private options: PainterOptions;
  /** Svaka oplata ima svoj red u teksturi, pa ih uvijek stane točno koliko ih ima */
  private looks: Part['draw'][];

  private gl!: WebGL2RenderingContext;
  private shader!: Program;
  private meshes = new Map<string, Mesh>();
  private instances!: WebGLBuffer;
  private skins!: WebGLTexture;
  private painted = new Set<number>();
  private canvas!: CanvasRenderingContext2D;
  private data = new Float32Array(0);

  constructor(parts: Part[], shapes: Record<string, (b: Builder, length: number) => void>, options: PainterOptions) {
    this.parts = parts; this.shapes = shapes; this.options = options;
    this.looks = [...new Set(parts.map(part => part.draw))];
  }

  attach(gl: WebGL2RenderingContext, link: (vertex: string, fragment: string) => Program) {
    this.gl = gl;
    const { row, height, sides } = this.options, rows = this.looks.length * (sides ? 2 : 1);
    this.shader = link(MODEL_VERTEX.replace(/SKIN_HEIGHT/g, height.toFixed(2)), MODEL_FRAGMENT.replace(/SKIN_ROWS/g, `${rows}.0`).replace(/LEFT_ROWS/g, sides ? `${this.looks.length}.0` : '0.0'));
    this.instances = gl.createBuffer()!;
    this.meshes.clear(); this.painted.clear();
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH + FACE; canvas.height = row;
    this.canvas = canvas.getContext('2d', { willReadFrequently: true })!;
    this.skins = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.skins);
    gl.texStorage2D(gl.TEXTURE_2D, 4, gl.RGBA8, WIDTH + FACE, row * rows);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }

  detach() {
    const { gl } = this;
    for (const { vao, buffer } of this.meshes.values()) { gl.deleteVertexArray(vao); gl.deleteBuffer(buffer); }
    gl.deleteBuffer(this.instances); gl.deleteTexture(this.skins); gl.deleteProgram(this.shader.program);
  }

  private mesh(part: Part) {
    // Dijelovi istog oblika i duljine dijele geometriju
    const key = `${part.shape}${part.length}`;
    let mesh = this.meshes.get(key);
    if (!mesh) {
      const { gl } = this, builder = new Builder(part.length);
      this.shapes[part.shape](builder, part.length);
      mesh = { vao: gl.createVertexArray()!, buffer: gl.createBuffer()!, vertices: builder.out.length / FLOATS, first: 0, count: 0 };
      gl.bindVertexArray(mesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(builder.out), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, FLOATS, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      for (const location of [1, 2]) { gl.enableVertexAttribArray(location); gl.vertexAttribDivisor(location, 1); }
      gl.bindVertexArray(null);
      this.meshes.set(key, mesh);
    }
    return mesh;
  }

  /** Oplata u svoj red teksture; staklo se prepoznaje po polovičnoj prozirnosti */
  private skin(part: Part) {
    const look = this.looks.indexOf(part.draw);
    if (this.painted.has(look)) return look;
    this.painted.add(look);
    const { gl, canvas: g } = this, { row, height, sides } = this.options, z = row / height;
    const fill = (color: string, clear: boolean) => { g.globalAlpha = 1; g.globalCompositeOperation = clear ? 'destination-out' : 'source-over'; g.fillStyle = clear ? '#000' : color; };
    const trace = (color: string, glass: boolean, draw: () => void) => {
      if (glass) { fill(color, true); draw(); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.5; g.fillStyle = color; } else fill(color, false);
      draw();
    };
    /** Ploha širine `length` metara u stupcima od `start` */
    const surface = (length: number, start: number, wide: number, left: boolean): Side => {
      const x = wide / length;
      const area = (glass: boolean): Paint => (from, to, low, high, color) => trace(color, glass, () => g.fillRect(start + from * x, row - high * z, (to - from) * x, (high - low) * z));
      return {
        length, left, paint: area(false), glass: area(true),
        shape: (points, color, glass = false) => trace(color, glass, () => { g.beginPath(); points.forEach(([px, pz], i) => i ? g.lineTo(start + px * x, row - pz * z) : g.moveTo(start + px * x, row - pz * z)); g.closePath(); g.fill(); })
      };
    };
    const clipped = (start: number, wide: number, draw: () => void) => { g.save(); g.beginPath(); g.rect(start, 0, wide, row); g.clip(); draw(); g.restore(); };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.skins);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const left of sides ? [false, true] : [false]) {
      g.clearRect(0, 0, WIDTH + FACE, row);
      clipped(0, WIDTH, () => part.draw(surface(part.length, 0, WIDTH, left)));
      clipped(WIDTH, FACE, () => (left ? part.back : part.face)?.(surface(FACE_METERS, WIDTH, FACE, left)));
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, (look + (left ? this.looks.length : 0)) * row, WIDTH + FACE, row, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(0, 0, WIDTH + FACE, row).data);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    return look;
  }

  /** Zapise iz Fleeta razvrsta po obliku, da se svaki oblik nacrta jednim pozivom */
  prepare(sections: Float32Array, used: number) {
    const { gl } = this, groups = new Map<Mesh, number[]>();
    for (const mesh of this.meshes.values()) mesh.count = 0;
    for (let i = 0; i < used; i += INSTANCE) {
      const kind = sections[i + 6], part = this.parts[Math.abs(kind) - 1], turned = kind < 0, ends = sections[i + 7];
      const mesh = this.mesh(part), list = groups.get(mesh) ?? [], way = turned ? -1 : 1;
      // Svjetla: 1 bijelo na prednjem kraju vlaka, 2 crveno na stražnjem
      const lead = ends & 1 ? 1 : 0, tail = ends & 2 ? 2 : 0;
      list.push(sections[i], sections[i + 1], sections[i + 2] * way, sections[i + 3] * way, sections[i + 5], this.skin(part), part.length, turned ? tail + lead * 4 : lead + tail * 4);
      groups.set(mesh, list);
    }
    if (this.data.length < used) this.data = new Float32Array(used * 2);
    let first = 0;
    for (const [mesh, list] of groups) { mesh.first = first; mesh.count = list.length / INSTANCE; this.data.set(list, first); first += list.length; }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances); gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, first), gl.DYNAMIC_DRAW);
  }

  draw(matrix: Float32Array, scene: (at: Program['at']) => void) {
    const { gl, shader } = this;
    gl.useProgram(shader.program);
    scene(shader.at);
    gl.uniformMatrix4fv(shader.at.u_matrix, false, matrix);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.skins); gl.uniform1i(shader.at.u_skins, 0);
    for (const mesh of this.meshes.values()) {
      if (!mesh.count) continue;
      gl.bindVertexArray(mesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, INSTANCE * 4, mesh.first * 4); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, INSTANCE * 4, mesh.first * 4 + 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.vertices, mesh.count);
    }
  }
}
