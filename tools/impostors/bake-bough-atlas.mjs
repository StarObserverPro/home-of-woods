// Offline only. The sprite's local +X points from the parent branch to the tip.
// PNG columns: needle, broad × mass, tuft, strand × seed 0,1. Rows from top:
// front, side, back × small, medium, large defocus. Straight sRGB with edge bleed.
import {strict as assert} from 'node:assert';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {decodeRgbaPng, encodeRgbaPng} from './rgba-png.mjs';

const out = new URL('../../src/scene/assets/bough-atlas.png', import.meta.url);
const tile = 128, columns = 12, rows = 9, aa = 3, size = tile * aa;
const defocusRadii = [1.65, 5.1, 10.25];
const width = columns * tile, height = rows * tile;
const atlas = Buffer.alloc(width * height * 4);
const clamp = x => Math.max(0, Math.min(1, x));
const linear = x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const srgb = x => Math.round(255 * clamp(x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));

function shape(column) {
  const broad = column >= 6, form = (column % 6) >> 1, flip = column % 2 ? -1 : 1;
  let seed = 104729 + 1777 * column;
  const rand = (lo, hi) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return lo + (hi - lo) * seed / 4294967296;
  };
  const parts = [];
  function add([x, y, z], angle, length, radius, bend, depth, wood) {
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const at = t => {
      const q = bend * 4 * t * (1 - t);
      return [x + ux * t * length - uy * q, y + uy * t * length + ux * q, z + t * depth];
    };
    parts.push({x, y, z, ux, uy, length, radius, bend, depth, wood, hue: rand(0, 1), tilt: rand(-0.5, 0.5)});
    return at;
  }
  function spray(base, angle, length, lift, count) {
    const stalk = add(base, angle, length, broad ? 1.25 : 1.7, rand(-3, 3), lift, true);
    const blade = (t, dir, len) => add(stalk(t), dir, len, len * (broad ? rand(.23, .35) : rand(.08, .14)),
      len * rand(-.14, .14), rand(-4, 6), false);
    for (let k = 0; k < count; k++) {
      const t = .05 + .84 * (k + rand(0, .25)) / count;
      const dir = angle + (k % 2 ? 1 : -1) * rand(.57, 1.23) * (1.1 - .36 * t);
      blade(t, dir, (broad ? rand(16, 26) : rand(9, 19)) * (1.09 - .23 * t));
    }
    blade(.93, angle + rand(-.31, .31), broad ? 20 : 14);
  }
  const axis = add([0, 0, 0], rand(-.13, .13), 77, 2.65, flip * rand(3, 8), 1, true);
  const sideCount = [7, 4, 2][form];
  for (let j = 0; j < sideCount; j++) {
    const t = .08 + .68 * (j + rand(0, .32)) / sideCount;
    const dir = flip * (j % 2 ? 1 : -1) * rand(.78, 1.29) * (1.1 - .39 * t);
    const length = [36, 27, 15][form] * rand(.79, 1.13) * (1.2 - .61 * t);
    spray(axis(t), dir, length, rand(-6, 8), broad ? [7, 5, 2][form] : [23, 16, 9][form]);
  }
  spray(axis(.62), -flip * .15, 30, 5, broad ? [7, 5, 3][form] : [25, 19, 14][form]);

  // Fit each shape once, anchored at y=64. Reserve the entire aperture plus gutter.
  let xmax = 0, ymax = 0;
  for (const p of parts) {
    for (const t of [0, 1]) {
      const margin = p.radius + Math.abs(p.bend);
      xmax = Math.max(xmax, p.x + p.ux * p.length * t + margin);
      ymax = Math.max(ymax, Math.abs(p.y + p.uy * p.length * t) + margin);
    }
  }
  for (const p of parts) {
    const scale = 92 / xmax;
    const yScale = Math.min(scale, 49 / ymax);
    const dx = p.ux * scale, dy = p.uy * yScale, factor = Math.hypot(dx, dy);
    p.x = 18 + scale * p.x;
    p.y = 64 + yScale * p.y;
    p.ux = dx / factor;
    p.uy = dy / factor;
    p.length *= factor;
    p.radius *= yScale;
    p.bend *= yScale;
  }
  return parts;
}

