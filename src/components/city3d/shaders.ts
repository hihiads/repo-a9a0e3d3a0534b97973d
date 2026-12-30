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
out float v_rise;         // zid: 0 na tlu, 1 pod krovom, pa se iz visine točke zna i visina zida
flat out vec2 v_kind;
void main() {
  vec3 p = a_pos.xyz * 0.1;
  float code = a_pos.w < 0.0 ? a_pos.w + 32768.0 : a_pos.w;
  v_kind = vec2(code, a_pos.w < 0.0 ? 1.0 : 0.0);
  v_pos = vec3(p.xy - u_eye, p.z);
  v_corner = v_pos.xy;
  v_rise = step(0.05, p.z);
  p.z *= u_grow;
  if (u_shadow > 0.5) p = vec3(p.xy + u_cast * p.z, 0.0);
  gl_Position = u_matrix * vec4(p, 1.0);
  v_depth = gl_Position.w;
}`;

/** Uzorci pročelja i krovova; dijele ih zgrade iz pločica i vlastiti modeli znamenitosti */
export const PATTERNS = `
const vec3 GLASS = vec3(0.30, 0.37, 0.46);
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
/** 1 unutar pravokutnika [low, high], s rubom mekanim točno jedan piksel */
float inside(vec2 p, vec2 low, vec2 high, vec2 soft) {
  vec2 e = clamp((p - low) / soft + 0.5, 0.0, 1.0) * clamp((high - p) / soft + 0.5, 0.0, 1.0);
  return e.x * e.y;
}
float line(float p, float low, float high, float soft) { return clamp((p - low) / soft + 0.5, 0.0, 1.0) * clamp((high - p) / soft + 0.5, 0.0, 1.0); }
/** p je blizu nule da crijep izbliza ne bude zrnat, a mrlje se ravnaju po world. Crijep ili lim: redovi po kosini, stupci uz strehu; nestaju prije nego što bi treperili */
vec3 roofing(vec3 base, vec3 n, vec3 p, vec2 world, float metal) {
  float lean = sqrt(max(1.0 - n.z * n.z, 0.02));
  vec2 at = vec2(dot(p.xy, normalize(vec2(-n.y, n.x) + 1e-5)), p.z / lean);
  vec2 cell = metal > 0.5 ? vec2(at.x / 0.75, 0.5) : vec2(at.x / 0.30, at.y / 0.42), edge = fwidth(cell);
  float near = 1.0 - smoothstep(0.35, 0.9, metal > 0.5 ? edge.x : edge.y), close = 1.0 - smoothstep(0.35, 0.9, edge.x);
  base *= 0.90 + 0.16 * noise(world * 0.45) + 0.05 * noise(world * 2.3);
  if (metal > 0.5) return base * (1.0 - 0.22 * near * smoothstep(0.80, 0.95, fract(cell.x)));
  base *= 1.0 - near * 0.30 * smoothstep(0.62, 1.0, fract(-cell.y));
  base *= 1.0 + near * 0.12 * (hash(floor(cell)) - 0.5);
  return base * (1.0 - close * 0.20 * smoothstep(0.7, 1.0, abs(fract(cell.x) * 2.0 - 1.0)));
}
/** Staklo s križem okvira; vraća boju danju, a noću svijetli iz nekih soba */
vec3 pane(vec2 at, vec2 low, vec2 high, vec2 soft, vec3 n, float seed, float bars) {
  vec2 q = (at - low) / (high - low), e = soft / (high - low);
  vec3 c = mix(GLASS * 0.72, GLASS * 1.55, q.y) * (0.82 + 0.36 * seed);
  c = mix(c, vec3(0.80, 0.78, 0.72), 0.55 * step(0.60, seed) * step(1.0 - seed * 0.7, q.y));  // zastor
  c = lit(c, n);
  float on = step(0.60, fract(seed * 7.13));
  c = mix(c, mix(vec3(1.0, 0.76, 0.42), vec3(1.0, 0.91, 0.70), fract(seed * 31.7)) * (0.72 + 0.28 * q.y), u_night * on * 0.95);
  float frame = max(line(q.x, 0.46, 0.54, e.x), line(q.y, 0.64, 0.71, e.y)) * bars;
  c = mix(c, lit(vec3(0.90, 0.89, 0.85), n), frame * 0.85);
  return c * (1.0 - 0.38 * smoothstep(0.90, 1.0, q.y) * (1.0 - u_night));  // sjena nadvoja
}
/** Toplo svjetlo ulične rasvjete penje se uz prizemlje */
vec3 lamplight(vec3 c, vec3 base, float z) { return c + base * vec3(1.0, 0.72, 0.40) * u_night * 0.62 * exp(-z * 0.16); }
/** Stara gradska kuća: izlozi u prizemlju, vijenci, okviri i klupčice prozora, zubi pod krovom */
vec3 oldFacade(vec3 wall, vec3 n, float x, float z, float top, vec2 id, float seed) {
  float ground = top > 9.0 ? 4.6 : 0.9, wide = 2.35 + 0.5 * fract(seed * 5.7), high = 3.75;
  vec3 trim = mix(wall, vec3(0.97, 0.95, 0.90), 0.75);
  float sx = fwidth(x), sz = fwidth(z), fine = 1.0 - smoothstep(0.12, 0.45, max(sx, sz));
  wall *= 0.93 + 0.10 * noise(vec2(x * 0.45, z * 0.8)) + 0.05 * noise(vec2(x, z) * 3.0);
  wall *= 0.86 + 0.14 * smoothstep(0.0, 3.0, z);
  vec3 c;
  if (z < ground && ground > 2.0) {
    // Prizemlje: izlozi ili lučna vrata između stupova
    vec2 at = vec2(fract(x / 3.4) * 3.4, z), soft = vec2(sx, sz), cell = vec2(floor(x / 3.4), 0.0) + id;
    float arch = step(0.55, fract(seed * 3.3)), r = 1.15;
    float shop = arch > 0.5 ? max(inside(at, vec2(0.55, 0.35), vec2(2.85, 2.5), soft), step(2.5, at.y) * clamp((r - length(at - vec2(1.7, 2.5))) / max(sx, sz) + 0.5, 0.0, 1.0)) : inside(at, vec2(0.35, 0.35), vec2(3.05, 3.15), soft);
    c = lit(wall * mix(vec3(0.90), vec3(0.82, 0.80, 0.78), fract(seed * 9.1)) * (1.0 - fine * 0.16 * line(fract(z / 0.55), 0.0, 0.12, sz / 0.55)), n);
    vec3 glass = lit(mix(GLASS * 0.55, GLASS * 1.15, at.y / 3.2), n);
    glass = mix(glass, vec3(1.0, 0.84, 0.58) * (0.75 + 0.35 * hash(cell)), u_night * step(0.35, hash(cell * 1.3)));
    glass = mix(glass, lit(vec3(0.20, 0.17, 0.15), n), max(line(at.x, 1.64, 1.76, sx), line(at.y, 2.42, 2.52, sz)) * 0.9);
    c = mix(c, glass, shop);
    vec3 awning = hash(cell * 2.1) < 0.5 ? vec3(0.62, 0.18, 0.16) : hash(cell * 3.7) < 0.5 ? vec3(0.18, 0.33, 0.29) : vec3(0.86, 0.82, 0.72);
    c = mix(c, lit(awning, n), (1.0 - arch) * step(0.45, hash(cell * 1.9)) * line(at.y, 2.95, 3.45, sz) * line(at.x, 0.2, 3.2, sx));
    c = mix(c, lit(trim, n), line(z, ground - 0.38, ground, sz));
    c *= 1.0 - 0.25 * line(z, ground - 0.55, ground - 0.38, sz);
    return lamplight(c, wall, z);
  }
  float y = z - ground, floor_ = floor(y / high);
  vec2 at = vec2(fract(x / wide) * wide, y - floor_ * high), soft = vec2(sx, sz), room = vec2(floor(x / wide), floor_) + id;
  float half_ = 0.55, mid = wide * 0.5, fits = step(z - at.y + 2.9, top - 0.5);
  vec2 low = vec2(mid - half_, 0.85), upper = vec2(mid + half_, 2.75);
  c = lit(wall, n);
  c = mix(c, lit(wall * 0.80, n), fine * line(at.x, low.x - 0.30, upper.x + 0.40, sx) * line(at.y, 0.45, 0.58, sz) * fits);           // sjena klupčice
  c = mix(c, lit(trim, n), inside(at, low - vec2(0.20, 0.27), upper + vec2(0.20, 0.22), soft) * fits);
  float crown = step(0.4, fract(seed * 11.3)), gable = step(0.5, fract(floor_ * 0.5 + seed * 4.0));
  float hat = gable > 0.5 ? clamp((0.42 - abs(at.x - mid) * 0.42 - (at.y - 2.98)) / sz + 0.5, 0.0, 1.0) * step(2.98, at.y) * step(abs(at.x - mid), 0.95) : line(at.x, mid - 0.92, mid + 0.92, sx) * line(at.y, 2.98, 3.16, sz);
  c = mix(c, lit(trim, n), crown * hat * fits);
  c *= 1.0 - 0.22 * fine * crown * line(at.x, mid - 0.85, mid + 0.95, sx) * line(at.y, 2.86, 2.98, sz) * fits;
  c = mix(c, lit(trim * 0.98, n), line(at.x, low.x - 0.30, upper.x + 0.30, sx) * line(at.y, 0.58, 0.72, sz) * fits);                       // klupčica
  c = mix(c, pane(at, low, upper, soft, n, hash(room), 1.0), inside(at, low, upper, soft) * fits);
  c = mix(c, lit(trim, n), 0.8 * line(at.y, 0.0, 0.16, sz) * step(0.5, fract(seed * 6.1)) * step(0.5, floor_));                             // međukatni vijenac
  float under = top - z;
  c *= 1.0 - 0.30 * line(under, 0.95, 1.30, sz);
  c = mix(c, lit(trim, n), line(under, -1.0, 0.95, sz));
  c *= 1.0 - fine * 0.28 * line(under, 0.58, 0.88, sz) * step(0.5, fract(x / 0.55));
  c *= 1.0 - 0.18 * line(under, 0.36, 0.46, sz);
  return lamplight(c, wall, z);
}
/** Novija zgrada: betonski paneli, prozorske trake ili lođe */
vec3 newFacade(vec3 wall, vec3 n, float x, float z, float top, vec2 id, float seed) {
  float kind = fract(seed * 13.7), wide = 2.9, high = 3.0, y = z - 0.5, floor_ = floor(y / high);
  float sx = fwidth(x), sz = fwidth(z), fine = 1.0 - smoothstep(0.12, 0.45, max(sx, sz));
  vec2 at = vec2(fract(x / wide) * wide, y - floor_ * high), soft = vec2(sx, sz), room = vec2(floor(x / wide), floor_) + id;
  float fits = step(z - at.y + 2.4, top - 0.2) * step(0.0, y);
  wall *= 0.92 + 0.10 * noise(vec2(x * 0.3, z * 0.5)) + 0.05 * noise(vec2(x, z) * 2.7);
  wall *= 0.88 + 0.12 * smoothstep(0.0, 4.0, z);
  vec3 c = lit(wall, n);
  vec2 low = vec2(0.65, 0.95), upper = vec2(2.25, 2.35);
  if (kind < 0.34) { low.x = -1.0; upper.x = 9.0; }                                    // prozorska traka
  else if (kind < 0.62 && hash(vec2(room.x, 3.0) + seed) < 0.5) {                      // lođa s ogradom
    float bay = inside(at, vec2(0.12, 0.12), vec2(2.78, 2.72), soft) * fits;
    c = mix(c, lit(wall * 0.55, n), bay);
    c = mix(c, lit(mix(wall, vec3(0.97), 0.5), n), bay * line(at.y, 0.12, 1.10, sz));
    low = vec2(0.45, 1.12); upper = vec2(2.45, 2.45);
  }
  c = mix(c, lit(wall * 0.84, n), fine * 0.6 * max(line(at.y, 0.0, 0.05, sz), kind < 0.34 ? 0.0 : line(at.x, 0.0, 0.05, sx)));
  c = mix(c, lit(vec3(0.93), n), inside(at, low - 0.09, upper + 0.09, soft) * fits * 0.9);
  float glass = inside(at, low, upper, soft) * fits;
  vec2 bay = kind < 0.34 ? vec2(fract(x / 1.45) * 1.45, at.y) : at;
  c = mix(c, pane(bay, kind < 0.34 ? vec2(0.0, low.y) : low, kind < 0.34 ? vec2(1.45, upper.y) : upper, soft, n, hash(kind < 0.34 ? vec2(floor(x / 1.45), floor_) + id : room), 0.0), glass);
  c = mix(c, lit(vec3(0.88), n), glass * line(kind < 0.34 ? bay.x : abs(at.x - 1.45), kind < 0.34 ? 0.0 : -1.0, kind < 0.34 ? 0.08 : 0.04, sx) * 0.9);
  c = mix(c, lit(mix(wall, vec3(0.75), 0.5), n), line(top - z, -1.0, 0.35, sz));
  return lamplight(c, wall, z);
}
/** Staklena zavjesa nebodera: ploče s okvirima u kojima se zrcali nebo */
vec3 curtain(vec3 tint, vec3 bars, vec3 n, float x, float z, float top, vec2 id, vec2 size, float spandrel) {
  vec2 q = vec2(x, z) / size, soft = fwidth(q), cell = floor(q) + id;
  float r = hash(cell), far = smoothstep(0.35, 0.9, max(soft.x, soft.y));
  vec3 sky = mix(tint, vec3(0.62, 0.74, 0.86), 0.12 + 0.34 * smoothstep(0.0, 1.0, z / max(top, 1.0)) + 0.14 * (r - 0.5) + 0.12 * noise(vec2(x * 0.06, z * 0.05)));
  vec3 c = mix(lit(sky, n), mix(vec3(1.0, 0.80, 0.50), vec3(0.95, 0.95, 0.86), fract(r * 9.0)) * 0.95, u_night * step(0.68, fract(r * 5.3)) * (1.0 - far));
  c += far * u_night * vec3(0.24, 0.19, 0.11);
  vec2 f = fract(q);
  float frame = max(max(line(f.x, 0.0, 0.07, soft.x), line(f.x, 0.93, 1.0, soft.x)), line(f.y, 0.0, spandrel, soft.y));
  return mix(c, lit(bars, n), mix(frame, max(0.12, spandrel), far));
}`;

export const BUILDING_FRAGMENT = `#version 300 es
${COMMON}
${PATTERNS}
in float v_rise;
flat in vec2 v_kind;
flat in vec2 v_corner;
uniform vec2 u_eye;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.30 * (1.0 - smoothstep(u_range.x, u_range.y, v_depth)); return; }
  clearView();
  vec3 n = normal(v_pos), ground = v_pos + vec3(u_eye, 0.0);
  float tall = step(16384.0, v_kind.x), rest = mod(v_kind.x, 16384.0), old = step(8192.0, rest), number = mod(rest, 8192.0), style = max(0.0, number - 8159.0);
  float seed = hash(vec2(number, 7.0)), other = hash(vec2(number, 19.0));
  vec3 c;
  if (v_kind.y > 0.5) {
    if (n.z < 0.0) n = -n;
    float steep = (1.0 - smoothstep(0.975, 0.992, n.z)) * (1.0 - tall);
    vec3 tiles = mix(vec3(0.66, 0.41, 0.32), vec3(0.50, 0.31, 0.25), seed);
    tiles = other < 0.12 ? vec3(0.42, 0.31, 0.27) : other < 0.19 ? vec3(0.40, 0.43, 0.47) : tiles;
    float copper = step(0.965, other) * old;
    tiles = mix(tiles, vec3(0.42, 0.60, 0.53), copper);
    vec3 plain = mix(vec3(0.70, 0.69, 0.67), vec3(0.54, 0.55, 0.57), seed) * (0.88 + 0.16 * noise(ground.xy * 0.25) + 0.08 * noise(ground.xy * 1.7));
    c = lit(mix(plain, steep > 0.01 ? roofing(tiles, n, vec3(v_pos.xy - v_corner, v_pos.z), ground.xy, copper) : tiles, steep), n);
  } else {
    float x = dot(v_pos.xy - v_corner, normalize(vec2(-n.y, n.x) + 1e-5)), z = v_pos.z, top = z / max(v_rise, 0.01);
    vec2 id = floor(v_corner + u_eye) * 0.37 + number;
    if (style > 0.5) {
      if (style < 1.5) c = curtain(vec3(0.17, 0.25, 0.36), vec3(0.30, 0.36, 0.42), n, x, z, top, id, vec2(1.5, 3.3), 0.16);        // Cibonin toranj: plavo staklo
      else if (style < 2.5) c = curtain(vec3(0.20, 0.23, 0.27), vec3(0.86, 0.85, 0.80), n, x, z, top, id, vec2(1.7, 3.4), 0.34);   // Zagrepčanka: bijela rebra
      else if (style < 3.5) c = curtain(vec3(0.10, 0.12, 0.14), vec3(0.20, 0.22, 0.23), n, x, z, top, id, vec2(1.6, 3.6), 0.24);   // Ilički neboder: crno staklo
      else if (style < 4.5) c = curtain(vec3(0.22, 0.25, 0.28), vec3(0.80, 0.77, 0.70), n, x, z, top, id, vec2(2.6, 3.0), 0.42);   // Westin
      else c = curtain(vec3(0.24, 0.36, 0.42), vec3(0.62, 0.68, 0.70), n, x, z, top, id, vec2(1.8, 3.5), 0.20);                       // NSK i novi uredski tornjevi
      c = lamplight(c, vec3(0.3), z);
    } else {
      vec3 wall = seed < 0.20 ? vec3(0.90, 0.80, 0.58) : seed < 0.36 ? vec3(0.87, 0.68, 0.50) : seed < 0.54 ? vec3(0.88, 0.86, 0.81) : seed < 0.68 ? vec3(0.83, 0.62, 0.53) : seed < 0.80 ? vec3(0.74, 0.79, 0.72) : seed < 0.92 ? vec3(0.80, 0.77, 0.70) : vec3(0.66, 0.44, 0.36);
      vec3 plain = seed < 0.35 ? vec3(0.88, 0.87, 0.84) : seed < 0.55 ? vec3(0.80, 0.79, 0.77) : seed < 0.75 ? vec3(0.89, 0.82, 0.70) : seed < 0.88 ? vec3(0.74, 0.80, 0.84) : vec3(0.84, 0.68, 0.58);
      // Izdaleka se uzorak stapa u prosječnu boju zida, pa se skupi dio uopće ne računa
      float blur = fwidth(x) + fwidth(z), detail = 1.0 - smoothstep(1.0, 2.2, blur);
      vec3 base = mix(plain, wall, old), flat_ = mix(lit(base, n), lit(GLASS, n), 0.20);
      flat_ += u_night * vec3(0.17, 0.13, 0.07);
      flat_ = lamplight(flat_, base, z);
      c = flat_;
      if (detail > 0.0) {
        bool glassy = tall > 0.5 && other > 0.62;
        c = mix(flat_, glassy ? curtain(mix(vec3(0.20, 0.29, 0.38), vec3(0.26, 0.30, 0.33), seed), plain * 0.9, n, x, z, top, id, vec2(1.6, 3.3), 0.22)
          : old > 0.5 ? oldFacade(base, n, x, z, top, id, seed) : newFacade(base, n, x, z, top, id, other), detail);
      }
    }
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
