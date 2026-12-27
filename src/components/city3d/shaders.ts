import { isPrague } from '../../services/network.ts';

// Boje i normale računaju se u shaderu (bez tekstura), pa pločica zgrada nosi samo vrhove i trokute.

export const COMMON = `
precision highp float;
uniform vec3 u_sun;      // smjer prema suncu (istok, jug, gore)
uniform float u_night;   // 0 dan, 1 noć
uniform vec3 u_fog;
uniform vec2 u_range;    // od koje do koje udaljenosti prizor blijedi
uniform float u_shadow;  // 1 kad crtamo sjenu na tlu
uniform vec4 u_ride;     // vozilo na zaslonu (px), njegova udaljenost i polumjer otvora; polumjer 0 = nema vožnje
in vec3 v_pos;
in float v_depth;
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 lit(vec3 base, vec3 n) {
  float sun = max(dot(n, u_sun), 0.0);
  vec3 day = base * (mix(vec3(0.58, 0.56, 0.56), vec3(0.66, 0.71, 0.80), n.z * 0.5 + 0.5) + vec3(0.52, 0.47, 0.38) * sun);
  vec3 dark = base * (vec3(0.26, 0.31, 0.48) + vec3(0.12, 0.14, 0.22) * max(n.z, 0.0) + vec3(0.10, 0.12, 0.18) * max(dot(n, normalize(vec3(0.6, 0.5, 0.6))), 0.0));
  return mix(day, dark, u_night);
}
vec3 normal(vec3 p) {
  vec3 n = -cross(dFdx(p), dFdy(p));
  float size = length(n);
  return size > 0.0 ? n / size : vec3(0.0, 0.0, 1.0);
}
// U vožnji s vozilom sve između kamere i vozila postaje rešetka kroz koju se vidi
void clearView() {
  if (u_ride.w <= 0.0 || v_depth > u_ride.z * 0.97) return;
  float near = 1.0 - smoothstep(0.35, 0.6, v_depth / u_ride.z);
  float hole = max(near, 1.0 - smoothstep(0.65, 1.0, distance(gl_FragCoord.xy, u_ride.xy) / u_ride.w));
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float grid = fract(cell.x * 0.5 + cell.y * 0.25 + floor(cell.x * 0.5) * 0.125) + 0.06;
  if (hole * 0.97 > grid) discard;
}
void finish(vec3 c) {
  float fog = smoothstep(u_range.x, u_range.y, v_depth);
  color = vec4(mix(c, u_fog, fog), 1.0);
}`;

