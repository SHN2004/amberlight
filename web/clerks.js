// Draws the two clerks. A shader sculpts and lights the scene at one pixel per dot, then every dot is
// drawn as large as its spot is bright, wherever `dust.blood` has moved it.
"use strict";

const SCULPT_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

// x: left clerk, y: right clerk. Units are heads, roughly; +x in clerk space points to the customer.
const SCULPT_FS = `#version 300 es
precision highp float;
uniform vec2 grid, gap, middle; uniform float unit, top, time, away, palm, customer;
uniform vec2 face, reach, look, turn, card, shock, stamp;
uniform vec4 fly[2];   // progress, 1 when extra, 1 when a colleague pays, 1 when visible
uniform vec2 pile[2];  // notes in the customer's hand, how many of them are extra
out vec4 dot_;

const float COUNTER = -.72;
#define CARD (customer > .5 ? -.78 : -.56)
int side; vec2 here; // which clerk this ray can meet, and (cos, sin) of its body's turn

float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float egg(vec3 p, vec3 r) { float k = length(p / r); return k * (k - 1.) / length(p / (r * r)); }
float bar(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float slab(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec2 near(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

float headShape(vec3 p, float f) {
  float d = egg(p - vec3(0., .17, -.05), vec3(.40, .43, .46));
  d = smin(d, egg(p - vec3(0., -.14, .09), vec3(.285, .40, .315)), .20);
  vec3 m = vec3(abs(p.x), p.yz);
  if (f > .01) {
    d = smin(d, egg(m - vec3(.215, -.10, .235 - .1 * (1. - f)), vec3(.10, .09, .10)), .13); // cheeks
    d = smax(d, -(length((m - vec3(.155, .045, .475)) * vec3(.8, 1.25, 1.)) - .115 * f), .10); // sockets
    d = smin(d, bar(m, vec3(.03, .135, .395), vec3(.25, .125, .30), .04 * f, .03 * f), .07);   // brow
    d = smin(d, bar(p, vec3(0., .09, .385), vec3(0., -.115, .515), .032 * f, .055 * f), .055); // nose
    d = smin(d, egg(m - vec3(.05, -.125, .435), vec3(.045, .035, .05) * f + .001), .03);
    d = smin(d, egg(p - vec3(0., -.262, .378), vec3(.105, .024, .05) * f + .001), .02);        // lips
    d = smin(d, egg(p - vec3(0., -.312, .370), vec3(.085, .028, .05) * f + .001), .02);
    d = smin(d, egg(p - vec3(0., -.455, .30), vec3(.12, .08, .09) * f + .001), .08);           // chin
  }
  d = smin(d, egg(m - vec3(.40, .0, -.04), vec3(.045, .12, .085)), .03);
  return d;
}

// 1 skin, 2 suit, 3 clerk's hair, 4 eye, 5 paper, 6 money, 7 extra money, 8 counter, 9 cloth, 10 hair, 11 cuff
vec2 hand(vec3 p, vec3 at, vec3 way) {
  vec3 across = normalize(cross(way, vec3(0., 1., .2))), tip = at + way * .13;
  float d = bar(p, at, tip, .075, .07);
  for (int i = 0; i < 4; i++) {
    vec3 root = tip + across * (float(i) - 1.5) * .046;
    d = smin(d, bar(p, root, root + way * .15 - vec3(0., .02, 0.), .03, .022), .025);
  }
  d = smin(d, bar(p, at + way * .05, at + way * .17 + vec3(0., .085, .02), .035, .024), .03);
  return vec2(d, 1.);
}
vec2 arm(vec3 p, vec3 from, vec3 to, float cloth) {
  float span = length(to - from), bend = sqrt(max(.42 - span * span * .25, .004));
  vec3 elbow = mix(from, to, .5) + vec3(-.45, -.80, .15) * bend;
  vec3 way = normalize(to - elbow), wrist = to - way * .05;
  float d = smin(bar(p, from, elbow, .215, .155), bar(p, elbow, wrist, .155, .115), .06);
  vec2 all = near(vec2(d, cloth), hand(p, to, way));
  return near(all, vec2(bar(p, wrist, wrist + way * .045, .122, .118), 11.));
}
vec2 clerk(vec3 p) {
  float f = face[side], sway = sin(time * .9 + float(side) * 2.) * .012;
  vec2 all = vec2(1e3, 0.);
  vec3 b = p; b.xz = rot(-.46) * b.xz;
  // Coat
  float d = egg(b - vec3(0., -.62, -.05), vec3(.80, 1.12, .47));
  d = smin(d, bar(vec3(abs(b.x), b.yz), vec3(.14, .33, -.07), vec3(.60, .14, -.06), .17, .235), .16);
  float open = max(abs(b.x) - max(0., (b.y + .15) * .42), .16 - b.z);
  d = smax(d, -open, .02);
  all = near(all, vec2(d, 2.));
  all = near(all, vec2(egg(b - vec3(0., -.60, -.03), vec3(.60, 1.02, .455)), 12.)); // shirt and tie
  all = near(all, vec2(bar(b, vec3(0., .72, -.07), vec3(0., .30, -.06), .175, .20), 1.));
  float collar = max(abs(length(b.xz * vec2(1., 1.) - vec2(0., -.045)) - .235) - .022, abs(b.y - .39 - b.z * -.28) - .085);
  all = near(all, vec2(collar - .012, 11.));
  // Head
  vec3 h = p - vec3(.02, 1.0 + sway, .03);
  h.xz = rot(-.62 + turn[side]) * h.xz; h.yz = rot(-look[side] * .42) * h.yz;
  all = near(all, vec2(headShape(h, f), 1.));
  if (f > .02) all = near(all, vec2(length(vec3(abs(h.x), h.yz) - vec3(.152, .038, .335)) - .078 * f, 4.));
  // Short hair. It goes with the face, which leaves a bare dummy.
  if (f > .02) {
    float hair = smax(egg(h - vec3(0., .19, -.08), vec3(.455, .455, .52)), -egg(h - vec3(.05, -.10, .45), vec3(.40, .40, .36)), .05);
    hair = max(hair, -h.y - .12 + h.z * .75);
    all = near(all, vec2(hair + (1. - f) * .12, 3.));
  }
  // Arms: the far one rests on the counter by the note, the near one pays.
  float r = reach[side], write = stamp[side];
  vec3 rest = vec3(-.22 + .06 * sin(time * 17.) * write, -.54 + .02 * sin(time * 23.) * write, .80);
  all = near(all, arm(p, vec3(-.56, .12, .16), rest, 2.));
  vec3 give = mix(vec3(.36, -.55, .82), vec3(away - palm - .42, -.28, .66), r);
  all = near(all, arm(p, vec3(.58, .12, -.22), give, 2.));
  return all;
}
vec2 person(vec3 p) {
  p.z += .55; vec3 m = vec3(abs(p.x), p.yz);
  float d = egg(p - vec3(0., -.72, 0.), vec3(.60, 1.02, .38));
  d = smin(d, bar(m, vec3(.1, .13, 0.), vec3(.42, -.02, 0.), .15, .20), .16);
  vec2 all = vec2(d, 9.);
  vec3 h = p - vec3(0., .74, .06);
  all = near(all, vec2(bar(p, vec3(0., .52, 0.), vec3(0., .1, 0.), .14, .17), 1.));
  h.yz = rot(-.10) * h.yz; h *= 1.10;
  all = near(all, vec2(headShape(h, 1.) / 1.10, 1.));
  all = near(all, vec2((length(vec3(abs(h.x), h.yz) - vec3(.152, .038, .335)) - .078) / 1.10, 4.));
  float hair = smax(egg(h - vec3(0., .20, -.09), vec3(.475, .47, .53)), -(egg(h - vec3(0., -.02, .42), vec3(.36, .43, .34))), .04);
  hair = max(hair, -h.y - .30 + h.z * .5);
  hair = smin(hair, egg(h - vec3(0., .70, -.16), vec3(.20, .17, .20)), .05);
  all = near(all, vec2(hair / 1.10, 10.));
  all = near(all, arm(m, vec3(.44, -.02, .05), vec3(palm - .16, -.52, 1.0), 9.));
  return all;
}
vec3 noteSpace(vec3 p, out bool on) {
  vec4 f = fly[side]; on = f.w > .5; float t = f.x;
  vec3 from = f.z > .5 ? vec3(away - palm, 2.6, .5) : vec3(mix(.70, away - palm - .16, smoothstep(0., .55, t)), -.42 + .34 * smoothstep(0., .4, t), .98);
  vec3 to = vec3(away - palm, COUNTER + .26 + pile[side].x * .10, .62);
  float s = f.z > .5 ? t * t : smoothstep(.55, 1., t);
  vec3 q = p - mix(from, to, s) - vec3(0., .16 * sin(s * 3.1416), 0.);
  q.yz = rot(mix(.25, 1.45, s)) * q.yz; q.xy = rot(-.10 + .10 * s) * q.xy;
  return q;
}
vec2 scene(vec3 p) {
  vec3 q = vec3(side == 0 ? p.x + away : away - p.x, p.yz);
  vec2 all = vec2(slab(p - vec3(0., COUNTER - .5, .2), vec3(30., .48, 1.18), .02), 8.);
  if (length(q.xy - vec2(.1, .4)) < 1.9) all = near(all, clerk(q));
  if (customer > .5 && abs(p.x) < 1.35) all = near(all, person(p));
  // The saved note stands on the counter.
  if (card[side] > .01) {
    vec3 c = q - vec3(CARD, COUNTER + .36, 1.02); c.xz = rot(.22) * c.xz; c.yz = rot(-.20) * c.yz;
    all = near(all, vec2(slab(c / card[side], vec3(.25, .33, .008), .006) * card[side], 5.));
  }
  float n = pile[side].x;
  for (float i = 0.; i < 4.; i++) {
    if (i >= n) break;
    vec3 s = q - vec3(away - palm, COUNTER + .21 + i * .10, .62); s.xz = rot(sin(i * 2.7) * .16) * s.xz;
    all = near(all, vec2(slab(s, vec3(.35, .030, .17), .012), i >= n - pile[side].y ? 7. : 6.));
  }
  bool on; vec3 s = noteSpace(q, on);
  if (on) all = near(all, vec2(slab(s, vec3(.35, .17, .008), .006), fly[side].y > .5 ? 7. : 6.));
  return all;
}
float line(float x, float w) { return smoothstep(w, w * .4, abs(fract(x) - .5) * 2.); }

void main() {
  vec2 cell = floor(gl_FragCoord.xy); cell.y = grid.y - 1. - cell.y;
  vec2 at = cell * gap; at.x -= middle.x;
  vec3 o = vec3(at.x / unit, (middle.y - at.y) / unit + COUNTER, 4.);
  side = o.x < 0. ? 0 : 1;
  vec3 way = normalize(vec3(0., -.13, -1.)); o.y += .13 * 2.62;
  float t = 1.6, what = 0.; vec2 hit;
  for (int i = 0; i < 72; i++) {
    hit = scene(o + way * t);
    if (hit.x < .0025) { what = hit.y; break; }
    t += hit.x * .86;
    if (t > 6.2) break;
  }
  vec2 c = vec2(abs(o.x) - away, o.y - 1.15);
  if (what == 0.) {
    // Behind them, the woven rosette of a banknote. A failure sends a ring through it.
    float r = length(c * vec2(1., .92)), a = atan(c.y, c.x);
    float jolt = exp(-shock[side] * 1.5) * exp(-pow((r - shock[side] * 3.2) / .28, 2.));
    float w = .07 + .03 * r;
    float weave = line((r + w * sin(a * 9. + time * .12) + jolt * .15) * 4.2, .22) + line((r + w * sin(a * 9. - time * .12 + 3.14) + jolt * .15) * 4.2, .22);
    float tone = weave * (.12 * smoothstep(1.9, .8, r) + jolt * .5) * smoothstep(top - 10., top + 60., at.y) * step(COUNTER, o.y);
    dot_ = vec4(tone, 0., 0., 1.); return;
  }
  vec3 p = o + way * t; vec2 e = vec2(.004, 0.);
  vec3 n = normalize(vec3(scene(p + e.xyy).x - scene(p - e.xyy).x, scene(p + e.yxy).x - scene(p - e.yxy).x, scene(p + e.yyx).x - scene(p - e.yyx).x));
  float shade = clamp(scene(p + n * .10).x / .10, 0., 1.) * .55 + clamp(scene(p + n * .28).x / .28, 0., 1.) * .45;
  vec3 sun = normalize(vec3(side == 0 ? .55 : -.55, .75, .70)); // from above the customer, onto both faces
  float lit = max(dot(n, sun), 0.);
  // One short shadow ray, so noses, brims and arms cast onto what is below them.
  float dark = 1.;
  for (float s = .05; s < .7; s += .09) dark = min(dark, smoothstep(-.01, .06, scene(p + n * .02 + sun * s).x * 2.2 / (s + .2) ));
  lit *= mix(.25, 1., dark);
  float rim = pow(1. - max(n.z, 0.), 2.6) * smoothstep(-.4, .5, n.y + .35);
  float tone = (.10 + .90 * lit) * mix(.35, 1., shade), glow = 0., kind = 2.;
  vec3 q = vec3(side == 0 ? p.x + away : away - p.x, p.yz);
  if (what == 1.) tone = tone * 1.02 + rim * .35;
  else if (what == 2.) { vec3 b = q; b.xz = rot(-.46) * b.xz; float lapel = line((abs(b.x) - max(0., (b.y + .15) * .42) - .13) + .5, .035); tone = tone * .46 + rim * .55 + lapel * .16 * step(.1, b.z); }
  else if (what == 3.) { vec3 h = q - vec3(.02, 1., .03); h.xz = rot(-.62 + turn[side]) * h.xz; tone = tone * (.20 + .38 * line(h.x * 9. + h.z * 2., .7)) + rim * .45; }
  else if (what == 4.) { tone = .95; vec3 h = q - vec3(.02, 1., .03); h.xz = rot(-.62 + turn[side]) * h.xz; h.yz = rot(-look[side] * .42) * h.yz; if (customer > .5 && abs(p.x) < .6) h = (p - vec3(0., .74, -.49)) * 1.10; if (length(vec2(abs(h.x) - .152, h.y - .030)) < .034) tone = .02; if (h.y > .078) tone = .25; }
  else if (what == 5.) { vec3 k = q - vec3(CARD, COUNTER + .36, 1.02); k.xz = rot(.22) * k.xz; k.yz = rot(-.20) * k.yz; float row = (k.y + .30) / .115; float ink = step(abs(k.x), .19 - .09 * step(row, 1.)) * step(.15, row) * step(row, 4.7) * line(row + .20 * sin(k.x * 58. + floor(row) * 2.), .42); tone = .98 - ink * .9; }
  else if (what >= 6. && what < 8.) { bool on; vec3 s = noteSpace(q, on); vec2 u = abs(s.xy); float in_ = on ? step(length(max(abs(s) - vec3(.36, .18, .03), 0.)), 0.) : 0.;
    float art = max(line(length(s.xy * vec2(1., 1.2)) * 11., .5) * step(length(s.xy), .13), step(.30, max(u.x / .35 * .30, u.y / .17 * .30) + .035) * .0 + step(.28, u.x) * step(u.x, .30) + step(.13, u.y) * step(u.y, .148));
    tone = mix(.42 + .58 * lit + rim * .3, .98 - art * .8, in_); if (what == 7.) kind = 3.; }
  else if (what == 8.) tone = n.y > .6 ? .13 + .16 * shade * lit : .17 * smoothstep(-1.35, -.72, p.y);
  else if (what == 9.) tone = tone * .60 + rim * .45 + .10 * line(p.y * 7. + sin(p.x * 5.) * .3, .4) * lit;
  else if (what == 10.) { vec3 h = p - vec3(0., .74, -.49); tone = tone * (.24 + .42 * line(atan(h.x, h.y + .2) * 7., .7)) + rim * .4; }
  else if (what == 11.) tone = .30 + tone * .75;
  else if (what == 12.) { vec3 b = q; b.xz = rot(-.46) * b.xz; float tie = step(abs(b.x), .05 + .035 * smoothstep(.25, -.5, b.y)) ; tone = mix(.32 + tone * .7, tone * .30 + rim * .2, tie); }
  // The harness: straps over the coat. They are not part of the agent, so a crash leaves them behind.
  bool strap = false;
  if (side == 1 && (what == 2. || what == 12.)) {
    vec3 b = q; b.xz = rot(-.46) * b.xz;
    vec2 buckle = b.xy - vec2(0., -.25);
    float over = b.y > -.24 ? abs(abs(b.x) - .10 - (b.y + .24) * .50) : 1.;
    float edge = min(over, min(abs(buckle.y + b.x * b.x * .10), abs(length(buckle) - .10) + .02));
    bool chest = b.z > .0 && abs(b.x) < .56 && egg(b - vec3(0., -.62, -.05), vec3(.80, 1.12, .47)) < .07; // not on the arms
    strap = chest && edge < .058;
    if (strap) tone = edge > .044 || length(buckle) < .075 ? .05 : .66 + .34 * lit;
    else if (chest && edge < .09) tone *= .3;
  }
  bool ofClerk = !strap && (what <= 4. || what >= 11.);
  if (customer > .5 && abs(p.x) < 1.35 && ofClerk) { ofClerk = clerk(q).x < person(p).x; }
  if (ofClerk) kind = 1.;
  dot_ = vec4(clamp(tone, 0., 1.), kind / 3., clamp((p.z + .8) / 2.4, 0., 1.), 1.);
}`;

