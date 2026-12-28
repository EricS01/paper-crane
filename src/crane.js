// Draws the paper crane: a sheet of glowing letters that folds itself. No libraries, WebGL 2 only.
// The paper is 33 points and 40 triangles. Letters are pinned to the triangles, so folding the paper moves them.

export const THEMES = {
  // shadow, main color, highlight, accent
  ice: [[8, 38, 120], [30, 140, 255], [190, 240, 255], [255, 50, 165]],
  gold: [[90, 34, 6], [255, 150, 40], [255, 236, 190], [255, 80, 60]],
  rose: [[95, 6, 40], [255, 60, 110], [255, 215, 220], [255, 190, 90]],
  violet: [[44, 14, 120], [140, 85, 255], [230, 215, 255], [60, 230, 220]],
  mono: [[45, 48, 56], [165, 172, 185], [255, 255, 255], [255, 170, 60]],
};

// A color people mix themselves is written "main hue.edge hue.strength", like "160.45.90".
export function readCustom(theme) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(theme);
  if (!m) return null;
  const [main, edge, strength] = m.slice(1).map(Number);
  return main <= 360 && edge <= 360 && strength <= 100 ? { main, edge, strength } : null;
}

function hsl(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255));
}

// Deep blues and purples look much darker than greens, so lift them until they glow.
function bright(h, s) {
  let l = 0.56, c = hsl(h, s, l);
  while (l < 0.76 && 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 95) c = hsl(h, s, (l += 0.02));
  return c;
}

// The four colors of a theme: a named one, or one mixed from a custom color. null if it is neither.
export function colorsOf(theme) {
  if (typeof theme !== 'string') return null;
  if (Object.hasOwn(THEMES, theme)) return THEMES[theme];
  const c = readCustom(theme);
  if (!c) return null;
  const main = bright(c.main, c.strength / 100);
  return [main.map((x) => Math.round(x * 0.3)), main, main.map((x) => Math.round(x + (255 - x) * 0.76)), bright(c.edge, c.strength / 100)];
}

// Seconds: folding starts, square base, narrow base, crane done.
const BEATS = [2.15, 3.5, 4.1, 5.7];
export const DONE = BEATS[3];

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => ((t = clamp(t)), t * t * t * (t * (t * 6 - 15) + 10));
const soft = (t) => ((t = clamp(t)), t * t * (3 - 2 * t));
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

/* ───────── the paper ───────── */
const A = [-45, 45, 135, 225].map((d) => (d * Math.PI) / 180);
const around = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];

function assemble(O, M, C) {
  const v = [O, ...M];
  for (let k = 0; k < 4; k++) {
    const a = M[(k + 3) % 4], b = M[k], c = C[k];
    v.push(mix3(O, c, 0.4), mix3(O, c, 0.78), c, mix3(a, c, 0.4), mix3(a, c, 0.78), mix3(b, c, 0.4), mix3(b, c, 0.78));
  }
  return v;
}

// Exact paper fold: phi = 90 degrees is a flat sheet, phi = 0 is the folded square base.
function rigid(phi) {
  const a = Math.sin(phi), b = Math.SQRT2 * Math.cos(phi);
  const psi = Math.atan2(a, b) + Math.acos(1 / Math.max(1, Math.hypot(a, b)));
  return assemble([0, 0, 0],
    A.map((q) => around(q + Math.PI / 4, Math.sin(psi), -Math.cos(psi))),
    A.map((q) => around(q, Math.SQRT2 * Math.sin(phi), -Math.SQRT2 * Math.cos(phi))));
}
const FLAT = rigid(Math.PI / 2);
const SQUARE = rigid(0.14);
const NARROW = assemble([0, 0, 0], A.map((q) => around(q + Math.PI / 4, 0.2, -0.72)), A.map((q) => around(q, 0.1, -1.41)));

const TRIS = [];
for (let k = 0; k < 4; k++) {
  for (const [m, o] of [[1 + ((k + 3) % 4), 3], [1 + k, 5]]) {
    const [r1, r2, c, s1, s2] = [0, 1, 2, o, o + 1].map((j) => 5 + k * 7 + j);
    TRIS.push([0, m, r1], [m, s1, r1], [r1, s1, r2], [s1, s2, r2], [r2, s2, c]);
  }
}