export const BUILDING_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_cast;
uniform float u_shadow, u_grow;
uniform vec2 u_eye;       // sredina pogleda u pločici; mali brojevi = mirni prozori izbliza
layout(location = 0) in vec4 a_pos;
out vec3 v_pos;
flat out vec2 v_corner;
out float v_depth;
flat out vec2 v_kind;
void main() {
  vec3 p = a_pos.xyz * 0.1;
  float code = a_pos.w < 0.0 ? a_pos.w + 32768.0 : a_pos.w;
  v_kind = vec2(code, a_pos.w < 0.0 ? 1.0 : 0.0);
  v_pos = vec3(p.xy - u_eye, p.z);
  v_corner = v_pos.xy;
  p.z *= u_grow;
  if (u_shadow > 0.5) p = vec3(p.xy + u_cast * p.z, 0.0);
  gl_Position = u_matrix * vec4(p, 1.0);
  v_depth = gl_Position.w;
}`;

export const BUILDING_FRAGMENT = `#version 300 es
${COMMON}
flat in vec2 v_kind;
flat in vec2 v_corner;
uniform vec2 u_eye;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.30 * (1.0 - smoothstep(u_range.x, u_range.y, v_depth)); return; }
  clearView();
  vec3 n = normal(v_pos);
  float tall = step(16384.0, v_kind.x), seed = hash(vec2(v_kind.x, 7.0)), other = hash(vec2(v_kind.x, 19.0));
  vec3 c;
  if (v_kind.y > 0.5) {
    if (n.z < 0.0) n = -n;
    vec3 tiles = mix(vec3(0.80, 0.42, 0.29), vec3(0.64, 0.32, 0.24), seed);
    vec3 flatRoof = mix(vec3(0.74, 0.73, 0.71), vec3(0.62, 0.62, 0.63), seed);
    float pitched = (1.0 - smoothstep(0.975, 0.992, n.z)) * (1.0 - tall);
    c = lit(mix(flatRoof, tiles, pitched), n);
  } else {
    vec3 wall = seed < 0.25 ? vec3(0.95, 0.90, 0.79) : seed < 0.45 ? vec3(0.93, 0.83, 0.66) : seed < 0.65 ? vec3(0.91, 0.90, 0.87) : seed < 0.82 ? vec3(0.92, 0.79, 0.70) : vec3(0.82, 0.86, 0.85);
    wall = mix(wall, mix(vec3(0.89, 0.89, 0.88), vec3(0.76, 0.82, 0.88), other), tall);
    wall *= 0.80 + 0.20 * smoothstep(0.0, 9.0, v_pos.z);
    vec2 along = normalize(vec2(-n.y, n.x));
    vec2 cell = vec2(dot(v_pos.xy - v_corner, along) / 2.7, (v_pos.z - 0.6) / 3.2);
    vec2 edge = fwidth(cell);
    float detail = 1.0 - smoothstep(0.25, 0.7, max(edge.x, edge.y));
    vec2 at = fract(cell), room = floor(cell);
    vec2 inside = smoothstep(vec2(0.26, 0.28) - edge, vec2(0.26, 0.28) + edge, at) * (1.0 - smoothstep(vec2(0.74, 0.80) - edge, vec2(0.74, 0.80) + edge, at));
    float window = inside.x * inside.y * step(0.0, cell.y);
    c = mix(lit(wall, n), lit(vec3(0.36, 0.44, 0.54), n), window * 0.75 * detail * (1.0 - u_night));
    c = mix(c, lit(vec3(0.36, 0.44, 0.54), n), 0.14 * (1.0 - detail) * (1.0 - u_night));
    float on = step(0.62, hash(room + v_kind.x + floor(v_corner + u_eye)));
    vec3 lamp = mix(vec3(1.0, 0.78, 0.42), vec3(1.0, 0.90, 0.68), hash(room * 1.7 + other));
    c = mix(c, lamp, u_night * mix(0.16, window * on * 0.95, detail));
  }
  finish(c);
}`;

export const VEHICLE_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_cast;
uniform float u_shadow, u_selected;
layout(location = 0) in vec3 a_shape;  // x: ±1 kraj, ±0.5 metar od kraja; y i z u metrima
layout(location = 1) in vec4 a_place;  // x, y, cos, sin
layout(location = 2) in vec4 a_spec;   // duljina, mjerilo, vrsta, kraj (1 čelo, 2 zadnji dio, 3 oboje)
out vec3 v_pos;
out vec3 v_local;
out float v_depth;
flat out vec4 v_spec;
void main() {
  float end = abs(a_shape.x) > 0.75 ? 1.0 : 0.0, way = sign(a_shape.x);
  float head = way > 0.0 ? mod(a_spec.w, 2.0) : step(2.0, a_spec.w);
  vec3 p = vec3(way * (a_spec.x * 0.5 - (1.0 - end) * 1.1), a_shape.yz);
  if (end > 0.5) {
    if (head > 0.5) { p.x -= way * max(p.z - 1.3, 0.0) * (a_spec.z < 0.5 ? 0.42 : 0.10); p.y *= a_spec.z < 0.5 ? 0.80 : 0.95; }
    else p.x += way * 0.14;
  }
  if (abs(a_shape.x) < 0.3) p.x = way * a_spec.x * 0.22;
  v_local = p;
  v_spec = vec4(a_spec.x, a_spec.z, a_spec.w, u_selected);
  p *= a_spec.y;
  v_pos = vec3(p.x * a_place.z - p.y * a_place.w, p.x * a_place.w + p.y * a_place.z, p.z);
  vec3 w = v_pos + vec3(a_place.xy, 0.0);
  if (u_shadow > 0.5) w = vec3(w.xy + u_cast * w.z, 0.0);
  gl_Position = u_matrix * vec4(w, 1.0);
  v_depth = gl_Position.w;
}`;

