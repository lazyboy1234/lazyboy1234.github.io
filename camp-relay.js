// The woodcut of assets/forest.svg as a small diorama: one round plinth of earth, carved in 3D and printed in three inks,
// standing free on whatever colour the page has. Hiker, listener and pine are lofted from the pixels they cover on that print
// ("px" below is one pixel of the 2062 x 763 sheet) and are then set down on the plinth. Metres; y = 0 is the soil.
const { PI, abs, cos, max, min, sin, sqrt } = Math;
const PRINT = { width: 2062, height: 763, focal: 2211, horizon: 504.7 };
const EYE = { y: 1.03, z: 14, aim: 1.81 }; // where that print was drawn from

const SLOPE = Math.atan2(EYE.aim - EYE.y, EYE.z);

const TAU = PI * 2;
const hypot = (a, b, c = 0) => sqrt(a * a + b * b + c * c); // a good deal faster than Math.hypot
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => add(a, b, -1);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const unit = a => scale(a, 1 / (hypot(a[0], a[1], a[2]) || 1));
const lerp = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

function seeded(seed) {
  const random = () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  return (a = 0, b = 1) => a + (b - a) * random();
}

// World point behind a pixel of the print, at a depth along the first camera's axis.
function at(x, y, depth) {
  const px = (x - PRINT.width / 2) / PRINT.focal, py = (PRINT.height / 2 - y) / PRINT.focal;
  return [px * depth, EYE.y + depth * (py * cos(SLOPE) + sin(SLOPE)), EYE.z - depth * (cos(SLOPE) - py * sin(SLOPE))];
}

// The same, on the upright plane z = const.
function upright(x, y, z) {
  const py = (PRINT.height / 2 - y) / PRINT.focal;
  return at(x, y, (EYE.z - z) / (cos(SLOPE) - py * sin(SLOPE)));
}

// Where the first camera prints a world point.
function seen(p) {
  const y = p[1] - EYE.y, z = EYE.z - p[2], depth = z * cos(SLOPE) + y * sin(SLOPE);
  return [PRINT.width / 2 + p[0] / depth * PRINT.focal, PRINT.height / 2 - (y * cos(SLOPE) - z * sin(SLOPE)) / depth * PRINT.focal];
}

// Smooth lookup through rows sorted by their first column.
function curve(rows) {
  const last = rows.length - 1;
  return x => {
    let i = 0;
    while (i < last - 1 && rows[i + 1][0] < x) i++;
    const a = rows[max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[min(last, i + 2)];
    const span = c[0] - b[0], t = clamp((x - b[0]) / span), before = c[0] - a[0] || 1, after = d[0] - b[0] || 1, found = [];
    for (let k = 1; k < b.length; k++) {
      const v = b[k], w = c[k], m0 = (w - a[k]) / before * span, m1 = (d[k] - v) / after * span;
      found.push(v + t * (m0 + t * (3 * (w - v) - 2 * m0 - m1 + t * (2 * (v - w) + m0 + m1))));
    }
    return found;
  };
}

function lattice(seed) {
  const random = seeded(seed), values = Array.from({ length: 256 }, () => random());
  return x => {
    const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f);
    return mix(values[i & 255], values[i + 1 & 255], t) * 2 - 1;
  };
}

// f made to repeat after `span`, for x from `from` to `from + span`.
const loop = (f, span = TAU, from = -PI) => x => { const t = ease(from + span * 0.86, from + span, x); return t ? mix(f(x), f(x - span), t) : f(x); };

const UPRIGHT = [[1, 0, 0], [0, -1, 0], [0, 0, 1]]; // the print's x and y, and the way to the first camera

class Carving {
  position = [];
  normal = [];
  uv = [];
  tone = [];
  index = [];

  vertex(p, n, u = 0, v = 0, tone = 0) {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.tone.push(tone);
    return this.tone.length - 1;
  }

  // A tube of rings. point(i, j) returns [x, y, z, u, v, tone]; rows climb, columns run from +x to +z.
  tube(rows, columns, point, solid = false) {
    const first = this.tone.length, start = this.index.length, grid = [];
    for (let i = 0; i <= rows; i++) {
      grid.push([]);
      for (let j = 0; j <= columns; j++) grid[i].push(point(i / rows, j / columns));
    }
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) {
      const p = grid[i][j];
      const up = sub(grid[min(rows, i + 1)][j], grid[max(0, i - 1)][j]);
      const around = sub(grid[i][j === columns ? 1 : j + 1], grid[i][j ? j - 1 : columns - 1]);
      this.vertex(p, unit(cross(up, around)), p[3], p[4], p[5]);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
      const a = first + i * (columns + 1) + j, b = a + columns + 1;
      this.index.push(a, b, a + 1, b, b + 1, a + 1);
    }
    return solid ? this.outward(first, start) : this;
  }

  // Turn a closed piece the right way out.
  outward(first, start) {
    const P = this.position, at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], count = this.tone.length - first;
    let centre = [0, 0, 0], volume = 0;
    for (let i = first; i < first + count; i++) centre = add(centre, at(i), 1 / count);
    for (let i = start; i < this.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => sub(at(this.index[i + k]), centre));
      volume += dot(a, cross(b, c));
    }
    if (volume >= 0) return this;
    for (let i = start; i < this.index.length; i += 3) [this.index[i + 1], this.index[i + 2]] = [this.index[i + 2], this.index[i + 1]];
    for (let i = first * 3; i < this.normal.length; i++) this.normal[i] *= -1;
    return this;
  }

  // A round limb through points [x, y, z, radius], tapering smoothly between them.
  limb(points, { sides = 8, steps = points.length * 4, flat = 1, tone = 0, side } = {}) {
    const path = curve(points.map((p, i) => [i, ...p]));
    const spine = Array.from({ length: steps + 1 }, (_, i) => path(i / steps * (points.length - 1)));
    let across = side;
    const frames = spine.map((p, i) => {
      const along = unit(sub(spine[min(steps, i + 1)], spine[max(0, i - 1)]));
      across ??= abs(along[1]) < 0.9 ? cross(along, [0, 1, 0]) : cross(along, [1, 0, 0]);
      across = unit(add(across, along, -dot(across, along)));
      return [across, cross(along, across)];
    });
    let length = 0;
    const lengths = spine.map((p, i) => i ? length += hypot(...sub(p, spine[i - 1])) : 0);
    return this.tube(steps, sides, (t, s) => {
      const i = Math.round(t * steps), a = s * TAU, r = max(spine[i][3], 0.0004);
      const p = add(add(spine[i], frames[i][0], cos(a) * r), frames[i][1], -sin(a) * r * flat);
      return [...p, s, lengths[i], tone];
    }, true);
  }

  // An egg with three half axes.
  orb(centre, a, b, c, rows = 10, columns = 16) {
    return this.tube(rows, columns, (t, s) => {
      const h = t * PI, r = max(sin(h), 1e-3);
      return [...add(add(add(centre, a, -cos(h)), b, r * cos(s * TAU)), c, r * sin(s * TAU)), s, t, 0];
    }, true);
  }

  // A flat disc facing a x b. put(cos, sin) returns [u, v, tone].
  disc(centre, a, b, columns, put = () => [0, 0, 0]) {
    const n = unit(cross(a, b)), first = this.vertex(centre, n, ...put(0, 0));
    for (let i = 0; i < columns; i++) {
      const c = cos(i / columns * TAU), d = sin(i / columns * TAU);
      this.vertex(add(add(centre, a, c), b, d), n, ...put(c, d));
      this.index.push(first, first + 1 + i, first + 1 + (i + 1) % columns);
    }
    return this;
  }

  rod(a, b, r = 0.01, sides = 4) {
    return this.limb([[...a, r], [...b, r]], { sides, steps: 1 });
  }

  // One stroke of the print, [x, y, depth, radius] at every bend. put(x, y, depth, radius) finds its place and wide(place)
  // the metres one pixel takes there. Seen along axes[2] it is as broad as printed; it has a ridge `flat` times as high, or none.
  stroke(line, { put, wide, axes = UPRIGHT, flat = 0, tone = 0 }) {
    const end = (p, q) => {
      const far = hypot(p[0] - q[0], p[1] - q[1]) || 1, tip = (k, w) => [p[0] + (p[0] - q[0]) / far * p[3] * k, p[1] + (p[1] - q[1]) / far * p[3] * k, p[2], p[3] * w];
      return !flat ? [tip(0.8, 0.4)] : p[3] > 1.1 ? [p, tip(0.6, 0.74), tip(1, 0.15)] : [p, tip(1, 0.3)];
    };
    const last = line.length - 1, path = [...end(line[0], line[1]).reverse(), ...line.slice(1, -1), ...end(line[last], line[last - 1])];
    let length = 0, before;
    path.forEach((p, i) => {
      const a = path[max(0, i - 1)], b = path[min(path.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1];
      const centre = put(...p), r = p[3] * wide(centre), k = 1 / (hypot(dx, dy) || 1), across = add(scale(axes[0], -dy * k), axes[1], dx * k);
      if (i) length += hypot(p[0] - a[0], p[1] - a[1]);
      const at = (s, t, n) => this.vertex(add(add(centre, across, s * r), axes[2], t * r), n, 0.5 + s / 2, length, tone);
      const ring = flat ? [at(-1, 0, unit(add(across, axes[2], -0.3), -1)), at(0, flat, axes[2]), at(1, 0, unit(add(across, axes[2], 0.3)))] : [at(-1, 0, axes[2]), at(1, 0, axes[2])];
      if (before) for (let n = 0; n < (flat ? 3 : 1); n++) {
        const m = (n + 1) % ring.length;
        this.index.push(before[n], ring[n], before[m], ring[n], ring[m], before[m]);
      }
      before = ring;
    });
    return this;
  }

  // A pointed leaf lying in the plane of `along` and `side`.
  leaf(p, along, side, width, tone = 0) {
    const n = unit(cross(along, side)), m = add(p, along, 0.42);
    const a = this.vertex(p, n, 0, 0, tone), b = this.vertex(add(m, side, width), n, 1, 0.42, tone);
    const c = this.vertex(add(p, along), n, 0, 1, tone), d = this.vertex(add(m, side, -width), n, -1, 0.42, tone);
    this.index.push(a, b, c, a, c, d);
    return this;
  }

  // As the graphics card takes it.
  data() {
    const index = new (this.tone.length > 65534 ? Uint32Array : Uint16Array)(this.index);
    return { index, position: new Float32Array(this.position), normal: new Float32Array(this.normal), uv: new Float32Array(this.uv), tone: new Float32Array(this.tone) };
  }
}

const GROUPS = 'l0 l0b l1 l1b l2 l2b l3 l3b'.split(' ');
async function strokes() {
  const response = await fetch(new URL('assets/fern-lines.bin', import.meta.url));
  if (!response.ok) throw new Error(`fern-lines.bin answered ${response.status}`);
  const data = new DataView(await response.arrayBuffer()), lines = {};
  let i = 2 + GROUPS.length * 2;
  GROUPS.forEach((name, g) => {
    lines[name] = Array.from({ length: data.getUint16(2 + g * 2, true) }, () => {
      const p = [0, 2, 4].map(k => data.getInt16(i + k, true)), point = r => [p[0] / 4, p[1] / 4, p[2] / 2, r / 8];
      const line = [point(data.getUint8(i + 6))], more = data.getUint8(i + 7);
      i += 8;
      for (let n = 0; n < more; n++, i += 4) {
        for (let k = 0; k < 3; k++) p[k] += data.getInt8(i + k);
        line.push(point(data.getUint8(i + 3)));
      }
      return line;
    });
  });
  return lines;
}

