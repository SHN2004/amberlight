// Draws the liquid that `liquid.blood` moves: drops become a smooth surface, printed like a banknote.
"use strict";

// The glass, in the same units as `liquid.blood`.
const GLASS = { half: 104, deep: 236, wall: 10, floor: 26 };

const SPLAT_VS = `#version 300 es
layout(location=0) in vec2 at; layout(location=1) in vec2 speed; layout(location=2) in vec2 extra;
uniform vec2 room; uniform float size; out vec4 drop;
void main() {
  gl_Position = vec4(at.x / room.x * 2. - 1., 1. - at.y / room.y * 2., 0., 1.);
  if (extra.y > 0.) gl_Position = vec4(9.);
  gl_PointSize = size; drop = vec4(1., extra.x, speed);
}`;
const SPLAT_FS = `#version 300 es
precision highp float; in vec4 drop; out vec4 color;
void main() { vec2 p = gl_PointCoord * 2. - 1.; float q = max(0., 1. - dot(p, p)); color = drop * q * q; }`;
const PRINT_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;
const PRINT_FS = `#version 300 es
precision highp float;
uniform sampler2D liquid; uniform vec2 room; uniform float scale, time, spout;
uniform vec2 power, shock; // left and right: 1 is running, 0 is dead; seconds since the last failure
out vec4 color;
const vec3 SILVER = vec3(.91, .925, .94), RED = vec3(1., .13, .2);
const float HALF = ${GLASS.half}., DEEP = ${GLASS.deep}., WALL = ${GLASS.wall}., FLOOR = ${GLASS.floor}.;

// How much ink a line covers here. x counts lines, tone is their thickness from 0 to 1.
float ink(float x, float tone) {
  float w = fwidth(x) * .75, d = abs(fract(x) - .5) * 2.;
  return smoothstep(1. - tone - w * 2., 1. - tone + w * 2., d) * step(.001, tone);
}
float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, 0.) / scale; p.y = room.y - gl_FragCoord.y / scale;
  bool right = p.x > room.x * .5;
  float live = right ? power.y : power.x, since = right ? shock.y : shock.x;
  float floorY = room.y - FLOOR, middle = room.x * (right ? .75 : .25);
  vec2 c = p - vec2(middle, floorY - WALL - DEEP * .62);
  float px = 1. / scale;

  // Two counter-turning sets of waved rings weave a banknote rosette. A failure sends a ring outward.
  float r = length(c), a = atan(c.y, c.x);
  float jolt = 34. * exp(-since * 1.6) * exp(-pow((r - since * 620.) / 60., 2.));
  float turn = time * .05, wave = 13. + r * .035;
  float ringA = r + jolt + wave * sin(a * 14. + turn * 3.) + 7. * sin(a * 28. - turn);
  float ringB = r + jolt + wave * sin(a * 14. - turn * 3. + 3.1416) + 7. * sin(a * 28. + turn);
  float lace = ink(ringA / 15., .10) + ink(ringB / 15., .10);
  float veil = smoothstep(430., 170., r) * (.30 + .10 * sin(r * .031 - time * .5));
  float glow = veil * mix(.25, 1., live) + abs(jolt) * .035;
  vec3 paper = SILVER * lace * glow * .62;
  paper += RED * lace * abs(jolt) * .03;

  // The liquid.
  vec2 uv = vec2(p.x / room.x, 1. - p.y / room.y), e = vec2(3.2, 0.);
  vec4 f = texture(liquid, uv);
  float m = f.x;
  float gx = texture(liquid, uv + e.xy / room).x - texture(liquid, uv - e.xy / room).x;
  float gy = texture(liquid, uv - e.yx / room).x - texture(liquid, uv + e.yx / room).x;
  float edge = fwidth(m) + .02, body = smoothstep(.72 - edge, .72 + edge, m);
  float depth = 1. - exp(-(m - .72) * .85);
  vec3 n = normalize(vec3(-vec2(gx, gy) * .95, .42 + depth * 1.1));
  vec2 v = f.zw / max(m, .01);
  float mixed = smoothstep(.43, .57, f.y / max(m, .01) + .10 * sin(p.x * .05 + p.y * .04 + v.x));
  float light = clamp(dot(n, normalize(vec3(-.45, -.75, .62))), 0., 1.);
  float glint = pow(clamp(dot(n, normalize(vec3(-.32, -.62, .95))), 0., 1.), 34.);

  // Engraved lines follow the form: the surface and the current bend them.
  float bend = n.x * 1.4 + n.y * 2.2 + dot(v, vec2(.10, .22));
  float swell = sin(p.x * .021 + time * .35) * 5. + sin(p.x * .009 - time * .22) * 9.;
  float tone = clamp(.14 + light * .62 + length(v) * .05, .06, .93);
  float cut = ink((p.y + swell) / 5.2 + bend, tone);
  float cross = ink((p.x * .8 + p.y * .6 + swell) / 6.4 - bend * .6, clamp((.52 - light) * .5, 0., .4));
  vec3 dye = mix(SILVER, RED, mixed);
  vec3 wet = dye * mix(.07, .20, mixed) * (.6 + light) + dye * max(cut, cross * .6) * (.42 + .62 * light);
  wet += mix(vec3(1.), vec3(1., .74, .72), mixed) * glint * .85;
  float rim = smoothstep(1.35, .72, m) * body;
  wet = mix(wet, mix(vec3(1.), vec3(1., .42, .42), mixed), rim * .72);
  wet *= mix(.34, 1., live);
  vec3 col = mix(paper, wet, body);
  // Red money lights the room.
  float spill = texture(liquid, uv - vec2(0., 26.) / room).y + texture(liquid, uv + vec2(24., -10.) / room).y + texture(liquid, uv - vec2(24., 10.) / room).y;
  col += RED * (1. - body) * min(spill, 3.) * .055 * live;

  // The glass.
  vec2 g = vec2(abs(p.x - middle), p.y - floorY);
  float inner = box(vec2(g.x, g.y + WALL + DEEP * .5 + 40.), vec2(HALF, DEEP * .5 + 40.));
  float outer = box(vec2(g.x, g.y + (DEEP + WALL) * .5), vec2(HALF + WALL - 3., (DEEP + WALL) * .5 - 3.)) - 3.;
  float shell = max(outer, -inner), line = smoothstep(px * 1.6, 0., abs(shell) - px * .3);
  float inside = smoothstep(px, -px, shell);
  float shine = smoothstep(5., 0., abs(p.x - middle + HALF * .80)) * .20 + smoothstep(2.2, 0., abs(p.x - middle + HALF * .66)) * .16 + smoothstep(3., 0., abs(p.x - middle - HALF * .88)) * .14;
  shine *= step(-DEEP - WALL, g.y) * step(g.x, HALF) * step(g.y, -WALL) * smoothstep(0., 34., -g.y - WALL) * smoothstep(0., 50., g.y + DEEP);
  col = mix(col, vec3(.05, .055, .06) + SILVER * ink(p.y / 4.2, .34) * .5, inside * .9);
  col += SILVER * (line * .95 + shine) * mix(.55, 1., live);

  // The slot the money comes out of.
  float slot = box(vec2(g.x, p.y - spout), vec2(40., 1.6)) - 1.6;
  col = mix(col, SILVER * mix(.45, 1., live), smoothstep(px, -px, slot));

  // The floor, and the pane between the two halves.
  float below = p.y - floorY;
  if (below > 0.) col = SILVER * ink(below / 5.2 + .5, max(0., .34 - below * .012)) * .5;
  col += SILVER * smoothstep(px * 1.5, 0., abs(below)) * .8;
  col += SILVER * smoothstep(px * 1.2, 0., abs(p.x - room.x * .5)) * .42 * step(below, 0.) * smoothstep(room.y * .16, room.y * .6, p.y);
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .012;
  color = vec4(col, 1.);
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
    throw new Error(gl.getProgramInfoLog(made) + sources.map((_, i) => gl.getShaderInfoLog(gl.getAttachedShaders(made)[i])).join(""));
  }
  const names = {};
  for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(made, i);
    names[name] = gl.getUniformLocation(made, name);
  }
  return { made, ...names };
}

const MOST = 5; // payments on screen: four on the left, one on the right

class Liquid {
  /** Returns null when the browser can't draw it. The page works without it. */
  static start(canvas, blood, still) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return null;
    return new Liquid(canvas, gl, blood, still);
  }
  constructor(canvas, gl, blood, still) {
    Object.assign(this, { canvas, gl, blood, still });
    this.size = blood.gate_drop_size();
    this.each = blood.gate_drops_per_payment();
    this.at = blood.blood_alloc(this.size * this.each * MOST, 16) >>> 0;
    if (!this.at) throw new Error("the module has no memory left");
    this.poured = 0;
    this.power = [1, 1]; this.wanted = [1, 1]; this.shock = [9, 9];
    this.pointer = { x: -999, y: 0, dx: 0, dy: 0 };
    this.splat = program(gl, SPLAT_VS, SPLAT_FS);
    this.print = program(gl, PRINT_VS, PRINT_FS);
    this.empty = gl.createVertexArray();
    this.array = gl.createVertexArray();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, this.size * this.each * MOST, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 2, gl.FLOAT, false, this.size, i * 8);
    }
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    for (const [name, value] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) {
      gl.texParameteri(gl.TEXTURE_2D, gl["TEXTURE_" + name], gl[value]);
    }
    this.target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.wake();
    }).observe(canvas);
    addEventListener("pointermove", (event) => {
      const box = canvas.getBoundingClientRect(), hand = this.pointer;
      const x = (event.clientX - box.left) / this.unit, y = (event.clientY - box.top) / this.unit;
      if (hand.x > -900) { hand.dx += x - hand.x; hand.dy += y - hand.y; }
      hand.x = x; hand.y = y;
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { this.pointer.x = -999; });
    still.addEventListener("change", () => this.wake());
  }
  get floats() { return new Float32Array(this.blood.memory.buffer, this.at, this.poured * this.each * this.size / 4); }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas, { gl } = this;
    if (!width || !height) return;
    const old = this.room;
    this.unit = Math.min(height / 640, width / 560);
    this.room = { w: width / this.unit, h: height / this.unit };
    const sharp = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * sharp);
    this.canvas.height = Math.round(height * sharp);
    const lanes = $("lanes");
    this.spout = (lanes.offsetTop + lanes.offsetHeight) / this.unit + 6;
    this.half = [Math.ceil(this.canvas.width / 2), Math.ceil(this.canvas.height / 2)];
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, ...this.half, 0, gl.RGBA, gl.HALF_FLOAT, null);
    if (old) {
      // Keep each drop where it was relative to its glass, and on its own side.
      const drops = this.floats;
      for (let i = 0; i < drops.length; i += this.size / 4) {
        const right = drops[i] < old.w / 2 ? 0 : 1, half = this.room.w / 2;
        const x = drops[i] + (this.room.w - old.w) * (right ? .75 : .25);
        drops[i] = Math.min(Math.max(x, right * half + 12), (right + 1) * half - 12);
        drops[i + 1] += this.room.h - old.h;
      }
    }
    if (this.still.matches) this.draw(0);
  }
  clear() { this.poured = 0; this.wanted = [1, 1]; this.wake(); }
  pour(right, extra) {
    if (this.poured === MOST) return;
    this.blood.gate_pour(this.at + this.poured++ * this.each * this.size, this.each, this.room.w, this.spout + 4, right, extra ? 1 : 0);
    this.wake();
  }
  fail(lane) { this.shock[lane] = 0; }
  flow(ticks) {
    const { room, pointer: hand } = this;
    if (this.poured) this.blood.gate_flow(this.at, this.poured * this.each, room.w, room.h, hand.x, hand.y, hand.dx, hand.dy, ticks);
    hand.dx = hand.dy = 0;
  }
  wake() {
    if (this.still.matches) {
      // No motion: work out where the liquid ends up, then show only that.
      cancelAnimationFrame(this.frame); this.frame = 0;
      clearTimeout(this.settling);
      this.settling = setTimeout(() => { this.flow(900); this.power = [...this.wanted]; this.shock = [9, 9]; this.draw(0); }, 30);
    } else if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame((now) => this.tick(now));
    }
  }
  tick(now) {
    this.frame = 0;
    if (!this.visible || this.still.matches) return;
    const seconds = Math.min(.05, (now - this.last) / 1000);
    this.last = now;
    this.owed = Math.min(6, (this.owed ?? 0) + seconds * 120);
    const ticks = Math.floor(this.owed);
    this.owed -= ticks;
    if (ticks) this.flow(ticks);
    for (const i of [0, 1]) {
      this.shock[i] += seconds;
      this.power[i] += (this.wanted[i] - this.power[i]) * Math.min(1, seconds * 9);
    }
    this.draw(now / 1000);
    this.frame = requestAnimationFrame((next) => this.tick(next));
  }
  draw(time) {
    const { gl, splat, print, room, canvas } = this, sharp = canvas.width / room.w;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, ...this.half);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.poured) {
      gl.useProgram(splat.made);
      gl.uniform2f(splat.room, room.w, room.h);
      gl.uniform1f(splat.size, 42 * sharp / 2);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.array);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.floats);
      gl.drawArrays(gl.POINTS, 0, this.poured * this.each);
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(print.made);
    gl.uniform2f(print.room, room.w, room.h);
    gl.uniform1f(print.scale, sharp);
    gl.uniform1f(print.time, time);
    gl.uniform1f(print.spout, this.spout);
    gl.uniform2f(print.power, ...this.power);
    gl.uniform2f(print.shock, ...this.shock);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