// ZET je plav s bijelim pojasom, praška vozila su crvena s krem gornjim dijelom
const BODY = isPrague ? 'vec3(0.74, 0.07, 0.10)' : 'mix(vec3(0.05, 0.31, 0.68), vec3(0.09, 0.36, 0.72), bus)';
const BAND = isPrague ? 'vec3(0.95, 0.92, 0.84)' : 'vec3(0.93, 0.95, 0.97)';

export const VEHICLE_FRAGMENT = `#version 300 es
${COMMON}
in vec3 v_local;
flat in vec4 v_spec;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.34; return; }
  vec3 n = normal(v_pos);
  float bus = v_spec.y, half_ = v_spec.x * 0.5, z = v_local.z;
  float front = mod(v_spec.z, 2.0), rear = step(2.0, v_spec.z);
  bool nose = (v_local.x > half_ - 1.02 && front > 0.5) || (v_local.x < 1.02 - half_ && rear > 0.5);
  bool joint = abs(v_local.x) > half_ - 0.12 && !nose;
  vec3 body = ${BODY}, band = ${BAND};
  vec3 c = body;
  float glass = 0.0, light = 0.0;
  if (z > 3.02) c = z > 3.22 ? vec3(0.62, 0.65, 0.69) : vec3(0.86, 0.88, 0.90);
  else if (z > 1.25 && z < 2.45) {
    float pane = fract(v_local.x / 1.45);
    glass = nose ? 1.0 : step(0.07, pane) * step(pane, 0.93);
  } else if (z < 0.55) c = vec3(0.16, 0.18, 0.21);
  else if (z > 2.45) c = ${isPrague ? 'band' : 'mix(band, body, 1.0 - bus)'};
  else if (z > 1.08) c = band;
  if (glass > 0.5) c = vec3(0.13, 0.18, 0.25);
  if (joint) { c = vec3(0.14, 0.15, 0.17); glass = 0.0; }
  c = lit(c, n);
  if (glass > 0.5) c = mix(c + vec3(0.10, 0.13, 0.17) * max(n.z + 0.3, 0.0) * (1.0 - u_night), vec3(1.0, 0.88, 0.62), u_night * (nose ? 0.25 : 0.85));
  if (nose && z > 0.62 && z < 0.92 && abs(v_local.y) > 0.55 && abs(v_local.x) > half_ - 0.35) c = v_local.x > 0.0 ? vec3(1.0, 0.97, 0.85) : vec3(0.95, 0.13, 0.10);
  finish(c);
}`;