function cranePose(flap) {
  const wing = (s) => {
    const f = (x, y, z) => {
      const g = flap * (0.35 + (0.65 * z) / 1.35), d = z - 0.08;
      return [x, y + d * Math.sin(g), s * (0.08 + d * Math.cos(g))];
    };
    return { r1: f(0, 0.24, 0.46), r2: f(-0.05, 0.33, 0.98), C: f(-0.12, 0.34, 1.38), h1: f(0.25, 0.16, 0.44),
      h2: f(0.08, 0.3, 0.96), t1: f(-0.3, 0.16, 0.44), t2: f(-0.2, 0.3, 0.96) };
  };
  const a = wing(1), b = wing(-1);
  return [[0, 0.2, 0], [0.3, -0.3, 0.09], [-0.3, -0.3, 0.09], [-0.3, -0.3, -0.09], [0.3, -0.3, -0.09],
    [0.36, 0.1, 0], [0.76, 0.8, 0], [1.12, 0.6, 0], [0.52, -0.03, -0.05], [0.86, 0.72, -0.035], [0.52, -0.03, 0.05], [0.86, 0.72, 0.035],
    a.r1, a.r2, a.C, a.h1, a.h2, a.t1, a.t2,
    [-0.36, 0.08, 0], [-0.86, 0.58, 0], [-1.16, 0.92, 0], [-0.5, -0.02, 0.05], [-0.93, 0.52, 0.025], [-0.5, -0.02, -0.05], [-0.93, 0.52, -0.025],
    b.r1, b.r2, b.C, b.t1, b.t2, b.h1, b.h2,
  ].map((p) => [p[0] * Math.cos(A[0]) + p[2] * Math.cos(A[1]), p[1], p[0] * Math.sin(A[0]) + p[2] * Math.sin(A[1])]);
}

// Turn a into b along an arc, so flaps swing instead of shrinking through the middle.
function swing(a, b, t) {
  const la = len(a), lb = len(b);
  if (Math.min(la, lb) < 1e-4) return mix3(a, b, t);
  const w = Math.acos(clamp((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / la / lb, -1, 1));
  if (w < 0.01 || w > 3.1) return mix3(a, b, t);
  const p = Math.sin((1 - t) * w) / Math.sin(w) / la, q = Math.sin(t * w) / Math.sin(w) / lb, l = mix(la, lb, t);
  return a.map((x, i) => (x * p + b[i] * q) * l);
}

// f: 0 flat sheet, 1 square base, 2 narrow base, 3 crane.
function paper(f, flap) {
  if (f <= 1) return rigid(mix(Math.PI / 2, 0.14, soft(f)));
  if (f <= 2) return SQUARE.map((p, i) => mix3(p, NARROW[i], soft(f - 1)));
  const c = cranePose(flap), t = f - 2;
  return NARROW.map((p, i) => {
    const k = i < 5 ? -1 : Math.floor((i - 5) / 7);
    const u = k < 0 ? soft(t) : k % 2 ? soft((t - 0.25) / 0.75) : soft(t / 0.72);
    return swing(p, c[i].map((x, j) => x - c[0][j]), u).map((x, j) => x + c[0][j] * soft(t));
  });
}

const cross = (v, t) => {
  const [a, b, c] = t.map((i) => v[i]), u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]);
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
};
const AREA0 = TRIS.map((t) => len(cross(FLAT, t)));

