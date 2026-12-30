import { FUNICULAR, funicularCar, LANDMARKS } from './landmarks.ts';
import { Sculptor } from './sculptor.ts';
import { COMMON, PATTERNS } from './shaders.ts';
import type { Street } from './street.ts';
import { isPrague } from '../../services/network.ts';

type Program = { program: WebGLProgram; at: Record<string, WebGLUniformLocation | null> };
interface Part { x: number; y: number; far: number; first: number; count: number }

const LANDMARK_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_cast, u_eye;
uniform vec3 u_move;
uniform float u_shadow;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_paint;  // boja i materijal (Stuff)
out vec3 v_pos;
out float v_depth;
flat out vec4 v_paint;
void main() {
  vec3 p = a_pos + u_move;
  v_pos = vec3(p.xy - u_eye, p.z);
  v_paint = vec4(a_paint.rgb, a_paint.a * 255.0);
  if (u_shadow > 0.5) p = vec3(p.xy + u_cast * p.z, 0.0);
  gl_Position = u_matrix * vec4(p, 1.0);
  v_depth = gl_Position.w;
}`;

const LANDMARK_FRAGMENT = `#version 300 es
${COMMON}
${PATTERNS}
flat in vec4 v_paint;
uniform vec2 u_eye;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.30 * (1.0 - smoothstep(u_range.x, u_range.y, v_depth)); return; }
  clearView();
  vec3 n = normal(v_pos), p = v_pos + vec3(u_eye, 0.0), base = v_paint.rgb;
  if (n.z < -0.2) n = -n;
  float kind = floor(v_paint.a + 0.5), x = dot(p.xy, normalize(vec2(-n.y, n.x) + 1e-5));
  vec3 view = normalize(vec3(-v_pos.xy, 60.0)), shine = vec3(pow(max(dot(reflect(-u_sun, n), view), 0.0), 18.0)) * (1.0 - u_night);
  vec3 c;
  if (kind == 6.0) c = mix(lit(base, n), base * vec3(1.0, 0.92, 0.72), u_night);
  else if (kind == 2.0) {
    float r = hash(floor(p.xy * 0.23) + floor(p.z * 0.25));
    c = mix(lit(base * (0.72 + 0.55 * fract(p.z * 0.17 + r)), n), vec3(1.0, 0.80, 0.48) * (0.62 + 0.3 * r), u_night) + shine * 0.5;
  }
  else if (kind == 8.0) c = lit(base * (0.9 + 0.2 * noise(p.xy * 2.0)), n) + shine * 0.8;
  else {
    if (kind == 1.0) {
      // Klesanci: redovi od pola metra s pomaknutim okomitim sljubnicama
      float course = p.z / 0.55, sz = fwidth(course), sx = fwidth(x), near = 1.0 - smoothstep(0.2, 0.6, sz);
      base *= 0.90 + 0.12 * noise(vec2(x * 0.5, p.z * 0.4)) + 0.05 * noise(vec2(x, p.z) * 3.1);
      if (abs(n.z) < 0.6) base *= 1.0 - near * 0.13 * max(line(fract(course), 0.0, 0.07, sz), line(fract(x / 1.3 + 0.5 * mod(floor(course), 2.0)), 0.0, 0.03, sx / 1.3));
    }
    else if (kind == 3.0) base = roofing(base, n, v_pos, p.xy, 0.0);
    else if (kind == 4.0) base = roofing(base, n, v_pos, p.xy, 1.0);
    else if (kind == 9.0) base *= 0.88 + 0.2 * noise(p.xy * 1.3 + p.z);
    c = lit(base, n);
    if (kind == 5.0) c = c * 1.05 + shine * vec3(0.35, 0.36, 0.30);
    if (kind == 7.0) c = c * 1.05 + shine * vec3(0.9, 0.75, 0.35);
    // Noću su znamenitosti osvijetljene reflektorima s tla
    c += v_paint.rgb * vec3(1.0, 0.80, 0.52) * u_night * (0.30 + 0.45 * exp(-p.z * 0.035)) * (1.0 - 0.6 * max(n.z, 0.0));
  }
  finish(c);
}`;

const WIRE_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
layout(location = 0) in vec3 a_pos;
out float v_depth;
void main() { gl_Position = u_matrix * vec4(a_pos, 1.0); v_depth = gl_Position.w; }`;
const WIRE_FRAGMENT = `#version 300 es
precision highp float;
uniform float u_night, u_far;
in float v_depth;
out vec4 color;
void main() { float a = 0.55 * (1.0 - smoothstep(u_far * 0.4, u_far, v_depth)); color = vec4(mix(vec3(0.20, 0.22, 0.25), vec3(0.55, 0.60, 0.72), u_night) * a, a); }`;

