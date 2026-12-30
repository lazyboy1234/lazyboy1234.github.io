// assets/forest.svg carved into 3D. At yaw 0 the camera frames the print itself, so
// everything the print shows is placed by the pixel it covers there ("px" below is one
// pixel of the 2062 x 763 print) plus a depth in metres from that first camera.
const { PI, abs, cos, max, min, sin, sqrt } = Math;
const PRINT = { width: 2062, height: 763, focal: 2211, horizon: 504.7 };
const EYE = { y: 1.03, z: 14, aim: 1.81 };
// What a screen shows is cut from one of two sheets the way `object-fit: cover` cuts the still behind it: print pixels at the left
// and upper edge, width, height, the `object-position`, and how far round the camera starts. Upright screens start where the moon,
// the hiker and the listener stand close together. A phone's address bar covers the lower end at first: the cut is made for the
// part it leaves free (`free`, a share of the height), and below that the ground goes on.
export const SHEETS = {
  wide: { x: 56, y: -376, width: 1950, height: 1300, across: 0.07, down: 0.7, turn: 0 },
  tall: { x: 740, y: -740, width: 1080, height: 1800, across: 0.6, down: 0.85, turn: 0.35 },
};
export const sheetFor = aspect => aspect > 1 ? SHEETS.wide : SHEETS.tall;
export function frame(aspect, free = 1) {
  const sheet = sheetFor(aspect), cut = min(sheet.height, sheet.width * free / aspect), rows = cut / free, wide = rows * aspect;
  return { rows, x: sheet.x + (sheet.width - wide) * sheet.across + wide / 2, y: sheet.y + (sheet.height - cut) * sheet.down + rows / 2, turn: sheet.turn };
}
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