const DOT_VS = `#version 300 es
layout(location=0) in vec4 moved;
uniform sampler2D scene; uniform ivec2 grid; uniform vec2 gap, page; uniform float sharp;
out vec4 paint;
void main() {
  ivec2 cell = ivec2(gl_VertexID % grid.x, gl_VertexID / grid.x);
  vec4 s = texelFetch(scene, ivec2(cell.x, grid.y - 1 - cell.y), 0);
  float kind = floor(s.g * 3. + .5), flying = 0.;
  vec2 at = vec2(cell) * gap;
  // Raised parts lift their lines, as an engraver would bend them.
  at.y -= (s.b - .33) * gap.y * 3.4 * step(.5, kind);
  if (kind == 1.) { at += moved.xy; flying = clamp(length(moved.xy) / 40., 0., 1.); }
  float size = mix(.5, 1.32, s.r) * gap.y * smoothstep(.015, .10, s.r);
  size = mix(size, gap.y * (.35 + .35 * s.r), flying);
  paint = kind == 3. ? vec4(1., .16, .24, 1.) : vec4(.91, .925, .94, 1.);
  paint.rgb *= mix(.42, 1., s.r);
  gl_Position = vec4(at.x / page.x * 2. - 1., 1. - at.y / page.y * 2., 0., 1.);
  if (s.r < .015) gl_Position = vec4(9.);
  gl_PointSize = max(size * sharp, 1.); paint.a = min(size * sharp, 1.);
}`;
const DOT_FS = `#version 300 es
precision mediump float; in vec4 paint; out vec4 color;
void main() {
  float d = length(gl_PointCoord - .5) * 2., w = fwidth(d);
  color = paint * smoothstep(1. + w * .5, 1. - w, d) * vec4(paint.aaa, 1.);
}`;