/* ---------- the press: every surface is one of three inks ---------- */
const PRESS = /* glsl */`
const vec3 INK = vec3(.099, .064, .045);
const vec3 EMBER = vec3(.886, .278, .145);
const vec3 CREAM = vec3(.957, .827, .573);

uint scramble(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  return v.x ^ (v.x >> 16u);
}
float hash(vec2 p) { return float(scramble(uvec2(ivec2(floor(p))))) / 4294967296.; }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float cut(float d) { float w = fwidth(d) * .75 + 1e-5; return smoothstep(-w, w, d); }

// Pixels of the print covered by one screen pixel, as far as the patterns care.
float coarse(vec2 p) { vec2 w = fwidth(p); return min(max(w.x, w.y), 6.); } // the clamp hides the atan seam behind the first camera
vec2 slant(vec2 i) { uint s = scramble(uvec2(ivec2(i))); return vec2(s & 65535u, s >> 16u) / 32767.5 - 1.; }
float swirl(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * (3. - 2. * f);
  return mix(mix(dot(slant(i), f), dot(slant(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
             mix(dot(slant(i + vec2(0, 1)), f - vec2(0, 1)), dot(slant(i + 1.), f - 1.), u.x), u.y);
}

// Worm-like spots about 3 px across, mean 0, deviation 1.
float grain(vec2 p) { return (swirl(p / 3.) + .6 * swirl(mat2(.8, .6, -.6, .8) * p / 1.86 + 31.)) * 4.967; }

// Reads a sheet a little harder than linear, so that a dot of the print stays a dot.
vec2 snap(vec2 p) { vec2 i = floor(p - .5) + .5, f = p - i; return i + clamp((f - .5) * 3. + .5, 0., 1.); }

// The tooth of the print itself, lifted off its open red (x), its misty inks (y) and its black (z). Mean 0; x and y have deviation 1, z runs in steps of the screen.
uniform sampler2D teeth;
vec3 bite(vec2 p, float size) { return textureLod(teeth, snap(p) / 256., log2(size) - .5).rgb * vec3(10., 8., 64.) - vec3(4., 4., 16.); }
// Below half size it doubles whenever the print shrinks by half, so it never blurs to grey, but it grows calmer.
float calm(float size, float k) { return exp2(-k * log2(max(size, 1.))); }
vec3 tooth(vec2 p, float size) {
  float level = max(0., log2(size * .5)), k = exp2(-floor(level)), f = fract(level);
  vec3 n = bite(p * k, size * k);
  return f > 0. ? mix(n, bite(p * k * .5 + 90., size * k * .5), f) / sqrt(1. - 2. * f * (1. - f)) : n;
}
// Where two inks lie on each other one of them is now and then a little stronger, in spots twice as large as the tooth.
vec3 drift(vec2 p) { return tooth(p * .5 + 40., coarse(p) * .5).y * vec3(.0217, -.0155, -.0155); }
// A cut stroke, unevenly inked.
vec3 worn(vec2 p) { return vec3(.84, .272, .161) + tooth(p, coarse(p)).y * vec3(.07, .052, .056); }
vec3 inked(vec2 p) { float size = coarse(p); return INK + min(tooth(p, size).z, 34.) * calm(size, .65) / 255. * vec3(1.05, .93, .95); }
float stipple(vec2 p, float density) {
  float size = coarse(p), n = -tooth(p, size).y, x = density * 2. - 1., e = x * x;
  float cover = smoothstep(-1.5, 1.5, n + x * (1.2533 + .33 * e + .8 * e * e * e * e));
  cover = mix(cover, clamp(density, 0., 1.), mix(.47, .68, smoothstep(.9, 2.2, size)));
  return mix(mix(cover, 0., smoothstep(.05, .01, density)), 1., smoothstep(.95, .99, density));
}

// One small dot somewhere in every cell of the sheet.
float fleck(vec2 p, float cell, float seed, float size) {
  vec2 i = floor(p / cell), q = p - (i + .15 + .7 * vec2(hash(i + seed), hash(i + seed + 50.))) * cell;
  return smoothstep(-.5, .5, (.4 + 1.3 * hash(i + seed + 90.) - length(q)) / max(size, .8)) * smoothstep(4., 2., size);
}

float rare(vec2 p, float cell, float seed, float keep, float size) { return fleck(p, cell, seed, size) * step(1. - keep, hash(floor(p / cell) + seed + 130.)); }
`;
// A surface takes along only the parts of the press it asks for: what is not there need not be compiled.
const TOOLS = PRESS.trim().split(/\n(?=[a-z])/).map(text => [new RegExp(`\\b${text.match(/^(?:const |uniform )?\w+ (\w+)/)[1]}\\b`), text]).reverse();
const pressed = fragment => TOOLS.reduce((text, [name, tool]) => name.test(text) ? `${tool}\n${text}` : text, fragment);

const VERTEX = /* glsl */`
attribute float tone;
varying vec2 vPrint;
varying vec3 vWorld, vFacing;
varying float vTone;
void main() {
  mat4 model = modelMatrix;
  vec4 world = model * vec4(position, 1.);
  vWorld = world.xyz;
  vFacing = mat3(model) * normal;
  vPrint = uv;
  vTone = tone;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const INPUTS = /* glsl */`