export const PERSON_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_cast;
uniform float u_shadow, u_clock, u_scale;
layout(location = 0) in vec4 a_shape;  // x naprijed, y u stranu, z gore, dio tijela
layout(location = 1) in vec4 a_walk;   // od x, y do x, y
layout(location = 2) in vec2 a_look;   // smjer dok stoji, sjeme
out vec3 v_pos;
out float v_depth;
flat out vec2 v_kind;
void main() {
  vec2 way = a_walk.zw - a_walk.xy, spot = a_walk.xy;
  float length_ = length(way), part = a_shape.w, seed = a_look.y, angle = a_look.x + 0.25 * sin(u_clock * 0.5 + seed * 40.0), swing = 0.0;
  if (length_ > 0.1) {
    float gone = u_clock * (1.05 + seed * 0.5) + seed * 2.0 * length_, turn = mod(gone, 2.0 * length_);
    bool back = turn > length_;
    spot += way / length_ * (back ? 2.0 * length_ - turn : turn);
    angle = atan(way.y, way.x) + (back ? 3.14159 : 0.0);
    swing = sin(gone * 4.2 / u_scale) * 0.55;
  }
  vec3 p = a_shape.xyz;
  // Noge se njišu iz kuka, ruke iz ramena, suprotno jedna drugoj
  if (part < 1.5) p.x += (0.8 - p.z) * swing * (part < 0.5 ? 1.0 : -1.0);
  else if (part > 2.5 && part < 4.5) p.x += (1.38 - p.z) * swing * (part < 3.5 ? -0.9 : 0.9);
  p *= u_scale * (0.92 + 0.14 * fract(seed * 17.0));
  v_pos = vec3(spot + vec2(p.x * cos(angle) - p.y * sin(angle), p.x * sin(angle) + p.y * cos(angle)), p.z);
  v_kind = vec2(part, seed);
  vec3 q = u_shadow > 0.5 ? vec3(v_pos.xy + u_cast * v_pos.z, 0.0) : v_pos;
  gl_Position = u_matrix * vec4(q, 1.0);
  v_depth = gl_Position.w;
}`;

export const PERSON_FRAGMENT = `#version 300 es
${COMMON}
flat in vec2 v_kind;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.30; return; }
  clearView();
  float a = fract(v_kind.y * 7.31), b = fract(v_kind.y * 23.7), c = fract(v_kind.y * 51.3);
  vec3 coat = a < 0.18 ? vec3(0.80, 0.24, 0.20) : a < 0.34 ? vec3(0.95, 0.73, 0.22) : a < 0.50 ? vec3(0.22, 0.50, 0.44) : a < 0.66 ? vec3(0.90, 0.88, 0.83) : a < 0.82 ? vec3(0.27, 0.36, 0.55) : vec3(0.62, 0.42, 0.58);
  vec3 trousers = b < 0.4 ? vec3(0.17, 0.22, 0.34) : b < 0.75 ? vec3(0.20, 0.20, 0.22) : vec3(0.52, 0.45, 0.36);
  vec3 skin = mix(vec3(0.93, 0.76, 0.64), vec3(0.58, 0.40, 0.29), c * c);
  vec3 hair = b < 0.35 ? vec3(0.20, 0.14, 0.10) : b < 0.7 ? vec3(0.42, 0.28, 0.17) : c < 0.5 ? vec3(0.80, 0.65, 0.40) : vec3(0.70, 0.70, 0.70);
  float part = v_kind.x;
  finish(lit(part < 1.5 ? trousers : part < 4.5 ? coat : part < 5.5 ? skin : hair, normal(v_pos)));
}`;

export const BADGE_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_viewport;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_place;  // x, y, z, veličina
layout(location = 2) in vec2 a_cell;
out vec2 v_uv;
void main() {
  vec4 p = u_matrix * vec4(a_place.xyz, 1.0);
  p.xy += (a_corner + vec2(0.0, 0.62)) * vec2(48.0, 24.0) * a_place.w * 2.0 / u_viewport * p.w;
  gl_Position = p;
  v_uv = (a_cell + vec2(a_corner.x + 0.5, 0.5 - a_corner.y)) / vec2(ATLAS_COLUMNS, ATLAS_ROWS);
}`;

export const BADGE_FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_atlas;
in vec2 v_uv;
out vec4 color;
void main() { color = texture(u_atlas, v_uv); }`;

export const TREE_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_cast;
uniform float u_shadow, u_grow;
layout(location = 0) in vec3 a_shape;  // krošnja polumjera 1 na visini 0–1; deblo ima z < 0.3
layout(location = 1) in vec3 a_tree;   // x, y, visina
out vec3 v_pos;
out float v_depth;
flat out vec2 v_kind;
void main() {
  float seed = fract(a_tree.x * 0.137 + a_tree.y * 0.291), turn = seed * 6.28, height = a_tree.z * u_grow;
  float wide = min(a_tree.z * 0.30, 4.6) * (0.85 + seed * 0.35) * u_grow;
  vec2 q = vec2(a_shape.x * cos(turn) - a_shape.y * sin(turn), a_shape.x * sin(turn) + a_shape.y * cos(turn)) * wide;
  v_pos = vec3(a_tree.xy + q, a_shape.z * height);
  v_kind = vec2(seed, a_shape.z < 0.3 && length(a_shape.xy) < 0.2 ? 1.0 : 0.0);
  vec3 p = u_shadow > 0.5 ? vec3(v_pos.xy + u_cast * v_pos.z, 0.0) : v_pos;
  gl_Position = u_matrix * vec4(p, 1.0);
  v_depth = gl_Position.w;
}`;

export const TREE_FRAGMENT = `#version 300 es
${COMMON}
flat in vec2 v_kind;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.26 * (1.0 - smoothstep(u_range.x, u_range.y, v_depth)); return; }
  vec3 n = normal(v_pos);
  clearView();
  vec3 leaf = mix(vec3(0.38, 0.56, 0.27), vec3(0.55, 0.66, 0.34), v_kind.x);
  finish(lit(mix(leaf, vec3(0.42, 0.33, 0.26), v_kind.y), n));
}`;