/* ───────── the letters: fixed spots on the sheet, worked out once ───────── */
function random(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 4294967296);
}
const STRIDE = 17;
const SPOTS = (() => {
  const rnd = random(7), spots = [];
  const add = (x, y, edge, slot) => {
    let best = -9, tri = 0, bary = null, inv = null;
    TRIS.forEach((t, i) => {
      const [a, b, c] = t.map((j) => [FLAT[j][0], FLAT[j][2]]);
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1], d = ux * vy - uy * vx;
      const p = ((x - a[0]) * vy - (y - a[1]) * vx) / d, q = (ux * (y - a[1]) - uy * (x - a[0])) / d;
      const low = Math.min(1 - p - q, p, q);
      if (low > best) (best = low), (tri = i), (bary = [1 - p - q, p, q]), (inv = [vy / d, -uy / d]);
    });
    const birth = edge ? 1.35 + (0.6 * Math.hypot(x, y)) / Math.SQRT2 + 0.1 * rnd()
      : 1.25 * Math.abs(y) + 0.25 * (x + 1) + 0.12 * rnd() - 0.55;
    const step = 0.01;
    spots.push({ slot, data: [...TRIS[tri], tri, ...bary, -(inv[0] + inv[1]) * step, inv[0] * step, inv[1] * step, x, y, birth, rnd(), edge] });
  };
  const cols = 134, rows = 84;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) add(-0.985 + c * 0.0148, -0.98 + r * 0.0235, 0, c + 7 * r);
  for (let i = 0; i <= 160; i++) {
    const s = (-1 + i * 0.0125) * 0.998;
    for (const [x, y] of [[s, s], [s, -s], [s, 0.996], [s, -0.996], [0.996, s], [-0.996, s], [s, 0], [0, s]]) add(x, y, 1, i);
  }
  // a few loose letters drifting in the background (edge = -1)
  for (let i = 0; i < 40; i++) spots.push({ slot: i, data: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, rnd(), rnd(), rnd(), rnd(), -1] });
  return spots;
})();

/* ───────── shaders ───────── */
const CAMERA = `
uniform vec3 V[33]; uniform vec3 eye; uniform vec2 el; uniform vec4 view; uniform float reach; // view: width, height, focal length, center height
vec3 project(vec3 p) { vec3 d = p - eye; float z = -(d.y * el.x + d.z * el.y);
  return vec3(d.x / z * view.z, (d.y * el.y - d.z * el.x) / z * view.z, z); }
vec4 place(vec2 px, float z) { return vec4(px.x / (view.x * .5), (px.y + view.w) / (view.y * .5), (z - reach) / 2.5, 1.); }`;

