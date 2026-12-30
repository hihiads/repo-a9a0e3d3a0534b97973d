import { COMMON } from './shaders.ts';

export const MODEL_VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_cast;
uniform float u_shadow;
layout(location = 0) in vec4 a_shape;  // x naprijed, y u stranu, z gore (metri), dio modela
layout(location = 1) in vec4 a_place;  // x, y, cos, sin
layout(location = 2) in vec4 a_spec;   // mjerilo, red oplate, duljina, svjetla (prednji kraj + 4 * stražnji)
out vec3 v_pos;
out vec3 v_skin;                       // u, visina, red
out float v_depth;
out float v_across;                    // metara od sredine, prema desnom boku
flat out vec2 v_kind;                  // dio modela, svjetlo (1 bijelo, 2 crveno)
void main() {
  vec3 p = a_shape.xyz;
  float lamp = a_shape.w < 3.5 ? 0.0 : a_shape.w < 4.5 ? mod(a_spec.w, 4.0) : floor(a_spec.w / 4.0);
  v_skin = vec3(0.5 - p.x / a_spec.z, p.z / SKIN_HEIGHT, a_spec.y);
  v_across = p.y;
  v_kind = vec2(a_shape.w, lamp);
  p *= a_spec.x;
  v_pos = vec3(p.x * a_place.z - p.y * a_place.w, p.x * a_place.w + p.y * a_place.z, p.z);
  vec3 w = v_pos + vec3(a_place.xy, 0.0);
  if (u_shadow > 0.5) w = vec3(w.xy + u_cast * w.z, 0.0);
  gl_Position = u_matrix * vec4(w, 1.0);
  v_depth = gl_Position.w;
}`;

export const MODEL_FRAGMENT = `#version 300 es
${COMMON}
uniform sampler2D u_skins;
in vec3 v_skin;
in float v_across;
flat in vec2 v_kind;
void main() {
  if (u_shadow > 0.5) { color = vec4(0.05, 0.08, 0.16, 1.0) * 0.34; return; }
  vec3 n = normal(v_pos);
  float part = v_kind.x;
  if (part > 6.5 && part < 7.5) { finish(lit(vec3(0.20, 0.21, 0.23), n)); return; }
  if (part > 3.5 && part < 5.5) { finish(v_kind.y < 0.5 ? lit(vec3(0.55), n) : v_kind.y < 1.5 ? vec3(1.0, 0.97, 0.85) : vec3(0.95, 0.13, 0.10)); return; }
  if (part > 0.5 && part < 5.5) { finish(lit(part < 1.5 ? vec3(0.17, 0.17, 0.18) : part < 2.5 ? vec3(0.52, 0.54, 0.56) : vec3(0.32, 0.20, 0.19), n)); return; }
  // Rub reda ostaje pola piksela unutra da se susjedna oplata ne prelije
  float row = clamp(1.0 - v_skin.y, 0.02, 0.98);
  // Red teksture: 640 piksela boka, pa 64 piksela čela širokog 2,6 m
  float column = part > 5.5 ? 640.0 + 64.0 * clamp(v_across / 2.6 + 0.5, 0.03, 0.97) : clamp(v_skin.x * 640.0, 1.0, 639.0);
  float look = v_skin.z + (part > 7.5 || (v_across < 0.0 && part < 5.5) ? LEFT_ROWS : 0.0);
  // Na sredini krova slika prelazi s jednog boka na drugi; bez vlastitih gradijenata ondje ostaje točkasta crta
  vec2 along = vec2(column / 704.0, row / SKIN_ROWS);
  vec4 skin = textureGrad(u_skins, along + vec2(0.0, look / SKIN_ROWS), dFdx(along), dFdy(along));
  float glass = 1.0 - smoothstep(0.55, 0.95, skin.a);
  vec3 c = lit(skin.rgb, n);
  c = mix(c, mix(c + vec3(0.10, 0.13, 0.17) * max(n.z + 0.35, 0.0), vec3(1.0, 0.86, 0.58), u_night * (part > 5.5 ? 0.25 : 0.9)), glass);
  finish(c);
}`;