varying vec2 vPrint;
varying vec3 vWorld, vFacing;
varying float vTone;
`;

/* ---------- the diorama in numbers ---------- */

const FERNS = [ // x, z, size, fronds
  [0.3, 1.2, 0.95, 5], [1.8, 1.42, 1.25, 6], [2.35, 0.5, 1.05, 5], [-0.7, 2.25, 0.62, 5], [-2.3, 1.05, 0.7, 4], [2.3, -0.95, 1.05, 5], [0.1, -2.25, 1.1, 5], [-1.3, -2.0, 0.9, 5], [1.2, 2.35, 0.7, 4]];
const T3 = [ // the pine: y, left edge, right edge on the print
  [-400, 1786, 2004], [-150, 1762, 2006], [0, 1749, 1990], [120, 1742.5, 1965], [150, 1736.5, 1961.5], [175, 1731.5, 1958], [220, 1727.5, 1951], [250, 1722.5, 1947.5], [290, 1718, 1942.5], [322, 1715, 1938.5],
  [345, 1714, 1936.5], [365, 1713.5, 1936.5], [400, 1705, 1937], [435, 1693, 1937], [475, 1680.5, 1949], [500, 1672.6, 1957], [535, 1662, 1972], [570, 1650, 1984], [594, 1640, 1992], [615, 1626, 2003], [640, 1604, 2020], [665, 1580, 2036], [685, 1552, 2058], [704, 1518, 2090]];
const TOP = -22; // the row where it is sawn off
const DEPTH = 11.5;

/* ---------- what the carving and the inks both have to know ---------- */

const px = depth => depth / PRINT.focal, M = px(EYE.z);
// From the print to the plinth: the hiker grows evenly, the pine and what hides behind it are drawn together.
const HIKER = [-1.5, 0, 0.12], TALL = 1.35, held = p => add(HIKER, p, TALL);
const PINE = [1.12, 0, 0.42], SPAN = [0.62, 1.3, 0.8], planted = p => [PINE[0] + (p[0] - 4.16) * SPAN[0], p[1] * SPAN[1], PINE[2] + (p[2] - 2.5) * SPAN[2]];
const RIM = 2.95, UNDER = -0.66; // how far the plinth reaches out and down
// The radio tower, in rows of the print again.
const MAST = [-2.02, 0, -0.62], step = 0.0127, mast = (u, y, w = 0) => {
  const c = cos(0.4), s = sin(0.4);
  return [MAST[0] + (u * c + w * s) * step, (371 - y) * step, MAST[2] + (w * c - u * s) * step];
};
// The flashlight: a flat wedge from the side, a cone in the round.
const lens = upright(1057.5, 480, -0.13), shine = unit(sub(at(566, 474, 13.06), lens)), level = unit(cross(shine, [0, 1, 0])), lofty = cross(level, shine);
const glass = held(lens), girth4 = [0.19, 0.235], source = add(glass, shine, -0.2), throwing = 3.1; // half width and half height for every metre it travels
const SKIN = 1.24; // the cone is this much wider than the light, to leave room for the hairlines
// The dish of the listener, and where its neck holds it.
const hub = upright(1434, 232, 1.25), look = unit([-0.62, -0.1, 0.78]), socket = add(hub, look, -0.17), DISH = 1.2;
const neck = planted(socket), poise = add([0, 0, 0], look, 0.17 * DISH);
const chest = held(upright(1108, 428, 0.02));

/* ---------- the carving ---------- */

// Every number of the scene, by the name of its mesh. It needs no page, so a worker does it while the shaders compile.
// breathe: awaited between the steps, for a page that has to do this itself and wants to scroll and answer in the meantime.
async function carve(breathe = () => {}) {
  const ground = () => 0, lines = await strokes(), carved = {}, start = () => new Carving();
  const place = (name, carving, more) => carved[name] = { ...carving.data(), ...more };
  // Set a finished piece down where it belongs; k: how much it was stretched.
  const settle = (carving, move, k = [1, 1, 1]) => {
    const { position: p, normal: n } = carving;
    for (let i = 0; i < p.length; i += 3) {
      [p[i], p[i + 1], p[i + 2]] = move([p[i], p[i + 1], p[i + 2]]);
      [n[i], n[i + 1], n[i + 2]] = unit([n[i] / k[0], n[i + 1] / k[1], n[i + 2] / k[2]]);
    }
    return carving;
  };

  /* the plinth: a round of earth, cut away below */
  const soil = start(), wave = lattice(5), crag = loop(a => 0.5 * wave(a * 2.6 + 40) + 0.32 * wave(a * 7 + 11) + 0.18 * wave(a * 19 + 5));
  const PROFILE = curve([[0, 0.02, UNDER], [1, 1.9, UNDER], [2, 2.6, UNDER + 0.01], [3, 2.76, UNDER + 0.05], [4, 2.82, UNDER + 0.13], [5, 2.86, UNDER + 0.24], [6, 2.89, -0.26], [7, 2.94, -0.13], [8, 2.97, -0.05], [9, 2.95, -0.006], [10, 2.86, 0.006], [11, 2.5, 0], [12, 1.7, 0], [13, 0.8, 0], [14, 0.02, 0]]);
  const relief = (x, z) => 0.016 * wave(x * 1.7 + z * 2.3) + 0.012 * wave(x * 4.1 - z * 3.3 + 9) - 0.022;
  soil.tube(30, 96, (t, j) => {
    const i = t * 14, a = j * TAU, turn = a > PI ? a - TAU : a, [r, y] = PROFILE(i), side = ease(0.5, 3, i) * ease(9.4, 8, i), low = ease(8, 2, i);
    const R = r * (1 + 0.012 * crag(turn) * ease(12, 9, i)) + side * low * (0.07 * crag(turn + i * 0.05) + 0.03 * sin(i * 5.2 + 3 * crag(turn)));
    const x = cos(a) * R, z = sin(a) * R;
    return [x, y + (i > 9.4 ? relief(x, z) * ease(9.4, 10.5, i) : side * low * 0.05 * crag(turn * 1 + 2)), z, turn, y, ease(9, 9.5, i)];
  }, true);
  place('plinth', soil);
  await breathe();

  /* the pine */
  const rows = T3, row = curve(rows), rough = lattice(357), knots = loop(j => 0.012 * rough(j * 26 + 3), 1, 0);
  let kept; // a whole ring asks for the same row
  const t3 = { size: px(DEPTH), row, axis(y) {
    if (kept?.y === y) return kept;
    const [l, r] = row(y), centre = at((l + r) / 2, y, DEPTH);
    return kept = { y, centre, half: (r - l) / 2, camera: Math.atan2(-centre[0], EYE.z - centre[2]) };
  }, surface(y, facing, lift = 0) { // a point on the bark, or `lift` metres off it. Angle 0 faces +z and grows to the right of the print.
    const { centre, half, camera } = t3.axis(y), a = PI / 2 - facing, j = (a / TAU + 2) % 1, low = ease(520, 690, y);
    const lobes = 1 + low * 0.2 * sin(a * 3 + 1.1) * abs(sin(a + camera)) + knots(j) + 0.008 * loop(t => rough(y * 0.03 + t * 40), 1, 0)(j);
    const radius = half * px(DEPTH) * cos(camera) * lobes + lift; // a trunk off the axis prints wider than it is
    return [centre[0] + cos(a) * radius, centre[1], centre[2] + sin(a) * radius];
  } };
  const pine = start(), HIGH = 60;
  pine.tube(HIGH + 1, 44, (t, j) => {
    const i = Math.round(t * (HIGH + 1)) - 1, u = max(0, i) / HIGH, y = mix(704, TOP, u * u * 0.6 + u * 0.4), facing = PI / 2 - j * TAU, p = t3.surface(y, facing), [sx, sy] = seen(p), [l, r] = row(sy);
    if (i < 0) p[1] -= 0.1;
    return [...p, (2 * sx - l - r) / (r - l), sy, facing - t3.axis(y).camera];
  });
  settle(pine, planted, SPAN);
  place('pine', pine, { rise: Float32Array.from(pine.tone, (_, i) => pine.position[i * 3 + 1]) }); // metres above the soil
  // Sawn off flat, with a few snapped boughs. tone: how far from the heart, 2 and more for bark; u: round it.
  const cap = start(), crown = t3.axis(TOP).centre, heart = cap.vertex(crown, [0, 1, 0], 0, 0, 0);
  for (let i = 0; i <= 44; i++) {
    const p = t3.surface(TOP, PI / 2 - i / 44 * TAU);
    cap.vertex([p[0], crown[1], p[2]], [0, 1, 0], i / 44, 0, 1);
    if (i) cap.index.push(heart, heart + 1 + i, heart + i);
  }
  settle(cap, planted);
  for (const [y, facing, long, thick, lift] of [[40, 1.35, 0.34, 0.085, 0.2], [128, -1.5, 0.3, 0.07, 0.16], [10, -0.5, 0.2, 0.075, 0.1], [215, 1.7, 0.2, 0.06, 0.1], [90, 2.9, 0.34, 0.08, 0.2]]) {
    const a = planted(t3.surface(y, facing, -0.05)), out = unit([sin(facing), lift, cos(facing)]), b = add(a, out, long), up = unit(add([0, 1, 0], out, -out[1])), from = cap.tone.length;
    cap.limb([[...a, thick * 1.5], [...add(a, out, long * 0.4), thick * 1.05], [...b, thick * 0.9]], { sides: 9, steps: 4, tone: 2 });
    for (let i = from; i < cap.tone.length; i++) cap.tone[i] = 2 + cap.uv[i * 2 + 1];
    cap.disc(add(b, out, 0.001), scale(cross(up, out), thick * 0.92), scale(up, thick * 0.92), 9, (c, d) => [Math.atan2(d, c) / TAU, 0, hypot(c, d) * 0.7]);
  }
  place('cap', cap);
  await breathe();

  /* the radio tower: a square lattice standing corner-on */
  const steel = start(), corners = [[-1, 0], [0, -1], [1, 0], [0, 1]];
  const lattice4 = (levels, half, leg, brace) => levels.forEach(([y, bar], i) => corners.forEach(([u, w], k) => {
    const [u2, w2] = corners[(k + 1) % 4], h = half(y), p = mast(u * h, y, w * h), q = mast(u2 * h, y, w2 * h);
    if (bar) steel.rod(p, q, bar * step * 1.25);
    if (!i) return;
    const [above] = levels[i - 1], g = half(above), a = mast(u * g, above, w * g), b = mast(u2 * g, above, w2 * g);
    steel.rod(a, p, leg * step * 1.25).rod(a, q, brace * step * 1.4).rod(b, p, brace * step * 1.4);
  }));
  lattice4([[222, 0.55], [243, 0.55], [262, 0.55], [285, 0.85], [311.4, 0.85], [338.3, 0.85], [372, 0]], y => 10.3 + (y - 240) * 0.13, 1.35, 0.68);
  lattice4([[150, 0], [162, 0.4], [175, 0.4], [188, 0.45], [200, 0.5], [212, 0.4]], y => 0.9 + (y - 150) * 0.118, 0.95, 0.5);
  steel.limb([[...mast(0, 158), 1.6 * step], [...mast(0, 136), 1.5 * step], [...mast(0, 134), 1.2 * step], [...mast(0, 121), 1.1 * step]], { sides: 6, steps: 6 });
  for (const [y, r] of [[212.3, 1], [220.3, 1.45]]) for (let i = 0; i < 14; i++) { // the open platform
    const a = i / 14 * TAU, b = (i + 1) / 14 * TAU;
    steel.rod(mast(cos(a) * 18.6, y, sin(a) * 18.6), mast(cos(b) * 18.6, y, sin(b) * 18.6), r * step);
  }
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * TAU; steel.rod(mast(cos(a) * 18.6, 212.3, sin(a) * 18.6), mast(cos(a) * 18.6, 220.3, sin(a) * 18.6), 0.5 * step); }
  for (const [u, w] of corners) {
    for (const r of [19.5, 25.6]) steel.rod(mast(u * r, 202.7, w * r), mast(u * r, 228.5, w * r), 1.1 * step);
    steel.rod(mast(u * 7.5, 220.3, w * 7.5), mast(u * 19.5, 220.3, w * 19.5), 0.6 * step);
    for (const y of [206, 215.5, 225.7]) steel.rod(mast(u * 19.5, y, w * 19.5), mast(u * 25.6, y, w * 25.6), 0.5 * step);
  }
  steel.orb(mast(-12, 181.9), scale([0, 1, 0], 11 * step), scale([0.9, 0, 0.4], 4.4 * step), scale([-0.4, 0, 0.9], 10 * step), 8, 12);
  steel.rod(mast(-9, 186), mast(-3, 185), 0.8 * step).rod(mast(11, 176), mast(11, 203), 0.9 * step).rod(mast(11, 200), mast(5, 200), 0.7 * step);
  place('tower', steel);
  await breathe();

  /* what grows and lies on the plinth */
  const tilt = (out, rise, roll) => { // axes that lay a frond along [x, y] in the plane of `out` and up, rolled about its own length
    const side = cross(out, [0, 1, 0]), along = add(scale(out, cos(rise)), [0, 1, 0], sin(rise)), over = add(scale(out, -sin(rise)), [0, 1, 0], cos(rise));
    return [along, add(scale(over, cos(roll)), side, sin(roll)), add(scale(side, cos(roll)), over, -sin(roll))];
  };
  const ferns = start();
  const frond = (name, axes, size, tone, lift, root) => {
    const put = (x, y, d) => add(add(add(root, axes[0], x * size), axes[1], y * size), axes[2], (d + lift) * size);
    for (const line of lines[name]) ferns.stroke(line, { put, wide: () => size, axes, tone });
  };
  const pick = seeded(90);
  FERNS.forEach(([x, z, size, count], n) => {
    for (let k = 0; k < count; k++) {
      const a = (k + pick(-0.25, 0.25)) / count * TAU + n, axes = tilt([cos(a), 0, sin(a)], pick(0.45, 1.05), pick(0.5, 1.1) * (k & 1 ? 1 : -1)), s = size * pick(0.8, 1.1) * M, name = `l${(k + n) % 4}`;
      frond(name + 'b', axes, s, 2, 0, [x, -0.01, z]);
      frond(name, axes, s, 1, 3, [x, -0.01, z]);
    }
  });
  const sow = seeded(512), away = (x, z) => min(hypot(x - PINE[0], z - PINE[2]) - 0.62, hypot(x - MAST[0], z - MAST[2]) - 0.4);
  for (let i = 0; i < 120; i++) { // ragged grass along the brim
    const a = sow(0, TAU), r = RIM - sow(0.02, 0.35) - (sow() < 0.3 ? sow(0, 1.6) : 0), x = cos(a) * r, z = sin(a) * r;
    if (away(x, z) < 0) continue;
    for (let k = 0; k < 4; k++) {
      const turn = sow(0, TAU), lean = sow(0.3, 1.1), tall = sow(0.05, 0.14), d = [cos(turn), 0, sin(turn)];
      ferns.leaf([x + d[0] * 0.02, -0.02, z + d[2] * 0.02], [d[0] * lean * tall, tall, d[2] * lean * tall], [d[2], 0, -d[0]], sow(0.008, 0.016), 1);
    }
  }
  place('ferns', ferns);
  const stones = start();
  for (let i = 0; i < 26; i++) {
    const a = sow(0, TAU), r = sow(1.2, RIM - 0.14), s = sow(0.03, 0.1), x = cos(a) * r, z = sin(a) * r, t = sow(0, 3);
    if (away(x, z) > s) stones.orb([x, s * 0.2, z], [0, s * 0.62, 0], scale([cos(t), 0, sin(t)], s * 1.3), scale([-sin(t), 0, cos(t)], s * 0.9), 5, 8);
  }
  place('stones', stones);
  await breathe();

  const inset = (px, wide) => sqrt(1 - (1 - px / wide) ** 2); // how far a wall `wide` pixels across has turned away `px` inside its edge
  await breathe();
  const beast = start();
  const torso = curve([ // print x: centre y, half height, depth, how much slimmer than tall
    [1462, 243, 21, 1.12, 0.9], [1482, 242, 22, 1.13, 0.9], [1500, 241, 18, 1.14, 0.9], [1526, 238.5, 14.5, 1.15, 0.9], [1552, 236.5, 15, 1.15, 0.88], [1580, 236, 22, 1.12, 0.8], [1598, 238, 36, 1.08, 0.7],
    [1613, 243, 52, 1.05, 0.62], [1632, 252, 76, 1.02, 0.56], [1660, 251, 87, 1, 0.52], [1676, 249.8, 90, 0.95, 0.49], [1700, 250, 92, 0.86, 0.46], [1750, 245, 87, 0.62, 0.44], [1800, 230, 67, 0.38, 0.46],
    [1850, 219, 45, 0.14, 0.52], [1890, 224, 36, -0.06, 0.66], [1922, 240, 33, -0.2, 0.8], [1942, 256, 24, -0.28, 0.85], [1954, 268, 12, -0.32, 0.9], [1960, 274, 2, -0.34, 0.9]]);
  beast.tube(50, 20, (t, j) => {
    const x = mix(1462, 1960, t), [y, tall, z, slim] = torso(x), before = torso(max(1462, x - 6)), after = torso(min(1960, x + 6));
    const c = upright(x, y, z), k = (EYE.z - z) / PRINT.focal, a = j * TAU, h = max(tall, 0.5) * k;
    const run = unit([12 * k, 0, after[2] - before[2]]), out = [-run[2], 0, run[0]];
    const ridge = 1 + (0.03 + 0.045 * sin(x * 0.42)) * max(0, sin(a)) ** 12 * ease(1735, 1790, x), waist = (1 - 0.42 * max(0, sin(a)) ** 2) * (1 + 0.035 * sin((x - 14 * sin(a)) * 0.56) * ease(1740, 1780, x) * ease(1880, 1840, x));
    return [...add(add(c, out, cos(a) * h * slim * waist), [0, 1, 0], sin(a) * h * ridge), 10 + j * 6, x * 0.006, inset(mix(4.5, 8, ease(20, 70, tall)), max(tall, 9))];
  }, true);
  await breathe();
  beast.orb(upright(1462, 243, 1.12), [0.085, 0, 0], [0, 0.119, 0], [0, 0, 0.09], 8, 20); // the round end of the neck, seen when the dish turns away
  const reach = (rows, options) => beast.limb(rows.map(([x, y, z, r]) => [...upright(x, y, z), r * (EYE.z - z) / PRINT.focal]), options);
  const toes = (x, z, heading, size) => { // splayed claws flat on the ground
    const on = (a, far, lift) => { const X = x + cos(heading + a) * far, Z = z + sin(heading + a) * far; return [X, ground(X, Z) + lift, Z]; };
    for (const [a, far] of [[-0.62, 0.9], [0, 1.1], [0.6, 0.92], [PI - 0.2, 0.45]]) {
      beast.limb([[...on(a, 0.02, size * 0.34), size * 0.24], [...on(a, size * far * 0.55, size * 0.26), size * 0.15], [...on(a, size * far * 1.05, size * 0.12), size * 0.1], [...on(a, size * far * 1.5, 0.006), 0.004]], { sides: 7, steps: 9, tone: 0.5 });
    }
  };
  const stand4 = (x, y, z) => { const p = upright(x, y, z); return [p[0], ground(p[0], p[2]), p[2]]; };
  const step1 = stand4(1666, 640, 0.76);
  beast.limb([
    ...[[1650, 232, 0.98, 30], [1634, 290, 0.94, 26], [1636, 332, 0.9, 20], [1643, 362, 0.88, 16], [1649, 412, 0.85, 13.5], [1655, 480, 0.82, 12.5], [1660, 550, 0.79, 13]].map(([x, y, z, r]) => [...upright(x, y, z), r * (EYE.z - z) / PRINT.focal]),
    [step1[0], step1[1] + 0.2, step1[2], 0.075], [step1[0] - 0.01, step1[1] + 0.07, step1[2] + 0.02, 0.066]], { sides: 10, steps: 24, tone: inset(5, 15) });
  toes(step1[0], step1[2] + 0.02, PI * 0.72, 0.19);
  // hind legs: thigh forward, hock back
  const hind = (rows, foot, heading, size) => {
    const p = [foot[0], ground(foot[0], foot[1]), foot[1]];
    beast.limb([...rows.map(([x, y, z, r]) => [...upright(x, y, z), r * (EYE.z - z) / PRINT.focal]), [p[0], p[1] + 0.22, p[2] - 0.04, 0.066], [p[0], p[1] + 0.07, p[2], 0.062]], { sides: 10, steps: 26, tone: inset(5, 15) });
    toes(p[0], p[2], heading, size);
  };
  await breathe();
  hind([[1900, 226, -0.1, 8], [1912, 244, -0.08, 33], [1943, 281, 0.04, 25.5], [1970, 314, 0.16, 19], [1991.5, 352, 0.24, 18.5], [2009.5, 398, 0.22, 16.5], [2014.5, 450, 0.12, 14.5], [2014, 520, 0.06, 11]], [6.08, 0.02], PI * 0.62, 0.2);
  hind([[1890, 232, -0.16, 8], [1902, 252, -0.22, 31], [1928, 300, -0.5, 24], [1951, 352, -0.86, 21], [1963, 408, -1.16, 20], [1970, 462, -1.36, 15], [1968, 520, -1.5, 11]], [6.42, -1.58], PI * 0.8, 0.2);

  await breathe();
  for (let i = 0; i < beast.position.length; i += 3) { // soles are flat
    const [x, y, z] = beast.position.slice(i, i + 3);
    if (y < ground(x, z) + 0.1) beast.position[i + 1] = max(y, 0 + 0.001);
  }

  // The hand. Fingers are drawn on the print and then laid on the bark, one radius off it.
  const rest3 = (x, y, lift) => {
    let row = y, facing = 0, p;
    for (let i = 0; i < 5; i++) {
      let a = -1.62, b = 1.5;
      for (let k = 0; k < 18; k++) { facing = (a + b) / 2; p = t3.surface(row, facing, lift); if (seen(p)[0] < x) a = facing; else b = facing; }
      row += y - seen(p)[1];
    }
    return { p, row, facing };
  };
  await breathe();
  const claws = start(), grip = px(11), palm = t3.surface(414, -2.64, 0.06);
  const finger = (line, radii, from) => {
    const n = line.length - 1, trace = curve(line.map(([x, y], i) => [i / n, x, y])), r = curve(radii.map((w, i) => [i / (radii.length - 1), w])), rows = [], edge = [], under = [];
    const first = rest3(...trace(0), 0.05), lead = 4;
    for (let i = 0; i < lead; i++) { const t = i / lead, w = mix(from[2], r(0)[0], t) * grip; rows.push([...t3.surface(mix(from[0], first.row, t), mix(from[1], first.facing, t), w + 0.005), w]); }
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, [x, y] = trace(t), w = r(t)[0], a = trace(max(0, t - 0.03)), b = trace(min(1, t + 0.03)), d = hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / d, dy = (b[1] - a[1]) / d;
      const { p } = rest3(x - dy * w * 0.8, y + dx * w * 0.8, w * grip + 0.004);
      rows.push([...p, w * grip]);
      const near = unit(sub([0, EYE.y, EYE.z], p)), put = (up, out, r) => [...add(add(p, [dy, dx, 0], up * w * grip), near, out * w * grip), r * grip];
      edge.push(put(0.8, 0.82, min(2.5, 0.3 * w + 0.35) * mix(1, 0.45, ease(0.65, 1, t))));
      if (i > 2 && i < 14) under.push(put(0.1, 0.95, 0.95));
    }
    claws.limb(rows, { sides: 8, steps: rows.length * 1.5 | 0 });
    claws.limb(edge, { sides: 6, steps: edge.length * 1.5 | 0, tone: 3 }); // the cut along its upper side
    claws.limb(under, { sides: 5, steps: under.length * 1.5 | 0, tone: 4 }); // and a broken one below it
  };
  finger([[1693, 400], [1704, 372], [1717, 342], [1735, 320], [1748, 307], [1770, 304], [1793, 300], [1810, 309], [1821, 316]], [7, 7.5, 8.5, 8.5, 9.5, 8, 8.5, 5, 1.2], [404, -2.55, 7]);
  await breathe();
  finger([[1692, 418], [1699, 396], [1712, 366], [1735, 351], [1757, 337], [1785, 343], [1801, 342], [1818, 352], [1837, 366]], [7, 7.5, 8.5, 8.5, 10, 8.5, 9, 5.5, 1.2], [420, -2.58, 7]);
  await breathe();
  finger([[1694, 432], [1699, 410], [1717, 385], [1752, 372], [1770, 378], [1793, 377], [1806, 388], [1816, 398]], [7, 8, 9, 10, 8.5, 9, 5, 1.2], [434, -2.58, 7]);
  await breathe();
  claws.limb([[388, 0.02], [402, 0.034], [418, 0.036], [434, 0.034], [448, 0.024], [464, 0.013], [480, 0.004]].map(([y, r]) => [...t3.surface(y, t3.axis(y).camera - 1.6, r + 0.0005), r]), { sides: 12, steps: 24 }); // the edge of the hand, where they all meet
  claws.limb([[...t3.surface(424, -2.66, 0.052), 0.047], [...t3.surface(452, -2.75, 0.046), 0.042], [...t3.surface(462, -3.1, 0.044), 0.04], [...t3.surface(454, -3.42, 0.037), 0.026], [...t3.surface(446, -3.6, 0.018), 0.004]], { sides: 10, steps: 24 });
  for (const [y, facing, a, b] of [[396, -2.65, 0.064, 0.04], [416, -2.7, 0.074, 0.045], [434, -2.72, 0.06, 0.04]]) {
    const out = unit(sub(t3.surface(y, facing, 1), t3.surface(y, facing))), round = unit(cross([0, 1, 0], out));
    claws.orb(t3.surface(y, facing, b + 0.006), scale([0, 1, 0], a), scale(round, 0.09), scale(out, b), 10, 16);
  }
  await breathe();
  for (let i = 0; i < claws.position.length; i += 3) { // skin gives way, bark does not
    const p = claws.position.slice(i, i + 3), row = PRINT.horizon + (EYE.y - p[1]) / t3.size, { centre } = t3.axis(row), out = [p[0] - centre[0], 0, p[2] - centre[2]];
    const bare = t3.surface(row, Math.atan2(out[0], out[2]), 0.003), short = hypot(bare[0] - centre[0], bare[2] - centre[2]) / hypot(...out);
    if (short > 1) { claws.position[i] = centre[0] + out[0] * short; claws.position[i + 2] = centre[2] + out[2] * short; }
  }
  reach([[1706, 214, 0.94, 10], [1702, 238, 1.02, 36], [1693, 292, 1.22, 33], [1693, 332, 1.42, 28], [1702, 366, 1.6, 20], [1713, 396, 1.74, 15.5]], { sides: 10, steps: 24, tone: -1 });
  beast.limb([[...upright(1713, 396, 1.74), 15.5 * 12.26 / PRINT.focal], [...add(upright(1712, 408, 1.86), [0, 0, 0]), 0.082], [...palm, 0.06]], { sides: 10, steps: 12, tone: -1 });

  await breathe();
  const swayed = ({ position }, weight) => ({ sway: Float32Array.from({ length: position.length / 3 }, (_, i) => weight([position[i * 3], position[i * 3 + 1], position[i * 3 + 2]])) });
  const still = p => ease(0.5, 1.7, p[1]) * ease(0.12, 0.75, hypot(...sub(p, palm)));
  const swayBeast = swayed(beast, still), swayClaws = swayed(claws, () => 0);
  // The hind legs are drawn in, so that all of it stands on the plinth.
  settle(beast, ([x, y, z]) => planted([x > 4.3 ? 4.3 + (x - 4.3) * 0.62 : x, y, z < 0.9 ? 0.9 + (z - 0.9) * 0.45 : z]), SPAN);
  place('beast', beast, swayBeast);
  place('claws', settle(claws, planted, SPAN), swayClaws);

  // The dish: its outline is the print's, thrown on a plane that looks left past the camera.
  const OVAL = [43, 44.5, 46.5, 50.5, 56.5, 63.5, 72.5, 84.5, 92.5, 88, 76, 66, 56.5, 49.5, 45, 42, 39.5, 38, 37, 36.5, 37, 37.5, 38.5, 40.5, 43, 46.5, 50.5, 56.5, 63, 71, 77.5, 82.5, 86, 86, 83, 77, 71, 65, 59.5, 53.5, 49, 45.5, 43, 41, 39.5, 39, 39.7, 41.2];
  const oval = curve([...OVAL.slice(-3).map((r, i) => [i - 3, r]), ...OVAL.map((r, i) => [i, r]), ...OVAL.slice(0, 4).map((r, i) => [48 + i, r])]);
  const eye = [0, EYE.y, EYE.z];
  await breathe();
  const dish = start();
  dish.tube(26, 48, (t, j) => {
    const front = t < 0.5, rho = max(front ? t * 2 : 2 - t * 2, 0.002), a = j * TAU, [r] = oval(j * 48);
    const ray = sub(upright(1434 + cos(a) * r * rho, 232 + sin(a) * r * rho, 1.25), eye), p = add(eye, ray, dot(sub(hub, eye), look) / dot(ray, look));
    const deep = front ? 0.1 * (1 - rho * rho) * ease(1, 0.9, rho) + 0.008 : 0.02 + 0.18 * (1 - rho * rho);
    return [...sub(add(p, look, -deep), hub), j, front ? rho : 2 - rho, 0];
  }, true);
  settle(dish, p => scale(p, DISH));
  place('dish', dish, swayed(dish, () => 1));
  const eyes = start(), wide4 = unit(cross([0, 1, 0], look)), high4 = cross(look, wide4);
  for (const [x, y] of [[1417, 245], [1453, 228]]) {
    const ray = sub(upright(x, y, 1.25), eye), p = scale(add(sub(add(eye, ray, dot(sub(hub, eye), look) / dot(ray, look)), hub), look, -0.045), DISH), from = eyes.tone.length;
    eyes.disc(p, scale(wide4, 0.17), scale(high4, 0.17), 20, (c, d) => [c, d, 0]);
  }
  place('eyes', eyes, swayed(eyes, () => 1));

  /* the hiker: every part is lofted from its outline on the print */
  await breathe();
  const FINE = 0.42, WIDE = 0.55; // the print's own outline needs no more
  const hiker = start(), BLANK = [1250, 395]; // a spot of plain ink on the sheet
  const squircle = (a, k) => [Math.sign(cos(a)) * abs(cos(a)) ** (2 / k), Math.sign(sin(a)) * abs(sin(a)) ** (2 / k)];
  // skin(x, y, z, facing) -> where a point reads the sheet when seen from the front, and across when seen from the side.
  const wear = (skin, build) => {
    const from = hiker.tone.length;
    build();
    for (let i = from; i < hiker.tone.length; i++) {
      const p = hiker.position.slice(i * 3, i * 3 + 3), [u, v, w] = hiker.tone[i] < 0 ? [...BLANK, BLANK[0]] : skin(...seen(p), p[2], hiker.normal[i * 3]);
      hiker.uv[i * 2] = u; hiker.uv[i * 2 + 1] = v; hiker.tone[i] = w;
    }
  };
  // Sections along a part: x, y and x, y of its two edges on the print, half its depth, its middle plane.
  const loft = (rows, { steps = rows.length * 5, sides = 32, square = 2, hollow = 0, shape } = {}) => {
    const path = curve(rows.map((r, i) => [i, ...r, ...r.length < 6 ? [0] : []])), n = (steps = Math.ceil(steps * FINE)) + 4;
    sides = Math.ceil(sides * WIDE / 2) * 2;
    hiker.tube(n, sides, (t, j) => {
      const i = Math.round(t * n), k = clamp((i - 2) / steps), a = j * TAU, shut = i && i < n ? 1 : 0.02;
      const [xl, yl, xr, yr, h, z0] = path(k * (rows.length - 1)), [c, d] = squircle(a, square);
      let q = [mix(xl, xr, (1 + c * shut) / 2), mix(yl, yr, (1 + c * shut) / 2), z0 + h * d * shut];
      if (shape) q = shape(q, k, a, d * shut, c, shut < 1);
      if (!i) q[0] += hollow;
      return [...upright(...q), 0, 0, i < 2 || i > n - 2 ? -1 : 0];
    }, true);
  };
  const flat = (x, w = 1, z0 = 0) => (u, v, z) => [u, v, x + (z - z0) / M * w];

  const COAT = [ // hem to collar
    [1092, 560, 1206.5, 551.5, 0.26], [1102, 543, 1199.5, 541, 0.25], [1112, 526, 1193, 525, 0.225], [1119, 511, 1188, 511, 0.2], [1115.5, 498, 1186.5, 495, 0.2], [1104, 479, 1182, 478, 0.2],
    [1100.2, 463, 1179.5, 463, 0.21], [1099.2, 448, 1175.5, 451.5, 0.22], [1104, 437, 1168.5, 440.6, 0.21], [1108, 428, 1155, 432.6, 0.16], [1112, 420, 1142, 427, 0.1], [1116, 412, 1136, 419, 0.07]];
  const coat = curve(COAT.map((r, i) => [i, ...r]));
  // Cloth over a thigh hangs boxier than a body: how far out the coat lies at c, from -1 at its front edge to 1 at its back.
  const swell = (c, row) => { const k = mix(3.4, 2, ease(0, 2.4, row)); return max(1 - abs(c) ** k, 0) ** (1 / k); };
  const front4 = (x, y) => { // how far out the coat's near side lies at a print pixel
    let a = 0, b = COAT.length - 1;
    for (let i = 0; i < 20; i++) { const m = (a + b) / 2, [xl, yl, xr, yr] = coat(m); if (mix(yl, yr, (x - xl) / (xr - xl)) > y) a = m; else b = m; }
    const [xl, , xr, , h] = coat(a);
    return h * swell(clamp((x - xl) / (xr - xl) * 2 - 1, -0.97, 0.97), a);
  };
  const hem = curve([[1080, 561], [1092, 561], [1100, 560.8], [1110, 561.7], [1116, 562.8], [1120, 564.2], [1125, 566.2], [1130, 568.6], [1135, 571.2], [1140, 574.2], [1145, 576.8], [1150, 578.4], [1155, 578.8], [1160, 578], [1170, 576.6], [1180, 574.8], [1188, 571.9], [1195.6, 570], [1197.2, 561.6], [1201, 558.6], [1206.5, 551.7], [1220, 551.7]]);
  const tails = curve([[1080, 561], [1092, 561], [1110, 561.5], [1130, 567], [1150, 574], [1165, 574.5], [1185, 570], [1198, 562], [1206.5, 551.7], [1220, 551.7]]); // the same behind
  // The bare coat is kept beside the figure on the sheet, 180 px right and 36 px up.
  await breathe();
  wear((x, y, z, n) => [x + 180, y - 36, (n < 0 ? 1130 : 1160) + 180 + z / M], () => loft(COAT, {
    steps: 64, sides: 74,
    shape: ([x, y, z], k, a, d, c, shut) => {
      const row = k * (COAT.length - 1), low = ease(0.22, 0, k), base = mix(560, 551.5, clamp((x - 1092) / 114.5));
      const bell = shut ? 1 : swell(c, row) / max(abs(d), 1e-3);
      return [x, y + (shut ? (k ? 0 : -3) : ((d > 0 ? hem : tails)(x)[0] - base) * ease(0.1, 0, k)), z * bell * (1 + low * 0.07 * sin(a * 7 + 0.6))];
    },
  }));
  await breathe();
  for (const hand of [1, -1]) { // collar points
    wear((x, y) => [x + 180, y - 36, x + 180], () => loft([[1093, 447, 1099, 437, 0.008, 0.052 * hand], [1098, 452, 1104, 439, 0.016, 0.068 * hand], [1106, 457, 1112, 440, 0.016, 0.09 * hand], [1113, 458, 1118, 442, 0.01, 0.1 * hand]], { sides: 12 }));
  }
  wear(flat(1106), () => hiker.orb(upright(1113, 438, 0), [0.058, 0, 0], [0, 0.07, 0], [0, 0, 0.062], 8, 12));

  await breathe();
  wear(flat(1124), () => loft([[1112, 446, 1085, 400, 0.1], [1115, 447, 1094, 396, 0.117], [1118, 447, 1105, 394, 0.125], [1127, 444, 1122.5, 392, 0.115], [1135, 438, 1132.5, 396.5, 0.092], [1139, 429, 1137.3, 405, 0.055], [1141.3, 421, 1141, 416.5, 0.012]], { steps: 34, sides: 40, hollow: 16, shape: ([x, y, z], k, a, d, c) => [x - 1.7 * Math.exp(-(((c - 0.68) / 0.3) ** 2)) * ease(0.12, 0, k), y, z] }));
  const visage = (x, y, z) => [x, y, 1092 + abs(z) * 0.62 / M];
  await breathe();
  wear(visage, () => loft([[1092, 434, 1108, 436, 0.03], [1089.5, 431, 1112, 434, 0.047], [1088.6, 428, 1114, 431, 0.056], [1088.2, 425, 1117, 427, 0.061], [1088.8, 421, 1118, 424, 0.065], [1090, 415, 1120, 417, 0.069], [1092, 409, 1120, 411, 0.068], [1096, 403, 1118, 405, 0.05]], { steps: 30 }));
  wear(visage, () => hiker.limb([[...upright(1092.5, 409, 0), 0.01], [...upright(1090, 414, 0), 0.0125], [...upright(1088.7, 417.2, 0), 0.0135], [...upright(1091, 420.5, 0), 0.01]], { sides: 10 }));

  const gap = []; // how far each point of an arm lies off the coat: an ink line is cut where the two meet
  const sleeve = (skin, build) => {
    let i = hiker.tone.length;
    for (wear(skin, build); i < hiker.tone.length; i++) gap[i] = abs(hiker.position[i * 3 + 2]) - front4(...seen(hiker.position.slice(i * 3, i * 3 + 3)));
  };

  // near arm, drawn up to the strap
  await breathe();
  sleeve(flat(1166, 1, 0.27), () => loft([[1150, 449, 1168, 448, 0.06, 0.19], [1149, 456, 1177, 455, 0.085, 0.215], [1147.5, 465, 1184, 463, 0.1, 0.25], [1146, 474, 1188.5, 472, 0.104, 0.27], [1143, 482, 1190.5, 480, 0.106, 0.28], [1141.5, 490, 1189, 488, 0.1, 0.285], [1143, 498, 1181, 497, 0.088, 0.285], [1146, 505, 1168, 503, 0.06, 0.28]], { steps: 44, sides: 36 }));
  await breathe();
  wear(flat(1131, 1, 0.24), () => {
    hiker.orb(upright(1133.8, 489, 0.25), scale([1, -0.1, 0], 10.4 * M), scale([0.1, 1, 0], 11 * M), [0, 0, 0.05], 8, 10);
    for (let i = 0; i < 4; i++) hiker.limb([[...upright(1132, 480.5 + i * 4.8, 0.292), 0.0135], [...upright(1126.4, 481 + i * 4.8, 0.284), 0.0155], [...upright(1124.4, 481.6 + i * 4.6, 0.258), 0.0135], [...upright(1125.4, 482 + i * 4.6, 0.232), 0.01]], { sides: 6, steps: 5 });
  });
  const belt = (points, hand) => {
    const path = curve(points.map(([x, y, w = 3.7], i) => [i, x, y, w])), n = points.length * 3, thick = 0.007;
    const on = (x, y) => upright(x, y, hand * (front4(x, y) + thick * 0.7)), spot = t => path(clamp(t) * (points.length - 1));
    hiker.tube(n + 2, 6, (t, j) => {
      const i = Math.round(t * (n + 2)), k = (i - 1) / n, [x, y, width] = spot(k), end = i && i < n + 2 ? 1 : 0.05;
      const out = scale(unit(cross(sub(on(x + 1, y), on(x - 1, y)), sub(on(x, y - 1), on(x, y + 1)))), hand);
      const run = unit(sub(on(...spot(k + 0.02)), on(...spot(k - 0.02)))), [c, d] = squircle(j * TAU, 4);
      return [...add(add(on(x, y), cross(out, run), c * width * M * end), out, d * thick * end), 0, 0, 0];
    }, true);
  };
  const strap = hiker.tone.length;
  for (const hand of [1, -1]) {
    await breathe();
    const run = hand > 0 ? [[1172, 438.5], [1163, 434.5], [1153, 431.5], [1143, 431.5], [1135, 437.5], [1130.7, 450], [1131, 463], [1132.3, 478], [1138.5, 490], [1146.2, 502, 3.3], [1152.6, 517, 3.1], [1157.4, 531, 3.1]] // the far one keeps under the bedroll and in front of the arm
      : [[1172, 443.5], [1163, 441.5], [1153, 439.5], [1142, 438], [1132, 441], [1126, 450], [1124.5, 462], [1126, 478], [1132, 490], [1142, 503, 3.3], [1150, 518, 3.1], [1155.5, 531, 3.1]];
    const [bx, by] = [hand > 0 ? 1130.3 : 1124.5, 459];
    wear((x, y, z) => [x, y, 1131 + (z - 0.2) / M * 0.5], () => belt(run, hand));
    wear((x, y, z) => [x, y, 1131 + (abs(z) - 0.2) / M], () => hiker.orb(upright(bx, by, hand * (front4(bx, by) + 0.012)), [5.6 * M, 0, 0], [0, 5.4 * M, 0], [0, 0, 0.009], 8, 14));
  }
  const pair = (hiker.tone.length - strap) / 2; // the far strap wears what the near one wears, point for point
  hiker.tone.copyWithin(strap + pair, strap, strap + pair);
  hiker.uv.copyWithin((strap + pair) * 2, strap * 2, (strap + pair) * 2);
  const middle = curve([[470, 1131.8], [478, 1132.3], [490, 1138.5], [502, 1146.2], [512, 1150.4]]);
  for (let i = strap + pair; i < strap + pair * 2; i++) { // except where the print's sleeve covers it: plain leather there
    const [x, y] = hiker.uv.slice(i * 2, i * 2 + 2);
    if (y > 475 && y < 511) [hiker.uv[i * 2], hiker.uv[i * 2 + 1]] = [1131.3 + (x - middle(y)[0]) * 0.8, 464 + (y - 475) / 3];
  }

  // far arm, holding the light out
  await breathe();
  sleeve((x, y, z) => [x > 1115 ? 2230 - x : x, y, 1104 + (z + 0.21) / M * 0.8], () => loft([[1089.5, 505, 1091.5, 476.5, 0.082, -0.2], [1097, 507, 1096, 476.5, 0.09, -0.2], [1108, 508, 1106, 476.5, 0.094, -0.205], [1120, 508, 1118, 475, 0.098, -0.24], [1132, 506, 1130, 473, 0.096, -0.27], [1142, 498, 1141, 474, 0.066, -0.272], [1146, 489, 1146, 483, 0.02, -0.27]], { steps: 40, hollow: 12, shape: ([x, y, z], k, a, d, c) => [x - 5 * ease(0.6, -0.1, c) * ease(-1, -0.7, c) * ease(0.12, 0, k), y, z] }));
  await breathe();
  sleeve((x, y, z) => [x + 30, y, 1166 + (z + 0.21) / M], () => hiker.limb([[...upright(1152, 446, -0.13), 0.05], [...upright(1149, 454, -0.17), 0.076], [...upright(1144, 468, -0.225), 0.094], [...upright(1137, 482, -0.262), 0.1], [...upright(1133, 490, -0.27), 0.094]], { sides: 14, steps: 12 }));
  const tail = upright(1091, 482, -0.225);
  await breathe();
  wear(flat(1077, 0.8, -0.18), () => {
    hiker.limb([[...upright(1098, 490, -0.2), 0.05], [...upright(1090, 485.5, -0.2), 0.059], [...upright(1080, 481.8, -0.19), 0.067], [...upright(1072, 481.2, -0.17), 0.057], [...upright(1067.5, 481, -0.16), 0.034]], { sides: 12, steps: 10 });
    for (let i = 0; i < 4; i++) hiker.limb([[...upright(1086 - i * 4.6, 473 + i * 0.5, -0.17 + i * 0.01), 0.014], [...upright(1083.5 - i * 4.6, 478.5, -0.113 + i * 0.011), 0.017], [...upright(1083.5 - i * 4.6, 487.5 - i * i * 0.45, -0.118 + i * 0.011), 0.0155], [...upright(1086.5 - i * 4.4, 492 - i * 0.4 - i * i * 0.5, -0.158 + i * 0.01), 0.011]], { sides: 6, steps: 6 });
  });
  wear(() => [...BLANK, BLANK[0]], () => {
    hiker.limb([[...tail, 0.021], [...add(lens, shine, -0.075), 0.021], [...add(lens, shine, -0.05), 0.029], [...add(lens, shine, -0.002), 0.031]], { sides: 12, steps: 6 });
  });

  // pack, pocket, bedroll
  const packed = (x, y, z, n) => [x, y, 1192 + abs(z) / M * 0.92];
  const spine = (y, z) => { // where the back of the coat lies at a height and a depth
    let a = 0, b = COAT.length - 1;
    for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (coat(m)[3] > y) a = m; else b = m; }
    const [xl, , xr, , h] = coat(a);
    return mix(xl, xr, (1 + sqrt(max(1 - (z / h) ** 2, 0))) / 2);
  };
  await breathe();
  wear(packed, () => loft([[1177, 518, 1191, 518, 0.1], [1171, 511, 1206, 511, 0.15], [1170, 505, 1213, 505, 0.165], [1170, 498, 1215.8, 498, 0.17], [1171, 490, 1217.8, 490, 0.174], [1172, 482, 1218.6, 482, 0.175], [1172, 471, 1216.6, 471, 0.172], [1172, 462, 1218, 461, 0.172], [1171, 455, 1217.6, 455, 0.17], [1169.5, 448, 1214.3, 448, 0.165], [1168, 442, 1211, 441.5, 0.155], [1166.5, 438.2, 1206, 437.6, 0.14], [1169, 436.2, 1201.5, 436, 0.125]], {
    steps: 60, sides: 52, square: 4.6, shape: ([x, y, z], k, a, d, c, shut) => [shut ? x + 6 : max(x, spine(y, z) + 0.6), y, z],
  }));
  for (const hand of [1, -1]) {
    wear((x, y, z) => [x, y, 1204 + (abs(z) - 0.2) / M], () => loft([[1189, 504, 1210, 504, 0.022, 0.186 * hand], [1187, 499, 1212.5, 499, 0.034, 0.194 * hand], [1187, 482, 1213, 482, 0.04, 0.198 * hand], [1187, 470, 1212.5, 468, 0.036, 0.196 * hand], [1189, 465, 1211, 463, 0.022, 0.188 * hand]], { steps: 20, sides: 28, square: 4 }));
  }
  const spool = [upright(1194, 421.1, 0.16), upright(1154.5, 422, -0.145)], core = unit(sub(spool[1], spool[0])), roll = [0.0895, 0.0815];
  const over = unit(cross(core, [0, 1, 0])), rise4 = cross(over, core), far4 = hypot(...sub(spool[1], spool[0]));
  await breathe();
  wear((x, y, z, n) => n > 0.35 ? [mix(1147, 1179, clamp(0.5 + z)), y, 1163 - z / M * 0.5] : [x, y, 1163 + z / M * 0.4], () => hiker.tube(14, 20, (t, j) => {
    const a = j * TAU, bulge = mix(...roll, t) * (1 + 0.05 * sin(PI * t) - 0.05 * Math.exp(-(((t - 0.26) / 0.05) ** 2)) - 0.05 * Math.exp(-(((t - 0.74) / 0.05) ** 2)) - 0.05 * ease(0.06, 0, min(t, 1 - t)));
    return [...add(add(add(spool[0], core, t * far4), over, cos(a) * bulge), rise4, sin(a) * bulge), 0, 0, 0];
  }, true));
  for (const end of [0, 1]) { // the spiral on each end
    const spiral = (c, d) => { const u = 1194 + c * 10.4; return [u, 421.4 - d * 13.6, u]; }, r = roll[end] * 0.96;
    hiker.disc(add(spool[end], core, end ? 0.0015 : -0.0015), scale(over, r), scale(rise4, end ? -r : r), 20, end ? (c, d) => spiral(c, -d) : spiral);
  }

  // legs and boots, the soles pressed on the ground
  const sole = (x, z) => { let y = 667; for (let i = 0; i < 4; i++) { const p = upright(x, y, z); y = seen([p[0], ground(p[0], z), z])[1]; } return y; };
  const limb4 = (rows, z, deep) => rows.map(([y, l, r, h = deep]) => [l, y, r, y, h, z]);
  const trouser = (rows, wide) => { // cloth above the hem is not on the print, so it repeats what hangs below
    const middle = curve(rows.map(([y, l, r]) => [y, (l + r) / 2]));
    return (x, y, z) => {
      const over = hem(x)[0] + 1.5 - y, v = over > 0 ? y + over * 2 : y;
      return [x + middle(v)[0] - middle(y)[0], v, wide(z)];
    };
  };
  const NEAR = [[546, 1108, 1147, 0.076], [560, 1095.5, 1140, 0.078], [568, 1092.8, 1137], [575, 1089.7, 1131.5], [580, 1087.9, 1129], [584, 1087.2, 1122.8], [590, 1086.4, 1122.2], [595.5, 1085.5, 1115.8], [601, 1084.8, 1116.5], [608, 1083, 1115],
    [614, 1080.8, 1112.3], [620, 1077.6, 1113.4], [624, 1078.4, 1114.6], [628, 1082, 1109.8, 0.07], [632, 1083.3, 1107.6, 0.062], [637, 1083, 1107.6, 0.056], [641, 1081.5, 1105, 0.052], [648, 1080, 1104.2, 0.049], [655, 1080, 1104, 0.048]];
  const FAR = [[544, 1130, 1174], [560, 1131, 1180], [572, 1138, 1183], [580, 1141.5, 1183.3], [584.5, 1143.5, 1182.3], [588, 1145.3, 1190.5], [594, 1148.2, 1195.5], [600, 1151, 1200.5], [604.5, 1159.5, 1208.6], [610, 1167.3, 1214], [616, 1173, 1216],
    [622, 1180, 1219.5], [627, 1184.8, 1224], [631, 1186.4, 1227.5, 0.07], [634.2, 1188, 1231, 0.062], [636.5, 1201, 1234.5, 0.055], [640, 1205.5, 1237, 0.05], [645, 1209, 1239, 0.048], [650, 1210, 1240, 0.046]];
  await breathe();
  wear(trouser(NEAR, z => 1106 + (z - 0.1) / M), () => loft(limb4(NEAR, 0.1, 0.082), { steps: 84, sides: 28 }));
  await breathe();
  wear(trouser(FAR, z => 1184 + (z + 0.1) / M), () => loft(limb4(FAR, -0.1, 0.082), { steps: 84, sides: 28 }));
  const shoe = (rows, z) => loft(rows.map(([x, low, X, high, h]) => [x, low === 'sole' ? sole(x, z) : low, X, high, h, z]), { steps: 44, sides: 28, square: 2.7 });
  await breathe();
  wear(flat(1086, 1, 0.1), () => shoe([[1053, 'sole', 1053, 663, 0.022], [1055, 'sole', 1055, 660, 0.034], [1061, 'sole', 1061, 657.5, 0.045], [1070, 'sole', 1070, 654.3, 0.049], [1076, 'sole', 1076, 649.5, 0.048], [1081, 'sole', 1081, 643.5, 0.046], [1092, 'sole', 1092, 640, 0.043], [1100.5, 'sole', 1101, 643.5, 0.044], [1104, 'sole', 1104.2, 650.5, 0.038], [1106, 'sole', 1106.3, 657.5, 0.024]], 0.1));
  await breathe();
  wear(flat(1220, 1, -0.1), () => shoe([[1197, 'sole', 1197.5, 664.5, 0.022], [1200, 'sole', 1200, 661.5, 0.036], [1205, 'sole', 1205, 659, 0.046], [1210, 'sole', 1209.8, 656, 0.049], [1214, 'sole', 1210.5, 648, 0.048], [1221, 667, 1215, 641, 0.046], [1230, 663.5, 1225, 637.5, 0.044], [1239, 659, 1234.5, 638.3, 0.042], [1245, 655.5, 1240, 642.5, 0.034], [1248.2, 653, 1243.5, 648, 0.02]], -0.1));

  await breathe();
  settle(hiker, held);
  place('hiker', hiker, { gap: Float32Array.from(hiker.tone, (_, i) => gap[i] ?? 1) });

  /* the beam */
  await breathe();
  const cone = start();
  cone.tube(6, 40, (t, j) => {
    const d = mix(0.2, throwing, t), a = j * TAU, r = d * SKIN;
    return [...add(add(add(source, shine, d), level, cos(a) * r * girth4[0]), lofty, sin(a) * r * girth4[1]), j, t, 0];
  }, true);
  place('beam', cone);
  return carved;
}

/* ---------- the sheets ---------- */

// Lifted from the print: the hiker, the cuts of the pine unrolled, and the tooth of the inks.
const PRINTS = ['camper', 'trunk', 'grain'];
async function unpack(name) {
  const url = new URL(`assets/${name}-print.webp`, import.meta.url).href;
  try { // a bitmap is unpacked off the page and goes to the card as it is
    const response = await fetch(url);
    if (response.ok) return await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch { /* an older browser */ }
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}
// Three grey tiles side by side become the three colours of one that repeats.
function weave(image) {
  const width = image.width / 3, height = image.height;
  const pen = Object.assign(document.createElement('canvas'), { width: image.width, height }).getContext('2d', { willReadFrequently: true });
  pen.drawImage(image, 0, 0);
  const from = pen.getImageData(0, 0, width * 3, height).data, woven = pen.createImageData(width, height), to = woven.data;
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
    const j = (y * width * 3 + x) * 4;
    to[i] = from[j];
    to[i + 1] = from[j + width * 4];
    to[i + 2] = from[j + width * 8];
    to[i + 3] = 255;
  }
  pen.canvas.width = width;
  pen.putImageData(woven, 0, 0);
  return pen.canvas;
}

/* ---------- the diorama ---------- */

// breathe: see carve. smooth: whether edges are smoothed, by the canvas unless the page says otherwise.
export async function clearing(T, scene, renderer, { eyes = true, breathe = () => {}, smooth = renderer?.getContext().getContextAttributes().antialias !== false } = {}) {
  // The meshes come first and stand empty, so that the card compiles their shaders while the worker still carves.
  // night: 1 on the dark page, 0 on the light one; grid: pixels of the print under one pixel of the screen
  const shared = { time: { value: 0 }, night: { value: 1 }, grid: { value: 1 }, teeth: { value: null } };
  const ink = (fragment, options = {}) => {
    const { uniforms = {}, vertex = VERTEX, ...rest } = options;
    return new T.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader: vertex, fragmentShader: pressed(INPUTS + fragment), ...rest });
  };
  const blank = { center: new T.Vector3(), radius: 1000 }; // nothing asks for the true size, so nobody has to measure
  // order: what hides a lot is drawn first, so that hardly any ink is printed twice.
  const place = (name, material, order = 0, geometry = new T.BufferGeometry()) => {
    const mesh = new T.Mesh(geometry, material);
    geometry.boundingSphere = blank;
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const Attribute = Object.getPrototypeOf(T.Float32BufferAttribute); // takes an array as it is, without a copy
  const SIZES = { index: 1, uv: 2, tone: 1, rise: 1, sway: 1, gap: 1 };
  const fill = (geometry, data) => {
    for (const [key, array] of Object.entries(data)) {
      const attribute = new Attribute(array, SIZES[key] ?? 3);
      if (key === 'index') geometry.setIndex(attribute); else geometry.setAttribute(key, attribute);
    }
  };
  const disc = columns => { // a round card, one metre from its middle to its edge
    const { tone, ...data } = new Carving().tube(1, columns, (t, s) => [cos(s * TAU) * t, sin(s * TAU) * t, 0, 0, 0, 0]).data(), geometry = new T.BufferGeometry();
    fill(geometry, data);
    return geometry;
  };
  const sheets = Object.fromEntries(PRINTS.map(name => [name, { value: null }]));
  shared.teeth = sheets.grain;
  const vector = v => ({ value: new T.Vector3(...v) });

  /* the soft shadow the plinth throws on the page */
  place('shadow', new T.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: /* glsl */`
      varying vec2 vPrint;
      void main() {
        vPrint = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(position.x * 4.3, ${(UNDER - 0.1).toFixed(2)}, position.y * 4.3, 1.);
      }`,
    fragmentShader: pressed(/* glsl */`
      uniform float night;
      varying vec2 vPrint;
      void main() {
        float r = length(vPrint) * 4.3, soft = smoothstep(4.3, 1.5, r), pool = soft * soft, grit = (hash(gl_FragCoord.xy) - .5) / 128.;
        vec4 day = vec4(vec3(.2, .17, .14), pool * .44), dark = vec4(mix(vec3(.30, .085, .03), vec3(0.), smoothstep(3.4, 2.3, r)), pool * mix(.34, .8, smoothstep(3.4, 2.3, r)));
        gl_FragColor = mix(day, dark, night) + vec4(0., 0., 0., grit * step(.01, pool));
      }`),
  }), -20, disc(48));

  // Black shapes on a black page: their turned-away edges catch a broken line of ember there.
  const EDGE = /* glsl */`
    uniform float night;
    float brink(vec3 n, vec3 v, float rag, float wide) { return cut(wide * (.35 + .65 * night) * (.45 + .9 * rag) - abs(dot(n, v))) * step(.22, rag); }
  `;
  const TURNED = 'vec3 n = normalize(vFacing), v = normalize(cameraPosition - vWorld);';

  /* the plinth */
  place('plinth', ink(/* glsl */`
    ${EDGE}
    uniform vec3 lamp, shine;
    void main() {
      ${TURNED}
      vec2 p = vWorld.xz * 158.;
      float size = coarse(p), r = length(vWorld.xz), top = cut(vTone - .5);
      // Above: brown needles stippled over the ink, cut round in broken rows, gold where the flashlight grazes them.
      float patches = noise(p / 74.) * .6 + noise(p / 23. + 40.) * .4, near = min(min(length(vWorld.xz - vec2(${PINE[0]}, ${PINE[2]})) - .5, length(vWorld.xz - vec2(${(HIKER[0] + 0.7 * TALL).toFixed(3)}, ${HIKER[2]})) * .8 - .12), length(vWorld.xz - vec2(${MAST[0]}, ${MAST[2]})) - .1);
      float rows = noise(p / 60. + 9.) * 34. + r * 158., row = abs(fract(rows / 25.) - .5) * 25., rag = noise(vec2(atan(vWorld.z, vWorld.x) * 30., floor(rows / 25.) * 7.)) * .65 + noise(p / 9.) * .35;
      float lit = smoothstep(.02, .55, near), dusk = stipple(p * .8, clamp((.2 + .62 * smoothstep(.25, .75, patches)) * lit, 0., .9)), groove = cut(2.2 * smoothstep(.55, .85, rag) - row) * lit;
      vec3 earth = mix(INK * .9, mix(vec3(.40, .215, .13), vec3(.38, .17, .09), night), dusk);
      earth = mix(earth, vec3(.60, .27, .13), groove);
      vec2 way = vWorld.xz - lamp.xz, beam = normalize(shine.xz);
      float along = dot(way, beam), across = abs(dot(way, vec2(-beam.y, beam.x))) / max(along, .01);
      float pool = smoothstep(.34, .16, across) * smoothstep(.12, .7, along) * smoothstep(3., 1., along);
      earth = mix(earth, vec3(.93, .66, .34), stipple(p * .8 + 70., clamp(pool * .75, 0., .9)) * step(.05, pool));
      earth = mix(earth, vec3(.95, .72, .45), rare(p, 15., 11., .3, size) * lit);
      // Around: strata gouged out of the block.
      float turn = vPrint.x, tall = vWorld.y, warp = noise(vec2(turn * 5., 3.)) * .12 + noise(vec2(turn * 19., 8.)) * .04;
      float bed = (tall + warp) * 13., lane = floor(bed), nick = noise(vec2(turn * 24. + lane * 13., lane)) * .7 + noise(vec2(turn * 90., lane * 3. + .5)) * .3;
      float gouge = cut(.42 * smoothstep(.45, .85, nick) - abs(fract(bed) - .5)) * smoothstep(-.02, -.1, tall);
      float drop = noise(vec2(turn * 46., tall * 2.6 + 30.)), rib = cut(drop - .73) * smoothstep(-.12, -.3, tall) * smoothstep(${(UNDER + 0.02).toFixed(2)}, -.5, tall);
      vec2 q = vec2(turn * 430., tall * 158.);
      vec3 rock = mix(inked(q), vec3(.27, .12, .07), stipple(q, .3 * smoothstep(${UNDER}, -.05, tall)));
      rock = mix(rock, mix(vec3(.34, .15, .08), vec3(.50, .19, .09), night), max(gouge, rib));
      float brim = cut(.024 + .022 * nick - abs(tall + .035)); // the lip
      rock = mix(rock, vec3(.88, .34, .15), brim * step(mix(.55, .3, night), nick));
      vec3 c = mix(rock, earth, top);
      c = mix(c, EMBER, (1. - top) * night * .9 * brink(n, v, nick, .3) * step(-1.5, tall));
      gl_FragColor = vec4(c, 1.);
    }`, { uniforms: { lamp: vector(glass), shine: vector(shine) } }), -4);
  const lined = ink(/* glsl */`
    ${EDGE}
    void main() {
      ${TURNED}
      float rag = noise(vWorld.xy * 34. + vWorld.z * 21.), up = smoothstep(.3, .8, n.y) * step(.45, noise(vWorld.xz * 60.));
      gl_FragColor = vec4(mix(mix(INK, vec3(.62, .22, .1), up), vec3(.93, .4, .19), brink(n, v, rag, .42)), 1.);
    }`);
  place('stones', lined);

  /* the pine wears the print's own cuts */
  place('pine', ink(/* glsl */`
    ${EDGE}
    uniform sampler2D cuts;
    varying float vRise;
    vec2 thin(vec2 cut, float k) { // a cut runs out as a finer line, not a paler one
      float mark = max(cut.x + k - 1., 0.) * (2. - k);
      return vec2(mark, min(cut.y * k * (2. - k), mark + cut.y * k * k));
    }
    // The cuts, sharp and soft: the red of the print is blurrier than its light and dark, so its fine lines are pale with a red fringe.
    vec2 tap(float middle, float across, float y) {
      vec2 span = vec2(240. * fwidth(across), fwidth(y)); // of one screen pixel on the sheet
      float size = max(span.x, span.y);
      y = y < 0. ? 270. - abs(mod(-y, 540.) - 270.) : min(y, 692.); // above the sheet the cuts run down and up again, short of the claws
      vec2 place = vec2(middle + 240. * across, y + .5) / vec2(968., 704.);
      float mark = texture2D(cuts, place).g;
      return vec2(mix(smoothstep(.2, .7, mark), mark, smoothstep(.45, 1.1, sqrt(span.x * span.y))), texture2D(cuts, place, min(1.2, .5 * log2(1. + 13. / (size * size)))).g); // a cut seen up close keeps its edge
    }
    void main() {
      ${TURNED}
      float facing = dot(n, v), turn = vTone < -3.14159 ? vTone + 6.28319 : vTone, side = abs(turn);
      float ahead = smoothstep(1.13, .95, side), behind = smoothstep(.95, 1.13, side) * smoothstep(3.1416, 3., side);
      float pulled = smoothstep(1.35, 2.2, facing / max(cos(side), .02)); // cuts the print shows nearly edge on would smear
      ahead *= 1. - pulled;
      behind = max(behind, pulled * smoothstep(3.1416, 3., side));
      float u = clamp(vPrint.x, -.985, .985), w = (side - 2.0944) * (turn < 0. ? -.87 : .87);
      float rag = noise(vec2(vTone * 23., vWorld.y * 6.)), shown = smoothstep(.1, .4, facing - .2 * rag);
      float left = shown * smoothstep(.0, .06, vRise - .05 * rag);
      vec2 near = tap(728., u, vPrint.y), far = tap(240., w, vPrint.y), q = vec2(vTone * 95., vWorld.y * 175.);
      vec2 mark = max(thin(near, ahead * smoothstep(1.002, .955, abs(vPrint.x)) * left), thin(far, behind * left));
      float line = clamp(1.95 * mark.x - .9 * mark.y, 0., 1.1);
      // Long ridges of ember between them, all the way round.
      float lane = vTone * 7.3 + .55 * noise(vec2(vTone * 3., vWorld.y * 1.7)), cell = floor(lane), streak = noise(vec2(cell * 17., vWorld.y * 1.9)) * .7 + noise(vec2(cell * 5., vWorld.y * 11.)) * .3;
      float ridge = cut(.27 * smoothstep(.36, .66, streak) - abs(fract(lane) - .5)) * shown * (1. - .75 * min(line + mark.y, 1.));
      vec3 c = mix(INK, inked(q), .5) * (1. - .5 * min(line, 1.)) + line * (vec3(.555, .505, .465) + tooth(q, coarse(q)).y * vec3(.07, .052, .056)) + mark.y * vec3(.275, -.29, -.34);
      c = mix(max(c, INK * .6), worn(q), ridge);
      c = mix(c, vec3(.90, .31, .15), brink(n, v, noise(vec2(vWorld.y * 9., side * 3.)), .3));
      gl_FragColor = vec4(c, 1.);
    }`, { vertex: VERTEX.replace('void main() {', 'attribute float rise;\nvarying float vRise;\nvoid main() {\n  vRise = rise;'), uniforms: { cuts: sheets.trunk } }), -8);
  place('cap', ink(/* glsl */`
    ${EDGE}
    void main() {
      ${TURNED}
      if (vTone > 1.5) {
        float rag = noise(vec2(vPrint.x * 14., vTone * 21.)), bark = cut(rag - .62) * smoothstep(.1, .4, dot(n, v));
        gl_FragColor = vec4(mix(INK, vec3(.88, .3, .15), max(bark, brink(n, v, rag, .4))), 1.);
        return;
      }
      float turn = vPrint.x * 6.2832, ring = vTone * 8. + .5 * noise(vec2(cos(turn), sin(turn)) * 1.6 + 7.), gap = noise(vec2(vPrint.x * 21., floor(ring) * 5.));
      vec3 wood = mix(vec3(.86, .62, .39), vec3(.80, .33, .16), cut(.16 + .16 * gap - abs(fract(ring) - .5)));
      wood = mix(wood, INK, max(cut(vTone - .93 + .03 * gap), cut(.05 * vTone - abs(fract(vPrint.x * 5. + .3) - .5) * vTone) * step(vTone, .55 + .3 * gap)));
      gl_FragColor = vec4(wood, 1.);
    }`), -7);

  /* the radio tower and the light on its tip */
  place('tower', ink(/* glsl */`
    ${EDGE}
    void main() {
      ${TURNED}
      float rag = noise(vec2(vWorld.y * 31., vWorld.x * 23. + vWorld.z * 11.)), lit = smoothstep(.2, .7, dot(n, normalize(vec3(.45, .5, .75))));
      gl_FragColor = vec4(mix(INK, mix(vec3(.50, .42, .36), vec3(.74, .67, .57), night), mix(lit, .35 + .65 * lit, night) * step(.5 - .3 * night, rag)), 1.);
    }`, { side: T.DoubleSide }));
  place('beacon', new T.ShaderMaterial({
    uniforms: { ...shared, centre: vector(mast(0, 117)), size: { value: 29 * step } },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
      uniform vec3 centre;
      uniform float size;
      varying vec2 vPrint;
      void main() {
        vPrint = position.xy * 40.;
        gl_Position = projectionMatrix * (viewMatrix * vec4(centre, 1.) + vec4(position.xy * size, 0., 0.));
      }`,
    fragmentShader: pressed(/* glsl */`
      uniform float time;
      varying vec2 vPrint;
      void main() {
        float r = length(vPrint), beat = .5 + .5 * sin(time * 1.2);
        float halo = stipple(vPrint + 60., .8 * clamp((38. - r) / 29.6, 0., 1.) * (.7 + .3 * beat)) * step(8., r);
        float disc = cut(7.6 + .8 * beat - r), eye = cut(3. - r);
        gl_FragColor = vec4(mix(vec3(1., .235, .07), vec3(1., .973, .925), eye), max(disc, halo * .8));
      }`),
  }), 5, disc(40));

  /* ferns and grass, edged with ember */
  place('ferns', ink(/* glsl */`
    void main() {
      float rag = noise(vec2(vPrint.y * .31 + vWorld.x * 40., vWorld.y * 40.)), mark = vTone > 1.5 ? 0. : 1. - .6 * smoothstep(.12, .05, rag);
      gl_FragColor = vec4(mix(INK, worn(vec2(vWorld.x + vWorld.z, vWorld.y) * 158.), mark * cut(.9 - .9 * rag)), 1.);
    }`, { side: T.DoubleSide }));

  const SWAYING = VERTEX.replace('void main() {', 'attribute float sway;\nuniform float time;\nvarying float vAlong;\nvarying vec3 vRest;\nvoid main() {').replace('vPrint = uv;', `vPrint = uv;
      vAlong = uv.y;
      vRest = position + vec3(HOME);
      world.xyz += sway * vec3(.010 * sin(time * .42), .014 * sin(time * .78), 0.);
      vWorld = world.xyz;`);
  /* the listener: one black shape, picked out by a broken line of ember just inside its upper edge */
  const pelt = (extra = '', home = [0, 0, 0]) => ink(/* glsl */`
    ${EDGE}
    varying float vAlong;
    varying vec3 vRest;
    uniform float grid;
    // How far, in pixels of the print, this point lies from where f reaches a level.
    float off(float f, float level) { return abs(f - level) / max(length(vec2(dFdx(f), dFdy(f))), 1e-5) * grid; }
    float stroke(float away, float wide) { return smoothstep(.7, -.7, (away - max(wide, .5 * grid)) / max(grid, .6)); }
    void main() {
      ${TURNED}
      vec3 s = mat3(viewMatrix) * n;
      float f = abs(dot(n, v)), lit = dot(s, vec3(-.56, .81, .17));
      float rag = noise(vec2(vAlong * 9., vPrint.x * 5. + 3.)) * .45 + noise(vec2(vAlong * 31., vPrint.x * 7.)) * .35 + noise(vec2(vAlong * 83., 5.)) * .2;
      float rag2 = noise(vec2(vAlong * 13. + 50., 7.)) * .6 + noise(vec2(vAlong * 47. + 50., 9.)) * .4;
      float rim = max(stroke(off(f, vTone), .8 + 1.2 * rag) * smoothstep(.36, .44, rag), stroke(off(f, min(.97, vTone + .13)), .4 + .7 * rag2) * step(.58, rag2)) * smoothstep(.15, .3, lit);
      rim *= vPrint.x < 5. ? smoothstep(.15, .5, vAlong) : 1.; // no hard cap where a thigh starts
      float line = vTone > 3.5 ? step(.5, rag2) : vTone > 2.5 ? step(.12, rag) : vTone > 0. ? rim : 0.;
      // ribs, and the seam that runs down from the shoulder
      float j = vPrint.x - 10., body = step(-.5, j), sideways = abs(cos(j * 1.0472)), rib = fract((vPrint.y - 10.44 - .085 * sin(j * 1.0472)) * 13.);
      float cage = cut(.05 + .06 * sideways - abs(rib - .5)) * step(.46, rag) * smoothstep(10.42, 10.6, vPrint.y) * step(vPrint.y, 11.12) * step(.45, sideways) * step(-.15, lit) * smoothstep(.42, .16, fwidth(vPrint.y) * 13.);
      line = max(line, body * cage);
      line = max(line, brink(n, v, rag, .26) * (.3 + .7 * night));
      ${extra}
      vec3 a = abs(n);
      gl_FragColor = vec4(mix(inked((a.y > max(a.x, a.z) ? vRest.xz : a.x > a.z ? vRest.zy + 7. : vRest.xy) * 158.) + night * vec3(.075, .022, .012), vec3(.90, .29, .15), line), 1.);
    }`, {
    side: T.DoubleSide,
    vertex: SWAYING.replace('HOME', home.map(v => v.toFixed(4))),
  });
  place('beast', pelt());
  place('claws', pelt());
  const head = place('dish', pelt(/* glsl */`
      float turn = vPrint.x * 6.2832, side = dot(vec2(cos(turn), sin(turn)), vec2(.80, -.60));
      float chip = noise(vec2(vPrint.x * 42., 3.)) * .7 + noise(vec2(vPrint.x * 130., 8.)) * .3;
      line = max(line * step(1., vPrint.y), cut(.03 * smoothstep(-.6, .75, side) - abs(vPrint.y - .945)) * step(mix(.5, .2, smoothstep(-.1, .6, side)), chip));
      float rib2 = abs(fract(vPrint.x * 14.) - .5), bowl = step(vPrint.y, .9) * smoothstep(.3, .8, vPrint.y);
      line = max(line, cut(.028 - rib2 / (1. + 2. * vPrint.y)) * bowl * step(.55, chip) * .75);
      line = max(line, cut(.024 - abs(vPrint.y - .62)) * step(.56, chip));
      line = max(line, cut(.02 - abs(vPrint.y - 1.35)) * step(.45, chip));`, planted(hub)));
  const gaze = place('eyes', new T.ShaderMaterial({ // two pale eyes in the dish
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    vertexShader: SWAYING.replace('HOME', '0.'),
    fragmentShader: pressed(/* glsl */`
      uniform float time;
      varying vec2 vPrint;
      void main() {
        float r = length(vPrint), blink = smoothstep(.0, .012, abs(fract(time / 9.96) - .424) - .004), squash = length(vPrint * vec2(1., mix(9., 1., blink)));
        float core = cut(.36 - squash), halo = stipple(vPrint * 13. + 40., .8 * smoothstep(1., .3, r)) * .62 * blink;
        gl_FragColor = vec4(mix(vec3(1., .86, .62), vec3(1., .985, .94), core), max(core, halo));
      }`),
  }), 6);
  gaze.visible = eyes;

  /* the hiker wears the print itself */
  const hiker = place('hiker', ink(/* glsl */`
    uniform sampler2D sheet;
    varying float vGap;
    vec3 dye(vec2 p) { return texture2D(sheet, (p - vec2(1040., 380.)) / vec2(352., 300.)).rgb; }
    void main() {
      ${TURNED}
      float side = smoothstep(.05, -.05, abs(n.z) - abs(n.x) * .8);
      vec3 c = mix(dye(vPrint), dye(vec2(vTone, vPrint.y)), side);
      float rim = max(cut(.17 + .12 * noise(vPrint * .22) - dot(n, v)), cut(max(.006 + .006 * noise(vPrint * .3), 1.5 * fwidth(vGap)) - vGap));
      gl_FragColor = vec4(mix(c, INK, rim), 1.);
    }`, { vertex: VERTEX.replace('void main() {', 'attribute float gap;\nvarying float vGap;\nvoid main() {\n  vGap = gap;'), uniforms: { sheet: sheets.camper } }), -6);
  place('outline', ink('uniform float night;\nvoid main() { gl_FragColor = vec4(mix(INK, EMBER * .8, night * step(.45, noise(vWorld.xy * 13. + vWorld.z * 9.))), 1.); }', { side: T.BackSide, vertex: VERTEX.replace('gl_Position', 'world.xyz += normalize(vFacing + vec3(1e-6)) * .0125;\n  gl_Position') }), 0, hiker.geometry);

  /* the beam: rays engraved along its length, bounded by a hairline on each side */
  const torch = { source: vector(source), shine: vector(shine), level: vector(level), lofty: vector(lofty) };
  place('beam', ink(/* glsl */`
    uniform vec3 source, shine, level, lofty;
    uniform float night;
    void main() {
      // Every line of sight through the lens keeps its place across the wedge: -1 and 1 are its edges from any side.
      vec3 eye = cameraPosition - source, r = vWorld - source, m = cross(eye, r);
      float q = dot(m, shine) / length(vec2(dot(m, level), dot(m, lofty)) * vec2(${girth4})), t = dot(r, shine) / ${throwing.toFixed(3)};
      float across = q * 1.03, away = abs(across), run = t * 420.;
      float ink = t < .08 ? .97 : t < .6 ? mix(.95, .56, (t - .08) / .52) : .56 * smoothstep(1., .6, t), full = ink;
      float ray = across * 11., lane = floor(ray), fine = hash(vec2(lane, 3.));
      float line = cut((.13 + .16 * fine) * smoothstep(.02, .3, t) - abs(fract(ray) - .5)) * step(.3 + .3 * fine, noise(vec2(run * .035 + fine * 50., lane)));
      ink = stipple(vec2(run * .45, across * run * .17 + 60.), clamp(ink - line * mix(.12, .3, smoothstep(.1, .8, t)), 0., 1.));
      float inside = cut(1. - away);
      float hair = cut(.011 - abs(away - (across > 0. ? 1.12 : 1.22))) * step(.3, noise(vec2(run * .06, across * 9.))) * smoothstep(.06, .2, t) * .7 * smoothstep(.0, .2, full);
      float show = max(ink * inside * mix(.92, .86, night), hair) * smoothstep(.12, .5, length(cross(shine, normalize(eye))));
      vec3 light = mix(mix(vec3(.96, .70, .33), vec3(1., .87, .60), night), mix(vec3(1., .82, .45), vec3(1., .937, .65), night), smoothstep(.5, .06, t));
      gl_FragColor = vec4(mix(light, vec3(1., .984, .83), smoothstep(.06, .0, t)), show);
    }`, { uniforms: torch, transparent: true, depthWrite: false }), 6);

  const facing4 = (centre, size, fragment, order) => { // a print that always turns to the viewer; vPrint runs in pixels of the sheet
    return place('', new T.ShaderMaterial({
      uniforms: { ...shared, age: { value: 10 }, centre: vector(centre), size: { value: size * M * TALL }, shine: torch.shine },
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */`
        uniform vec3 centre, shine;
        uniform float size;
        varying vec2 vPrint;
        varying float vToward;
        void main() {
          vPrint = position.xy * ${size.toFixed(1)};
          vToward = dot(shine, normalize(cameraPosition - centre));
          gl_Position = projectionMatrix * (viewMatrix * vec4(centre, 1.) + vec4(position.xy * size, .04, 0.));
        }`,
      fragmentShader: pressed(`
        uniform float time, age, night;
        varying vec2 vPrint;
        varying float vToward;
        ${fragment}`),
    }), order, disc(48));
  };
  const spark = facing4(add(glass, shine, 0.002), 40, /* glsl */`
    void main() {
      float r = length(vPrint), seen = smoothstep(-.55, .1, vToward), wide = mix(1., 2.1, smoothstep(.3, .95, vToward)) * seen;
      float glow = stipple(vPrint * 1.7 + 40., .62 * smoothstep(15. * wide, 3. * wide, r)) * .75;
      float star = cut(.55 - abs(vPrint.y) - r * .035) * step(r, 15. * wide) * .8;
      float core = cut(4.4 * wide - length(vPrint * vec2(mix(2.1, 1., smoothstep(.3, .95, vToward)), 1.))); // an upright bar from the side, a disc from the front
      gl_FragColor = vec4(mix(vec3(1., .93, .72), vec3(1., .985, .93), core), max(core, max(glow, star)) * step(.02, seen));
    }`, 7);
  spark.name = 'spark';

  /* the pulse: rings cut like the rest of the sheet, spreading from the hiker */
  const ripple = facing4(chest, 640, /* glsl */`
    void main() {
      float r = length(vPrint), turn = atan(vPrint.y, vPrint.x), cover = 0.;
      vec3 c = CREAM;
      for (int k = 0; k < 4; k++) {
        float t = age - .16 * float(k), far = 34. + 560. * (1. - exp2(-t * 1.35)), wide = mix(5.2, 2., smoothstep(40., 520., far));
        float gap = noise(vec2(turn * 14. + float(k) * 9., far * .02)) * .6 + noise(vec2(turn * 47., float(k) * 5.)) * .4;
        float line = cut(wide * smoothstep(.2, .55, gap) - abs(r - far - 3. * (noise(vec2(turn * 9., 2.)) - .5))) * step(.0, t) * smoothstep(2.7, 1.5, t);
        if (line > cover) { cover = line; c = k % 2 == 0 ? mix(INK, CREAM, night) : EMBER * 1.12; }
      }
      if (cover < .02) discard;
      gl_FragColor = vec4(c, cover);
    }`, 8);
  ripple.name = 'ripple';
  ripple.visible = false;

  /* camera */
  const camera = new T.PerspectiveCamera(20, 2.7, 1, 80);
  renderer?.compile(scene, camera); // from here on the card is busy
  const [prints, carved] = await Promise.all([renderer && Promise.all(PRINTS.map(name => early?.[name] ?? unpack(name))), (async () => await early?.carved ?? carve(breathe))()]);
  await breathe();
  prints?.forEach((image, i) => {
    const texture = sheets[PRINTS[i]].value = new T.CanvasTexture(PRINTS[i] === 'grain' ? weave(image) : image);
    if (PRINTS[i] === 'grain') texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.flipY = false;
    texture.anisotropy = 4;
  });
  for (const mesh of scene.children) if (carved[mesh.name]) fill(mesh.geometry, carved[mesh.name]);

  const spin = new T.Matrix4(), lean = new T.Matrix4(), axis = new T.Vector3(), home = new T.Vector3(...poise);
  const sideways = unit(cross(look, [0, 1, 0])), ahead = Math.atan2(look[0], look[2]), prey = unit(sub(chest, add(neck, [0, 0.1, 0]))), hunt = Math.atan2(prey[0], prey[2]), stoop = Math.asin(prey[1]) - Math.asin(look[1]);
  const nearest = (a, b) => a - TAU * Math.round((a - b) / TAU);
  const AIM = 1.62, FAR = 17, LIFT = 0.29; // the point it all turns about, how far off the camera is and how high
  let tall = 8;
  return {
    camera,
    turn: 0,
    dispose() { for (const { value } of Object.values(sheets)) value?.dispose(); },
    theme(light) { shared.night.value = light ? 0 : 1; },
    resize(aspect) {
      tall = max(7.7, 6.7 / aspect); // metres from the lower to the upper edge: all of the plinth fits
      camera.fov = 2 * Math.atan(tall / 2 / FAR) * 180 / PI;
      camera.aspect = aspect;
    },
    // aside, rise: how far the diorama stands right of and above the middle, in widths and heights of the frame; zoom: how large
    pose(yaw, pitch, time, hover = 0, age = 10, aside = 0, rise = 0, zoom = 1) {
      shared.time.value = time;
      shared.grid.value = renderer ? tall / zoom / renderer.domElement.height / (M * TALL) : 1;
      const lift = clamp(LIFT + pitch, -0.02, 1.2);
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      camera.position.set(sin(yaw) * FAR * cos(lift), AIM + FAR * sin(lift), cos(yaw) * FAR * cos(lift));
      camera.lookAt(0, AIM, 0);
      camera.projectionMatrix.elements[8] = -2 * aside; // the frame slides instead of turning the camera, so nothing in it leans
      camera.projectionMatrix.elements[9] = -2 * rise;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      // The dish hangs on its neck and keeps its eyes on whoever looks: over the shoulder of the hiker, round the back, as far as the
      // body lets it. It snaps toward a pulse once the first ring gets there.
      const round = nearest(yaw, PI), watch = round < 2.4 ? mix(-0.25, -3.35, ease(0.25, 2.3, round)) : max(-3.35, min(-0.25, round - TAU));
      const begin = ease(0, 5, time), heard = max(0, age - 0.42), snap = (1 - Math.exp(-8 * heard) * cos(20 * heard)) * (1 - ease(1.5, 2.8, heard));
      const drift = 0.05 * begin * sin(time * 0.2 + 0.6) + hover * 0.09, nod = 0.03 * begin * sin(time * 0.34), roll4 = 0.03 * begin * sin(time * 0.27 + 2);
      spin.makeRotationY(mix(watch + drift, nearest(hunt, watch), snap) - ahead);
      spin.multiply(lean.makeRotationAxis(axis.set(...sideways), nod + stoop * snap));
      spin.multiply(lean.makeRotationAxis(axis.set(...look), roll4));
      for (const part of [head, gaze]) {
        part.quaternion.setFromRotationMatrix(spin);
        part.position.copy(home).applyMatrix4(spin).add(axis.set(...neck));
      }
      ripple.visible = age < 3.2;
      ripple.material.uniforms.age.value = age;
    },
  };
}

/* ---------- a head start ---------- */

// The same file runs as a worker, which only carves. On the page it and the sheets are under way as soon as the file is here.
const early = typeof document === 'undefined' ? null : Object.fromEntries(PRINTS.map(name => [name, unpack(name)]));
if (early) {
  for (const print of Object.values(early)) print.catch(() => {}); // whoever waits for it hears of it
  let begin;
  const begun = new Promise(done => begin = done); // a worker comes in by way of the page: only once it has begun may the page be held
  early.carved = new Promise((resolve, reject) => {
    const worker = new Worker(import.meta.url, { type: 'module', name: 'camp-relay' });
    worker.onmessage = ({ data }) => {
      if (data === 'begun') return begin();
      worker.terminate();
      data ? resolve(data) : reject();
    };
    worker.onerror = reject;
  }).catch(() => null); // without a worker the page carves for itself
  clearing.begun = Promise.race([begun, early.carved]);
} else if (typeof WorkerGlobalScope !== 'undefined' && self.name === 'camp-relay') {
  postMessage('begun');
  carve().catch(() => null).then(carved => postMessage(carved, carved ? Object.values(carved).flatMap(part => Object.values(part).map(array => array.buffer)) : []));
}