/* ---------- geometry ---------- */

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

  // A short spindle: the unit every bough is built from.
  needle(p, along, width, tone = 0) {
    const d = unit(along), a = unit(cross(d, abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b = cross(d, a), m = add(p, along, 0.42);
    const v = [this.vertex(p, d, 0, 0, tone), this.vertex(add(p, along), d, 0, 1, tone)];
    for (let i = 0; i < 3; i++) {
      const n = add(scale(a, cos(i * TAU / 3 + 0.5)), b, sin(i * TAU / 3 + 0.5));
      v.push(this.vertex(add(m, n, width), n, i / 3, 0.42, tone));
    }
    for (let i = 0; i < 3; i++) {
      const q = v[2 + i], r = v[2 + (i + 1) % 3];
      this.index.push(v[0], r, q, v[1], q, r);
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

  // As the graphics card takes it. plain: for one flat ink, which asks for nothing but the place.
  data(plain = false) {
    const index = new (this.tone.length > 65534 ? Uint32Array : Uint16Array)(this.index), position = new Float32Array(this.position);
    return plain ? { index, position } : { index, position, normal: new Float32Array(this.normal), uv: new Float32Array(this.uv), tone: new Float32Array(this.tone) };
  }
}

/* ---------- the print's own strokes ---------- */

// assets/forest-lines.bin holds the centre line of every bough, fern and fallen twig on the print. b: boughs of a trunk,
// f: ferns against the mist, o: ferns on black (with their black backs), g h: the ground, s l: single sprigs and fronds,
// lying along +x with y up, for the sides the print does not show.
const GROUPS = 'b0 b0t b0m b1l b1r b1t b2l b2r b3 b4 b5 f0 f1 f2 f4 o0 o0b o1 o1b g h s0 s1 s2 s3 l0 l0b l1 l1b l2 l2b l3 l3b'.split(' ');
async function strokes() {
  const response = await fetch(new URL('assets/forest-lines.bin', import.meta.url));
  if (!response.ok) throw new Error(`forest-lines.bin answered ${response.status}`);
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

// Where a direction lands on the print, unrolled into a full turn.
vec2 bearing(vec3 d) { return vec2(atan(d.x, -d.z), -d.y / length(d.xz)) * 2211. + vec2(1031., 505.); }
vec3 paper(vec2 p) {
  float y = p.y, size = coarse(p);
  vec3 c = mix(vec3(.875, .165, .055), vec3(.902, .184, .063), smoothstep(40., 130., y));
  c = mix(c, vec3(.922, .212, .082), smoothstep(130., 310., y));
  c = mix(c, vec3(.935, .285, .143), smoothstep(310., 440., y));
  c = mix(c, vec3(.953, .396, .22), smoothstep(440., 565., y));
  c = mix(c, vec3(.965, .455, .263), smoothstep(565., 625., y));
  // Two shifts of the same tooth, one slowly handing over to the next, so it never shows where it repeats.
  float k = noise(p / 260.) * 5., i = floor(k), f = smoothstep(.15, .85, k - i);
  float n = mix(tooth(p + i * vec2(71., 113.), size).x, tooth(p + (i + 1.) * vec2(71., 113.), size).x, f) / sqrt(1. - 2. * f * (1. - f));
  return c + n * calm(size, .45) * vec3(.027, .030, .029);
}
const vec2 TILT = vec2(${cos(SLOPE).toFixed(6)}, ${sin(SLOPE).toFixed(6)});
vec2 printed(vec3 w) { // where the first camera prints a point of the scene
  float y = w.y - ${EYE.y.toFixed(3)}, z = ${EYE.z.toFixed(3)} - w.z, d = z * TILT.x + y * TILT.y;
  return vec2(1031. + w.x / d * 2211., 381.5 - (y * TILT.x - z * TILT.y) / d * 2211.);
}
vec2 moon(vec3 d) { // the direction on the sheet itself, from the middle of the moon, y up
  vec3 q = vec3(d.x, d.y * TILT.x + d.z * TILT.y, d.z * TILT.x - d.y * TILT.y);
  return q.z < 0. ? q.xy / max(-q.z, 1e-3) * ${PRINT.focal}. - vec2(-779., 150.5) : vec2(9999.);
}
vec3 beyond(vec3 d) { // the open sky there: mist, or the moon as far down as the ridge lets it show
  vec2 m = moon(d);
  float t = (m.x - 27. + 9.87 * cameraPosition.x) / 85.;
  t *= t;
  float brow = 310. + 50. * exp2(-1.4427 * t * t) + 9.87 * (cameraPosition.y - 1.03);
  return mix(paper(bearing(d)), vec3(.945, .725, .49), step(length(m), 156.) * step(231. - m.y, brow));
}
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
  #ifdef USE_INSTANCING
    model = modelMatrix * instanceMatrix;
  #endif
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

/* ---------- the clearing ---------- */

const T1 = [ // y, left edge, right edge
  [-1880, 893, 921], [-1300, 814, 884], [-760, 700, 806], [-400, 634, 780], [-200, 588, 762], [0, 536, 745], [95, 511, 737], [200, 481, 719], [300, 455, 704],
  [400, 426, 692], [500, 394, 679], [563, 368, 674], [600, 343, 676], [625, 320, 690], [650, 292, 710], [690, 236, 752]];
const T3 = [
  [-2190, 1910, 1942], [-1400, 1862, 1970], [-760, 1818, 1986], [-400, 1786, 2004], [-150, 1762, 2006], [0, 1749, 1990], [120, 1742.5, 1965], [150, 1736.5, 1961.5], [175, 1731.5, 1958], [220, 1727.5, 1951], [250, 1722.5, 1947.5], [290, 1718, 1942.5], [322, 1715, 1938.5],
  [345, 1714, 1936.5], [365, 1713.5, 1936.5], [400, 1705, 1937], [435, 1693, 1937], [475, 1680.5, 1949], [500, 1672.6, 1957], [535, 1662, 1972], [570, 1648, 1986], [584, 1643, 1991], [594, 1630, 1995], [602, 1614, 1999], [615, 1603, 2008], [630, 1593, 2018], [655, 1565, 2050], [690, 1504, 2110]];
const T0 = [
  [-2310, 104, 134], [-1450, 16, 112], [-760, -60, 96], [-300, -122, 84], [0, -160, 60], [132, -186, 49.5], [290, -214, 33.5], [447, -240, 20.5], [526, -254, 15], [540, -258, 22], [560, -265, 30], [580, -273, 32], [600, -282, 40], [650, -316, 64], [700, -372, 120]];
const T4 = [
  [-2170, 2190, 2220], [-1400, 2148, 2246], [-760, 2116, 2260], [-300, 2092, 2270], [0, 2064, 2272], [150, 2048, 2274], [237, 2033, 2268], [300, 2027, 2264], [330, 2021, 2262], [440, 2000, 2258], [500, 1978, 2262], [560, 1936, 2290], [610, 1900, 2330], [660, 1850, 2390]];
const T2 = [
  [-1180, 1134, 1156], [-760, 1052, 1100], [-300, 960, 1024], [0, 897, 970.5], [105, 870, 947], [219, 846, 924.5], [343, 816, 896.5], [479, 782.5, 868], [600, 752, 846], [760, 706, 820]];

const DEPTH = { T0: 11, T1: 13, T2: 18.5, T3: 11.5, T4: 11.6 };
const foot = (rows, depth) => { const [l, r] = curve(rows)(650); return at((l + r) / 2, 650, depth); };

/* ---------- what the carving and the inks both have to know ---------- */

const px = depth => depth / PRINT.focal, M = px(EYE.z);
// The radio tower and its hill.
const hilltop = at(269, 370, 90), step = px(90), away = unit([hilltop[0], 0, hilltop[2] - EYE.z]), across = [-away[2], 0, away[0]];
const mast = (u, y, w = 0) => add(at(269 + u, y, 90), away, w * step);
// The flashlight: a flat wedge on the print, a cone in the round, cut off by the trunk it lands on.
const lens = upright(1057.5, 480, -0.13), shine = unit(sub(at(566, 474, 13.06), lens)), level = unit(cross(shine, [0, 1, 0])), lofty = cross(level, shine);
const girth4 = [0.118, 0.164], source = add(lens, shine, -0.15), throwing = hypot(...sub(at(566, 474, 13.06), source)); // half width and half height for every metre it travels
const SKIN = 1.24; // the cone is this much wider than the light, to leave room for the hairlines
// The dish of the listener, and where its neck holds it.
const hub = upright(1434, 232, 1.25), look = unit([-0.62, -0.1, 0.78]), socket = add(hub, look, -0.17);

function clearingHeight() {
  const wave = lattice(5), trunks = [foot(T1, DEPTH.T1), foot(T3, DEPTH.T3), foot(T0, DEPTH.T0), foot(T4, DEPTH.T4)];
  const banks = [[5.7, 0.5, 0.72, 4.6], [-2.2, -1.1, 0.2, 1.1], [3.4, -0.9, 0.03, 1.4], [-6.95, -1.8, 0.28, 0.13]]; // x, z, height, spread
  const dip = curve([[-2, 0], [-1.2, 0.02], [-0.2, 0.055], [0.8, 0.08], [1.8, 0.083], [2.25, 0.088], [2.52, 0.1], [2.8, 0.05], [3.1, 0.014], [3.4, 0]]); // the crest sags behind the camper
  const ragged = loop(a => 0.45 * wave(a * 2.2 + 40) + 0.16 * wave(a * 7));
  const behind = rise => ease(0.25, 0.95, max(0, -rise)); // the knoll is cut short behind the camper so the mist starts there
  const edge = a => mix(8.6, 4.6, behind(sin(a))) + ragged(Math.atan2(sin(a), cos(a)));
  const swell = (x, z, u, w, tall, wide) => { const k = ((x - u) * (x - u) + (z - w) * (z - w)) / wide; return k > 24 ? 0 : tall * Math.exp(-k); };
  const height = (x, z) => { // asked for a few hundred thousand times
    let y = 0.018 * wave(x * 1.7 + z * 2.3) + 0.012 * wave(x * 4.1 - z * 3.3 + 9);
    y -= 0.05 * max(0, -1.4 - z) + (z < -0.4 && x > -2 && x < 3.4 ? dip(x)[0] * ease(-0.4, -1.2, z) : 0);
    for (let i = 0; i < 4; i++) y += swell(x, z, trunks[i][0], trunks[i][2], 0.17, 1.5);
    for (let i = 0; i < 4; i++) y += swell(x, z, banks[i][0], banks[i][1], banks[i][2], banks[i][3]);
    y *= 1 - swell(x, z, 0.72, 0, 0.85, 0.8);
    const r = hypot(x, z), back = behind(z / (r || 1)), brink = mix(8.6, 4.6, back);
    if (r < brink - 0.62) return y; // the edge is no more ragged than that
    // Past the edge the soil goes on a little lower, out of the first camera's sight, for those that look down on it.
    const past = max(0, r - brink - ragged(Math.atan2(z, x))), low = min(past, 4.4 * back), over = past - low;
    return y - 0.12 * low - 0.25 * over - 0.55 * over * over / (1 + 0.12 * over);
  };
  return Object.assign(height, { edge });
}

/* ---------- the carving ---------- */

// Every number of the scene, by the name of its mesh. It needs no page, so a worker does it while the shaders compile.
// breathe: awaited between the steps, for a page that has to do this itself and wants to scroll and answer in the meantime.
// Stands in for a piece that another worker carves.
class Uncarved extends Carving {
  vertex() { return 0; }
}
for (const way of ['tube', 'limb', 'orb', 'disc', 'needle', 'rod', 'stroke', 'leaf']) Uncarved.prototype[way] = function() { return this; };

// share: 0 carves the woods, 1 what grows in them, 2 who stands in them, none carves it all.
const FIGURES = /^(beast|claws|dish|hiker|beam|motes)$/, GROWTH = /^(ferns|grass|grit|wood|boughs|limb|thicket)/;
async function carve(breathe = () => {}, share) {
  const mine = name => share === undefined || share === (FIGURES.test(name) ? 2 : GROWTH.test(name) ? 1 : 0), start = name => mine(name) ? new Carving() : new Uncarved();
  const ground = clearingHeight(), lines = await strokes(), carved = {};
  const place = (name, carving, more) => { if (mine(name)) carved[name] = { ...carving.data(), ...more }; };

  /* far hills: curtains of dots that thin out into the mist */
  const rise = (y, reach) => { // height above the first eye of print row y, `reach` metres ahead of it
    const t = (PRINT.height / 2 - y) / PRINT.focal;
    return reach * (t * cos(SLOPE) + sin(SLOPE)) / (cos(SLOPE) - t * sin(SLOPE));
  };
  const curtain = (name, radius, rows, other, lead = 0, base = 575) => {
    const c = start(name), n = 900, print = rows && curve(rows);
    let last;
    for (let i = 0; i <= n; i++) {
      const a = i / n * TAU - PI, dir = [sin(a), 0, -cos(a)], p = scale(dir, radius);
      const reach = EYE.z + radius * cos(a), x = PRINT.width / 2 + PRINT.focal * p[0] / (reach * cos(SLOPE));
      const w = !print || reach < radius * 0.4 ? 0 : ease(rows[0][0], rows[0][0] + 130, x) * (1 - ease(rows.at(-1)[0] - 130, rows.at(-1)[0], x));
      const far = mix(radius, reach, w), y = mix(other(a), w ? print(x)[0] : 0, w);
      const top = c.vertex([p[0], EYE.y + rise(y - lead, far), p[2]], dir, a * PRINT.focal, -lead, y - lead);
      const low = c.vertex([p[0], EYE.y + rise(base, far), p[2]], dir, a * PRINT.focal, base - y, base);
      if (i) c.index.push(last, low, top, last, last + 1, low);
      last = top;
    }
    place(name, c);
  };
  const hill = lattice(21), fall = curve([[0, 0], [30, 0], [47, 5], [70, 14], [95, 26], [126, 32], [148, 48], [200, 80], [262, 131]]), brow = r => fall(r)[0];
  const wander = loop(a => 338 - 44 * hill(a * 1.9 + 60) - 24 * hill(a * 4.3 + 20) - 7 * hill(a * 13 + 90) - 2 * hill(a * 41 + 140));
  await breathe();
  curtain('ridge', 210, [
    [-420, 300], [-260, 300], [-120, 262], [32, 277], [58, 279], [95, 295], [132, 308], [163, 312], [184, 326], [210, 342], [237, 354], [263, 358], [295, 358],
    [326, 350], [358, 337], [389, 332], [421, 318], [450, 312], [520, 306], [620, 292], [700, 276], [735, 281], [759, 288], [797, 279], [916, 271],
    [959, 268], [983, 274], [1011, 288], [1045, 302], [1078, 307], [1109, 305], [1135, 314], [1164, 329], [1192, 339], [1226, 340],
    [1254, 349], [1297, 362], [1340, 371], [1410, 395], [1560, 404], [1720, 380], [1900, 352], [2062, 338], [2260, 330], [2420, 330]],
  wander);
  const stand = loop(a => 402 - 22 * hill(a * 2.6 + 30) - 16 * hill(a * 6 + 70) + 60 * ease(0.1, 0.7, hill(a * 1.3 + 11)));
  await breathe();
  curtain('forest', 125, [
    [1060, 560], [1150, 490], [1190, 440], [1240, 426], [1290, 418], [1340, 416], [1400, 422], [1480, 434],
    [1540, 445], [1600, 462], [1700, 470], [1900, 470], [2062, 460], [2200, 430], [2420, 410]],
  a => abs(a) < 0.5 && a < 0.1 ? 640 : stand(a), 28);

  /* trunks */
  const trunk = (name, rows, depth, { sides = 56, top = rows[0][0], bottom = 690, cling = false } = {}) => {
    const c = start(name), row = curve(rows), rough = lattice(name.charCodeAt(1) * 7), knots = loop(j => 0.012 * rough(j * 26 + 3), 1, 0);
    // Where the trunk stands at row y, and which way the first camera lies from there. Angle 0 faces +z and grows to the right of the print.
    let kept; // a whole ring asks for the same row
    const axis = y => {
      if (kept?.y === y) return kept;
      const [l, r] = row(y), centre = at((l + r) / 2, y, depth);
      return kept = { y, centre, half: (r - l) / 2, camera: Math.atan2(-centre[0], EYE.z - centre[2]) };
    };
    const surface = (y, facing, lift = 0) => { // a point on the bark, or `lift` metres off it
      const { centre, half, camera } = axis(y), a = PI / 2 - facing, j = (a / TAU + 2) % 1, low = ease(520, 680, y);
      const lobes = 1 + low * 0.16 * sin(a * 3 + 1.1) * abs(sin(a + camera)) + knots(j) + 0.008 * loop(t => rough(y * 0.03 + t * 40), 1, 0)(j);
      const radius = half * px(depth) * cos(camera) * lobes + lift; // a trunk off the axis prints wider than it is
      return [centre[0] + cos(a) * radius, centre[1], centre[2] + sin(a) * radius];
    };
    c.tube(111, sides, (t, j) => {
      const i = Math.round(t * 111) - 1, u = max(0, i) / 110, y = mix(bottom, top, u * u * 0.6 + u * 0.4), facing = PI / 2 - j * TAU, p = surface(y, facing), [sx, sy] = seen(p), [l, r] = row(sy);
      if (cling) p[1] += min(0, ground(p[0], p[2])) * ease(1.2, 0, p[1]); // roots follow the knoll where it falls away
      if (i < 0) p[1] -= 0.2; // and end under the soil
      return [...p, (2 * sx - l - r) / (r - l), sy, facing - axis(y).camera];
    });
    const p = c.position;
    place(name, c, { rise: Float32Array.from(c.tone, (_, i) => p[i * 3 + 1] - ground(p[i * 3], p[i * 3 + 2])) }); // metres above the soil
    return { axis, surface, size: px(depth), row };
  };
  await breathe();
  const t1 = trunk('T1', T1, DEPTH.T1);
  await breathe();
  const t3 = trunk('T3', T3, DEPTH.T3);
  await breathe();
  const t0 = trunk('T0', T0, DEPTH.T0);
  await breathe();
  const t4 = trunk('T4', T4, DEPTH.T4);
  await breathe();
  const t2 = trunk('T2', T2, DEPTH.T2, { sides: 28, bottom: 760 });

  // Trunks the first camera cannot see: behind the others, or just outside the sheet.
  const upstart = (x, z, r, lean = 0, bend = 0) => {
    const depth = EYE.z - z, s = px(depth), base = PRINT.horizon + EYE.y / s;
    return [[base - 15.5 / s, 0.15], [base - 12 / s, 0.5], [base - 9 / s, 0.75], [base - 6 / s, 0.91], [base - 3.6 / s, 1], [base - 1.7 / s, 1.04], [base - 90, 1.12], [base - 40, 1.3], [base, 1.8], [base + 60, 2.8]].map(([y, k]) => {
      const up = (base - y) * s, c = PRINT.width / 2 + (x + lean * up + bend * up * up) / s;
      return [y, c - r * k / s, c + r * k / s];
    });
  };
  await breathe();
  const t5 = trunk('T5', upstart(7.07, -5.2, 0.34, 0.02), 19.2, { sides: 32, cling: true });
  await breathe();
  const t6 = trunk('T6', upstart(-4.1, -5.5, 0.4, 0.17), 19.5, { sides: 32, cling: true });
  await breathe();
  const t7 = trunk('T7', upstart(8.5, -2.6, 0.42, -0.03), 16.6, { cling: true });
  await breathe();
  const t8 = trunk('T8', upstart(-8.75, -2.2, 0.46, 0.05), 16.2, { cling: true });

  /* the knoll */
  const soil = start('ground'), clod = (t, j) => { const r = mix(11.5, 0.02, t ** 0.8), a = j * TAU, x = cos(a) * r, z = sin(a) * r; return [x, ground(x, z), z, x / px(14), z / px(14), r]; };
  await breathe();
  soil.tube(46, 120, clod);
  const footing = (x, z) => { // the height of its facets, for what stands on them
    const i = Math.trunc(((11.5 - hypot(x, z)) / 11.48) ** 1.25 * 46), j = Math.trunc((Math.atan2(z, x) / TAU + 1) % 1 * 120), [a, b, c, d] = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([i, j]) => clod(i / 46, j / 120));
    const side = p => (c[0] - b[0]) * (p[2] - b[2]) - (c[2] - b[2]) * (p[0] - b[0]), n = cross(sub(c, b), sub(side(a) * side([x, 0, z]) > 0 ? a : d, b));
    return b[1] - (n[0] * (x - b[0]) + n[2] * (z - b[2])) / n[1];
  };
  await breathe();
  place('ground', soil);

  const march = [5];
  while (march.at(-1) < 20) march.push(march.at(-1) + 0.1);
  const land = (x, y, lift = 0) => { // the ground seen through a print pixel, or the point `lift` metres above it
    const over = d => { const p = at(x, y, d); return p[1] - ground(p[0], p[2]) - lift; };
    let i = 0;
    for (let gap; march[i] < 20 && (gap = over(march[i])) > 0;) i += i < 10 ? 1 : max(1, Math.floor(gap / 0.09)); // past the near rim no step comes closer to the ground than that
    if (!(march[i] < 20)) return null;
    let a = march[max(0, i - 1)], b = march[i];
    for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (over(m) > 0) a = m; else b = m; }
    return at(x, y, b);
  };
  const on = (points, z0, z1 = z0) => points.map(([x, y], i) => upright(x, y, mix(z0, z1, i / (points.length - 1))));

  /* radio tower: a square lattice standing corner-on, guyed to its hill */
  await breathe();
  const steel = start('tower');
  const corners = [[-1, 0], [0, -1], [1, 0], [0, 1]];
  // From the first camera the far faces lie exactly behind the near ones; from anywhere else the mast is square.
  const facet = (u, y, w) => at(269 + u, y, 90 + w * step);
  const lattice4 = (levels, half, leg, brace) => levels.forEach(([y, bar], i) => corners.forEach(([u, w], k) => {
    const [u2, w2] = corners[(k + 1) % 4], h = half(y), p = facet(u * h, y, w * h), q = facet(u2 * h, y, w2 * h);
    if (bar) steel.rod(p, q, bar * step);
    if (!i) return;
    const [above] = levels[i - 1], g = half(above), a = facet(u * g, above, w * g), b = facet(u2 * g, above, w2 * g);
    steel.rod(a, p, leg * step).rod(a, q, brace * step).rod(b, p, brace * step);
  }));
  lattice4([[222, 0.55], [243, 0.55], [258, 0], [273, 0.55], [288.3, 0.85], [311.4, 0.85], [338.3, 0.85], [375, 0]], y => 10.3 + (y - 240) * 0.13, 1.35, 0.68);
  lattice4([[150, 0], [162, 0.3], [170, 0.3], [178, 0.3], [185, 0.35], [191, 0.45], [197.5, 0.5], [205, 0.5], [212, 0.4]], y => 0.9 + (y - 150) * 0.118, 0.95, 0.5);
  steel.limb([[...mast(0.5, 158), 1.5 * step], [...mast(0.5, 136), 1.4 * step], [...mast(0.5, 134), 1.1 * step], [...mast(0.5, 121), step]], { sides: 6, steps: 6 });
  for (const [y, r] of [[212.3, 0.9], [216, 0.35], [220.3, 1.45]]) for (let i = 0; i < 20; i++) { // the open platform
    const a = i / 20 * TAU, b = (i + 1) / 20 * TAU;
    steel.rod(mast(cos(a) * 18.6, y, sin(a) * 18.6), mast(cos(b) * 18.6, y, sin(b) * 18.6), r * step);
  }
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * TAU; steel.rod(mast(cos(a) * 18.6, 212.3, sin(a) * 18.6), mast(cos(a) * 18.6, 220.3, sin(a) * 18.6), 0.45 * step); }
  for (const [u, w] of corners) {
    for (const r of [19.5, 25.6]) steel.rod(mast(u * r, 202.7, w * r), mast(u * r, 228.5, w * r), 0.95 * step);
    steel.rod(mast(u * 22.7, 205, w * 22.7), mast(u * 22.7, 227, w * 22.7), 0.35 * step).rod(mast(u * 7.5, 220.3, w * 7.5), mast(u * 19.5, 220.3, w * 19.5), 0.5 * step);
    for (const y of [206, 215.5, 225.7]) steel.rod(mast(u * 19.5, y, w * 19.5), mast(u * 25.6, y, w * 25.6), 0.4 * step);
  }
  steel.orb(mast(-13.1, 181.9), scale([0, 1, 0], 12 * step), add(scale(across, 4.4 * step), away, -2 * step), add(scale(away, 11 * step), across, 2.5 * step));
  for (const [r, ...line] of [
    [0.35, [-13.4, 161], [-13.4, 171]], [0.25, [-13.5, 193], [-13.5, 204.5]], [0.7, [-8, 186], [-4, 185]], [0.7, [-8.3, 187], [-7.5, 200], [-6.5, 204]],
    [0.8, [11.8, 178.5], [11.8, 203.5]], [0.7, [11.8, 202], [8, 202.5]], [0.8, [-3.8, 155], [-3.8, 168]], [0.6, [-3.8, 155.5], [0, 155.5]]]) {
    line.slice(1).forEach((p, i) => steel.rod(mast(...line[i]), mast(...p), r * step));
  }
  // How far the hill has dropped, in print pixels, r of them from its top in direction a. The bushes of its crest stand a little higher.
  await breathe();
  const drop = (r, a) => 2.5 + brow(r) * (1 + 0.1 * sin(a * 3 + 0.4) * ease(60, 200, r)) + (r > 30 ? 1.6 * loop(t => hill(t * 9 + r * 0.06), TAU, 0)(a) + 2.2 * ease(30, 60, r) * loop(t => hill(t * 23 + r * 0.31), TAU, 0)(a) : 0);
  for (const [u, w, u2, w2, r] of [[-13, 0, -108, 0, 0.68], [13.2, 0, 104, 0, 0.68], [-5, 7, -66, 80, 0.3], [12, 5, 60, 80, 0.3]]) {
    const end = mast(u2, 370, w2), from = scale(sub(end, hilltop), 1 / step), x = dot(from, across), z = dot(from, away);
    steel.rod(mast(u, 247.8, w), add(end, [0, -1, 0], (drop(hypot(x, z), Math.atan2(-z, x)) + 2) * step), r * step);
  }
  await breathe();
  place('tower', steel);

  await breathe();
  const mound = start('mound');
  mound.tube(44, 150, (t, j) => {
    const r = 262 * (1 - t) ** 1.2 + 0.01, a = j * TAU, low = drop(r, a);
    return [...add(add(add(hilltop, across, cos(a) * r * step), away, -sin(a) * r * step), [0, -1, 0], low * step), 269 + cos(a) * r, 99, 370 + low];
  });
  place('mound', mound);

  /* what stands in the mist: cut-outs that carry the print's own ink and always turn to the viewer */
  // name: left, top, width and height on the print, its corner on the sheet, the print column of the trunk
  const STAND = {
    A: [27, 294, 65, 112, 255, 1392, 62], A2: [73, 322, 34, 84, 485, 1263, 87], B: [91, 318, 63, 100, 324, 1392, 117], E: [185, 432, 89, 120, 429, 885, 230],
    F: [303, 408, 84, 144, 438, 2, 341], G: [261, 465, 61, 89, 436, 1392, 304], H: [379, 362, 44, 54, 240, 1511, 399], I: [371, 406, 41, 82, 2, 1511, 390],
    c1: [140, 366, 32, 38, 411, 1511, 156], c2: [185, 351, 33, 39, 374, 1511, 201], c4: [321, 359, 36, 35, 447, 1511, 335], J: [693, 300, 91, 158, 416, 244, 734],
    K: [764, 364, 41, 94, 391, 1392, 782], L: [885, 370, 42, 82, 47, 1511, 905], M: [901, 292, 124, 186, 316, 687, 960], N: [995, 337, 109, 139, 316, 885, 1046],
    P: [1333, 348, 89, 142, 223, 885, 1385], Q: [1398, 364, 72, 124, 444, 687, 1431], R: [1453, 399, 50, 81, 93, 1511, 1475], S: [1488, 434, 37, 46, 288, 1511, 1505],
    U: [1506, 352, 97, 136, 425, 1078, 1557], V: [1591, 403, 40, 77, 147, 1511, 1610], W: [1306, 453, 45, 55, 191, 1511, 1329], X: [1276, 472, 41, 44, 329, 1511, 1296],
    left: [8, 358, 217, 189, 2, 885, 90], mid: [688, 408, 115, 115, 366, 1263, 745], camp: [854, 403, 249, 115, 2, 1392, 990],
    line: [1184, 362, 419, 181, 2, 1078, 1400], right: [1298, 438, 360, 125, 2, 1263, 1480], crest: [136, 352, 310, 194, 2, 687, 269],
    lowl: [8, 402, 432, 238, 2, 2, 224], lowm: [690, 405, 410, 235, 2, 244, 895], lowr: [1195, 440, 509, 200, 2, 483, 1450],
  };
  await breathe();
  const stands = [];
  // Set a tile up with its trunk through `p` at its upper edge; `s` metres for a pixel of the print, drawn `k` times as large.
  const stand4x = (name, p, s, { k = 1, flip = false, dense = 1, kind = 0, wing = [0, 0, 0, 0], pinned = false } = {}) => { // kind 1 fades at its borders, 2 also hides from the first view, 3 is only there for it, -1 and 3 are mist and thin out at both ends once the camera leaves that view, -2 is the hill, which does so only a little, 0.4 makes way for a 1.6 once the camera leaves; wing: pixels it goes on at either end, and how far in from there its ink starts; pinned: in the first view it lies on the print to the pixel
    const [x, y, w, h, u, v, trunk4] = STAND[name];
    stands.push({ root: [p[0], p[1], p[2], s * k], span: [(flip ? trunk4 - x - w : x - trunk4) - wing[0], w + wing[0] + wing[1], h], tile: flip ? [u + w, v, u, v + h] : [u - wing[0], v, u + w + wing[1], v + h], dense: [dense, kind], ends: [u + wing[2] + 0.5, u + w - wing[3] - 0.5], shift: pinned ? [u - x, v - y, 1] : [0, 0, 0] });
  };
  const there = (name, depth, kind, wing) => { // exactly where the print has it
    const [, y, , , , , trunk4] = STAND[name];
    stand4x(name, upright(trunk4, y, EYE.z - depth), depth / PRINT.focal, { kind, wing, pinned: true });
  };
  for (const [name, depth] of Object.entries({
    crest: 90, H: 90, X: 62, S: 60, W: 58, V: 55, R: 52, Q: 47, L: 46, U: 45, P: 44, A: 42, J: 41, B: 40, N: 38, M: 36, E: 31, F: 29 })) there(name, depth, name === 'crest' ? -2 : 0);
  // On the print these stand half behind a neighbour, so a whole tree takes over once the camera leaves.
  for (const [name, depth, whole, k, flip] of [['K', 50, 'Q', 0.76, true], ['A2', 46, 'R', 1.03, true], ['I', 36, 'Q', 0.8, true], ['G', 33, 'Q', 0.72, false]]) {
    there(name, depth, 0.4);
    stand4x(whole, upright(STAND[name][6], STAND[name][1], EYE.z - depth), depth / PRINT.focal, { k, flip, dense: 1.25, kind: 1.6 });
  }
  // The mist at the feet of those trees. Where a trunk or the camper hides an end of it on the print, it goes on a little behind them.
  there('line', 115, -1, [60, 0, 13, 0]);
  for (const [name, depth, ...wing] of [['left', 78, 60, 0, 11, 0], ['right', 49, 0, 0, 0, 0], ['mid', 42, 60, 60, 15, 15], ['camp', 37, 60, 60, 23, 21],
    ['lowl', 60, 60, 60, 2, 2], ['lowm', 40, 60, 60, 2, 2], ['lowr', 47, 60, 60, 2, 2]]) there(name, depth, 3, wing);
  const chance = seeded(77);
  stand4x('U', upright(1994, 166, EYE.z - 34), 34 / PRINT.focal, { k: 1.7, flip: true, dense: 0.8, kind: 1 }); // one that shows between the trunks at the right
  await breathe();
  for (let i = 0; i < 124; i++) {
    const a = (i + chance(-0.42, 0.42)) / 124 * TAU, r = chance(25, 50), p = [sin(a) * r, 0, -cos(a) * r], name = 'MNPUJFFQE'[Math.floor(chance(0, 9))];
    const depth = EYE.z - p[2], s = px(r + 14.5), k = chance(0.85, 1.45) * (chance() < 0.2 ? 0.7 : 1), foot4 = chance(474, 506), tall = STAND[name][3] * k;
    if (depth > 0 && abs(p[0]) < depth * 0.4663 + 3.5) continue; // the print already says what stands there
    stand4x(name, [p[0], EYE.y + (PRINT.horizon - foot4 + tall) * s, p[2]], s, { k, flip: chance() < 0.5, dense: mix(1.04, 0.72, (r - 25) / 25), kind: 1 });
  }
  for (let i = 0; i < 60; i++) { // bushes on the hill, for the sides the print does not show
    const a = chance(0, TAU), r = chance(34, 175), u = cos(a) * r, w = sin(a) * r, name = ['c1', 'c2', 'c4', 'H'][i & 3], k = chance(0.5, 1.05), p = mast(u, 370, w);
    if (w > -20 && abs(u) < 135) continue;
    stand4x(name, add(p, [0, 1, 0], (STAND[name][3] * k - 9 - brow(r)) * step), step, { k, flip: chance() < 0.5, dense: 1.1, kind: 2 });
  }
  await breathe();
  if (mine('spruces')) carved.spruces = Object.fromEntries(['root', 'span', 'tile', 'dense', 'ends', 'shift'].map(key => [key, new Float32Array(stands.flatMap(t => t[key]))]));

  const plant = (name, make, list, plain) => { // list: [position, height, girth, turn]
    if (!mine(name)) return;
    const c = new Carving();
    make(c);
    // A ball around each of them tells whether any of it can be in view.
    const sides = [0, 1, 2].map(k => c.position.filter((_, i) => i % 3 === k)), middle = sides.map(side => (side.reduce((a, b) => max(a, b)) + side.reduce((a, b) => min(a, b))) / 2);
    const far = sides[0].reduce((most, x, i) => max(most, hypot(x - middle[0], sides[1][i] - middle[1], sides[2][i] - middle[2])), 0);
    const matrices = [], balls = [];
    for (const [p, height, girth, turn] of list) {
      const a = cos(turn) * girth, b = sin(turn) * girth;
      matrices.push(a, 0, -b, 0, 0, height, 0, 0, b, 0, a, 0, p[0], p[1], p[2], 1);
      balls.push(p[0] + a * middle[0] + b * middle[2], p[1] + height * middle[1], p[2] - b * middle[0] + a * middle[2], far * max(height, girth));
    }
    carved[name] = { ...c.data(plain), matrices: new Float32Array(matrices), balls: new Float32Array(balls) };
  };
  // Axes that lay a sprig along [x, y] in the plane of `out` and up, rolled about its own length.
  const tilt = (out, rise, roll) => {
    const side = cross(out, [0, 1, 0]), along = add(scale(out, cos(rise)), [0, 1, 0], sin(rise)), over = add(scale(out, -sin(rise)), [0, 1, 0], cos(rise));
    return [along, add(scale(over, cos(roll)), side, sin(roll)), add(scale(side, cos(roll)), over, -sin(roll))];
  };
  const sprig = (c, name, axes, size, tone = 0, lift = 0, root = [0, 0, 0]) => {
    const put = (x, y, d) => add(add(add(root, axes[0], x * size), axes[1], y * size), axes[2], (d + lift) * size);
    for (const line of lines[name]) c.stroke(line, { put, wide: () => size, axes, tone });
  };

  /* boughs, stroke for stroke */
  const fir = start('boughs');
  const metres = p => px(EYE.z - p[2]);
  const hung = z0 => (x, y, d) => { const z = typeof z0 === 'function' ? z0(x) : z0; return upright(x, y, z + d * px(EYE.z - z)); };
  const bushy = seeded(9), sprout = seeded(23);
  const hang = (depth, names) => {
    const put = hung(EYE.z - depth);
    for (const name of names) for (const drawn of lines[name]) {
      if (drawn.every(p => p[1] < 9) && hypot(drawn[0][0] - drawn.at(-1)[0], drawn[0][1] - drawn.at(-1)[1]) < 8) continue; // two needles the edge of the sheet cut from their bough
      const line = drawn.map(p => p[1] < -5 ? [p[0] + (name === 'b3' ? 7 : 0), ...p.slice(1)] : p); // off the sheet, on the way to its limb
      fir.stroke(line, { put, wide: metres, flat: 0.75 });
      let since = 4;
      line.forEach((p, i) => { // needles towards and away from the first camera: it sees them end on, the others see a full bough
        if (i) since += hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]);
        if (p[3] < 2.1 || since < 5) return;
        since = 0;
        for (const way of [-1, 1]) {
          const a = put(...p), b = put(p[0] + bushy(-0.45, 0.45) * p[3], p[1] + bushy(-0.45, 0.45) * p[3], p[2] + way * bushy(11, 22));
          fir.needle(a, sub(b, a), bushy(1.5, 2.2) * px(depth));
        }
      });
    }
  };
  await breathe();
  hang(DEPTH.T0, ['b0', 'b0t', 'b0m']);
  await breathe();
  hang(DEPTH.T1, ['b1l', 'b1r', 'b1t']);
  await breathe();
  hang(DEPTH.T2, ['b2l', 'b2r']);
  await breathe();
  hang(DEPTH.T3, ['b3', 'b4']);
  await breathe();
  hang(DEPTH.T4, ['b5']);
  await breathe();
  for (const [depth, w, from, d, ...points] of [ // above the sheet: the limbs that carry the boughs cut by its upper edge (from null: out of their trunk), and the twigs on them
    [13, 3.6, null, -28, [560, -66], [526, -36], [499, -5]], [13, 2, -14, -32, [526, -36], [517, -20], [513, -5]], [13, 3.8, null, 0, [750, -70], [784, -38], [811, -5]],
    [13, 1.8, 0, 0, [791, -30], [811, -16], [828, -6]], [18.5, 4.2, null, 7, [916, -56], [890, -28], [871, -5]], [18.5, 2, 5, 7, [882, -18], [866, -11], [856, -4]],
    [18.5, 4.4, null, 8, [958, -64], [986, -36], [1004, -5]],
    [11.5, 5.6, null, 0, [1780, -88], [1700, -54], [1620, -42], [1530, -35], [1440, -24], [1360, -17], [1284, -8]], [11.5, 4.4, 0, 0, [1664, -46], [1651, -24], [1647, -5]],
    [11.5, 3.8, 0, 0, [1506, -33], [1485, -17], [1477, -5]], [11.5, 4.9, 0, 0, [1452, -26], [1426, -14], [1416, -5]], [11.5, 2.4, 0, 0, [1378, -18], [1370, -11], [1368, -5]],
    [11.5, 1.3, 0, 0, [1752, -76], [1738, -36], [1732, -5]], [11.5, 1.2, 0, 0, [1692, -51], [1680, -24], [1675, -5]], [11.6, 1.5, null, 0, [2096, -44], [2062, -28], [2037, -5]], [11.5, 1.3, null, -6, [1986, -40], [1996, -20], [2002, -5]]]) {
    const drawn = on(points, EYE.z - depth + from * px(depth), EYE.z - depth + d * px(depth)).map((p, i) => [...p, px(depth) * w * (i < points.length - 1 ? mix(1, 0.8, i / (points.length - 1)) : points.length > 4 ? 0.12 : 0.5)]);
    if (from === null) drawn.unshift([...[t1, t2, t3, t4].find(t => t.size === px(depth)).axis(points[0][1] - 3).centre, px(depth) * w]);
    fir.limb(drawn, { sides: 5, steps: points.length * 3 + 2 });
    const trace = curve(points.map(([x, y], i) => [i / (points.length - 1), x, y])), put = hung(EYE.z - depth), way = Math.sign(points.at(-1)[0] - points[0][0]);
    if (points.length < 5) {
      if (from === null && w > 3) for (let i = 0; i < 7; i++) { // sprigs where the sheet ended
        const t = mix(0.34, 0.98, i / 6), yaw = (i % 3 - 1) * sprout(0.3, 0.9);
        sprig(fir, ['s2', 's3', 's1'][i % 3], tilt([way * cos(yaw), 0, sin(yaw)], i & 1 ? sprout(-0.15, 0.3) : sprout(-0.8, -0.45), sprout(-0.6, 0.6)), px(depth) * mix(0.5, 0.36, t) * sprout(0.9, 1.1), 0, 0, put(...trace(t), mix(0, d, t)));
      }
      continue;
    }
    for (let i = 0; i < 150; i++) { // the long one is a full bough from behind
      const [x, y] = trace(bushy(0.12, 1)), a = put(x, y, 0), b = put(x - bushy(6, 22), y - bushy(-1, 13), (i & 1 ? 1 : -1) * bushy(4, 26));
      fir.needle(a, sub(b, a), bushy(1.5, 2.6) * px(depth));
    }
    for (let i = 0; i < 16; i++) { // and carries boughs of its own above the sheet
      const t = mix(0.1, 0.93, i / 15), [x, y] = trace(t), side = i % 3 - 1, yaw = side * bushy(0.5, 1);
      sprig(fir, ['s3', 's2', 's1'][i % 3], tilt([-cos(yaw), 0, sin(yaw)], i & 1 ? bushy(0.12, 0.42) : bushy(-0.62, -0.25), bushy(-0.7, 0.7)), px(depth) * mix(0.74, 0.46, t) * bushy(0.9, 1.1), 0, 0, put(x, y, 0));
    }
  }
  await breathe();
  if (mine('boughs')) carved.boughs = fir.data(true);

  /* boughs the first camera cannot see, for the rest of the turn */
  const DROOP = 0.5, REACH = [248, 156, 135]; // a sprig leans this far down; its length in print pixels
  const limbs = [[], [], []];
  const fringe = (tree, count, low, high, cover = tree, small = 1) => {
    const out = (p, half) => { // off the sheet, or behind the trunk
      const [x, y] = seen(p), [l, r] = cover.row(y);
      return EYE.z - p[2] < 0.5 || y < -half || x < -half || x > PRINT.width + half || p[2] < cover.axis(y).centre[2] && x - half > l && x + half < r;
    };
    for (let i = 0; i < count; i++) for (let go = 0; go < 14; go++) {
      const kind = i % 3, y = mix(low, high, (i + chance(0, 0.6)) / count), facing = chance(-PI, PI), root = tree.surface(y, facing, -0.03), size = tree.size * chance(0.9, 1.25) * small;
      const far = REACH[kind] * size, along = [sin(facing) * cos(DROOP), -sin(DROOP), cos(facing) * cos(DROOP)], wide = size / px(EYE.z - root[2]);
      if (![[0.35, 40], [0.7, 34], [1, 12]].every(([t, half]) => out(add(root, along, far * t), half * wide))) continue;
      limbs[kind].push([root, size, size, -Math.atan2(cos(facing), sin(facing))]);
      break;
    }
  };
  await breathe();
  fringe(t0, 14, 330, -520);
  fringe(t1, 15, 330, -560);
  await breathe();
  fringe(t3, 15, 250, -520);
  fringe(t4, 14, 300, -480);
  await breathe();
  fringe(t2, 9, -60, -560);
  fringe(t5, 14, 210, -480, t3, 0.66);
  fringe(t6, 14, 210, -480, t1, 0.66);
  await breathe();
  for (const t of [t7, t8]) fringe(t, 18, 235, -480, t, 0.6);
  const airy = seeded(131);
  const crown = (tree, count, low, high, small = 1) => { // higher up, for tall screens and for the far side of the turn: shorter and shorter towards the top
    for (let i = 0; i < count; i++) {
      const t = (i + airy(0, 0.5)) / count, facing = i * 2.4 + tree.size * 900 + airy(-0.5, 0.5), size = tree.size * airy(0.9, 1.2) * small * mix(1, 0.5, t);
      limbs[i % 3].push([tree.surface(mix(low, high, t), facing, -0.03), size, size, -Math.atan2(cos(facing), sin(facing))]);
    }
  };
  await breathe();
  crown(t0, 15, -560, -1900);
  crown(t1, 14, -600, -1600);
  await breathe();
  crown(t3, 15, -560, -1800);
  crown(t4, 14, -520, -1750);
  await breathe();
  crown(t2, 8, -590, -1130, 0.85);
  crown(t5, 9, -500, -960, 0.74);
  crown(t6, 9, -500, -960, 0.74);
  for (const t of [t7, t8]) crown(t, 11, -510, -1180, 0.7);
  await breathe();
  for (const list of limbs) for (const limb of list) { // one that points at the first camera would print as a blot
    const [root] = limb, [, y] = seen(root), ways = [SHEETS.wide, SHEETS.tall].map(({ turn }) => unit(sub([EYE.z * sin(turn), EYE.y, EYE.z * cos(turn)], root)));
    const blot = () => ways.some(way => { const d = dot([cos(limb[3]) * cos(DROOP), -sin(DROOP), -sin(limb[3]) * cos(DROOP)], way); return d > 0.3 || d < -0.7; });
    for (let go = 0; go < 9 && y < -40 && y > -1300 && blot(); go++) limb[3] += 0.4;
  }
  const back = [[1660, 252, 1], [1700, 250, 0.86], [1750, 245, 0.62], [1800, 230, 0.38], [1850, 219, 0.14]].map(p => upright(...p)); // the listener's
  limbs.forEach((list, kind) => limbs[kind] = list.filter(([root, size, , turn]) => [0.6, 0.8, 1].every(t => {
    const p = add(root, [cos(turn) * cos(DROOP), -sin(DROOP), -sin(turn) * cos(DROOP)], REACH[kind] * size * t);
    const [x, y] = seen(p), bare = p[2] < 5 && x > 1920 && x < 2010 && y > 290 && y < 480; // the print keeps the gap between the trunks at the right open
    return !bare && back.every(q => hypot(...sub(p, q)) > 0.5);
  })));
  [[['s0', 0, 1], ['s0', 1.45, 0.86]], [['s2', 0.1, 1], ['s3', 1.3, 1.05], ['s2', -1, 0.8]], [['s3', 0, 1], ['s1', 1.2, 1.05], ['s3', -1.1, 0.84]]].forEach((set, i) =>
    plant('limb' + i, c => set.forEach(([name, roll, size]) => sprig(c, name, tilt([1, 0, 0], -DROOP, roll), size)), limbs[i], true));

  const bed = (x, y, lift) => { // where something printed at x, y can lie
    let best = land(x, y, lift);
    for (const t of [t0, t1, t3, t4]) {
      const [l, r] = t.row(y);
      if (x <= l || x >= r) continue;
      let v = y, u = (2 * x - l - r) / (r - l), p;
      for (let i = 0; i < 10; i++) {
        p = t.surface(v, Math.asin(clamp(u, -0.98, 0.98)) + t.axis(v).camera, lift);
        const [sx, sy] = seen(p);
        u += (x - sx) / (r - l) * 1.6;
        v += (y - sy) * 0.8;
      }
      if (v < 690 && (!best || p[2] > best[2])) best = p;
    }
    return best ?? upright(x, y, -1.7);
  };

  /* ferns */
  await breathe();
  const ferns = start('ferns');
  const leafs = async (z, names, flat, tone = 0, lying = tone) => {
    const hold = hung(z), put = (...at) => { // what would grow through the ground or a root lies on it
      const p = hold(...at), q = lying && bed(at[0], at[1], tone > 1.5 ? 0.015 : 0.03);
      return q && p[2] < q[2] ? q : p;
    };
    for (const name of names) for (const line of lines[name]) {
      await breathe();
      ferns.stroke(line, { put, wide: metres, flat, tone });
    }
  };
  await leafs(-1.7, ['f0'], 0.6);
  await leafs(-1.85, ['f1'], 0.6);
  await leafs(x => mix(-1.9, -0.8, clamp((x - 1262) / 360)), ['f2'], 0.6);
  await leafs(-2.6, ['f4'], 0.6, 2, 0); // between the two trunks at the right: the tallest fronds of a clump on the far side
  await breathe();
  for (let k = 0, tuft = seeded(31), root = [7.12, ground(7.12, -2.6) - 0.01, -2.6]; k < 11; k++) {
    const a = (k + tuft(-0.25, 0.25)) / 11 * TAU, tall = k % 3 === 0;
    sprig(ferns, `l${k % 4}b`, tilt([cos(a), 0, sin(a)], tall ? tuft(1.3, 1.45) : tuft(0.4, 1), tuft(0.5, 1.1) * (k & 1 ? 1 : -1)), tall ? tuft(0.0052, 0.0058) : tuft(0.0036, 0.0048), 2, 0, root);
  }
  await leafs(x => mix(4.6, 5.7, clamp((x - 20) / 128)), ['o0b'], 0.25, 2);
  await leafs(x => mix(4.6, 5.7, clamp((x - 20) / 128)), ['o0'], 0.4, 1.25);
  await leafs(x => mix(4.9, 4.3, clamp((x - 1784) / 150)), ['o1b'], 0.25, 2);
  await leafs(x => mix(4.9, 4.3, clamp((x - 1784) / 150)), ['o1'], 0.4, 1.25);
  await breathe();
  place('ferns', ferns);
  await breathe();
  const thickets = [[], []];
  for (let i = 0; i < 84; i++) {
    const a = chance(0, TAU), rim = ground.edge(a), r = rim - chance(-0.2, i % 3 ? 1.3 : 3.6), p = [cos(a) * r, 0, sin(a) * r];
    p[1] = ground(p[0], p[2]) - 0.01;
    const s = chance(0.0040, 0.0056), [x, y] = seen(p), top = seen(add(p, [0, 1, 0], s * 170))[1], depth = EYE.z - p[2];
    if (depth > 1 && x > -140 && x < 2200 && y < 1250 && !(top > 656 && p[2] < -2)) continue; // the print says what grows there, unless the crest hides it
    thickets[i % 2].push([p, s, s, chance(0, TAU)]);
  }
  const peeps = (p, s) => { const [x, y] = seen(p); return EYE.z - p[2] > 1 && x > -140 && x < 2200 && y >= 1250 && seen(add(p, [0, 1, 0], s * 190))[1] < 1000; }; // a tip over the lower edge of the first view
  const clear = ([p, s]) => !peeps(p, s) && [t0, t1, t3, t4, t7, t8].every(t => { // nothing grows out of a root
    const { centre, half } = t.axis(PRINT.horizon + EYE.y / t.size);
    return hypot(p[0] - centre[0], p[2] - centre[2]) > half * t.size + 0.35;
  });
  await breathe();
  thickets.map(list => list.filter(clear)).forEach((list, i) => plant('thicket' + i, c => {
    const random = seeded(90 + i), count = 7 + i;
    for (let k = 0; k < count; k++) {
      const a = (k + random(-0.25, 0.25)) / count * TAU, axes = tilt([cos(a), 0, sin(a)], random(0.3, 1), random(0.5, 1.1) * (k & 1 ? 1 : -1)), size = random(0.72, 1.08);
      sprig(c, `l${(k + i) % 4}b`, axes, size, 2);
      sprig(c, `l${(k + i) % 4}`, axes, size, 1, 3);
    }
  }, list));

  /* ragged grass along every crest */
  await breathe();
  const grass = start('grass');
  for (let i = 0; i < 900; i++) {
    if (i % 100 === 0) await breathe();
    const a = chance(0, TAU), r = ground.edge(a) + chance(-1.5, 0.5), x = cos(a) * r, z = sin(a) * r, y = ground(x, z) - 0.012;
    for (let k = 0; k < 4; k++) {
      const turn = chance(0, TAU), lean = chance(0.4, 1.6), tall = chance(0.015, 0.045) * (chance() < 0.06 ? 2 : 1), d = [cos(turn), 0, sin(turn)];
      grass.leaf([x + d[0] * 0.02, y, z + d[2] * 0.02], [d[0] * lean * tall, tall, d[2] * lean * tall], [d[2], 0, -d[0]], chance(0.004, 0.0085));
    }
  }
  await breathe();
  place('grass', grass);

  /* pale grit on the black ground */
  await breathe();
  const grit = start('grit'), sow = seeded(512);
  const crumb = (x, z, size, heading = 0) => { // round specks, now and then a dull chip lying along the rows
    const chip = sow() < 0.1, a = chip ? heading + sow(-0.25, 0.25) : sow(0, TAU), b = chip ? 0 : sow(-0.2, 1.4), far = size * (chip ? sow(5, 10) : sow(0.8, 2.2));
    grit.needle([x, ground(x, z) + size * 0.6, z], [cos(a) * cos(b) * far, abs(sin(b)) * far, sin(a) * cos(b) * far], size * sow(0.5, 1), chip ? sow(0, 0.2) : sow(0.35, 0.8));
  };
  for (let i = 0; i < 1700; i++) { if (i % 100 === 0) await breathe(); const p = land(sow(-60, 2120), sow(654, 778)); if (p) crumb(p[0], p[2], px(EYE.z - p[2])); }
  for (let i = 0; i < 1900; i++) {
    if (i % 200 === 0) await breathe();
    const a = sow(0, TAU), r = ground.edge(a) * sow() ** (1 / 3), x = cos(a) * r, z = sin(a) * r, [u, v] = seen([x, 0, z]);
    if (u > -60 && u < 2120 && v > 654 && v < 778) continue;
    crumb(x, z, px(11), a + PI / 2);
  }
  for (let i = 0; i < 700; i++) { const a = -PI / 2 + sow(-1.25, 1.25), r = sow(4.6, 8.6); crumb(cos(a) * r, sin(a) * r, px(11), a + PI / 2); }
  await breathe();
  place('grit', grit);

  /* fallen twigs, on the soil or over the roots of a trunk */
  await breathe();
  const wood = start('wood'), feet = [t0, t1, t3, t4, t7, t8].map(t => t.axis(640).centre);
  const lying = line => { // a twig rests on its lowest points and arches between them
    const n = line.length, mean = k => line.reduce((sum, p) => sum + p[k], 0) / n, x = mean(0), y = mean(1);
    const spread = k => Math.max(...line.map(p => p[k])) - Math.min(...line.map(p => p[k]));
    const lean = spread(0) > spread(1) * 1.2 && n > 2 ? line.reduce((sum, p) => sum + (p[0] - x) * (p[1] - y), 0) / line.reduce((sum, p) => sum + (p[0] - x) ** 2, 0) : null;
    const sag = lean === null ? 0 : Math.max(...line.map(p => p[1] - y - lean * (p[0] - x)));
    return { x, y: y + sag, lean, base: p => lean === null ? p[1] : y + lean * (p[0] - x) + sag };
  };
  const twigs = [...lines.g, ...lines.h];
  for (const line of twigs) {
    await breathe();
    const { base } = lying(line), depth = p => bed(p[0], base(p) + p[3], p[3] * px(9.6) * 0.3)[2];
    const runs = [[]], drop = (p, z) => runs[runs.length - 1].push([p[0], p[1], z, p[3]]);
    let zlast;
    line.forEach((q, i) => {
      const z = depth(q);
      if (i && abs(z - zlast) > 0.5) { // from a root to the soil behind it: two twigs that print as one
        let a = line[i - 1], b = q, za = zlast, zb = z;
        for (let k = 0; k < 6; k++) { const m = a.map((v, j) => (v + b[j]) / 2), zm = depth(m); if (abs(zm - za) < abs(zm - zb)) [a, za] = [m, zm]; else [b, zb] = [m, zm]; }
        drop(a, za);
        runs.push([]);
        drop(b, zb);
      }
      drop(q, z);
      zlast = z;
    });
    for (const run of runs) if (run.length > 1) wood.stroke(run, { put: upright, wide: metres, flat: 1 });
  }
  for (let turn = 1.2; turn < 5.4; turn += 0.7) for (const line of twigs) { // and more of them, all round
    await breathe();
    const { x, y, lean, base } = lying(line), size = px(9.6) * chance(0.9, 1.3), a = turn + chance(-0.5, 0.5), out = [cos(a), 0, -sin(a)];
    if (lean === null || y < 655 || y > 775) continue;
    const p = upright(x, y, EYE.z - EYE.y * PRINT.focal / (y - PRINT.horizon)), c = [p[0] * cos(turn) + p[2] * sin(turn), 0, p[2] * cos(turn) - p[0] * sin(turn)];
    const [sx, sy] = seen(c);
    if (hypot(c[0], c[2]) > 8 || feet.some(f => hypot(c[0] - f[0], c[2] - f[2]) < 1.1) || EYE.z - c[2] > 1 && sx > -150 && sx < 2210 && sy > 640 && sy < 1010) continue;
    const put = (px0, py, up) => { const q = add(c, out, (px0 - x) * size); return [q[0], ground(q[0], q[2]) + up * size, q[2]]; };
    wood.stroke(line.map(p => [p[0], p[1], base(p) - p[1] + p[3], p[3]]), { put, wide: () => size, axes: [out, [0, -1, 0], [sin(a), 0, cos(a)]], flat: 1 });
  }
  await breathe();
  for (let i = 0, strewn = seeded(415); i < 26; i++) { // and on the shelf behind the crest
    const line = twigs[Math.floor(strewn(0, twigs.length))], { x, lean, base } = lying(line), a = -PI / 2 + strewn(-1.15, 1.15), r = strewn(4.9, 8), c = [cos(a) * r, 0, sin(a) * r];
    const size = px(9.6) * strewn(0.9, 1.3), b = a + PI / 2 + strewn(-0.5, 0.5), out = [cos(b), 0, sin(b)];
    if (lean === null || feet.some(f => hypot(c[0] - f[0], c[2] - f[2]) < 1) || [t5, t6].some(t => { const [f] = [t.axis(PRINT.horizon + EYE.y / t.size).centre]; return hypot(c[0] - f[0], c[2] - f[2]) < 1; })) continue;
    const put = (px0, py, up) => { const q = add(c, out, (px0 - x) * size); return [q[0], ground(q[0], q[2]) + up * size, q[2]]; };
    wood.stroke(line.map(p => [p[0], p[1], base(p) - p[1] + p[3], p[3]]), { put, wide: () => size, axes: [out, [0, -1, 0], [-out[2], 0, out[0]]], flat: 1 });
  }
  await breathe();
  place('wood', wood);

  /* the listener */
  const inset = (px, wide) => sqrt(1 - (1 - px / wide) ** 2); // how far a wall `wide` pixels across has turned away `px` inside its edge
  await breathe();
  const beast = start('beast');
  const torso = curve([ // print x: centre y, half height, depth, how much slimmer than tall
    [1462, 243, 21, 1.12, 0.9], [1482, 242, 22, 1.13, 0.9], [1500, 241, 18, 1.14, 0.9], [1526, 238.5, 14.5, 1.15, 0.9], [1552, 236.5, 15, 1.15, 0.88], [1580, 236, 22, 1.12, 0.8], [1598, 238, 36, 1.08, 0.7],
    [1613, 243, 52, 1.05, 0.62], [1632, 252, 76, 1.02, 0.56], [1660, 251, 87, 1, 0.52], [1676, 249.8, 90, 0.95, 0.49], [1700, 250, 92, 0.86, 0.46], [1750, 245, 87, 0.62, 0.44], [1800, 230, 67, 0.38, 0.46],
    [1850, 219, 45, 0.14, 0.52], [1890, 224, 36, -0.06, 0.66], [1922, 240, 33, -0.2, 0.8], [1942, 256, 24, -0.28, 0.85], [1954, 268, 12, -0.32, 0.9], [1960, 274, 2, -0.34, 0.9]]);
  beast.tube(76, 30, (t, j) => {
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
    [step1[0], step1[1] + 0.2, step1[2], 0.075], [step1[0] - 0.01, step1[1] + 0.07, step1[2] + 0.02, 0.066]], { sides: 14, steps: 40, tone: inset(5, 15) });
  toes(step1[0], step1[2] + 0.02, PI * 0.72, 0.19);
  // hind legs: thigh forward, hock back
  const hind = (rows, foot, heading, size) => {
    const p = [foot[0], ground(foot[0], foot[1]), foot[1]];
    beast.limb([...rows.map(([x, y, z, r]) => [...upright(x, y, z), r * (EYE.z - z) / PRINT.focal]), [p[0], p[1] + 0.22, p[2] - 0.04, 0.066], [p[0], p[1] + 0.07, p[2], 0.062]], { sides: 13, steps: 44, tone: inset(5, 15) });
    toes(p[0], p[2], heading, size);
  };
  await breathe();
  hind([[1900, 226, -0.1, 8], [1912, 244, -0.08, 33], [1943, 281, 0.04, 25.5], [1970, 314, 0.16, 19], [1991.5, 352, 0.24, 18.5], [2009.5, 398, 0.22, 16.5], [2014.5, 450, 0.12, 14.5], [2014, 520, 0.06, 11]], [6.08, 0.02], PI * 0.62, 0.2);
  hind([[1890, 232, -0.16, 8], [1902, 252, -0.22, 31], [1928, 300, -0.5, 24], [1951, 352, -0.86, 21], [1963, 408, -1.16, 20], [1970, 462, -1.36, 15], [1968, 520, -1.5, 11]], [6.42, -1.58], PI * 0.8, 0.2);

  await breathe();
  for (let i = 0; i < beast.position.length; i += 3) { // soles are flat
    const [x, y, z] = beast.position.slice(i, i + 3);
    if (y < ground(x, z) + 0.1) beast.position[i + 1] = max(y, footing(x, z) + 0.001);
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
  const claws = start('claws'), grip = px(11), palm = t3.surface(414, -2.64, 0.06);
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
    claws.limb(rows, { sides: 12, steps: rows.length * 3 });
    claws.limb(edge, { sides: 6, steps: edge.length * 3, tone: 3 }); // the cut along its upper side
    claws.limb(under, { sides: 5, steps: under.length * 3, tone: 4 }); // and a broken one below it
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
  reach([[1706, 214, 0.94, 10], [1702, 238, 1.02, 36], [1693, 292, 1.22, 33], [1693, 332, 1.42, 28], [1702, 366, 1.6, 20], [1713, 396, 1.74, 15.5]], { sides: 14, steps: 24, tone: -1 });
  beast.limb([[...upright(1713, 396, 1.74), 15.5 * 12.26 / PRINT.focal], [...add(upright(1712, 408, 1.86), [0, 0, 0]), 0.082], [...palm, 0.06]], { sides: 14, steps: 12, tone: -1 });

  await breathe();
  const swayed = ({ position }, weight) => ({ sway: Float32Array.from({ length: position.length / 3 }, (_, i) => weight([position[i * 3], position[i * 3 + 1], position[i * 3 + 2]])) });
  const still = p => ease(0.5, 1.7, p[1]) * ease(0.12, 0.75, hypot(...sub(p, palm)));
  place('beast', beast, swayed(beast, still));
  place('claws', claws, swayed(claws, () => 0));

  // The dish: its outline is the print's, thrown on a plane that looks left past the camera.
  const OVAL = [43, 44.5, 46.5, 50.5, 56.5, 63.5, 72.5, 84.5, 92.5, 88, 76, 66, 56.5, 49.5, 45, 42, 39.5, 38, 37, 36.5, 37, 37.5, 38.5, 40.5, 43, 46.5, 50.5, 56.5, 63, 71, 77.5, 82.5, 86, 86, 83, 77, 71, 65, 59.5, 53.5, 49, 45.5, 43, 41, 39.5, 39, 39.7, 41.2];
  const oval = curve([...OVAL.slice(-3).map((r, i) => [i - 3, r]), ...OVAL.map((r, i) => [i, r]), ...OVAL.slice(0, 4).map((r, i) => [48 + i, r])]);
  const eye = [0, EYE.y, EYE.z];
  await breathe();
  const dish = start('dish');
  dish.tube(44, 72, (t, j) => {
    const front = t < 0.5, rho = max(front ? t * 2 : 2 - t * 2, 0.002), a = j * TAU, [r] = oval(j * 48);
    const ray = sub(upright(1434 + cos(a) * r * rho, 232 + sin(a) * r * rho, 1.25), eye), p = add(eye, ray, dot(sub(hub, eye), look) / dot(ray, look));
    const deep = front ? 0.1 * (1 - rho * rho) * ease(1, 0.9, rho) + 0.008 : 0.02 + 0.18 * (1 - rho * rho);
    return [...sub(add(p, look, -deep), hub), j, front ? rho : 2 - rho, 0];
  }, true);
  place('dish', dish, swayed(dish, () => 1));

  /* the hiker: every part is lofted from its outline on the print */
  await breathe();
  const hiker = start('hiker'), BLANK = [1250, 395]; // a spot of plain ink on the sheet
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
    const path = curve(rows.map((r, i) => [i, ...r, ...r.length < 6 ? [0] : []])), n = steps + 4;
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
  const chest = (x, y) => { // how far out the coat's near side lies at a print pixel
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
    steps: 64, sides: 84,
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
  wear(flat(1106), () => hiker.orb(upright(1113, 438, 0), [0.058, 0, 0], [0, 0.07, 0], [0, 0, 0.062]));

  await breathe();
  wear(flat(1124), () => loft([[1112, 446, 1085, 400, 0.1], [1115, 447, 1094, 396, 0.117], [1118, 447, 1105, 394, 0.125], [1127, 444, 1122.5, 392, 0.115], [1135, 438, 1132.5, 396.5, 0.092], [1139, 429, 1137.3, 405, 0.055], [1141.3, 421, 1141, 416.5, 0.012]], { steps: 34, sides: 40, hollow: 16, shape: ([x, y, z], k, a, d, c) => [x - 1.7 * Math.exp(-(((c - 0.68) / 0.3) ** 2)) * ease(0.12, 0, k), y, z] }));
  const visage = (x, y, z) => [x, y, 1092 + abs(z) * 0.62 / M];
  await breathe();
  wear(visage, () => loft([[1092, 434, 1108, 436, 0.03], [1089.5, 431, 1112, 434, 0.047], [1088.6, 428, 1114, 431, 0.056], [1088.2, 425, 1117, 427, 0.061], [1088.8, 421, 1118, 424, 0.065], [1090, 415, 1120, 417, 0.069], [1092, 409, 1120, 411, 0.068], [1096, 403, 1118, 405, 0.05]], { steps: 30 }));
  wear(visage, () => hiker.limb([[...upright(1092.5, 409, 0), 0.01], [...upright(1090, 414, 0), 0.0125], [...upright(1088.7, 417.2, 0), 0.0135], [...upright(1091, 420.5, 0), 0.01]], { sides: 10 }));

  const gap = []; // how far each point of an arm lies off the coat: an ink line is cut where the two meet
  const sleeve = (skin, build) => {
    let i = hiker.tone.length;
    for (wear(skin, build); i < hiker.tone.length; i++) gap[i] = abs(hiker.position[i * 3 + 2]) - chest(...seen(hiker.position.slice(i * 3, i * 3 + 3)));
  };

  // near arm, drawn up to the strap
  await breathe();
  sleeve(flat(1166, 1, 0.27), () => loft([[1150, 449, 1168, 448, 0.06, 0.19], [1149, 456, 1177, 455, 0.085, 0.215], [1147.5, 465, 1184, 463, 0.1, 0.25], [1146, 474, 1188.5, 472, 0.104, 0.27], [1143, 482, 1190.5, 480, 0.106, 0.28], [1141.5, 490, 1189, 488, 0.1, 0.285], [1143, 498, 1181, 497, 0.088, 0.285], [1146, 505, 1168, 503, 0.06, 0.28]], { steps: 44, sides: 36 }));
  await breathe();
  wear(flat(1131, 1, 0.24), () => {
    hiker.orb(upright(1133.8, 489, 0.25), scale([1, -0.1, 0], 10.4 * M), scale([0.1, 1, 0], 11 * M), [0, 0, 0.05], 12, 18);
    for (let i = 0; i < 4; i++) hiker.limb([[...upright(1132, 480.5 + i * 4.8, 0.292), 0.0135], [...upright(1126.4, 481 + i * 4.8, 0.284), 0.0155], [...upright(1124.4, 481.6 + i * 4.6, 0.258), 0.0135], [...upright(1125.4, 482 + i * 4.6, 0.232), 0.01]], { sides: 8, steps: 10 });
  });
  const belt = (points, hand) => {
    const path = curve(points.map(([x, y, w = 3.7], i) => [i, x, y, w])), n = points.length * 7, thick = 0.007;
    const on = (x, y) => upright(x, y, hand * (chest(x, y) + thick * 0.7)), spot = t => path(clamp(t) * (points.length - 1));
    hiker.tube(n + 2, 12, (t, j) => {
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
    wear((x, y, z) => [x, y, 1131 + (abs(z) - 0.2) / M], () => hiker.orb(upright(bx, by, hand * (chest(bx, by) + 0.012)), [5.6 * M, 0, 0], [0, 5.4 * M, 0], [0, 0, 0.009], 8, 14));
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
  sleeve((x, y, z) => [x + 30, y, 1166 + (z + 0.21) / M], () => hiker.limb([[...upright(1152, 446, -0.13), 0.05], [...upright(1149, 454, -0.17), 0.076], [...upright(1144, 468, -0.225), 0.094], [...upright(1137, 482, -0.262), 0.1], [...upright(1133, 490, -0.27), 0.094]], { sides: 24, steps: 28 }));
  const tail = upright(1091, 482, -0.225);
  await breathe();
  wear(flat(1077, 0.8, -0.18), () => {
    hiker.limb([[...upright(1098, 490, -0.2), 0.05], [...upright(1090, 485.5, -0.2), 0.059], [...upright(1080, 481.8, -0.19), 0.067], [...upright(1072, 481.2, -0.17), 0.057], [...upright(1067.5, 481, -0.16), 0.034]], { sides: 20, steps: 24 });
    for (let i = 0; i < 4; i++) hiker.limb([[...upright(1086 - i * 4.6, 473 + i * 0.5, -0.17 + i * 0.01), 0.014], [...upright(1083.5 - i * 4.6, 478.5, -0.113 + i * 0.011), 0.017], [...upright(1083.5 - i * 4.6, 487.5 - i * i * 0.45, -0.118 + i * 0.011), 0.0155], [...upright(1086.5 - i * 4.4, 492 - i * 0.4 - i * i * 0.5, -0.158 + i * 0.01), 0.011]], { sides: 8, steps: 12 });
  });
  wear(() => [...BLANK, BLANK[0]], () => {
    hiker.limb([[...tail, 0.021], [...add(lens, shine, -0.075), 0.021], [...add(lens, shine, -0.05), 0.029], [...add(lens, shine, -0.002), 0.031]], { sides: 18, steps: 12 });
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
  wear((x, y, z, n) => n > 0.35 ? [mix(1147, 1179, clamp(0.5 + z)), y, 1163 - z / M * 0.5] : [x, y, 1163 + z / M * 0.4], () => hiker.tube(26, 36, (t, j) => {
    const a = j * TAU, bulge = mix(...roll, t) * (1 + 0.05 * sin(PI * t) - 0.05 * Math.exp(-(((t - 0.26) / 0.05) ** 2)) - 0.05 * Math.exp(-(((t - 0.74) / 0.05) ** 2)) - 0.05 * ease(0.06, 0, min(t, 1 - t)));
    return [...add(add(add(spool[0], core, t * far4), over, cos(a) * bulge), rise4, sin(a) * bulge), 0, 0, 0];
  }, true));
  for (const end of [0, 1]) { // the spiral on each end
    const spiral = (c, d) => { const u = 1194 + c * 10.4; return [u, 421.4 - d * 13.6, u]; }, r = roll[end] * 0.96;
    hiker.disc(add(spool[end], core, end ? 0.0015 : -0.0015), scale(over, r), scale(rise4, end ? -r : r), 36, end ? (c, d) => spiral(c, -d) : spiral);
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
  place('hiker', hiker, { gap: Float32Array.from(hiker.tone, (_, i) => gap[i] ?? 1) });

  /* the beam */
  await breathe();
  const cone = start('beam');
  cone.tube(24, 64, (t, j) => {
    const d = mix(0.15, throwing + 0.1, t), a = j * TAU, r = d * SKIN;
    return [...add(add(add(source, shine, d), level, cos(a) * r * girth4[0]), lofty, sin(a) * r * girth4[1]), j, t, 0];
  }, true);
  place('beam', cone);

  /* pale flecks drifting through the clearing */
  await breathe();
  const drift = seeded(404), specks = [];
  while (specks.length < 210) {
    const a = drift(0, TAU), r = 5.6 * sqrt(drift()), p = [cos(a) * r, drift(0.15, 3.1), sin(a) * r], [x, y] = seen(p);
    if (x < 1010 || x > 1290 || y < 370 || y > 690) specks.push(...p); // none on the hiker's face
  }
  if (mine('motes')) carved.motes = { position: new Float32Array(specks) };
  return carved;
}

/* ---------- the sheets ---------- */

// Lifted from the print: the hiker, the cuts of the five trunks unrolled side by side, what stands in the mist, the face of the moon, the listener and the tooth of the inks.
const PRINTS = ['camper', 'bark', 'spruce', 'moon', 'listener', 'grain'];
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

/* ---------- the clearing ---------- */

// breathe: see carve. smooth: whether edges are smoothed, by the canvas unless the page says otherwise.
export async function clearing(T, scene, renderer, { eyes = false, breathe = () => {}, smooth = renderer?.getContext().getContextAttributes().antialias !== false } = {}) {
  // The meshes come first and stand empty, so that the card compiles their shaders while the worker still carves.
  // first: 1 while the camera stands where the print was drawn, front: the same but gone within a few degrees; grid: pixels of the print under one pixel of the screen
  const dotted = smooth ? '.02' : '.5'; // the least cover that is printed: with plain edges a pixel is inked or it is not
  const shared = { time: { value: 0 }, first: { value: 1 }, front: { value: 1 }, grid: { value: 1 }, teeth: { value: null } };
  const ink = (fragment, options = {}) => {
    const { uniforms = {}, vertex = VERTEX, ...rest } = options;
    return new T.ShaderMaterial({
      uniforms: { ...shared, ...uniforms },
      vertexShader: vertex,
      fragmentShader: pressed(INPUTS + fragment),
      ...rest,
    });
  };
  const blank = { center: new T.Vector3(), radius: 1000 }, plants = []; // nothing asks for the true size, so nobody has to measure
  const ready = mesh => Object.assign(mesh.geometry, { boundingSphere: blank }) && mesh;
  // order: what hides a lot is drawn first, and the far paper last, so that hardly any ink is printed twice.
  const place = (name, material, order = 0, geometry = new T.BufferGeometry()) => {
    const mesh = ready(new T.Mesh(geometry, material));
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const plant = (name, material, order = 0) => {
    const mesh = ready(new T.InstancedMesh(new T.BufferGeometry(), material, 1));
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.boundingSphere = blank;
    mesh.renderOrder = order;
    scene.add(mesh);
    plants.push({ mesh });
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

  /* sky: flat red over a low band of mist, with the moon printed on it */
  const sky = place('sky', new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { ...shared, face: sheets.moon, brim: { value: PRINT.height } }, // brim: rows of the print between the bottom of the frame and the edge its sky wears along
    vertexShader: /* glsl */`
      varying vec3 vRay;
      void main() {
        vRay = position;
        gl_Position = (projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.)).xyww; // behind everything
      }`,
    fragmentShader: pressed(/* glsl */`
      varying vec3 vRay;
      uniform sampler2D face;
      uniform float brim, grid;
      void main() {
        vec3 d = normalize(vRay);
        vec2 p = bearing(d);
        vec3 c = paper(p);
        // Black wear along the top edge of the sheet.
        float size = coarse(p), worn = grain(mat2(.8, .6, -.6, .8) * p * vec2(.62, .9) + 220.), below = brim - gl_FragCoord.y * grid;
        float limit = mix(.95, 2.7, smoothstep(-4., 70., below)) + .7 * (noise(p * vec2(.021, .04) + 260.) - .5) + 4. * smoothstep(48., 96., below);
        c = mix(c, mix(INK, vec3(.55, .10, .04), smoothstep(8., 60., below)), .92 * smoothstep(-.25, .25, worn - limit));

        vec2 m = moon(d);
        float rim = 156. + (noise(m * .04) - .5) * 1.2 - length(m);
        if (rim > -3.) {
          vec2 spot = vec2(160. + m.x, 160. - m.y);
          c = mix(c, textureLod(face, mix(snap(spot), spot, smoothstep(1., 1.6, size)) / 320., log2(size) - .5 * smoothstep(1.9, 1., size)).rgb, cut(rim));
        }
        gl_FragColor = vec4(c, 1.);
      }`),
  }), 0.5, new T.SphereGeometry(400, 48, 24));

  /* far hills: curtains of dots that thin out into the mist */
  const slopes = (tint, density, fringe = 0, lie = 'p') => ink(/* glsl */`
    uniform vec3 tint;
    uniform float front;
    float tops(float x) {
      float best = 0.;
      for (int k = -1; k < 2; k++) {
        float i = floor(x / 10.) + float(k), h = mix(4., 24., hash(vec2(i, 5.)) * hash(vec2(i, 9.)));
        float t = 1. - abs(x - (i + .2 + .6 * hash(vec2(i, 2.))) * 10.) / (h * .36);
        best = max(best, h * (t - .2 * fract(t * 3.6)));
      }
      return best;
    }
    void main() {
      vec2 p = vec2(vPrint.x, vTone);
      float d = vPrint.y, thick = (${density}) * (1. + .2 * (noise(p * .05) - .5)), size = coarse(p), held = smoothstep(0., .25, thick);
      vec2 q = ${lie};
      float edge = cut(d ${fringe ? '+ tops(p.x)' : '- noise(vec2(p.x * .3, 3.)) * 2.2'});
      if (edge < ${dotted} || thick < .01) discard;
      float n = tooth(q, coarse(q)).y, pale = .2 * smoothstep(.5, .9, thick); // in the dark of a hill the light dots stand out
      vec3 c = mix(paper(bearing(vWorld - cameraPosition)), tint, thick);
      c += (n + pale * (n * n - 1.)) * held * calm(size, .55) * vec3(.083, .062, .061);
      c += drift(q) * .8 * held + vec3(0., .028, .025) * smoothstep(0., .2, thick) * smoothstep(.46, .32, thick) - vec3(0., .026, .04) * smoothstep(5., 0., d) * held;
      gl_FragColor = vec4(c, edge);
    }`, { uniforms: { tint: { value: new T.Vector3(...tint) } }, alphaToCoverage: true, side: T.DoubleSide });

  const solid = ink(/* glsl */`
    uniform float grid;
    void main() {
      float wear = .5 * fleck(vec2(vWorld.x + vWorld.z, vWorld.y) * 158., 19., 3., grid) * step(distance(cameraPosition, vWorld), 30.);
      gl_FragColor = vec4(mix(INK, EMBER, wear), 1.);
    }`, { side: T.DoubleSide });
  place('ridge', slopes([0.36, 0.183, 0.135], '.64 * clamp(1. - d / 88., 0., 1.) * smoothstep(520., 410., p.y) * max(1. - .3 * smoothstep(-930., -740., p.x) * smoothstep(-205., -330., p.x) - .8 * smoothstep(70., 275., p.x) - .2 * smoothstep(275., 420., p.x), smoothstep(1100., 1600., p.x))'), 0.4);
  place('forest', slopes([0.3, 0.135, 0.095], '(.16 + .46 * exp(-max(d, 0.) / 34.)) * smoothstep(545., 430., p.y) * max(smoothstep(-1090., -1600., p.x), smoothstep(1000., 1500., p.x))', 1), 0.3);

  /* the flashlight */
  const vector = v => ({ value: new T.Vector3(...v) });
  const torch = { source: vector(source), shine: vector(shine), level: vector(level), lofty: vector(lofty) };
  const TORCH = /* glsl */`
    uniform vec3 source, shine, level, lofty;
    const vec2 SPREAD = vec2(${girth4});
    float within(vec3 p) { vec3 r = p - source; return length(vec2(dot(r, level), dot(r, lofty)) / SPREAD) / max(dot(r, shine), 1e-3); }
  `;

  /* trunks wear the print's own cuts: [middle and half width of a column on the sheet, 1 = mend the place where the hand lies] */
  const CUTS = { T1: [240, 240, 0], T3: [728, 240, 1], HELD: [728, 240, 0], T0: [1096, 120, 1], T4: [1344, 120, 0], T2: [1532, 60, 0] };
  const RISING = VERTEX.replace('void main() {', 'attribute float rise;\nvarying float vRise;\nvoid main() {\n  vRise = rise;'); // metres above the soil
  const bark = (front, back, { fade = false, caught = false } = {}) => {
    return ink(/* glsl */`
      uniform sampler2D cuts;
      uniform float first, front;
      uniform vec3 nigh, rear; // the columns it wears in front and behind
      ${caught ? TORCH : ''}
      varying float vRise;
      vec2 thin(vec2 cut, float k) { // a cut runs out as a finer line, not a paler one
        float mark = max(cut.x + k - 1., 0.) * (2. - k);
        return vec2(mark, min(cut.y * k * (2. - k), mark + cut.y * k * k));
      }
      // The cuts, sharp and soft: the red of the print is blurrier than its light and dark, so its fine lines are pale with a red fringe.
      vec2 tap(vec3 spot, float across, float y) {
        vec2 span = vec2(spot.y * fwidth(across), fwidth(y)); // of one screen pixel on the sheet
        float size = max(span.x, span.y);
        y = y < 0. ? 270. - abs(mod(-y, 540.) - 270.) : min(y, 692.); // above the sheet the cuts run down and up again, short of the claws
        float low = 452. + 125. * noise(vec2(across * 26., 5.));
        if (spot.z * step(across, .55 + .6 * step(spot.x, 1000.)) > .5 && y > 292. && y < low) y = 584. - y; // T0 keeps its own cuts at the right
        vec2 place = vec2(spot.x + spot.y * across, y + .5) / vec2(1600., 704.);
        float mark = texture2D(cuts, place).g;
        return vec2(mix(smoothstep(.2, .7, mark), mark, smoothstep(.45, 1.1, sqrt(span.x * span.y))), texture2D(cuts, place, min(1.2, .5 * log2(1. + 13. / (size * size)))).g); // a cut seen up close keeps its edge
      }
      void main() {
        vec3 n = normalize(vFacing), v = normalize(cameraPosition - vWorld);
        float facing = dot(n, v), turn = vTone < -3.14159 ? vTone + 6.28319 : vTone, side = abs(turn), lim = mix(1.08, 1.76, first);
        float ahead = smoothstep(lim + .05, lim - .13, side), behind = smoothstep(lim - .13, lim + .05, side) * smoothstep(3.1416, 3., side);
        float pulled = smoothstep(1.35, 2.2, facing / max(cos(side), .02)) * (1. - front * front); // cuts the print shows nearly edge on would smear
        ahead *= 1. - pulled;
        behind = max(behind, pulled * smoothstep(3.1416, 3., side));
        float u = clamp(vPrint.x, -.985, .985), w = (side - 2.0944) * (turn < 0. ? -.87 : .87);
        float rag = noise(vec2(vTone * 23., vWorld.y * 6.)), shown = mix(smoothstep(.1, .4, facing - .2 * rag), 1., first);
        float left = shown * smoothstep(692., 676., vPrint.y) * mix(smoothstep(.0, .06, vRise - .05 * rag), 1., first);
        vec2 near = tap(nigh, u, vPrint.y), far = tap(rear, w, vPrint.y), q = vec2(vTone * 95., vWorld.y * 175.);
        vec2 mark = max(thin(near, ahead * smoothstep(1.002, mix(.955, .985, first), abs(vPrint.x)) * left), thin(far, behind * left));
        float line = clamp(1.95 * mark.x - .9 * mark.y, 0., 1.1);
        vec3 c = mix(INK, inked(q), .5) * (1. - .5 * min(line, 1.)) + line * (vec3(.555, .505, .465) + tooth(q, coarse(q)).y * vec3(.07, .052, .056)) + mark.y * vec3(.275, -.29, -.34);
        c = max(c, INK * .6);
        ${caught ? `
        float pool = cut(1. - within(vWorld)) * smoothstep(-.02, .22, -dot(n, shine));
        c = mix(c, mix(EMBER * 1.1, CREAM, smoothstep(.1, .6, pool)), smoothstep(.09, .2, max(near.y * ahead, far.y * behind)) * step(.04, pool) * shown);` : ''}
        ${fade ? `
        float thick = smoothstep(mix(-2.2, .05, first), mix(-1., 1.5, first), vWorld.y);
        c = mix(vec3(.38, .08, .03), c, smoothstep(.3, .8, thick));
        vec2 mist = bearing(vWorld - cameraPosition);
        c = mix(paper(mist) * mix(vec3(1.), vec3(1.01, .9, .83), smoothstep(.03, .2, thick) * first), c, stipple(mist, thick));
        if (thick < .03) discard;` : ''}
        gl_FragColor = vec4(c, 1.);
      }`, { vertex: RISING, uniforms: { cuts: sheets.bark, nigh: vector(front), rear: vector(back), ...(caught ? torch : {}) } });
  };
  for (const [name, front, back, options] of [
    ['T1', 'T1', 'T3', { caught: true }], ['T3', 'HELD', 'T1'], ['T0', 'T0', 'T1'], ['T4', 'T4', 'T3'], // the sheet completes the front of T0 with T3 mirrored, and that of T4 with T1
    ['T2', 'T2', 'T4', { fade: true }], ['T5', 'T4', 'T0', { fade: true }], ['T6', 'T0', 'T4', { fade: true }], ['T7', 'T3', 'T1'], ['T8', 'T1', 'T3']]) place(name, bark(CUTS[front], CUTS[back], options), -8);

  /* the knoll */
  place('ground', ink(/* glsl */`
    void main() {
      vec2 p = bearing(vWorld - cameraPosition), q = vWorld.xz - vec2(.5, .6);
      float cover = stipple(p, smoothstep(-2.7, -1.6, vWorld.y));
      if (cover < ${dotted}) discard;
      vec3 warm = vec3(.070, .031, .020) * exp(-q.x * q.x / 1.2 - q.y * q.y / (q.y > 0. ? 20. : 3.)); // the ink is a little browner before the hiker
      gl_FragColor = vec4(inked(p) + warm, cover);
    }`, { alphaToCoverage: true }), -7);

  /* radio tower: a square lattice standing corner-on, guyed to its hill */
  place('tower', solid);
  place('beacon', new T.ShaderMaterial({
    uniforms: { ...shared, centre: { value: new T.Vector3(...mast(0, 117)) }, size: { value: 40 * step } },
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
        float halo = stipple(vPrint + 60., .92 * clamp((38. - r) / 29.6, 0., 1.) * (.75 + .25 * beat)) * step(11., r);
        float disc = cut(10.4 + .8 * beat - r), eye = cut(3.6 - r);
        gl_FragColor = vec4(mix(vec3(1., .133, .039), vec3(1., .973, .925), eye), max(disc, halo * .88));
      }`),
  }), 5, disc(40));

  const HILLTOP = `vec3(${hilltop.map(v => v.toFixed(3))})`, beside = `(269. + dot(vWorld - ${HILLTOP}, vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0])) / ${step.toFixed(5)})`;
  const WAY = `distance(cameraPosition.xz, vec2(0., ${EYE.z.toFixed(1)}))`; // how far the camera has gone from where the print was drawn
  // Where the hill's own cut-out stands (it is one of the tiles below) this only adds what lies beside it.
  const knob = place('mound', slopes([0.224, 0.114, 0.078], `.96 * smoothstep(530., 392., p.y) * (1. - front * smoothstep(222., 204., p.x) * smoothstep(.7, .2, ${WAY})) * (1. - smoothstep(135., 160. + min(${WAY} * 180., 50.), ${beside}) * smoothstep(440., 398. - min(${WAY} * 180., 50.), ${beside}))`, 0,
    `bearing(vWorld - cameraPosition) - bearing(${HILLTOP} - cameraPosition)`), 0.6);
  knob.material.depthWrite = false; // or its thin edges would paint over the cut-out
  knob.material.side = T.BackSide; // its far slope alone, whose ink runs on into the cut-out without a gap

  /* what stands in the mist: cut-outs that carry the print's own ink and always turn to the viewer */
  const spruces = new T.InstancedMesh(new T.BufferGeometry(), ink(/* glsl */`
    uniform sampler2D stand;
    uniform float front;
    varying vec3 vPlace, vShift;
    varying vec2 vRim, vEnds;
    varying vec3 vThin;
    const vec2 SHEET = vec2(524., 1595.);
    void main() {
      vec2 spot = mix(vPlace.xy, printed(vWorld) + vShift.xy, front * vShift.z);
      float u = clamp(spot.x, vEnds.x, vEnds.y), ink = vPlace.z * smoothstep(60., 0., abs(spot.x - u)), rough = .5 * noise(vPlace.xy * .05) - .25; // past its ends a tile goes on as its own mirror image
      ink *= smoothstep(0., 1., vThin.x + rough) * smoothstep(0., 1., vThin.y + rough) * smoothstep(1., .5, vThin.z + rough * .7 * smoothstep(0., .3, vThin.z));
      float level = log2(coarse(vPlace.xy)) - .4, rim = smoothstep(0., .14, vRim.x) * smoothstep(1., .86, vRim.x) * smoothstep(1., .5, vRim.y);
      vec2 s = vec2(2. * u - spot.x, spot.y);
      // The ink itself, and how thick it lies around here.
      vec2 v = vec2(textureLod(stand, snap(s) / SHEET, level).g, textureLod(stand, s / SHEET, max(level, 0.) + 2.).g), lack = vec2(1. - ink);
      v = min((ink < 1. ? max(v - lack, 0.) * (1. + lack) : v * ink) * rim, 1.); // thinner ink keeps the heart of every dot
      v.y = max(v.y, .75 * v.x); // a thin tip is as dark as a broad one
      float hold = smoothstep(0., .15, max(v.x, v.y - .45));
      if (hold < .02) discard;
      vec3 back = beyond(vWorld - cameraPosition), c = mix(back, vec3(.03, .09, .10), v.y) + (v.y - v.x) * vec3(.45, .35, .34) + drift(spot - vShift.xy) * .6 * smoothstep(0., .25, v.y);
      gl_FragColor = vec4(mix(back, c, hold), 1.);
    }`, {
    uniforms: { stand: sheets.spruce },
    transparent: true, // the darkest ink wins, so nothing has to be sorted
    depthWrite: false,
    side: T.DoubleSide,
    blending: 5,
    blendEquation: 103,
    blendSrc: 201,
    blendDst: 201,
    vertex: /* glsl */`
      attribute vec4 root, tile;
      attribute vec3 span, shift;
      attribute vec2 corner;
      attribute vec2 dense, ends;
      uniform float first, front;
      varying vec2 vRim, vEnds;
      varying vec3 vThin;
      varying vec2 vPrint;
      varying vec3 vWorld, vFacing, vPlace, vShift;
      varying float vTone;
      void main() {
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec2 q = vec2(span.x + corner.x * span.y, corner.y * span.z);
        vWorld = root.xyz + (right * q.x - vec3(0., 1., 0.) * q.y) * root.w;
        vFacing = vec3(0.);
        vPrint = vec2(0.);
        vTone = 0.;
        vPlace = vec3(mix(tile.xy, tile.zw, corner), dense.x * (dense.y > 2.5 ? front : dense.y > 1.8 ? 1. - first : dense.y > 1.2 ? min(2. - 2. * front, 1.) : abs(dense.y - .5) < .3 ? min(2. * front, 1.) : 1.));
        vRim = mix(corner, vec2(.5, 0.), abs(dense.y - 1.5) < 1. ? 0. : front * front * front);
        vEnds = ends;
        float way = ${WAY}, gone = min(way * 180., dense.y < -1.5 ? 50. : span.y * .45); // print pixels over which the ends thin out
        vThin = vec3(abs(dense.y - 1.) < 1.5 || gone < 1. ? vec2(9.) : vec2(corner.x, 1. - corner.x) * span.y / gone - (dense.y < -1.5 ? 0. : .6) * (1. - corner.y), abs(dense.y - 1.5) < 1. ? 0. : corner.y * smoothstep(.15, .7, way));
        vShift = shift;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }`,
  }), 1);
  spruces.geometry.setAttribute('corner', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  spruces.geometry.setAttribute('position', new T.Float32BufferAttribute(new Array(12).fill(0), 3));
  spruces.geometry.setIndex([0, 1, 2, 0, 2, 3]);
  ready(spruces).boundingSphere = blank;
  spruces.name = 'spruces';
  spruces.frustumCulled = false;
  spruces.renderOrder = 1;
  scene.add(spruces);

  /* boughs, stroke for stroke */
  const inky = options => new T.ShaderMaterial({ // one flat ink, which needs nothing but the place
    uniforms: shared,
    vertexShader: 'void main() {\n  vec4 world = vec4(position, 1.);\n  #ifdef USE_INSTANCING\n    world = instanceMatrix * world;\n  #endif\n  gl_Position = projectionMatrix * (viewMatrix * world);\n}',
    fragmentShader: pressed('void main() { gl_FragColor = vec4(INK, 1.); }'),
    ...options,
  }), black = inky({ side: T.DoubleSide });
  place('boughs', black, -10);
  for (const name of ['limb0', 'limb1', 'limb2']) plant(name, black, -10);

  /* ferns: silhouettes against the mist, edged with ember where they stand on black */
  const leafy = ink(/* glsl */`
    void main() {
      float near = smoothstep(13.6, 12.2, distance(cameraPosition, vWorld)), facing = abs(dot(normalize(vFacing), normalize(cameraPosition - vWorld)));
      float rag = noise(vec2(vPrint.y * .31 + vWorld.x * 40., vWorld.y * 40.)), rim = cut(.36 - .3 * rag - facing);
      float mark = vTone > 1.5 ? 0. : vTone > .5 ? 1. - .6 * smoothstep(.12, .05, rag) : rim;
      if (vTone > 1.1) mark *= smoothstep(-.3, .2, normalize(cameraPosition - vWorld).z); // the print's own fronds have no back
      gl_FragColor = vec4(mix(INK, worn(vec2(vWorld.x + vWorld.z, vWorld.y) * 158.), mark * cut(near - .04 - .9 * rag)), 1.); // far off the edges break up
    }`, { side: T.DoubleSide });
  place('ferns', leafy);
  for (const name of ['thicket0', 'thicket1']) plant(name, leafy);

  /* ragged grass along every crest */
  place('grass', solid);

  /* pale grit on the black ground */
  place('grit', ink('void main() { gl_FragColor = vec4(vTone < .3 ? EMBER * vec3(.95, 1.1, 1.3) * (.6 + 2. * vTone) : vec3(.86, .72, .53) * vTone, 1.); }'));

  /* fallen twigs, on the soil or over the roots of a trunk */
  const embers = ink(/* glsl */`
    void main() {
      float rag = noise(vec2(vPrint.x * 5. + vWorld.x * 9., vPrint.y * .22)) * .6 + noise(vec2(vPrint.x * 11., vPrint.y * .7 + vWorld.z * 7.)) * .4;
      gl_FragColor = vec4(mix(INK, worn(vec2(vWorld.x, vWorld.z + vWorld.y) * 158.), smoothstep(.16, .26, rag)), 1.);
    }`);
  place('wood', embers);

  /* the listener: one black shape, picked out by a broken line of ember just inside its upper edge */
  const pelt = (extra = '', { hand = 0, home = [0, 0, 0], top = '' } = {}) => ink(/* glsl */`
    varying float vAlong;
    varying vec3 vRest;
    uniform sampler2D coat;
    uniform float first, front, grid${top && ', time'};
    // How far, in pixels of the print, this point lies from where f reaches a level.
    float off(float f, float level) { return abs(f - level) / max(length(vec2(dFdx(f), dFdy(f))), 1e-5) * grid; }
    float stroke(float away, float wide) { return smoothstep(.7, -.7, (away - max(wide, .5 * grid)) / max(grid, .6)); }
    void main() {
      vec3 n = normalize(vFacing), v = normalize(cameraPosition - vWorld), s = mat3(viewMatrix) * n;
      float f = abs(dot(n, v)), lit = dot(s, vec3(-.56, .81, .17));
      float rag = noise(vec2(vAlong * 9., vPrint.x * 5. + 3.)) * .45 + noise(vec2(vAlong * 31., vPrint.x * 7.)) * .35 + noise(vec2(vAlong * 83., 5.)) * .2;
      float rag2 = noise(vec2(vAlong * 13. + 50., 7.)) * .6 + noise(vec2(vAlong * 47. + 50., 9.)) * .4;
      float rim = max(stroke(off(f, vTone), .5 + .9 * rag) * smoothstep(.36, .44, rag), stroke(off(f, min(.97, vTone + .13)), .3 + .5 * rag2) * step(.58, rag2)) * smoothstep(.15, .3, lit);
      rim *= vPrint.x < 5. ? smoothstep(.15, .5, vAlong) : 1.; // no hard cap where a thigh starts
      rim *= 1. - .85 * first * step(5.6, vWorld.x);
      float line = vTone > 3.5 ? step(.5, rag2) : vTone > 2.5 ? step(.12, rag) : vTone > 0. ? rim : 0.;
      // ribs, and the seam that runs down from the shoulder
      float j = vPrint.x - 10., body = step(-.5, j), sideways = abs(cos(j * 1.0472)), rib = fract((vPrint.y - 10.44 - .085 * sin(j * 1.0472)) * 13.);
      float cage = cut(.05 + .06 * sideways - abs(rib - .5)) * step(.46, rag) * smoothstep(10.42, 10.6, vPrint.y) * step(vPrint.y, 11.12) * step(.45, sideways) * step(-.15, lit) * smoothstep(.42, .16, fwidth(vPrint.y) * 13.);
      line = max(line, body * cage * (1. - first));
      vec2 spot = printed(vRest);
      line *= 1. - first * step(vTone, 2.5) * smoothstep(.62, .42, vWorld.x - 3.35) * smoothstep(2.35, 2.05, vWorld.y) * step(.42, noise(vec2(spot.y * .16, 11.)));
      ${extra}
      // The print lets the hind legs go in dots, with a slit of sky between them.
      float slit = spot.x - 1941. - (spot.y - 297.) * .573, hold = slit < 0. ? smoothstep(446., 262., spot.y) : smoothstep(442., 306., spot.y);
      hold *= smoothstep(-.8, .8, abs(slit) - 6.5 * smoothstep(292., 388., spot.y));
      float worn = front * step(5.6, vRest.x) * smoothstep(.75, .45, vRest.z), cover = stipple(spot, mix(1., hold, worn));
      // Its own ink on the print, for as long as it is seen from the front. On the sheet: colours, how much of the mist is covered, and what is shown (1 the body, half the hand).
      vec2 q = snap(clamp(spot - vec2(1384., 140.), vec2(1.5), vec2(654.5, 498.5)));
      float lod = log2(coarse(spot)) - .5, shown = textureLod(coat, (q + vec2(1312., 0.)) / vec2(1968., 500.), lod).g * 2.;
      float own = clamp(shown - ${hand ? '0.' : '1.'}, 0., 1.) * first * mix(smoothstep(.02, .3, dot(n, normalize(vec3(0., ${EYE.y}, ${EYE.z}) - vRest))), 1., front);
      cover = mix(cover, textureLod(coat, (q + vec2(656., 0.)) / vec2(1968., 500.), lod).g, smoothstep(.9, 1., front));
      if (cover < mix(.01, .14, worn * smoothstep(392., 430., spot.y))) discard; // down there a frond stands behind the dots
      vec3 a = abs(n), c = mix(inked((a.y > max(a.x, a.z) ? vRest.xz : a.x > a.z ? vRest.zy + 7. : vRest.xy) * 158.), vec3(.90, .28, .15), line);
      c = mix(c, textureLod(coat, q / vec2(1968., 500.), lod).rgb, own);${top}
      gl_FragColor = vec4(mix(beyond(vWorld - cameraPosition), c, cover), 1.);
    }`, {
    side: T.DoubleSide,
    uniforms: { coat: sheets.listener },
    vertex: VERTEX.replace('void main() {', 'attribute float sway;\nuniform float time, front;\nvarying float vAlong;\nvarying vec3 vRest;\nvoid main() {').replace('vPrint = uv;', `vPrint = uv;
      vAlong = uv.y;
      vRest = position + normal * ${hand ? '0.' : '.009 * front'} + vec3(${home.map(v => v.toFixed(4))}); // a little too large for the print, which then cuts it out
      world.xyz += mat3(model) * normal * ${hand ? '0.' : '.009 * front'};
      world.xyz += sway * vec3(.010 * sin(time * .42), .014 * sin(time * .78), 0.);
      vWorld = world.xyz;`),
  });
  place('beast', pelt());
  place('claws', pelt('', { hand: 1 }));
  const pale = /* glsl */`
      float pupil = min(length(spot - vec2(1423., 244.5)), length(spot - vec2(1453., 230.5))), blink = abs(fract(time / 9.96) - .424);
      c = mix(c, CREAM, cut(4.8 - pupil) * step(vPrint.y, 1.) * step(.01, blink));`; // the print dots two pale eyes in the dish
  const head = place('dish', pelt(/* glsl */`
      float turn = vPrint.x * 6.2832, side = dot(vec2(cos(turn), sin(turn)), vec2(.80, -.60));
      float chip = noise(vec2(vPrint.x * 42., 3.)) * .7 + noise(vec2(vPrint.x * 130., 8.)) * .3;
      line = cut(.026 * smoothstep(.02, .75, side) - abs(vPrint.y - .945)) * smoothstep(.02, .12, side) * step(mix(.6, .2, smoothstep(-.1, .6, side)), chip);
      line = max(line, cut(.02 - abs(vPrint.y - 1.35)) * step(.45, chip));`, { home: hub, top: eyes ? pale : '' }));
  head.position.set(...hub);

  /* the hiker wears the print itself */
  const hiker = place('hiker', ink(/* glsl */`
    uniform sampler2D sheet;
    uniform float first, front;
    varying float vGap;
    vec3 dye(vec2 p) { return texture2D(sheet, (p - vec2(1040., 380.)) / vec2(352., 300.)).rgb; }
    void main() {
      vec3 n = normalize(vFacing), v = normalize(cameraPosition - vWorld);
      float side = smoothstep(.05, -.05, abs(n.z) - abs(n.x) * .8) * (1. - front);
      vec3 c = mix(mix(dye(vPrint), dye(vPrint - vec2(180., -36.) * step(1262., vPrint.x)), front), dye(vec2(vTone, vPrint.y)), side);
      float rim = max(cut(.17 + .12 * noise(vPrint * .22) - dot(n, v)), cut(max(.006 + .006 * noise(vPrint * .3), 1.5 * fwidth(vGap)) - vGap)) * (1. - first);
      gl_FragColor = vec4(mix(c, INK, rim), 1.);
    }`, { vertex: VERTEX.replace('void main() {', 'attribute float gap;\nvarying float vGap;\nvoid main() {\n  vGap = gap;'), uniforms: { sheet: sheets.camper } }), -6);
  place('outline', ink('void main() { gl_FragColor = vec4(INK, 1.); }', { side: T.BackSide, vertex: 'uniform float first;\n' + VERTEX.replace('gl_Position', 'world.xyz += normalize(vFacing + vec3(1e-6)) * .0078 * (1. - .85 * first);\n  gl_Position') }), 0, hiker.geometry);

  /* the beam: rays engraved along its length, bounded by a hairline on each side */
  place('beam', ink(/* glsl */`
    uniform float first;
    ${TORCH}
    void main() {
      // Every line of sight through the lens keeps its place across the wedge: -1 and 1 are its edges from any side.
      vec3 eye = cameraPosition - source, r = vWorld - source, m = cross(eye, r);
      float q = dot(m, shine) / length(vec2(dot(m, level), dot(m, lofty)) * SPREAD), t = dot(r, shine) / ${throwing.toFixed(3)};
      float across = q * 1.03, away = abs(across), run = t * 420.;
      float far = t * mix(1., 1.2, first); // on the print the light is spent just short of the trunk
      float end = max(1. - far, 0.) / .36, ink = far < .06 ? mix(.97, .89, far / .06) : far < .64 ? mix(.89, .31, (far - .06) / .58) : .31 * end * sqrt(end), full = ink;
      float dots = grain(vec2(run, across * run * .17 + 60.));
      ink = floor(ink * 13. + dots * .16 + .5) / 13.;
      float ray = across * 11., lane = floor(ray), fine = hash(vec2(lane, 3.));
      float line = cut((.13 + .16 * fine) * smoothstep(.02, .3, t) - abs(fract(ray) - .5)) * step(.3 + .3 * fine, noise(vec2(run * .035 + fine * 50., lane)));
      ink -= line * mix(.05, .08, smoothstep(.1, .8, t));
      ink = mix(stipple(vec2(run * .45, across * run * .17 + 60.), clamp(ink, 0., 1.)), ink, first); // from anywhere else it is printed in dots
      float inside = cut(1. - away);
      float hair = cut(.011 - abs(away - (across > 0. ? 1.12 : 1.25))) * step(.3, noise(vec2(run * .06, across * 9.))) * smoothstep(.06, .2, t) * .62 * smoothstep(.0, .2, full) * mix(1., smoothstep(.62, .5, t), first);
      float show = max(ink * inside, hair) * smoothstep(.12, .5, length(cross(shine, normalize(eye))));
      vec3 light = mix(vec3(1., .89, .635), vec3(1., .937, .65), smoothstep(.5, .06, t));
      gl_FragColor = vec4(mix(light, vec3(1., .984, .83), smoothstep(.06, .0, t)), show);
    }`, { uniforms: torch, transparent: true, depthWrite: false }), 6);

  const facing4 = (centre, size, fragment, order) => { // a print that always turns to the viewer; vPrint runs in pixels of the sheet
    return place('', new T.ShaderMaterial({
      uniforms: { ...shared, age: { value: 10 }, centre: vector(centre), size: { value: size * M }, shine: torch.shine },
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
        uniform float time, age;
        varying vec2 vPrint;
        varying float vToward;
        ${fragment}`),
    }), order, disc(48));
  };
  const spark = facing4(add(lens, shine, 0.002), 40, /* glsl */`
    uniform float first;
    void main() {
      float r = length(vPrint), seen = smoothstep(-.55, .1, vToward), wide = mix(1., 2.1, smoothstep(.3, .95, vToward)) * seen;
      float glow = stipple(vPrint * 1.7 + 40., .62 * smoothstep(15. * wide, 3. * wide, r)) * .75;
      float star = cut(.55 - abs(vPrint.y) - r * .035) * step(r, 15. * wide) * .8;
      float core = cut(4.4 * wide - length(vPrint * vec2(mix(2.1, 1., smoothstep(.3, .95, vToward)), 1.))); // an upright bar from the side, a disc from the front
      // On the print: a cream plate, and a glow that hides the barrel behind it.
      vec2 b = abs(vPrint) - vec2(1.5, 4.9);
      float plate = cut(1. - length(max(b, 0.))), halo = exp(-max(r - 3., 0.) / 5.2) * smoothstep(20., 13., r) * .96;
      vec4 lit = vec4(mix(vec3(1., .93, .72), vec3(1., .985, .93), core), max(core, max(glow, star)) * step(.02, seen));
      gl_FragColor = mix(lit, vec4(mix(mix(vec3(1., .9, .74), vec3(1., .99, .92), smoothstep(12., 4., r)), vec3(1., .967, .745), plate), max(plate, halo)), first);
    }`, 7);
  spark.name = 'spark';

  /* the pulse: rings cut like the rest of the sheet, spreading from the hiker */
  const ripple = facing4(upright(1108, 428, 0.02), 640, /* glsl */`
    void main() {
      float r = length(vPrint), turn = atan(vPrint.y, vPrint.x), cover = 0.;
      vec3 c = CREAM;
      for (int k = 0; k < 4; k++) {
        float t = age - .16 * float(k), far = 34. + 560. * (1. - exp2(-t * 1.35)), wide = mix(4.6, 1.5, smoothstep(40., 520., far));
        float gap = noise(vec2(turn * 14. + float(k) * 9., far * .02)) * .6 + noise(vec2(turn * 47., float(k) * 5.)) * .4;
        float line = cut(wide * smoothstep(.2, .55, gap) - abs(r - far - 3. * (noise(vec2(turn * 9., 2.)) - .5))) * step(.0, t) * smoothstep(2.7, 1.5, t);
        if (line > cover) { cover = line; c = k % 2 == 0 ? CREAM : EMBER * 1.12; }
      }
      if (cover < .02) discard;
      gl_FragColor = vec4(c, cover);
    }`, 8);
  ripple.name = 'ripple';
  ripple.visible = false;

  /* pale flecks drifting through the clearing */
  const motes = new T.Points(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: { ...shared, tall: { value: PRINT.height } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
      uniform float time, tall;
      varying float vSeed;
      void main() {
        vSeed = fract(position.x * 7.31 + position.z * 3.17);
        vec3 p = position + vec3(sin(time * .13 + vSeed * 40.), .6 * sin(time * .21 + vSeed * 90.), cos(time * .11 + vSeed * 60.)) * .16;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        gl_PointSize = max(1.6, tall * mix(.0036, .0068, vSeed * vSeed) * 14. / gl_Position.w);
      }`,
    fragmentShader: /* glsl */`
      varying float vSeed;
      void main() {
        float r = length(gl_PointCoord - .5);
        gl_FragColor = vec4(mix(vec3(1., .62, .36), vec3(1., .80, .52), step(.45, vSeed)), smoothstep(.5, .16, r) * .9);
      }`,
  }));
  ready(motes);
  motes.name = 'motes';
  motes.frustumCulled = false;
  motes.renderOrder = 4;
  scene.add(motes);

  /* camera */
  const camera = new T.PerspectiveCamera(20, 2.7, 0.1, 900);
  renderer?.compile(scene, camera); // from here on the card is busy
  const [prints, carved] = await Promise.all([renderer && Promise.all(PRINTS.map(name => early?.[name] ?? unpack(name))), (async () => await early?.carved ?? carve(breathe))()]);
  await breathe();
  prints?.forEach((image, i) => {
    const texture = sheets[PRINTS[i]].value = new T.CanvasTexture(PRINTS[i] === 'grain' ? weave(image) : image);
    if (PRINTS[i] === 'grain') texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.flipY = false;
    texture.anisotropy = 4;
  });
  for (const mesh of scene.children) {
    const { matrices, balls, ...data } = carved[mesh.name] ?? {};
    if (mesh === spruces) {
      for (const [key, array] of Object.entries(data)) mesh.geometry.setAttribute(key, new T.InstancedBufferAttribute(array, array.length / (data.dense.length / 2)));
      mesh.count = data.dense.length / 2;
    } else fill(mesh.geometry, data);
    if (!matrices) continue;
    mesh.instanceMatrix = new T.InstancedBufferAttribute(matrices, 16);
    mesh.instanceMatrix.setUsage(35048); // it changes as the camera goes round
    mesh.count = matrices.length / 16;
    Object.assign(plants.find(plant => plant.mesh === mesh), { all: matrices.slice(), balls, shown: '' });
  }
  // Of the boughs and ferns that stand all round, only those in view are drawn.
  const sight = new T.Matrix4();
  function sift() {
    camera.updateMatrixWorld();
    const e = sight.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    const walls = [[0, 1], [0, -1], [1, 1], [1, -1]].map(([k, way]) => { // left, right, bottom, top
      const wall = [0, 4, 8, 12].map(i => e[i + 3] + way * e[i + k]);
      return wall.map(v => v / hypot(wall[0], wall[1], wall[2]));
    });
    for (const plant of plants) {
      const { mesh, all, balls } = plant, list = [];
      for (let i = 0; i < balls.length; i += 4) if (walls.every(([a, b, c, d]) => a * balls[i] + b * balls[i + 1] + c * balls[i + 2] + d > -balls[i + 3])) list.push(i / 4);
      const shown = list.join();
      if (shown === plant.shown) continue;
      plant.shown = shown;
      list.forEach((i, to) => mesh.instanceMatrix.array.set(all.subarray(i * 16, i * 16 + 16), to * 16));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = list.length;
    }
  }

  const arm = hypot(EYE.z, EYE.y - EYE.aim), rest = Math.asin((EYE.y - EYE.aim) / arm);
  const spin = new T.Matrix4(), swing = new T.Vector3(), home = new T.Vector3(...sub(hub, socket)), pivot = new T.Vector3(...socket);
  const toward = unit(cross(look, unit(sub(upright(1108, 428, 0), hub)))), upward = unit(cross(cross(look, [0, 1, 0]), look)), sideways = unit(cross(look, [0, 1, 0]));
  let view = frame(PRINT.width / PRINT.height), aspect = PRINT.width / PRINT.height;
  return {
    camera,
    dispose() { for (const { value } of Object.values(sheets)) value?.dispose(); },
    get turn() { return view.turn; },
    resize(shape, cap = 0, free) { // cap: how much of its height a bar covers at the top
      aspect = shape;
      view = frame(aspect, free);
      camera.fov = 2 * Math.atan(view.rows / 2 / PRINT.focal) * 180 / PI;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      sky.material.uniforms.brim.value = view.rows * (1 - cap);
    },
    pose(yaw, pitch, time, hover = 0, age = 10, aside = 0) { // aside: how far the hiker stands right of their place, in widths of the frame
      shared.time.value = time;
      const lift = max(rest + 0.08 * (1 - cos(yaw)) + pitch, -0.085), r = arm + 0.7 * sin(yaw) ** 2;
      shared.first.value = ease(0.9, 0.99, cos(yaw));
      shared.front.value = ease(0.985, 0.9996, cos(yaw) * cos((lift - rest) * 1.4));
      shared.grid.value = renderer ? view.rows / renderer.domElement.height : 1;
      camera.position.set(sin(yaw) * r * cos(lift), EYE.aim + r * sin(lift), cos(yaw) * r * cos(lift));
      camera.lookAt(0, EYE.aim, 0);
      // The frame slides along the sheet instead of turning the camera, so nothing on it leans.
      camera.projectionMatrix.elements[8] = (view.x - PRINT.width / 2) * ease(0.2, 1, cos(yaw - view.turn)) / (aspect * view.rows / 2) - 2 * aside;
      camera.projectionMatrix.elements[9] = (PRINT.height / 2 - view.y) / (view.rows / 2);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      if (renderer) sift();
      motes.material.uniforms.tall.value = renderer ? renderer.domElement.height * PRINT.height / view.rows : PRINT.height;

      // The dish hangs on its neck: it drifts, follows the pointer a little and snaps toward a pulse once the first ring gets there.
      const start = ease(0, 5, time), heard = max(0, age - 0.86), snap = (1 - Math.exp(-8 * heard) * cos(20 * heard)) * (1 - ease(1.4, 2.8, heard));
      const nod = 0.03 * start * sin(time * 0.34), roam = 0.045 * start * sin(time * 0.2 + 0.6) + hover * 0.07, roll4 = 0.03 * start * sin(time * 0.27 + 2);
      const w = add(add(add(scale(toward, 0.38 * snap), upward, roam), sideways, nod), look, roll4), angle = hypot(...w);
      if (angle > 1e-5) spin.makeRotationAxis(swing.set(...w).divideScalar(angle), angle); else spin.identity();
      head.quaternion.setFromRotationMatrix(spin);
      head.position.copy(home).applyMatrix4(spin).add(pivot);
      ripple.visible = age < 3.2;
      ripple.material.uniforms.age.value = age;
    },
  };
}

/* ---------- a head start ---------- */

// The same file runs as three workers, which only carve. On the page they and the sheets are under way as soon as the file is here.
const early = typeof document === 'undefined' ? null : Object.fromEntries(PRINTS.map(name => [name, unpack(name)]));
if (early) {
  for (const print of Object.values(early)) print.catch(() => {}); // whoever waits for it hears of it
  const begun = []; // a worker comes in by way of the page: only once it has begun may the page be held
  early.carved = Promise.all([0, 1, 2].map(share => new Promise((resolve, reject) => {
    const worker = new Worker(import.meta.url, { type: 'module', name: `camp-relay ${share}` });
    let begin;
    begun.push(new Promise(done => begin = done));
    worker.onmessage = ({ data }) => {
      if (data === 'begun') return begin();
      worker.terminate();
      data ? resolve(data) : reject();
    };
    worker.onerror = reject;
  }))).then(shares => Object.assign({}, ...shares)).catch(() => null); // without workers the page carves for itself
  clearing.begun = Promise.race([Promise.all(begun), early.carved]);
} else if (typeof WorkerGlobalScope !== 'undefined' && /^camp-relay \d$/.test(self.name)) {
  postMessage('begun');
  carve(undefined, Number(self.name.at(-1))).catch(() => null).then(carved => postMessage(carved, carved ? Object.values(carved).flatMap(part => Object.values(part).map(array => array.buffer)) : []));
}
