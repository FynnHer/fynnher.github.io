// Four small 3D scenes on one canvas: a hill, the chapel on it and a lake, all made from drone photos, and the same hill at night.
// Plain WebGL 2. Units: metres on the hill, 100 units across the picture at the lake.

/* ---------- vectors and matrices (column by column, as WebGL wants them) ---------- */
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); }, mix = (a, b, t) => a + (b - a) * t;
export const step = (a, b, x) => smooth((x - a) / (b - a));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }, mix3 = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function lens(fov, aspect, near, far, sx = 0, sy = 0) { const f = 1 / Math.tan(fov / 2); return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, sx, sy, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]); }   // sx, sy move the middle of the picture
function look(eye, at, up = [0, 1, 0]) { const z = unit(sub(eye, at)), x = unit(cross(up, z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]); }
// position, turn (y), pitch (x), roll (z), size
function place([x, y, z], turn = 0, pitch = 0, roll = 0, s = 1) {
  const a = Math.cos(turn), b = Math.sin(turn), c = Math.cos(pitch), d = Math.sin(pitch), e = Math.cos(roll), f = Math.sin(roll);
  return new Float32Array([(a * e + b * d * f) * s, c * f * s, (-b * e + a * d * f) * s, 0, (-a * f + b * d * e) * s, c * e * s, (b * f + a * d * e) * s, 0, b * c * s, -d * s, a * c * s, 0, x, y, z, 1]);
}