function program(gl, ...sources) {
  const made = gl.createProgram();
  sources.forEach((source, i) => {
    const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  });
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(made) + gl.getAttachedShaders(made).map((s) => gl.getShaderInfoLog(s)).join(""));
  }
  const names = {};
  for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(made, i);
    names[name.replace("[0]", "")] = gl.getUniformLocation(made, name);
  }
  return { made, ...names };
}

const MOST_DOTS = 170000, SPECK = 16;
const POSE = { face: 1, reach: 0, look: 0, turn: 0, card: 0, stamp: 0 };

class Clerks {
  /** Returns null when the browser can't draw them. The page works without them. */
  static start(canvas, blood, still) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    return gl && new Clerks(canvas, gl, blood, still);
  }
  constructor(canvas, gl, blood, still) {
    Object.assign(this, { canvas, gl, blood, still, coarse: 1, slow: 0 });
    this.at = blood.blood_alloc(MOST_DOTS * SPECK, 16) >>> 0;
    if (!this.at) throw new Error("the module has no memory left");
    this.sculpt = program(gl, SCULPT_VS, SCULPT_FS);
    this.dots = program(gl, DOT_VS, DOT_FS);
    this.empty = gl.createVertexArray();
    this.array = gl.createVertexArray();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, MOST_DOTS * SPECK, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, SPECK, 0);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    gl.enable(gl.BLEND);
    this.pointer = { x: -999, y: 0, dx: 0, dy: 0 };
    this.clear();

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.wake();
    }).observe(canvas);
    addEventListener("pointermove", (event) => {
      const box = canvas.getBoundingClientRect(), hand = this.pointer;
      const x = event.clientX - box.left, y = event.clientY - box.top;
      if (hand.x > -900) { hand.dx += x - hand.x; hand.dy += y - hand.y; }
      hand.x = x; hand.y = y;
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { this.pointer.x = -999; });
    still.addEventListener("change", () => this.wake());
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas, { gl } = this;
    if (!width || !height) return;
    const room = $("room"), floor = room.offsetTop + room.offsetHeight;
    // The customer stands between the clerks when there is space, and is left out on a phone.
    const tall = room.offsetHeight / 2.72, wide = width / tall > 5.7;
    this.unit = Math.min(tall, width / (wide ? 5.7 : 3.5));
    this.stage = { floor, top: room.offsetTop, wide, away: wide ? Math.min(2.25, width / this.unit / 2 - 1.02) : width / this.unit / 4 - .04 };
    this.stage.palm = wide ? .95 : this.stage.away - .40;
    this.gap = [2.1, 3.9].map((g) => g * this.coarse * (wide ? 1 : .74));
    let count = width / this.gap[0] * (height / this.gap[1]);
    if (count > MOST_DOTS * .97) this.gap = this.gap.map((g) => g * Math.sqrt(count / (MOST_DOTS * .97)));
    this.grid = [Math.ceil(width / this.gap[0]), Math.ceil(height / this.gap[1])];
    this.count = this.grid[0] * this.grid[1];
    new Uint8Array(this.blood.memory.buffer, this.at, MOST_DOTS * SPECK).fill(0); // the grid changed, so start whole
    this.sharp = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.sharp);
    this.canvas.height = Math.round(height * this.sharp);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...this.grid, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.wake();
    if (this.still.matches) this.draw(0);
  }
  clear() {
    this.pose = [{ ...POSE }, { ...POSE }];
    this.want = [{ ...POSE }, { ...POSE }];
    this.down = [false, false];
    this.shock = [9, 9];
    this.pile = [[0, 0], [0, 0]];
    this.flying = [null, null];
    this.wake();
  }
  /** Changes what a clerk is doing: any part of `POSE`. */
  act(side, pose) { Object.assign(this.want[side], pose); this.wake(); }
  pay(side, extra, byHand) {
    this.land(side);
    this.flying[side] = { t: 0, extra, byHand };
    if (!byHand) this.act(side, { reach: 1 });
    this.wake();
  }
  land(side) {
    const note = this.flying[side];
    if (!note) return;
    this.flying[side] = null;
    this.pile[side][0]++;
    if (note.extra) this.pile[side][1]++;
    this.want[side].reach = 0;
  }
  get where() { return [this.at, this.count, this.grid[0], ...this.gap, this.stage.floor, this.stage.away * this.unit, this.unit]; }
  fail(side, shatter) {
    this.shock[side] = 0;
    if (this.still.matches) return;
    this.blood.gate_blast(...this.where, side, shatter ? .055 : .007);
    if (shatter) { this.land(side); this.down[side] = true; }
  }
  rise(side, pose) {
    this.down[side] = false;
    Object.assign(this.pose[side], pose); // unseen while it is dust
    this.act(side, pose);
  }
  wake() {
    if (!this.grid) return;
    if (this.still.matches) {
      cancelAnimationFrame(this.frame); this.frame = 0;
      clearTimeout(this.settling);
      this.settling = setTimeout(() => {
        for (const i of [0, 1]) { this.land(i); this.pose[i] = { ...this.want[i], stamp: 0 }; }
        this.shock = [9, 9];
        this.draw(0);
      }, 30);
    } else if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame((now) => this.tick(now));
    }
  }
  tick(now) {
    this.frame = 0;
    if (!this.visible || this.still.matches) return;
    const passed = (now - this.last) / 1000, seconds = Math.min(.05, Math.max(0, passed)), hand = this.pointer;
    this.last = now;
    // Draw fewer dots on a machine that can't keep up.
    this.slow = passed > .03 && passed < .5 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 40 && this.coarse < 1.9 && !this.down.includes(true)) { this.slow = 0; this.coarse *= 1.25; this.resize(); }
    this.owed = Math.min(6, (this.owed ?? 0) + seconds * 120);
    const ticks = Math.floor(this.owed);
    this.owed -= ticks;
    this.blood.gate_dust(...this.where, this.down[0] + 2 * this.down[1], hand.x, hand.y, hand.dx, hand.dy, ticks);
    hand.dx = hand.dy = 0;
    for (const i of [0, 1]) {
      this.shock[i] += seconds;
      for (const part in POSE) this.pose[i][part] += (this.want[i][part] - this.pose[i][part]) * Math.min(1, seconds * (part === "face" ? 2.6 : 6));
      const note = this.flying[i];
      if (note && (note.t += seconds / 1.15) >= 1) this.land(i);
    }
    this.draw(now / 1000);
    this.frame ||= requestAnimationFrame((next) => this.tick(next));
  }
  draw(time) {
    const { gl, sculpt, dots, stage, canvas, pose } = this, both = (part) => [pose[0][part], pose[1][part]];
    const page = [canvas.clientWidth, canvas.clientHeight];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, ...this.grid);
    gl.disable(gl.BLEND);
    gl.useProgram(sculpt.made);
    gl.uniform2f(sculpt.grid, ...this.grid);
    gl.uniform2f(sculpt.gap, ...this.gap);
    gl.uniform2f(sculpt.middle, page[0] / 2, stage.floor);
    gl.uniform1f(sculpt.unit, this.unit);
    gl.uniform1f(sculpt.top, stage.top);
    gl.uniform1f(sculpt.time, time);
    gl.uniform1f(sculpt.away, stage.away);
    gl.uniform1f(sculpt.palm, stage.palm);
    gl.uniform1f(sculpt.customer, stage.wide ? 1 : 0);
    for (const part in POSE) gl.uniform2f(sculpt[part], ...both(part));
    gl.uniform2f(sculpt.shock, ...this.shock);
    gl.uniform4fv(sculpt.fly, this.flying.flatMap((n) => n ? [n.t, +n.extra, +n.byHand, 1] : [0, 0, 0, 0]));
    gl.uniform2fv(sculpt.pile, this.pile.flat());
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(dots.made);
    gl.uniform2i(dots.grid, ...this.grid);
    gl.uniform2f(dots.gap, ...this.gap);
    gl.uniform2f(dots.page, ...page);
    gl.uniform1f(dots.sharp, this.sharp);
    gl.bindVertexArray(this.array);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(this.blood.memory.buffer, this.at, this.count * SPECK));
    gl.drawArrays(gl.POINTS, 0, this.count);
  }
}