const LETTER_VS = `${CAMERA}
layout(location=0) in vec4 ids; layout(location=1) in vec3 bary; layout(location=2) in vec3 along;
layout(location=3) in vec4 spot; layout(location=4) in vec3 kind; // kind: edge, letter in the atlas, visible
uniform vec4 T[40]; uniform float time, fold, scale; uniform vec3 deep, mid, light, accent; uniform vec2 bands; uniform float cols;
out vec2 uv; out vec3 color;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1), c = corner - .5;
  vec2 cell = vec2(mod(kind.y, cols), floor(kind.y / cols));
  uv = (cell + vec2(corner.x, 1. - corner.y)) / cols;
  if (kind.z < .5) { gl_Position = vec4(2., 2., 2., 1.); return; }
  if (kind.x < 0.) { // drifting letters
    float y = fract(spot.y + time * (.012 + .02 * spot.z));
    vec2 px = vec2(spot.x + .012 * sin(time * .7 + spot.x * 40.) - .5, y - .5) * view.xy;
    float a = spot.x * 6.28 + time * .26, size = (6. + 6. * spot.w) * scale * 1.5;
    gl_Position = vec4((px + mat2(cos(a), sin(a), -sin(a), cos(a)) * c * size) / (view.xy * .5), .99, 1.);
    color = mid * (.14 + .22 * spot.w) * (.6 + .4 * sin(time * 1.3 + spot.y * 30.)) * sin(3.1416 * y);
    return;
  }
  vec3 a = V[int(ids.x)], b = V[int(ids.y)], d = V[int(ids.z)];
  vec3 p = a * bary.x + b * bary.y + d * bary.z, q = p + a * along.x + b * along.y + d * along.z;
  vec3 s = project(p); vec2 dir = normalize(project(q).xy - s.xy + 1e-6);
  vec4 t = T[int(ids.w)];
  float px = max(.0245 * t.y * view.z / s.z * 1.12, 4.) * 1.5;
  gl_Position = place(s.xy + mat2(dir, vec2(-dir.y, dir.x)) * c * px, s.z - .05);

  float age = time - spot.z, live = clamp(age / .3, 0., 1.), flash = age > 0. ? exp(-age * 4.5) : 0.;
  float ink = .34 + .75 * exp(-max(age, 0.) * 2.2);
  float v = mix(ink, .13 + .92 * pow(t.x, 1.9), fold) * (.78 + .44 * spot.w);
  if (kind.x > .5) v = max(v, .62);
  vec2 band = vec2((spot.x - spot.y) * .5 + 1.15) - bands * 1.7;
  v = min(v + .8 * (exp(-band.x * band.x / .022) + exp(-band.y * band.y / .022)), 1.6);
  float tip = pow(clamp((min(abs(spot.x), abs(spot.y)) - .5) / .5, 0., 1.), 1.3);
  vec3 col = (v < .6 ? mix(deep, mid, v / .6) : mix(mid, light, clamp((v - .6) / .75, 0., 1.))) * (.25 + .95 * v);
  col = mix(col, accent * (.35 + .9 * v), max(clamp(kind.x, 0., 1.) * mix(1., .9, fold), .75 * tip * fold));
  color = (col + light * flash * .9) * live;
}`;
const LETTER_FS = `in vec2 uv; in vec3 color; uniform sampler2D tex; out vec4 o; void main() { o = vec4(color * texture(tex, uv).a, 1.); }`;
const SHEET_VS = `${CAMERA} layout(location=0) in float id; void main() { vec3 s = project(V[int(id)]); gl_Position = place(s.xy, s.z); }`;
const SHEET_FS = `out vec4 o; void main() { o = vec4(0.); }`;
const QUAD_VS = `out vec2 uv; void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
const DOWN_FS = `in vec2 uv; uniform sampler2D tex; uniform vec2 px; out vec4 o; void main() {
  o = (texture(tex, uv) * 4. + texture(tex, uv + px) + texture(tex, uv - px) + texture(tex, uv + px * vec2(1, -1)) + texture(tex, uv + px * vec2(-1, 1))) / 8.; }`;
const UP_FS = `in vec2 uv; uniform sampler2D tex; uniform vec2 px; uniform float amount; out vec4 o; void main() {
  vec2 h = px * .5; o = (texture(tex, uv + vec2(-px.x, 0)) + texture(tex, uv + vec2(px.x, 0)) + texture(tex, uv + vec2(0, px.y)) + texture(tex, uv - vec2(0, px.y))
  + 2. * (texture(tex, uv + h) + texture(tex, uv - h) + texture(tex, uv + h * vec2(1, -1)) + texture(tex, uv + h * vec2(-1, 1)))) / 12. * amount; }`;
const FINAL_FS = `in vec2 uv; uniform sampler2D tex, glow; uniform float amount, time; out vec4 o;
float n(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
void main() { vec3 c = texture(tex, uv).rgb * 1.15 + texture(glow, uv).rgb * amount;
  o = vec4(1. - exp(-1.35 * c) + (n(gl_FragCoord.xy) - .5) / 255., 1.); }`;

/* ───────── the engine ───────── */
export class Crane {
  constructor(canvas) {
    this.canvas = canvas;
    this.time = 0;
    this.theme = THEMES.ice;
    this.text = '';
    this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!this.gl) throw new Error('WebGL 2 is not available');
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); this.setText(this.text); });
  }

  setup() {
    const gl = this.gl;
    // Bright colors need more than 8 bits; fall back to 8 where the phone cannot draw to half floats.
    this.half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('OES_texture_float_linear');
    const program = (vs, fs) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, `#version 300 es\nprecision highp float; precision highp int;\n${src}`);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      const at = {};
      return { p, at: (n) => (n in at ? at[n] : (at[n] = gl.getUniformLocation(p, n))) };
    };
    this.letter = program(LETTER_VS, LETTER_FS);
    this.sheet = program(SHEET_VS, SHEET_FS);
    this.down = program(QUAD_VS, DOWN_FS);
    this.up = program(QUAD_VS, UP_FS);
    this.final = program(QUAD_VS, FINAL_FS);
    this.data = new Float32Array(SPOTS.length * STRIDE);
    SPOTS.forEach((s, i) => this.data.set(s.data, i * STRIDE));
    this.letters = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.letters);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
    [[4, 0], [3, 4], [3, 7], [4, 10], [3, 14]].forEach(([n, at], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, at * 4);
      gl.vertexAttribDivisor(i, 1);
    });
    this.surface = gl.createVertexArray();
    gl.bindVertexArray(this.surface);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(TRIS.flat()), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 4, 0);
    this.empty = gl.createVertexArray();
    this.atlas = gl.createTexture();
    this.targets = null;
  }

  setTheme(name) {
    this.theme = colorsOf(name) ?? THEMES.ice;
  }

  // Swap the letters without touching their places. Emoji stay out of the paper: they would only be blobs.
  setText(text) {
    this.text = text;
    const gl = this.gl;
    const parts = 'Segmenter' in Intl ? [...new Intl.Segmenter().segment(text)].map((s) => s.segment) : Array.from(text);
    let run = parts.map((c) => (/\s/.test(c) ? ' ' : c)).filter((c) => c === ' ' || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{C}/u.test(c));
    if (!run.some((c) => c !== ' ')) run = ['♥'];
    run.push(' ', ' ');
    const kinds = [...new Set(run)].filter((c) => c !== ' ');
    const cols = 16, cell = 64, cv = document.createElement('canvas');
    cv.width = cv.height = cols * cell;
    const g = cv.getContext('2d');
    g.font = `600 ${cell / 1.5}px ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    kinds.slice(0, cols * cols).forEach((c, i) => g.fillText(c, ((i % cols) + 0.5) * cell, (Math.floor(i / cols) + 0.52) * cell, cell));
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const solid = run.filter((c) => c !== ' ');
    SPOTS.forEach((s, i) => {
      const c = s.data[14] < 0 ? solid[s.slot % solid.length] : run[s.slot % run.length];
      this.data[i * STRIDE + 15] = Math.max(0, kinds.indexOf(c));
      this.data[i * STRIDE + 16] = c === ' ' ? 0 : 1;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas, gl = this.gl;
    // Sharp enough for tiny letters, without asking a phone to draw more than about 3.5 million pixels.
    const ratio = Math.min(window.devicePixelRatio || 1, 3, Math.max(1, Math.sqrt(3.5e6 / Math.max(1, w * h))));
    const W = Math.max(2, Math.round(w * ratio)), H = Math.max(2, Math.round(h * ratio));
    this.ratio = ratio;
    if (this.targets && this.canvas.width === W && this.canvas.height === H) return;
    this.canvas.width = W;
    this.canvas.height = H;
    this.targets?.forEach((t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); if (t.depth) gl.deleteRenderbuffer(t.depth); });
    this.targets = [];
    for (let i = 0; i < 7; i++) {
      const tw = Math.max(1, W >> i), th = Math.max(1, H >> i), tex = gl.createTexture(), fbo = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, tw, th, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      let depth = null;
      if (i === 0) {
        depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, tw, th);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      }
      this.targets.push({ tex, fbo, w: tw, h: th, depth });
    }
  }

  // Where everything is at one moment.
  pose(t) {
    let f = 3;
    for (let i = 0; i < 3; i++) if (t < BEATS[i + 1]) { f = i + clamp((t - BEATS[i]) / (BEATS[i + 1] - BEATS[i])); break; }
    const since = Math.max(0, t - DONE), settled = ease(since / 0.9), k = soft(f / 1.7);
    // The wings open with one big beat, then breathe.
    const beat = 0.55 * Math.exp(-since * 1.5) * Math.sin(since * 6.2) * Math.min(1, since * 4);
    const pts = paper(f, 0.16 + beat + 0.1 * Math.sin(since * 2) * settled);
    const turn = (50 * soft(f - 2) + 20 * ease(since / 5.3) + 7 * Math.sin(Math.max(0, since - 5.3) * 0.4)) * (Math.PI / 180);
    const low = Math.min(...pts.map((p) => p[1]));
    const lift = mix(f < 2 ? -low * k : 1.41, 0.3, soft(f - 2)) + settled * (0.09 + 0.035 * Math.sin(since * 2 + 0.6));
    const c = Math.cos(turn), s = Math.sin(turn);
    const v = pts.map((p) => [p[0] * c - p[2] * s, p[1] + lift, p[0] * s + p[2] * c]);
    const tris = TRIS.map((tri, i) => {
      const n = cross(v, tri), l = len(n) || 1e-9;
      return [Math.abs(-0.45 * n[0] + 0.8 * n[1] + 0.42 * n[2]) / l, clamp(Math.sqrt(l / AREA0[i]), 0.5, 1.05), 0, 0];
    });
    const wide = mix(mix(0.46, 1.14, ease((t + 0.15) / 2.1)), 1.4, k) - 0.52 * Math.exp(-(((f - 1.7) / 0.4) ** 2))
      + 0.16 * Math.exp(-(((f - 2.5) / 0.22) ** 2)) - 0.12 * ease(since / 4);
    return { v, tris, k, wide, el: mix(1.45, 0.58, k), at: mix(0, 0.62, k), since };
  }

  draw() {
    if (this.lost) return;
    this.resize();
    const gl = this.gl, t = this.time, P = this.pose(t), [full, ...rest] = this.targets, { w, h } = full;
    const foc = h / 2 / Math.tan(0.25), room = Math.min(w, h * 0.88), dist = (P.wide * foc) / (room / 2);
    const sin = Math.sin(P.el), cos = Math.cos(P.el);
    const camera = (s) => {
      gl.useProgram(s.p);
      gl.uniform3fv(s.at('V'), P.v.flat());
      gl.uniform3f(s.at('eye'), 0, P.at + dist * sin, dist * cos);
      gl.uniform2f(s.at('el'), sin, cos);
      gl.uniform1f(s.at('reach'), dist);
      gl.uniform4f(s.at('view'), w, h, foc, h * 0.06);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, full.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // 1. An invisible sheet, so letters on the far side stay hidden.
    camera(this.sheet);
    gl.colorMask(false, false, false, false);
    gl.bindVertexArray(this.surface);
    gl.drawArrays(gl.TRIANGLES, 0, TRIS.length * 3);
    gl.colorMask(true, true, true, true);
    // 2. The letters, adding light.
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    camera(this.letter);
    const L = this.letter;
    gl.uniform4fv(L.at('T'), P.tris.flat());
    gl.uniform1f(L.at('time'), t);
    gl.uniform1f(L.at('fold'), P.k);
    gl.uniform1f(L.at('scale'), this.ratio);
    gl.uniform1f(L.at('cols'), 16);
    // Bands of light run from tail to head: as the crane completes, then every seven seconds.
    gl.uniform2f(L.at('bands'), t - DONE + 0.25, P.since > 2.7 ? (P.since - 2.7) % 7 : -9);
    ['deep', 'mid', 'light', 'accent'].forEach((n, i) => gl.uniform3fv(L.at(n), this.theme[i].map((x) => x / 255)));
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.bindVertexArray(this.letters);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SPOTS.length);
    gl.disable(gl.DEPTH_TEST);
    // 3. Glow: shrink the picture step by step, then add the blurry copies back up.
    gl.bindVertexArray(this.empty);
    gl.disable(gl.BLEND);
    gl.useProgram(this.down.p);
    let from = full;
    for (const to of rest) {
      this.pass(this.down, from, to);
      from = to;
    }
    gl.enable(gl.BLEND);
    gl.useProgram(this.up.p);
    for (let i = rest.length - 1; i > 0; i--) {
      gl.uniform1f(this.up.at('amount'), i > 3 ? 0.95 : 0.85);
      this.pass(this.up, rest[i], rest[i - 1]);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.final.p);
    const burst = t > DONE ? 0.75 * Math.exp(-P.since * 1.9) : 0.75 * Math.exp((t - DONE) * 3.2);
    gl.uniform1f(this.final.at('amount'), 0.55 * (1 + burst + 0.12 * Math.sin(t * 2.4)));
    gl.uniform1f(this.final.at('time'), t % 10);
    gl.uniform1i(this.final.at('tex'), 0);
    gl.uniform1i(this.final.at('glow'), 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, rest[0].tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, full.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  pass(shader, from, to) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, to.w, to.h);
    gl.uniform2f(shader.at('px'), 1 / from.w, 1 / from.h);
    gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