/* ---------- shaders ---------- */
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
`;
const COMMON = `
uniform vec3 sunDir, sunCol, skyTop, skyLow, ground;
vec3 sky(vec3 d) { float h = d.y; vec3 c = mix(skyLow, skyTop, pow(clamp(h, 0., 1.), .55)); c = mix(c, ground, smoothstep(.02, -.25, h)); float s = max(dot(d, sunDir), 0.); return c + sunCol * (pow(s, 6.) * .05 + pow(s, 60.) * .10); }
vec3 film(vec3 c) { return pow(clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
`;
const FULL = HEAD + `out vec2 at; void main() { at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(at * 2. - 1., 1, 1); }`;

/* evening sky, and fog lying in the plain around the hill */
const SKY = HEAD + COMMON + `in vec2 at; out vec4 color; uniform mat4 back; uniform vec3 eye, paper; uniform float time, level, white;
void main() {
  vec4 a = back * vec4(at * 2. - 1., 1, 1), b = back * vec4(at * 2. - 1., -1, 1); vec3 d = normalize(a.xyz / a.w - b.xyz / b.w); vec3 c = sky(vec3(d.x, max(d.y, .0), d.z));
  if (d.y < .02) {
    float t = (eye.y - level) / max(-d.y, .004); vec2 p = (eye.xz + d.xz * t) / 95.; vec2 q = p + vec2(time * .012, time * .004);
    float n = noise(q + noise(q * 1.7) * .9) * .55 + noise(q * 2.3 - time * .01) * .28 + noise(q * 5.1) * .17;
    vec3 f = mix(vec3(.40, .34, .42), vec3(.95, .60, .45), smoothstep(.15, .85, n)); c = mix(f, c, max(smoothstep(300., 2600., t), smoothstep(-.012, .006, d.y)));
  }
  color = vec4(mix(film(c), paper, white) + (hash(gl_FragCoord.xy) - .5) / 200., 1);
}`;
/* the name stands behind the hill */
const SIGN_V = HEAD + `uniform vec4 box; uniform float deep; out vec2 q; void main() { q = vec2(gl_VertexID & 1, gl_VertexID >> 1); gl_Position = vec4(mix(box.xy, box.zw, q), deep, 1); }`;
const SIGN = HEAD + `in vec2 q; out vec4 color; uniform sampler2D sign; uniform float fade; void main() { color = texture(sign, vec2(q.x, 1. - q.y)) * fade; }`;

/* The hill at night. watch: a picture that sees warmth, or later the lamp, lies on the ground under the drone; the ground it has already seen stays a little lighter. */
const DARK = `
uniform float dark; uniform sampler2D trail; uniform vec4 spot; uniform vec3 aim; uniform vec2 porch;                             // spot: x, z, size, on   aim: turn, lamp, time
float frame(vec2 p) { float s = sin(aim.x), c = cos(aim.x); vec2 d = p - spot.xy, q = abs(vec2(d.x * c - d.y * s, d.x * s + d.y * c)) - mix(vec2(1.5, 1.), vec2(0), aim.y) * spot.z; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - mix(.25, spot.z * 1.25, aim.y); }
vec3 warm(float t) { return t < .55 ? vec3(.86, .95, 1.) * t * t * 1.9 : mix(mix(vec3(.80, .10, .01), vec3(1., .42, .02), smoothstep(.55, .8, t)), vec3(1., .85, .45), smoothstep(.8, 1., t)); }
vec3 watch(vec3 c, vec3 day, vec3 at, float temp) {
  float d = frame(at.xz), w = fwidth(d) + .02, in_ = smoothstep(.05, -.05, d) * spot.w, seen = texture(trail, at.xz / 132. + .5).r, t = temp + (hash(floor(gl_FragCoord.xy / 2.) + floor(aim.z * 14.)) - .5) * .03;
  c += (c * .55 + vec3(.004, .012, .022)) * smoothstep(.25, .6, seen) + vec3(.03, .09, .14) * smoothstep(.10, .0, abs(seen - .38)) * (1. - aim.y);
  c = mix(c, mix(warm(t), c + day * vec3(1.9, 1.7, 1.3) * smoothstep(.3, -spot.z * .8, d), aim.y), in_);
  return c + mix(vec3(.75, .85, .95), vec3(1., .55, .2), aim.y) * smoothstep(w * 1.6, w * .6, abs(d)) * spot.w * mix(.9, .35, aim.y);
}
vec3 night(vec3 c, vec3 at, float wood) {
  vec3 e = cross(dFdx(at), dFdy(at)), N = dot(e, e) > 0. ? normalize(e) : vec3(0, 1, 0); if (N.y < 0.) N = -N; float l = dot(c, vec3(.3, .6, .1)), lit = .25 + 1.15 * max(dot(N, normalize(vec3(-.62, .58, -.5))), 0.);
  vec3 n = mix(vec3(l), c, .30) * vec3(.17, .32, .62) * lit * .56; vec2 p = at.xz - porch; n += c * vec3(1., .52, .16) * 1.5 / (1. + dot(p, p) * .16);
  n = mix(n, vec3(.012, .022, .045), smoothstep(34., 62., length(at.xz)));
  return watch(n, c, at, (.10 + .40 * smoothstep(.0, .55, l)) * mix(1., .6, wood));
}`;

/* everything that was modelled */
const MESH_V = HEAD + `
layout(location = 0) in vec3 pos; layout(location = 1) in vec2 kind; layout(location = 2) in vec3 nor; layout(location = 3) in vec4 inst; layout(location = 4) in vec2 turn;
uniform mat4 vp, model; uniform float size, sway, time; out vec3 at, n; flat out int mat; out float open, tint, up;
void main() {
  float c = cos(turn.x), s = sin(turn.x); mat3 r = mat3(c, 0, -s, 0, 1, 0, s, 0, c); vec3 p = r * (pos * size * inst.w); up = pos.y * size;
  p.xz += sway * inst.w * p.y * p.y * .0011 * vec2(sin(time * .9 + inst.x * .35), cos(time * .7 + inst.z * .3));
  at = (model * vec4(p + inst.xyz, 1)).xyz; n = mat3(model) * (r * nor); mat = int(kind.x + .5); open = kind.y / 255.; tint = turn.y; gl_Position = vp * vec4(at, 1);
}`;
const MESH = HEAD + COMMON + DARK + `
in vec3 at, n; flat in int mat; in float open, tint, up; out vec4 color;
uniform vec3 eye; uniform float alpha, time;
void main() {
  vec3 N = normalize(n), V = normalize(eye - at), base; float rough = .55, shine = .04, temp = .3;
  if (mat == 0) { base = vec3(.56, .57, .58); rough = .34; } else if (mat == 1) { base = vec3(.022, .024, .028); rough = .42; } else if (mat == 2) { base = vec3(.004, .005, .010); rough = .08; shine = .09; }
  else if (mat == 3) { base = vec3(1., .072, .004); rough = .42; temp = .86; } else if (mat == 6) { base = vec3(.62, .33, .21); temp = 1.; } else if (mat == 7) { base = vec3(.03, .05, .12); rough = .8; temp = .78; }
  else { base = vec3(.21, .105, .045); rough = .85; temp = .74; }
  float nl = dot(N, sunDir);
  vec3 H = normalize(V + sunDir), R = reflect(-V, N); float a2 = pow(rough, 4.), nh = max(dot(N, H), 0.), nv = max(dot(N, V), .02), fr = shine + (1. - shine) * pow(1. - nv, 5.) * (1. - rough * .8);
  float dd = nh * nh * (a2 - 1.) + 1.; float spec = min(a2 / (3.14 * dd * dd), 12.) * .25;
  vec3 dome = mix(ground, mix(skyLow, skyTop, .45), N.y * .5 + .5), mirror = mix(sky(R), dome, rough * rough);
  vec3 c = base * (sunCol * max(nl, 0.) + dome * open * open) + (mirror * fr * open + sunCol * spec * max(nl, 0.) * fr * 4.) * (mat >= 6 ? .25 : 1.);
  if (mat == 2) c += pow(max(dot(N, normalize(vec3(-.3, .6, .6))), 0.), 40.) * .5;
  c = film(c); if (dark > 0.) c = pow(watch(vec3(.010, .017, .028) * (.6 + .5 * N.y), base * 2.2, at, temp * (.72 + .28 * max(N.y, 0.))), vec3(1. / 2.2));      // no peeking: a jacket has no colour in the dark
  color = vec4(c, 1) * alpha;
}`;

/* photos that fall into place; no buffers, everything follows from the number of the photo */
const PHOTO_V = HEAD + `
uniform mat4 vp; uniform vec2 grid; uniform float first, laid, aspect, fly, shade, lap; out vec2 uv, q; out float land;
float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
void main() {
  int n = gl_InstanceID + int(first), w = int(grid.x), row = n / w, col = n % w; if (row % 2 == 1) col = w - 1 - col;
  q = vec2(gl_VertexID & 1, gl_VertexID >> 1); vec2 cell = 1. / grid, mid = (vec2(col, row) + .5) * cell, a = max(mid - cell * lap, 0.), b = min(mid + cell * lap, 1.); uv = mix(a, b, q);
  float t = clamp((laid - float(n)) / 4.5, 0., 1.); land = t; float e = 1. - pow(1. - t, 3.), up = fly * (1. - e) * (1. - e * .2), turn = (hash(float(n)) - .5) * 1.5 * (1. - e), grow = mix(.55, 1., smoothstep(0., .8, t));
  vec2 c = (mid - .5) * vec2(100, 100. * aspect), p = (uv - mid) * vec2(100, 100. * aspect) * grow; p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
  vec3 at = vec3(c.x + p.x, up + p.x * sin(turn * 2.) * .35, c.y + p.y);
  if (shade > 0.) { at.y = .0; at.xz += vec2(.35, .25) * up + (q - .5) * (1. + up * .25); }
  if (t <= 0.) at = vec3(1e6);
  gl_Position = vp * vec4(at, 1);
}`;
const PHOTO = HEAD + `
in vec2 uv, q; in float land; out vec4 color; uniform sampler2D lake; uniform float shade;
void main() {
  if (shade > 0.) { vec2 e = min(q, 1. - q); float s = smoothstep(0., .22, min(e.x, e.y)); color = vec4(0, 0, 0, s * .30 * (1. - land) * smoothstep(0., .3, land)); return; }
  vec3 c = texture(lake, uv).rgb;
  vec2 w = fwidth(q) * 5.; vec2 e = min(q, 1. - q); float frame = 1. - smoothstep(w.x * .8, w.x, e.x) * smoothstep(w.y * .8, w.y, e.y);
  c = mix(c, vec3(1), frame * (1. - smoothstep(.75, .98, land))); color = vec4(c, 1);
}`;

/* the chapel, made from photos: a grey ghost of points first, and the real surface wherever the drone has already looked */
const SCAN_V = HEAD + `
layout(location = 0) in vec3 pos; layout(location = 1) in float when; layout(location = 2) in vec2 tex; uniform mat4 vp; uniform float size, dots; out vec3 at; out vec2 uv; out float w;
void main() { at = pos * size; uv = tex; w = when; gl_Position = vp * vec4(at, 1); gl_PointSize = dots; }`;
const CRUMBLE = `\nfloat crumble(vec3 p) { return .15 + .6 * noise(p.xz * .55 + p.y * .3) + .25 * noise(p.xz * 3. + p.y * 2.); }\n`;
const SCAN = HEAD + COMMON + CRUMBLE + DARK + `
in vec3 at; in vec2 uv; in float w; out vec4 color; uniform sampler2D chapel; uniform vec3 paper; uniform float built, radius, dots, gone, cut, dusk; uniform vec4 box; uniform float turn;
void main() {
  if (cut > 0.) { vec2 d = at.xz - box.xy, u = abs(vec2(d.x * cos(turn) + d.y * sin(turn), d.y * cos(turn) - d.x * sin(turn))) - box.zw; if (max(u.x, u.y) + (noise(at.xz * 2.5) - .5) * 1.1 > cut) discard; }      // only the building, the hill has its own grass
  float edge = length(at.xz) + (noise(at.xz * .8) - .5) * 1.8, rim = smoothstep(radius - .5, radius - 2.6, edge), age = built - w + (noise(at.xz * 3. + at.y * 2.) - .5) * .012;
  if (dots > 0.) { if (age > 0. || rim < .5 || length(gl_PointCoord - .5) > .5) discard; color = vec4(mix(paper, vec3(.52, .56, .60), .62), 1); return; }
  if (gone > 0. && crumble(at) < gone * 3.2) discard;
  if (age < 0. || rim < .01 || (at.y > .25 && rim < fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))))) discard;      // tall things at the rim thin out instead
  vec3 c = pow(texture(chapel, uv).rgb, vec3(2.2)); c = c * 1.55 / (1. + c * .55); float l = dot(c, vec3(.25, .65, .1)); c = mix(vec3(l), c, 1.22) * vec3(1.10, 1.02, .93);
  if (dark > 0.) { color = vec4(pow(night(c, at, .3), vec3(1. / 2.2)), 1); return; }
  c *= mix(vec3(1), vec3(.92, .72, .52), dusk);
  c = mix(c, vec3(1., .36, .10), .55 * smoothstep(.016, 0., age) * step(built, .995));                  // just photographed
  color = vec4(mix(paper, pow(c, vec3(1. / 2.2)), rim), 1);
}`;
/* The hill around it. reach: how far from the chapel it has been put together, in metres. gone: 0..1 it falls apart, from the outside in. */
const DUST = `\nfloat dust(vec3 p) { return .10 + .35 * noise(p.xz * .45 + p.y * .3) + .55 * noise(p.xz * 5. + p.y * 4.); } float loose(float gone, float r, float radius) { return gone * 2.1 - (1. - r / radius) * .9; }\n`;
const HILL_V = HEAD + COMMON + DUST + `
layout(location = 0) in vec3 pos; layout(location = 1) in float over; layout(location = 2) in vec2 tex; uniform mat4 vp; uniform sampler2D hill; uniform float size, dots, reach, gone, radius, time, twig; out vec3 at; out vec2 uv; out float left, high; flat out vec2 dice; flat out float fly;
void main() {
  at = pos * size; uv = tex; left = 1.; high = over * 655.35; vec3 p = at; float tall = 1.; fly = 0.; dice = fract(float(gl_VertexID) * vec2(.7548776662, .5698402910));
  if (dots > 0.) {
    tall = 1.; float r = length(at.xz), h = hash(vec2(gl_VertexID % 977, gl_VertexID / 977)), wait = max(r - reach, 0.), t = clamp((loose(gone, r, radius) - dust(at)) * 1.5, 0., 1.);
    p.y += pow(wait / radius, 1.5) * (10. + 50. * h) + t * t * (3. + 16. * h); p.xz += (vec2(h, fract(h * 37.)) - .5) * (wait * .35 + t * 9.);
    left = (1. - t) * smoothstep(radius * .75, 0., wait) * smoothstep(radius - 2., radius - 16., r); if (left <= 0. || (twig <= 0. && wait <= 0. && gone <= 0.)) p = vec3(1e6);
    if (twig > 0.) fly = max(smoothstep(0., .05, t), smoothstep(0., 1.5, wait));                      // whatever comes off the hill shrinks to a dot first
    if (twig > 0.) p.xz += sin(time * 1.3 + at.xz * .4) * .012 * high * .3;
    if (twig > 1.) {                                                                               // grass: short on the lawn, long in the scrub, none on the paths
      vec3 c = textureLod(hill, tex, 3.).rgb; float top = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b)); tall = mix(.42, 1., smoothstep(.5, 2.2, high)) * mix(1., .45, smoothstep(0., .05, c.g - c.r)) * (.7 + .6 * h);
      if (top - low < top * .22) p = vec3(1e6); p.y += tall * dots / 1500. * .16;
    }
  }
  gl_Position = vp * vec4(p, 1); if (twig > 1.) gl_Position.z -= .004; gl_PointSize = dots / gl_Position.w * (.4 + .6 * left) * mix(tall, twig > 1. ? .22 : .18, fly);
}`;
const HILL = HEAD + COMMON + DUST + DARK + `
in vec3 at; in vec2 uv; in float left, high; flat in vec2 dice; flat in float fly; out vec4 color; uniform float twig; uniform sampler2D hill; uniform vec3 eye; uniform vec2 screen; uniform float dots, reach, gone, radius, level, time;
void main() {
  vec3 c = pow((dots > 0. && (twig <= 0. || fly > .75) ? textureLod(hill, uv, 4.5) : texture(hill, uv)).rgb, vec3(2.2)); c = c * 1.15 / (1. + c * .25); float l = dot(c, vec3(.25, .65, .1)); c = mix(vec3(l), c, 1.05 - .5 * smoothstep(.06, .30, c.g - c.b * 1.6 - c.r * .35)) * vec3(1.12, .98, .80);
  bool loosed = fly > .75;
  if (twig > 1. && !loosed) {                                                                      // a tuft: five blades out of one root
    vec2 q = vec2(gl_PointCoord.x - .5, 1. - gl_PointCoord.y); float w = fwidth(gl_PointCoord.x), d = 1.;
    for (int i = 0; i < 5; i++) { float k = float(i), a = fract(dice.x * (7. + k * 3.)) - .5, l = .55 + .42 * fract(dice.y * (5. + k * 7.)), t = q.y / l; if (t < 1.) d = min(d, abs(q.x - (k - 2.) * .035 - a * .75 * t * t) - .030 * (1. - t)); }
    float a = smoothstep(w * .6, -w * .3, d) * smoothstep(0., .35, left) * smoothstep(50., 34., length(at.xz)); if (a < .2) discard;
    c *= mix(.72, 1.22, q.y) * (.82 + .36 * dice.y); vec2 s = gl_FragCoord.xy / screen; c *= mix(mix(.22, 1., smoothstep(.02, .50, s.y + max(s.x - .25, 0.) * .7 * step(screen.y, screen.x))), 1., smoothstep(0., .3, gone));
    c = dark > 0. ? night(c, at, 0.) : mix(c, vec3(.90, .58, .42), .34 * smoothstep(60., 150., distance(eye, at))); color = vec4(pow(c, vec3(1. / 2.2)), a); return;
  }
  if (twig > 0. && !loosed) {                                                                      // one fork: a line and two side lines
    vec2 q = gl_PointCoord - .5; float t = (dice.x - .5) * 2.6; q = mat2(cos(t), sin(t), -sin(t), cos(t)) * vec2(q.x, -q.y); float w = max(.014, fwidth(gl_PointCoord.x) * .5), side = dice.y > .5 ? 1. : -1., bend = (fract(dice.x * 13.) - .5) * .9; q.x += bend * (q.y * q.y - .08);
    float d = abs(q.x) + max(abs(q.y) - .47, 0.);
    for (int i = 0; i < 3; i++) { float h = float(i), k = -.30 + .20 * h + .12 * fract(dice.y * (7. + h * 5.)), far = .36 - .08 * h; vec2 v = vec2(q.x * side, q.y - k), dir = normalize(vec2(.55 + .3 * fract(dice.x * (5. + h * 3.)), .8)); d = min(d, length(v - dir * clamp(dot(v, dir), 0., far))); side = -side; }
    float a = smoothstep(w * 1.5, w * .5, d) * smoothstep(0., .35, left); if (a < .15) discard; c *= .45 + .95 * fract(dice.y * 17.); c = dark > 0. ? night(c, at, 1.) : mix(c, vec3(.90, .58, .42), .34 * smoothstep(60., 150., distance(eye, at))); color = vec4(pow(c, vec3(1. / 2.2)), a * .9); return;
  }
  if (dots > 0.) { if (length(gl_PointCoord - .5) > .5) discard; color = vec4(pow(c, vec3(1. / 2.2)), smoothstep(0., .35, left) * (twig > 1. ? smoothstep(50., 34., length(at.xz)) : 1.)); return; }
  float r = length(at.xz), age = reach - r - (noise(at.xz * .5) - .5) * 5., thin = clamp((loose(gone, r, radius) - .20 - .35 * noise(at.xz * .45 + at.y * .3)) * 1.8, 0., 1.); if (age < 0. || thin >= 1.) discard;
  if (thin > 0.) { vec3 g = at * 3.6, q = floor(g); vec3 j = vec3(hash(q.xy + q.z * 7.), hash(q.yz + q.x * 3.), hash(q.zx + q.y * 5.)) - .5; if (length(g - q - .5 - j * .4) > mix(1.05, .12, pow(thin, .6))) discard; }          // the surface turns into round dots that shrink
  // Photos cannot see twigs, so a bare tree comes out as a lump. Most of the lump goes, and strokes() below grows new ones on it.
  float wood = smoothstep(2.2, 4.5, high) * smoothstep(17.5, 19.5, at.y - level), n = noise(at.xz * 2.6 + at.y * 1.7) * .35 + noise(vec2(at.x + at.z, at.y) * 5.5) * .35 + noise(vec2(at.x - at.z, at.y * .8) * 11.) * .30;
  if (n < wood * .56) discard; c *= mix(1., .75, wood);
  float drift = noise(at.xz * .07 + time * .03) * 9. + noise(at.xz * .23 - time * .04) * 3.;
  float a = smoothstep(radius - 1., radius - 20., r + drift - 5.) * smoothstep(level, level + 7., at.y - drift * .35 + 2.) * (1. - smoothstep(radius - 24., radius - 15., r) * smoothstep(1., 2.5, high));
  c = mix(c, vec3(1., .30, .05), .8 * smoothstep(5., 0., age) * step(reach, radius));
  c = dark > 0. ? night(c, at, smoothstep(1., 3., high)) : mix(c, vec3(.90, .58, .42), .34 * smoothstep(60., 150., distance(eye, at)));
  vec2 s = gl_FragCoord.xy / screen; c *= mix(mix(.22, 1., smoothstep(.02, .50, s.y + max(s.x - .25, 0.) * .7 * step(screen.y, screen.x))), 1., smoothstep(0., .3, gone));      // a cloud's shadow where the text stands
  if (a < .01) discard; color = vec4(pow(c, vec3(1. / 2.2)), a);
}`;
/* the same points leave the chapel and settle where the lake is going to be */
const FLOCK_V = HEAD + COMMON + CRUMBLE + `
layout(location = 0) in vec3 pos; layout(location = 2) in vec2 tex; uniform sampler2D chapel; uniform mat4 vp, there; uniform vec3 paper; uniform float size, dots, gone, aspect, radius; out vec3 tone;
void main() {
  vec3 at = pos * size; vec2 n = fract(float(gl_VertexID) * vec2(.7548776662, .5698402910)); float h = fract(n.x * 57.3 + n.y * 31.7), late = crumble(at), t = smoothstep(0., 1., clamp((gone - .06 - late * .28 - h * .12) / .52, 0., 1.));
  vec4 a = vp * vec4(at, 1), b = there * vec4((n.x - .5) * 100., 0, (n.y - .5) * 100. * aspect, 1); vec2 from = a.xy / a.w, to = b.xy / b.w, p = mix(from, to, t), w = to - from;
  float arc = sin(t * 3.14159); p += vec2(-w.y, w.x) * arc * (h - .5) * .7 + vec2(0, arc * (.10 + .16 * h));
  gl_Position = vec4(p, 0, 1); gl_PointSize = dots * mix(1.9, 1., t);
  tone = mix(pow(textureLod(chapel, tex, 2.).rgb, vec3(1.15)) * .92, mix(paper, vec3(.52, .56, .60), .62), smoothstep(.25, 1., t));
  if (late >= gone * 3.2 || length(at.xz) > radius - 1.2) gl_Position = vec4(9);
}`;
const FLOCK = HEAD + `in vec3 tone; out vec4 color; void main() { if (length(gl_PointCoord - .5) > .5) discard; color = vec4(tone, 1); }`;
const SPOT_V = HEAD + `layout(location = 0) in vec3 pos; uniform mat4 vp; uniform float dots, first; out float young; void main() { gl_Position = vp * vec4(pos, 1); young = smoothstep(first - 26., first, float(gl_VertexID)); gl_PointSize = dots / gl_Position.w * mix(1., 1.9, young); }`;
const SPOT = HEAD + `in float young; out vec4 color; uniform float fade; void main() { float r = length(gl_PointCoord - .5) * 2., a = smoothstep(1., .8, r); color = vec4(1., .27, 0., 1.) * a * mix(.55, 1., young) * fade; }`;

/* ---------- the renderer ---------- */
const url = n => new URL(n, import.meta.url);
export const LAKE = { metres: 912.7, aspect: .685098, grid: [14, 9] };
async function picture(n) { const r = await fetch(url(n)); if (!r.ok) throw Error(n); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }

const unpack = f => fetch(url(f)).then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
// where the camera stands at the top of the page, and the drone in the picture (-1..1)
const FIRST = { wide: { at: [0, 2, -2], ang: -1.75, up: .10, far: 84, sx: -.30, sy: .42, drone: [.68, .46], size: .86 }, tall: { at: [0, 2, 0], ang: -1.75, up: .12, far: 100, sx: -.10, sy: .10, drone: [.50, .27], size: .36 } };
const CHAPEL = { from: -.5, to: 3.4, far: 49, mid: 3.6, drone: 1.7 };

export async function startScenes(canvas) {
  let chapel, hill, s0 = 7; const rnd = () => (s0 = s0 * 16807 % 2147483647) / 2147483647;
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw Error('no WebGL 2');
  const small = Math.min(screen.width, screen.height) < 700;
  const UNITS = ['hill', 'sign', 'lake', 'chapel', 'trail'], tex = {};
  const program = (v, f) => {
    const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const at = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const u = gl.getActiveUniform(p, i); at[u.name] = [gl.getUniformLocation(p, u.name), u.type]; }
    gl.useProgram(p); UNITS.forEach((n, i) => at[n] && gl.uniform1i(at[n][0], i));
    return (values) => { gl.useProgram(p); for (const k in values) { const u = at[k]; if (!u) continue; const v = values[k]; u[1] === gl.FLOAT_MAT4 ? gl.uniformMatrix4fv(u[0], false, v) : u[1] === gl.FLOAT ? gl.uniform1f(u[0], v) : u[1] === gl.FLOAT_VEC2 ? gl.uniform2fv(u[0], v) : u[1] === gl.FLOAT_VEC3 ? gl.uniform3fv(u[0], v) : gl.uniform4fv(u[0], v); } };
  };
  const texture = (unit, set) => { const t = tex[unit] ??= gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNITS.indexOf(unit)); gl.bindTexture(gl.TEXTURE_2D, t); set(); };
  const bind = (unit, t = tex[unit]) => { gl.activeTexture(gl.TEXTURE0 + UNITS.indexOf(unit)); gl.bindTexture(gl.TEXTURE_2D, t); };
  const par = (...a) => { for (let i = 0; i < a.length; i += 2) gl.texParameteri(gl.TEXTURE_2D, a[i], a[i + 1]); }, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const image = (unit, img) => texture(unit, () => {
    if (img) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); par(gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
    else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); par(gl.TEXTURE_MIN_FILTER, gl.LINEAR); }
    par(gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  });
  const sky = program(FULL, SKY), ground = program(HILL_V, HILL), sign = program(SIGN_V, SIGN), mesh = program(MESH_V, MESH), photo = program(PHOTO_V, PHOTO), scan = program(SCAN_V, SCAN), spots = program(SPOT_V, SPOT), flock = program(FLOCK_V, FLOCK);

  const [modelFile] = await Promise.all([fetch(url('scene/models.bin')).then(r => r.arrayBuffer()), loadHill(), loadChapel()]); image('lake');
  const none = gl.createVertexArray(), signTex = gl.createTexture(); tex.sign = signTex;

  /* --- models --- */
  const headLength = new DataView(modelFile).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(modelFile, 4, headLength))), start = 4 + headLength, models = {};
  for (const [name, m] of Object.entries(head)) {
    const vao = gl.createVertexArray(), size = m.vertices * 12; gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(modelFile, start + m.at, size), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, false, 12, 6); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.BYTE, true, 12, 8);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(modelFile, start + m.at + size, m.indices * (m.big ? 4 : 2)), gl.STATIC_DRAW);
    models[name] = { vao, count: m.indices, type: m.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, size: m.scale, many: 0 };
  }
  const spread = (name, list) => {                        // many copies: x, y, z, size, turn, tint
    const m = models[name]; gl.bindVertexArray(m.vao); m.buffer ??= gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list.flat()), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(3, 1); gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(4, 1); m.many = list.length;
  };
  const ONE = place([0, 0, 0]);
  const show = (use, name, model = ONE, more) => { const m = models[name]; use({ model, size: m.size, ...more }); gl.bindVertexArray(m.vao); if (m.many) gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, m.many); else { gl.vertexAttrib4f(3, 0, 0, 0, 1); gl.vertexAttrib2f(4, 0, 0); gl.drawElements(gl.TRIANGLES, m.count, m.type, 0); } };

  const seen = new Uint8Array(128 * 128); texture('trail', () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 128, 128); par(gl.TEXTURE_MIN_FILTER, gl.LINEAR, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); });

  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  const EVENING = { sunDir: unit([-.62, .40, .60]), sunCol: [2.6, 2.1, 1.5], skyTop: [.03, .17, .52], skyLow: [1.10, .60, .36], ground: [.20, .19, .20] };
  const NIGHT = { sunDir: unit([-.62, .58, -.5]), sunCol: [.62, .92, 1.55], skyTop: [.030, .055, .13], skyLow: [.045, .080, .16], ground: [.008, .014, .024] };
  const PAPER = [.96, .965, .96], DAY = { sunDir: unit([-.45, .80, .40]), sunCol: [2.5, 2.4, 2.2], skyTop: [.62, .72, .88], skyLow: [1., 1., 1.], ground: [.52, .52, .50] };

  /* The drone, wherever it is needed. d: at, turn, pitch, roll, size, tilt of the camera */
  function drone(d, vp, eye, light, time, more = {}) {
    const m = place(d.at, d.turn, d.pitch, d.roll, d.size), base = { vp, eye, ...light, alpha: 1, sway: 0, time, dark: 0, ...more };
    mesh(base); show(mesh, 'drone', m); show(mesh, 'gimbal', mul(m, place([0, -.235, .40], 0, d.tilt ?? .2)));
    const spin = d.still ? 0 : time * 31;
    for (const [i, [x, y, z]] of [[.80, .262, .60], [-.80, .262, .60], [.76, .197, -.62], [-.76, .197, -.62]].entries()) for (const k of d.still ? [0] : [0, .16, .32, .48]) {
      if (k === 0 && !d.still) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
      show(mesh, 'prop', mul(m, place([x, y, z], (spin + k) * (i % 3 ? -1 : 1) + i * 1.3, 0, 0, .98)), { alpha: d.still ? 1 : .34 - k * .4 });
    }
    gl.disable(gl.BLEND); gl.depthMask(true); mesh({ alpha: 1 });
  }

  let W = 1, H = 1, wide = true, nameBox;
  const view = () => { gl.viewport(0, 0, canvas.width, canvas.height); };
  const api = {
    size(w, hh, dpr) { W = w; H = hh; wide = w > 860; canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); },
    setName(c, box) { nameBox = box; bind('sign'); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D); par(gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); },
    ground: (x, z) => hill.at(x, z)[0], high: (x, z) => hill.at(x, z)[1],
    people(person, deer) { spread('person', [person]); spread('deer', deer); },
    mark(x, z, turn, r) {                               // what the drone has looked at; r 0 forgets everything
      if (!r) seen.fill(0); else { const k = 128 / 132, c = Math.cos(turn), n = Math.sin(turn), R = r * 2.2, a = q => clamp(Math.round((q + 66) * k), 0, 127); for (let j = a(z - R); j <= a(z + R); j++) for (let i = a(x - R); i <= a(x + R); i++) { const p = (i + .5) / k - 66 - x, q = (j + .5) / k - 66 - z, d = Math.max(Math.abs(p * c - q * n) - r * 1.5, Math.abs(p * n + q * c) - r); if (d < .3) seen[j * 128 + i] = Math.min(255, seen[j * 128 + i] + 24); } }
      bind('trail'); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 128, 128, gl.RED, gl.UNSIGNED_BYTE, seen);
    },

    /* go: 0 at the top of the page, 1 when only the points of the chapel are left. arrive: 0..1 while the drone flies in and the hill is put together */
    morning(go, mouse, time, wide, arrive) {
      view(); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const g = smooth(go), A = FIRST[wide ? 'wide' : 'tall'], near = step(0, 1, arrive), px = canvas.height / 900, tall = wide ? 1 : Math.max(1, H / W), mid = mix3(A.at, [0, CHAPEL.mid, 0], g);
      const ang = mix(A.ang - (1 - near) * .35, CHAPEL.from, g) + mouse[0] * mix(.05, .12, g), up = mix(A.up + (1 - near) * .12, .42, g) - mouse[1] * mix(.02, .05, g), far = mix(A.far * mix(1.12, 1, near), CHAPEL.far * 1.12 * tall, g), sx = mix(A.sx, wide ? -.30 : 0, g), sy = mix(A.sy, wide ? 0 : -.30, g);
      const eye = [mid[0] + Math.sin(ang) * Math.cos(up) * far, mid[1] + Math.sin(up) * far, mid[2] + Math.cos(ang) * Math.cos(up) * far], cam = look(eye, mid), vp = mul(lens(.5, W / H, 1, 400, sx, sy), cam), level = hill.ground - 17;
      gl.disable(gl.DEPTH_TEST); sky({ back: invert(vp), eye, time, level, paper: PAPER, white: step(.35, .85, go), ...EVENING }); gl.bindVertexArray(none); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.BLEND);
      if (nameBox && go < .6) { const rise = g * 1.5, k = 1 + g * .5; gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); sign({ box: [nameBox[0], nameBox[1] * k + rise, nameBox[0] + (nameBox[2] - nameBox[0]) * k, nameBox[3] * k + rise], deep: 0, fade: 1 - step(.2, .5, go) }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.enable(gl.DEPTH_TEST); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      const gone = clamp((go - .22) / .6), reach = arrive >= 1 ? 1e3 : 12 + arrive * hill.radius, u = { vp, eye, size: hill.scale, radius: hill.radius, reach, gone, level, time, screen: [canvas.width, canvas.height], dark: 0, ...EVENING };
      gl.bindVertexArray(hill.vao); if (gone < 1) { ground({ ...u, dots: 0, twig: 0 }); gl.drawElements(gl.TRIANGLES, hill.indices, gl.UNSIGNED_INT, 0); if (gone > 0 || arrive < 1) { ground({ dots: 230 * px }); gl.drawArrays(gl.POINTS, 0, hill.vertices); }
        for (const [t, kind, size] of [[hill.twigs, 1, 1250], [hill.grass, 2, 1050]]) { ground({ dots: size * px, twig: kind }); gl.bindVertexArray(t.vao); gl.drawArrays(gl.POINTS, 0, t.many); } }
      gl.disable(gl.BLEND); gl.bindVertexArray(chapel.vao); const c = { vp, size: chapel.scale, radius: 99, paper: PAPER, box: hill.box.slice(0, 4), turn: hill.box[4], dark: 0 }, fall = clamp((go - .5) / .42) * .34;
      if (fall < .34) { scan({ ...c, built: 2, gone: fall, dots: 0, cut: .95, dusk: 1 - step(.3, .7, go) }); gl.drawElements(gl.TRIANGLES, chapel.indices, gl.UNSIGNED_INT, 0); }
      if (go > .5) { scan({ ...c, built: 0, gone: 0, radius: chapel.radius, cut: 0, dots: 1.6 * px * Math.min(1, W / H * 1.1) * step(.5, .9, go) }); gl.drawArrays(gl.POINTS, 0, chapel.vertices); }
      // The drone comes in from the right, waits in front of the camera, and then flies to where the first photo was taken
      const out = v => [0, 1, 2].map(i => eye[i] + cam[i * 4] * v[0] + cam[i * 4 + 1] * v[1] + cam[i * 4 + 2] * v[2]);
      const late = 1 - Math.pow(1 - arrive, 3), away = step(.05, .95, go), f = Math.tan(.25) * 9, hover = [(A.drone[0] + sx) * f * W / H, (A.drone[1] + sy) * f, -9], v = mix3([hover[0] + 5, hover[1] + 1.2, -16], hover, late), pose = chapel.way[0];
      const face = Math.atan2(pose[3], pose[5]), here = ang + mix(-1.25, -.52, late) + mouse[0] * .25, sway = Math.sin(time * 1.3) * .05 * (1 - away);
      drone({ at: mix3(out([v[0] + mouse[0] * .10, v[1] + sway - mouse[1] * .08, v[2]]), pose, away), turn: here + Math.atan2(Math.sin(face - here), Math.cos(face - here)) * away, pitch: mix(.10 + (1 - late) * .25 - mouse[1] * .10, .06, away), roll: (Math.sin(time * .9) * .02 + (1 - late) * .5) * (1 - away) - Math.sin(away * Math.PI) * .35, size: mix(A.size, CHAPEL.drone, away), tilt: mix(.25, clamp(-Math.asin(clamp(pose[4], -1, 1)), 0, 1.5), away) }, vp, eye, go < .5 ? { ...EVENING, sunCol: [3.1, 2.5, 1.9] } : DAY, time);
    },

    nightCamera(mouse, who, close = 0) { const far = wide ? 1 : 1.25; let eye = [mouse[0] * 2.5 + (wide ? -4 : 0), 60 * far, 58 * far], at = [wide ? -7 : 0, 0, wide ? 2 : 12];
      if (close) { const p = [who.x, api.ground(who.x, who.z), who.z]; eye = mix3(eye, [p[0] + (wide ? -5 : 0), p[1] + 27, p[2] + 27], close); at = mix3(at, [p[0] + (wide ? -5.5 : 0), p[1], p[2] + (wide ? 1 : 4)], close); }
      const vp = mul(lens(wide ? .58 : .62, W / H, 5, 300), look(eye, at)); return { eye, vp }; },
    /* where a point of the window meets the ground */
    pick(cam, x, y) { const inv = invert(cam.vp), f = z => { const p = [x, y, z, 1], o = [0, 0, 0, 0]; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r] += inv[c * 4 + r] * p[c]; return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; }, a = f(-1), b = f(1), d = sub(b, a); let t = -a[1] / d[1]; for (let i = 0; i < 6; i++) t = (api.ground(a[0] + d[0] * t, a[2] + d[2] * t) - a[1]) / d[1]; return [a[0] + d[0] * t, a[2] + d[2] * t]; },
    night(cam, s, time) {
      view(); gl.clearColor(.118, .176, .244, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const { eye, vp } = cam, px = canvas.height / 900, gy = api.ground(s.x, s.z), lamp = clamp(s.lamp * 2), d = { at: [s.x, gy + 13 + Math.sin(time * 1.7) * .15, s.z], turn: s.turn, pitch: s.pitch, roll: s.roll, size: 2.2, tilt: 1.35 };
      const u = { vp, eye, dark: 1, spot: [s.x, s.z, s.r, s.on], aim: [s.yaw, lamp, time], porch: hill.box.slice(0, 2), time };
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      ground({ ...u, size: hill.scale, radius: hill.radius, reach: 1e3, gone: 0, level: hill.ground - 17, screen: [canvas.width, canvas.height], ...EVENING, dots: 0, twig: 0 }); gl.bindVertexArray(hill.vao); gl.drawElements(gl.TRIANGLES, hill.indices, gl.UNSIGNED_INT, 0);
      for (const [t, kind, size] of [[hill.twigs, 1, 1250], [hill.grass, 2, 1050]]) { ground({ dots: size * px, twig: kind }); gl.bindVertexArray(t.vao); gl.drawArrays(gl.POINTS, 0, t.many); }
      gl.disable(gl.BLEND); gl.bindVertexArray(chapel.vao); scan({ ...u, size: chapel.scale, radius: 99, paper: PAPER, box: hill.box.slice(0, 4), turn: hill.box[4], built: 2, gone: 0, dots: 0, cut: .95 }); gl.drawElements(gl.TRIANGLES, chapel.indices, gl.UNSIGNED_INT, 0);
      mesh({ ...u, ...NIGHT, alpha: 1, sway: 0 }); show(mesh, 'person'); show(mesh, 'deer');
      drone(d, vp, eye, { ...NIGHT, sunCol: [.9, 1.15, 1.7], skyTop: [.10, .15, .28], skyLow: [.10, .15, .26] }, time);
      for (const p of [ground, scan, mesh]) p({ dark: 0 });      // the other scenes share these programs, and it is day there
    },

    far: () => (wide ? 292 : 238) / (W / H),            // the whole lake fits, next to the text or above it
    above(push, mouse) {
      const high = api.far() * mix(1, .93, push), lean = mix(.74, .58, push), way = mix(-.20, -.08, push) + mouse[0] * .05, eye = [Math.sin(way) * Math.sin(lean) * high, Math.cos(lean) * high, Math.cos(way) * Math.sin(lean) * high];
      return { eye, way, vp: mul(lens(.5, W / H, high * .02, high * 6, wide ? mix(-.27, -.31, push) : 0, wide ? .02 : -.34), look(eye, [0, 0, 0])) };
    },
    /* gone: 0 all points are chapel, 1 they lie where the lake will be */
    swarm(vp, there, gone) {
      if (!chapel) return; gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(chapel.vao);
      flock({ vp, there, gone, size: chapel.scale, radius: chapel.radius, aspect: LAKE.aspect, paper: PAPER, dots: 1.7 * canvas.height / 900 * Math.min(1, W / H * 1.1) }); gl.drawArrays(gl.POINTS, 0, chapel.vertices); gl.enable(gl.DEPTH_TEST);
    },
    /* laid: photos on the ground, push: 0..1 a little closer at the end */
    lake(laid, push, time, mouse) {
      view(); gl.clearColor(...PAPER, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const [gx, gz] = LAKE.grid, total = gx * gz, A = LAKE.aspect, { vp, eye } = api.above(push, mouse); api.swarm(vp, vp, 1);
      const u = { vp, grid: LAKE.grid, laid, aspect: A, fly: 15, lap: .78 };
      gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(none); const many = Math.min(total, Math.ceil(laid));
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      const landed = clamp(Math.floor(laid - 4.5), 0, total);
      const lay = (first, n, shade) => { photo({ first, shade }); if (n > 0) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); };
      photo(u); lay(0, landed, 0); lay(landed, many - landed, 1); lay(landed, many - landed, 0);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
      const d = api.post(laid, time); if (d) drone(d, vp, eye, DAY, time);
    },
    /* where the drone is when that many photos have been taken */
    post(laid, time) {
      const [gx, gz] = LAKE.grid, total = gx * gz, n = clamp(laid + .2, 0, total - .001), row = Math.floor(n / gx), f = n / gx - row, east = row % 2 === 0, turnAt = clamp((f - .93) / .07), x = east ? f : 1 - f, leave = clamp((laid - total) / 10); if (leave >= 1) return;
      return { at: [(x - .5) * 90 + leave * 60, 17 + leave * 14 + Math.sin(time * 1.6) * .2, ((row + .5 + smooth(turnAt) * (row < gz - 1 ? 1 : 0)) / gz - .5) * 100 * LAKE.aspect], turn: (east ? 1 : -1) * Math.PI / 2 * (1 - smooth(turnAt) * (row < gz - 1 ? 1 : 0)), pitch: .10, roll: 0, size: 5.6, tilt: 1.45 };
    },
    /* the lake pictures are large and far down the page */
    loadLake: async () => { image('lake', await picture(small ? 'scene/lake-s.webp' : 'scene/lake.webp')); },
    /* t: 0..1 through the scene. The drone flies the way it flew that evening, the camera walks around it. */
    chapel(t, gone, mouse, time) {
      view(); gl.clearColor(...PAPER, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); if (!chapel) return;
      const N = chapel.photos, built = clamp((t - .04) / .74), done = step(.78, .92, t), i = built * (N - 1), k = Math.min(N - 2, Math.floor(i)), pose = chapel.way[k].map((x, q) => mix(x, chapel.way[k + 1][q], i - k));
      const ang = mix(CHAPEL.from, CHAPEL.to, t) + mouse[0] * .12, up = mix(mix(.42, .30, done), Math.PI / 2 - .74, smooth(gone / .35)) - mouse[1] * .05 * (1 - step(0, .3, gone)), far = CHAPEL.far * mix(1.12, .92, smooth(t)) * (wide ? 1 : Math.max(1, 1.0 / (W / H))) , eye = [Math.sin(ang) * Math.cos(up) * far, CHAPEL.mid + Math.sin(up) * far, Math.cos(ang) * Math.cos(up) * far];
      const vp = mul(lens(.5, W / H, 1, 400, wide ? -.30 : 0, wide ? 0 : -.30), look(eye, [0, CHAPEL.mid, 0])), px = canvas.height / 900;
      const u = { vp, size: chapel.scale, built: built >= 1 ? 2 : built, radius: chapel.radius, paper: PAPER, gone, cut: 0, dusk: 0 };
      gl.bindVertexArray(chapel.vao); if (built < 1) { scan({ ...u, dots: 1.6 * px * Math.min(1, W / H * 1.1) }); gl.drawArrays(gl.POINTS, 0, chapel.vertices); }
      if (gone < .32) { scan({ ...u, dots: 0 }); gl.drawElements(gl.TRIANGLES, chapel.indices, gl.UNSIGNED_INT, 0); }
      const next = api.above(0, mouse); if (gone > 0) api.swarm(vp, next.vp, gone);
      if (done < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); spots({ vp, dots: 330 * px, first: i, fade: mix(1, .0, done) }); gl.bindVertexArray(chapel.path); gl.drawArrays(gl.POINTS, 0, Math.floor(i) + 1); gl.depthMask(true); gl.disable(gl.BLEND); }
      // when the last picture is taken the drone waits next to the chapel, and then it leads the way to the lake
      const rest = [Math.cos(ang) * (wide ? 9 : 6.5), 12.5, -Math.sin(ang) * (wide ? 9 : 6.5)], go = mix3(pose, rest, smooth(done)), from = chapel.way[Math.max(0, k - 6)], to = chapel.way[Math.min(N - 1, k + 6)], side = clamp((to[0] - from[0]) * pose[5] - (to[2] - from[2]) * pose[3], -2, 2) * (1 - done);
      const face = Math.atan2(pose[3], pose[5]), front = ang + .5, d = { at: [go[0], go[1] + Math.sin(time * 1.6) * .06, go[2]], turn: face + Math.atan2(Math.sin(front - face), Math.cos(front - face)) * smooth(done), pitch: .06, roll: side * .10, size: CHAPEL.drone, tilt: mix(clamp(-Math.asin(clamp(pose[4], -1, 1)), 0, 1.5), .3, done) };
      if (gone < .35) return drone(d, vp, eye, DAY, time);
      // both cameras look down at the same angle now, so the drone can change worlds without anybody noticing: same place on the screen, same size
      const p = [0, 1, 2, 3].map(q => vp[q] * d.at[0] + vp[q + 4] * d.at[1] + vp[q + 8] * d.at[2] + vp[q + 12]), back = invert(next.vp), at = z => { const v = [0, 1, 2, 3].map(q => back[q] * p[0] / p[3] + back[q + 4] * p[1] / p[3] + back[q + 8] * z + back[q + 12]); return [v[0] / v[3], v[1] / v[3], v[2] / v[3]]; };
      const ray = unit(sub(at(.9), at(-.9))), deep = 5.6 * p[3] / d.size / dot(ray, unit(next.eye.map(x => -x))), m = smooth((gone - .35) / .65), start = api.post(0, 0);
      drone({ at: mix3(next.eye.map((x, q) => x + ray[q] * deep), start.at, m), turn: mix(d.turn - ang + next.way, start.turn + (d.turn - ang + next.way > start.turn + Math.PI ? 2 * Math.PI : 0), m), pitch: mix(.06, .10, m), roll: -Math.sin(m * Math.PI) * .25, size: 5.6, tilt: mix(.3, 1.45, m) }, next.vp, next.eye, DAY, time);
    },
  };
  return api;

  async function surface(name) {                          // a mesh out of photos; tools/scenepack.py writes these files
    const [buf, img] = await Promise.all([unpack(`scene/${name}.bin`), picture(`scene/${name}${small && name === 'hill' ? '-s' : ''}.${name === 'hill' ? 'avif' : 'webp'}`)]), n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    const B = new Uint8Array(buf), V = head.vertices, M = head.indices, points = new Uint16Array(V * 6), corners = new Uint32Array(M); let at = 4 + n, top = -1;
    for (let k = 0; k < 6; k++, at += 2 * V) for (let i = 0, x = 0; i < V; i++) points[i * 6 + k] = x = x + B[at + i] + 256 * B[at + V + i] & 65535;
    for (let i = 0; i < M; i++) { const t = corners[i] = top + 1 - (B[at + i] | B[at + M + i] << 8 | B[at + 2 * M + i] << 16); if (t > top) top = t; }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW); layout();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW); image(name, img);
    return { ...head, vao, points, corners, rest: buf.slice(at + 3 * M) };
  }
  function layout() { gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.UNSIGNED_SHORT, true, 12, 6); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, 12, 8); }
  async function loadHill() { hill = await surface('hill'); hill.at = heights(); hill.twigs = strokes(small ? 16000 : 50000, w => w >= 330, hill.ground + 1, .75); hill.grass = strokes(small ? 40000 : 130000, w => w < 330, -99, .04, 50); delete hill.points; delete hill.corners; }
  function heights() {                                    // how high the ground is, and what grows on it, for every metre
    const N = 133, U = hill.points, S = new Int16Array(U.buffer), k = hill.scale / 32767, sum = new Float32Array(N * N), many = new Float32Array(N * N), top = new Float32Array(N * N);
    for (let i = 0; i < U.length; i += 6) { const c = Math.round(S[i + 2] * k + 66) * N + Math.round(S[i] * k + 66), h = U[i + 3] / 100; if (!(c >= 0 && c < N * N)) continue; sum[c] += S[i + 1] * k - h; many[c]++; top[c] = Math.max(top[c], h); }
    for (let n = 0; n < 6; n++) for (let c = N; c < N * N - N; c++) if (!many[c]) for (const d of [-1, 1, -N, N]) if (many[c + d]) { sum[c] += sum[c + d] / many[c + d]; many[c]++; }
    return (x, z) => { const c = clamp(Math.round(z + 66), 0, N - 1) * N + clamp(Math.round(x + 66), 0, N - 1); return [many[c] ? sum[c] / many[c] : hill.ground, top[c]]; };
  }
  function strokes(many, high, above, loose, reach = 60) {             // points all over the trees, or the ground, at most `loose` metres in front of or behind the surface
    const U = hill.points, S = new Int16Array(U.buffer), k = hill.scale / 32767, floor = above / k, tri = [], sum = []; let all = 0;
    for (let i = 0; i < hill.corners.length; i += 3) { const c = [0, 1, 2].map(j => hill.corners[i + j] * 6); if (c.some(o => !high(U[o + 3]) || S[o + 1] < floor || Math.hypot(S[o], S[o + 2]) * k > reach)) continue; const [p, q, r] = c.map(o => [S[o], S[o + 1], S[o + 2]]); all += Math.hypot(...cross(sub(q, p), sub(r, p))); tri.push(c); sum.push(all); }
    const out = new Int16Array(many * 6), O = new Uint16Array(out.buffer), bulk = () => Math.round((rnd() + rnd() - 1) * loose / k);
    for (let n = 0, i = 0; n < many; n++) { while (sum[i] < (n + .5) / many * all) i++; const c = tri[i], a = Math.sqrt(rnd()), b = rnd(), w = [1 - a, a * (1 - b), a * b]; for (let q = 0; q < 6; q++) { const v = Math.round(w.reduce((s, x, j) => s + x * (q < 3 ? S : U)[c[j] + q], 0)); if (q < 3) out[n * 6 + q] = clamp(v + bulk(), -32767, 32767); else O[n * 6 + q] = v; } }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW); layout(); return { vao, many };
  }
  async function loadChapel() {
    const head = await surface('chapel'), raw = new Float32Array(head.rest), N = head.photos, way = [], P = new Float32Array(N * 3); for (let i = 0; i < N; i++) P.set(raw.subarray(i * 6, i * 6 + 3), i * 3);
    for (let i = 0; i < N; i++) { const v = [0, 0, 0, 0, 0, 0]; let w = 0; for (let k = -9; k <= 9; k++) { const j = clamp(i + k, 0, N - 1), g = Math.exp(-k * k / 30); w += g; for (let q = 0; q < 6; q++) v[q] += raw[j * 6 + q] * g; } way.push(v.map(x => x / w)); }     // the flight without the jitter
    const path = gl.createVertexArray(); gl.bindVertexArray(path); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, P, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    chapel = { ...head, path, way };
  }
}
function invert(m) {                                      // by Gauss, with the largest pivot
  const a = Array.from({ length: 4 }, (_, r) => [...Array.from({ length: 4 }, (_, c) => m[c * 4 + r]), ...[0, 1, 2, 3].map(c => +(c === r))]);
  for (let i = 0; i < 4; i++) { let p = i; for (let r = i; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r; [a[i], a[p]] = [a[p], a[i]]; const d = a[i][i]; a[i] = a[i].map(x => x / d); for (let r = 0; r < 4; r++) if (r !== i) { const f = a[r][i]; a[r] = a[r].map((x, k) => x - f * a[i][k]); } }
  return new Float32Array(Array.from({ length: 16 }, (_, i) => a[i % 4][4 + (i >> 2)]));
}