function render(column) {
  // Paint rounded, bent blades into a common depth buffer, shading all three lights
  // at the same sample position so interpolation never changes the silhouette.
  const z = new Float32Array(size * size).fill(-Infinity);
  const rgb = new Float32Array(size * size * 9);
  for (const p of shape(column)) {
    const {x, y, ux, uy, length, radius, bend, wood, hue} = p;
    const margin = radius + Math.abs(bend);
    const x0 = Math.max(0, Math.floor((x + Math.min(ux * length, 0) - margin) * aa));
    const y0 = Math.max(0, Math.floor((y + Math.min(uy * length, 0) - margin) * aa));
    const x1 = Math.min(size, Math.ceil((x + Math.max(ux * length, 0) + margin) * aa));
    const y1 = Math.min(size, Math.ceil((y + Math.max(uy * length, 0) + margin) * aa));
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const dx = (i + .5) / aa - x, dy = (j + .5) / aa - y;
      const t = (dx * ux + dy * uy) / length;
      if (t <= 0 || t >= 1) continue;
      const half = radius * (wood ? 1 - .85 * t : Math.sin(Math.PI * t) ** .72);
      const q = (dy * ux - dx * uy - bend * 4 * t * (1 - t)) / half;
      if (Math.abs(q) >= 1) continue;
      const nz = Math.sqrt(1 - q * q);
      const depth = p.z + t * p.depth + nz * half * (wood ? 1 : .48);
      const index = j * size + i;
      if (depth < z[index]) continue;
      z[index] = depth;
      const ny = -(q * ux + uy * (t - .5) * .7 + p.tilt);
      const edge = Math.abs(q) ** 3;
      const warmth = clamp(.76 * hue + .41 * t);
      const base = wood ? [105, 77, 43] : column < 6
        ? [49 + 65 * warmth, 94 + 48 * warmth, 75 - 14 * warmth]
        : [74 + 85 * warmth, 117 + 57 * warmth, 74 - 13 * warmth];
      const occlusion = .73 + .23 * t + .07 * clamp(depth / 8);
      for (let light = 0; light < 3; light++) {
        const diffuse = light === 0 ? .82 + .3 * nz + .11 * ny :
          light === 1 ? .78 + .46 * ny + .2 * nz : .63 + .08 * ny;
        const glow = wood ? 0 : light === 2 ? (.16 + .61 * edge + .48 * t ** 3 + .23 * ny) :
          light === 1 ? .28 * ny + .06 * edge : .04 * nz;
        const gain = Math.max(.38, diffuse) * occlusion;
        const dest = index * 9 + light * 3;
        rgb[dest] = linear(clamp((base[0] * gain + Math.max(0, glow) * 146) / 255));
        rgb[dest + 1] = linear(clamp((base[1] * gain + Math.max(0, glow) * 114) / 255));
        rgb[dest + 2] = linear(clamp((base[2] * gain + Math.max(0, glow) * 22) / 255));
      }
    }
  }
  const buffer = new Float32Array(tile * tile * 10);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const source = j * size + i;
    if (z[source] === -Infinity) continue;
    const dest = (Math.floor(j / aa) * tile + Math.floor(i / aa)) * 10;
    for (let k = 0; k < 9; k++) buffer[dest + k] += rgb[source * 9 + k] / (aa * aa);
    buffer[dest + 9] += 1 / (aa * aa);
  }
  return buffer;
}

function defocus(buffer, column, level, radius) {
  // A circular aperture integrates premultiplied linear light. Unpremultiply
  // only at export, retaining color in samples that round down to zero alpha.
  const taps = [];
  let weight = 0;
  for (let y = -Math.ceil(radius); y <= radius + 1; y++) for (let x = -Math.ceil(radius); x <= radius + 1; x++) {
    const w = clamp(radius + .5 - Math.hypot(x, y));
    if (w > 0) taps.push([10 * (tile * y + x), w]);
    weight += w;
  }
  const blurred = new Float64Array(tile * tile * 10);
  const margin = Math.ceil(radius) + 2;
  let coverage = 0;
  for (let i = 0; i < buffer.length; i += 10) {
    if (!buffer[i + 9]) continue;
    const x = (i / 10) % tile, y = Math.floor(i / (10 * tile));
    assert(Math.min(x, y, tile - 1 - x, tile - 1 - y) >= margin, 'aperture crosses tile boundary');
    coverage += buffer[i + 9];
    for (const [offset, w] of taps) {
      for (let k = 0; k < 10; k++) blurred[i + offset + k] += w * buffer[i + k];
    }
  }
  for (let light = 0; light < 3; light++) {
    const start = 4 * (tile * column + width * tile * (light * 3 + level));
    let alphaSum = 0;
    for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) {
      const i = 10 * (tile * y + x), a = blurred[i + 9];
      if (!a) continue;
      const dest = start + 4 * (y * width + x);
      for (let k = 0; k < 3; k++) atlas[dest + k] = srgb(blurred[i + light * 3 + k] / a);
      atlas[dest + 3] = Math.round(255 * clamp(a / weight));
      alphaSum += atlas[dest + 3];
    }
    assert(Math.abs(alphaSum / (255 * coverage) - 1) < .01, 'defocus changed coverage');
    // Bleed RGB one extra pixel for hardware bilinear filtering in straight RGBA.
    for (let y = 1; y < tile - 1; y++) for (let x = 1; x < tile - 1; x++) {
      const i = start + 4 * (y * width + x);
      if (atlas[i + 1]) continue;
      for (const d of [1, -1, width, -width, width + 1, width - 1, 1 - width, -1 - width]) {
        if (!atlas[i + d * 4 + 3]) continue;
        atlas.copy(atlas, i, i + d * 4, i + d * 4 + 3);
        break;
      }
    }
  }
}

for (let col = 0; col < columns; col++) {
  const buffer = render(col);
  defocusRadii.forEach((radius, level) => defocus(buffer, col, level, radius));
}
if (process.argv.includes('--check')) {
  const png = decodeRgbaPng(readFileSync(out), {upFilter: true});
  assert.equal(png.width, width);
  assert.equal(png.height, height);
  assert(png.rgba.equals(atlas), 'bough atlas pixels differ from bake');
} else {
  mkdirSync(new URL('.', out), {recursive: true});
  writeFileSync(out, encodeRgbaPng(atlas, width, height, {upFilter: true}));
}
console.log('bough-atlas.png', width, height, readFileSync(out).length, 'bytes');