/** Noćno svjetlo lampe: mrlja na tlu (u_pool = 1) i sjaj oko žarulje okrenut prema kameri */
const GLOW_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform float u_pool, u_aspect, u_size;    // u_size: visina sjaja u jedinicama zaslona puta dubina
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_lamp;
out vec2 v_at;
void main() {
  v_at = a_corner * 2.0;
  if (u_pool > 0.5) { gl_Position = u_matrix * vec4(a_lamp.xy + v_at * 12.0, 0.0, 1.0); return; }
  vec4 p = u_matrix * vec4(a_lamp, 1.0);
  float size = u_size;
  gl_Position = p + vec4(v_at.x * size / u_aspect, v_at.y * size, 0.0, 0.0);
}`;
const GLOW_FRAGMENT = `#version 300 es
precision highp float;
uniform float u_pool;
in vec2 v_at;
out vec4 color;
void main() { float d = max(1.0 - length(v_at), 0.0); color = vec4(vec3(1.0, 0.78, 0.48) * (u_pool > 0.5 ? d * d * 0.42 : d * d * d * 0.85 + pow(d, 12.0)), 0.0); }`;

/** Vožnja uspinjače: 40 s vožnje, 25 s stajanja; vraća 0 dolje – 1 gore */
export function funicularAt(clock: number) {
  const turn = clock % 130, half = turn % 65, f = Math.min(1, half / 40), smooth = f * f * (3 - 2 * f);
  return turn < 65 ? smooth : 1 - smooth;
}

/** Znamenitosti u jednom nizu (geometrija nastaje tek kad se karta prvi put približi gradu) i ulična oprema oko pogleda */
export class LandmarkPainter {
  private gl!: WebGL2RenderingContext;
  private shader!: Program;
  private wire!: Program;
  private glow!: Program;
  private made: { vao: WebGLVertexArrayObject; buffers: WebGLBuffer[]; count: number }[] = [];
  private parts: Part[] | null = null;
  private car = { first: 0, count: 0 };

  attach(gl: WebGL2RenderingContext, link: (vertex: string, fragment: string) => Program) {
    this.gl = gl; this.shader = link(LANDMARK_VERTEX, LANDMARK_FRAGMENT); this.wire = link(WIRE_VERTEX, WIRE_FRAGMENT); this.glow = link(GLOW_VERTEX, GLOW_FRAGMENT);
    // 0 znamenitosti, 1 oprema, 2 žice, 3 žarulje
    this.parts = null;
    this.made = [1, 1, 1, 2].map(buffers => ({ vao: gl.createVertexArray()!, buffers: Array.from({ length: buffers }, () => gl.createBuffer()!), count: 0 }));
    const [, , wires, lamps] = this.made;
    gl.bindVertexArray(wires.vao); gl.bindBuffer(gl.ARRAY_BUFFER, wires.buffers[0]); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(lamps.vao); gl.bindBuffer(gl.ARRAY_BUFFER, lamps.buffers[1]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, lamps.buffers[0]); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }
  detach() {
    const { gl } = this;
    for (const { vao, buffers } of this.made) { gl.deleteVertexArray(vao); for (const buffer of buffers) gl.deleteBuffer(buffer); }
    for (const { program } of [this.shader, this.wire, this.glow]) gl.deleteProgram(program);
  }

  private upload(slot: number, s: Sculptor) {
    const { gl } = this, { vao, buffers: [buffer] } = this.made[slot], data = new ArrayBuffer(s.colors.length * 16), floats = new Float32Array(data), paints = new Uint32Array(data);
    for (let i = 0; i < s.colors.length; i++) { floats[i * 4] = s.points[i * 3]; floats[i * 4 + 1] = s.points[i * 3 + 1]; floats[i * 4 + 2] = s.points[i * 3 + 2]; paints[i * 4 + 3] = s.colors[i]; }
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 12);
    gl.bindVertexArray(null);
    this.made[slot].count = s.colors.length;
  }

  private build() {
    const s = new Sculptor();
    const parts = LANDMARKS.map(({ x, y, far, build }) => { const first = s.colors.length; build(s); return { x, y, far, first, count: s.colors.length - first }; });
    this.car.first = s.colors.length; funicularCar(s); this.car.count = s.colors.length - this.car.first;
    this.upload(0, s);
    return parts;
  }

  setStreet({ model, lamps, wires }: Street) {
    const { gl } = this;
    this.upload(1, model);
    for (const [slot, data] of [[2, wires], [3, lamps]] as const) { gl.bindBuffer(gl.ARRAY_BUFFER, this.made[slot].buffers[0]); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); this.made[slot].count = data.length / 3; }
  }

  /** `reach`: manji na slabijem uređaju, pa se sitni modeli pojave tek bliže; `street`: pogled je dovoljno blizu za lampe i stupove */
  draw(matrix: Float32Array, scene: (at: Program['at']) => void, eye: { x: number; y: number }, clock: number, reach: number, street: boolean) {
    const { gl, shader: { program, at } } = this, close = ({ x, y, far }: { x: number; y: number; far: number }) => Math.hypot(x - eye.x, y - eye.y) < far * reach;
    const near = !isPrague && LANDMARKS.some(close), equipped = street && this.made[1].count > 0;
    if (!near && !equipped) return;
    if (near) this.parts ??= this.build();
    gl.useProgram(program); scene(at);
    gl.uniformMatrix4fv(at.u_matrix, false, matrix); gl.uniform2f(at.u_eye, Math.round(eye.x), Math.round(eye.y)); gl.uniform3f(at.u_move, 0, 0, 0);
    if (equipped) { gl.bindVertexArray(this.made[1].vao); gl.drawArrays(gl.TRIANGLES, 0, this.made[1].count); }
    if (!near) return;
    gl.bindVertexArray(this.made[0].vao);
    for (const part of this.parts!) if (close(part)) gl.drawArrays(gl.TRIANGLES, part.first, part.count);
    const { from, to, gap } = FUNICULAR;
    if (!close({ x: from[0], y: from[1], far: 1200 })) return;
    const up = funicularAt(clock);
    for (const side of [-1, 1]) {
      const f = side < 0 ? up : 1 - up;
      gl.uniform3f(at.u_move, from[0] + (to[0] - from[0]) * f + side * gap, from[1] + (to[1] - from[1]) * f, from[2] + (to[2] - from[2]) * f);
      gl.drawArrays(gl.TRIANGLES, this.car.first, this.car.count);
    }
  }

  /** Žice traže već uključeno miješanje boja (ONE, ONE_MINUS_SRC_ALPHA) */
  drawWires(matrix: Float32Array, night: boolean, far: number) {
    const { gl, wire: { program, at } } = this, { vao, count } = this.made[2];
    if (!count) return;
    gl.useProgram(program); gl.uniformMatrix4fv(at.u_matrix, false, matrix); gl.uniform1f(at.u_night, night ? 1 : 0); gl.uniform1f(at.u_far, far);
    gl.bindVertexArray(vao); gl.drawArrays(gl.LINES, 0, count);
  }
  drawGlow(matrix: Float32Array, pool: boolean, aspect: number, size: number) {
    const { gl, glow: { program, at } } = this, { vao, count } = this.made[3];
    if (!count) return;
    gl.useProgram(program); gl.uniformMatrix4fv(at.u_matrix, false, matrix); gl.uniform1f(at.u_pool, pool ? 1 : 0); gl.uniform1f(at.u_aspect, aspect); gl.uniform1f(at.u_size, size);
    gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
}
