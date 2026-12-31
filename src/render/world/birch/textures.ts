import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RedFormat, RepeatWrapping, UnsignedByteType, type PixelFormat, type Texture, type WebGLRenderer } from 'three';
import { makeRng } from '../../../core/math';
import { Brush, type RGB } from './brush';

/** Metres of ground one picture covers. The pictures lie on the map of the world, not along the road. */
export const GRAVEL_M = 4.6, TURF_M = 4.2, LITTER_M = 3.2;

const N = 1024;
const times = ([r, g, b]: RGB, k: number): RGB => [Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k)];

/**
 * The ground is flat and the sun never moves, so the light and the shadow of every stone, blade
 * and leaf are part of the picture. `sun` is the direction to it on the map, x and z.
 */
const lit = (sun: { x: number; z: number }): { x: number; y: number; a: number } => {
  const l = Math.hypot(sun.x, sun.z);
  // A picture counts its rows from the top, the map of the world from the bottom.
  return { x: sun.x / l, y: -sun.z / l, a: Math.atan2(-sun.z, sun.x) };
};

export function gravelTexture(renderer: WebGLRenderer, sun: { x: number; z: number }): Texture {
  const b = new Brush(N, N, true), rng = makeRng(71), d = lit(sun);
  // Damp and dry, coarse and fine.
  for (let i = 0; i < 70; i++) b.blob(rng() * N, rng() * N, 40 + rng() * 120, rng() < 0.5 ? [128, 108, 82] : [226, 210, 180], 0.2);
  const tones: RGB[] = [[196, 180, 152], [168, 150, 124], [206, 196, 178], [150, 140, 128], [184, 160, 124], [132, 118, 100]];
  const stone = (r: number): void => {
    const x = rng() * N, y = rng() * N, flat = 0.62 + rng() * 0.3, turn = rng() * 3.2, tone = tones[Math.floor(rng() * tones.length)];
    b.ellipse(x - d.x * r * 0.75, y - d.y * r * 0.75, r * 1.25, r * 0.85, d.a, [66, 53, 45], 0.55);
    b.ellipse(x, y, r, r * flat, turn, times(tone, 0.94));
    if (r > 1.6) b.ellipse(x + d.x * r * 0.3, y + d.y * r * 0.3, r * 0.62, r * flat * 0.55, turn, times(tone, 1.24), 0.9);
  };
  for (let i = 0; i < 9000; i++) stone(0.9 + rng() * 1.5);
  for (let i = 0; i < 1500; i++) stone(2 + rng() * 1.8);
  for (let i = 0; i < 170; i++) stone(3.4 + rng() * rng() * 4);
  return b.paint(renderer, [182, 164, 134], 1, 34, 4);
}

const FALLEN: RGB[] = [[214, 160, 52], [196, 128, 34], [226, 184, 84], [160, 92, 34], [128, 76, 36], [206, 146, 40], [178, 70, 30]];

function leaves(b: Brush, rng: () => number, d: { x: number; y: number }, n: number, size: number, dim = 1): void {
  for (let i = 0; i < n; i++) {
    const x = rng() * N, y = rng() * N, r = size * (0.7 + 0.6 * rng()), a = rng() * 6.283, tone = FALLEN[Math.floor(rng() * FALLEN.length)];
    b.ellipse(x - d.x * r * 0.5, y - d.y * r * 0.5, r * 1.15, r * 0.8, a, [28, 20, 14], 0.62);
    b.leaf(x, y, r * 1.15, r * 0.78, a, times(tone, (0.72 + 0.5 * rng()) * dim));
  }
}

/** Autumn grass, wet with dew, a few leaves blown over it. */
export function turfTexture(renderer: WebGLRenderer, sun: { x: number; z: number }): Texture {
  const b = new Brush(N, N, true), rng = makeRng(72);
  const blades: RGB[] = [[126, 124, 58], [104, 112, 50], [158, 142, 78], [92, 98, 44], [176, 156, 92], [116, 108, 56]], count = 17000;
  for (let i = 0; i < count; i++) {
    const x = rng() * N, y = rng() * N, a = rng() * 6.283, l = 7 + rng() * 17, k = 0.5 + 0.6 * (i / count) + 0.24 * rng();
    b.line(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, 1.1 + rng() * 1.5, times(blades[Math.floor(rng() * blades.length)], k), 1, (rng() - 0.5) * l * 0.4);
  }
  leaves(b, rng, lit(sun), 420, 5.2);
  return b.paint(renderer, [74, 72, 38], 1, 20);
}

/** The floor of the birch wood: last week's leaves on the brown ones of the week before. */
export function litterTexture(renderer: WebGLRenderer, sun: { x: number; z: number }): Texture {
  const b = new Brush(N, N, true), rng = makeRng(73), d = lit(sun);
  leaves(b, rng, d, 2800, 8, 0.72);
  leaves(b, rng, d, 2300, 7);
  return b.paint(renderer, [66, 47, 28], 1, 24);
}

/**
 * Tileable value noise in four octaves: uneven edges, puddles, dapples of light. Red is the noise,
 * green the same one twice as fine, blue another one a third finer, so that one look at the picture
 * answers three questions.
 */
export function noiseTexture(): Texture {
  const S = 256, rng = makeRng(74), lattice = Array.from({ length: 64 * 64 }, () => rng());
  const at = (a: number, b: number, p: number): number => lattice[(b % p) * 64 + (a % p)];
  const field = (octaves: readonly (readonly [number, number])[]): Uint8Array => {
    const data = new Uint8Array(S * S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let n = 0;
        for (const [p, a] of octaves) {
          const u = (x / S) * p, v = (y / S) * p, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = s * s * (3 - 2 * s), l = t * t * (3 - 2 * t);
          n += a * ((at(i, j, p) * (1 - k) + at(i + 1, j, p) * k) * (1 - l) + (at(i, j + 1, p) * (1 - k) + at(i + 1, j + 1, p) * k) * l);
        }
        data[y * S + x] = Math.max(0, Math.min(255, 255 * (0.5 + (n - 0.5) * 2.1)));
      }
    return data;
  };
  const one = field([[7, 0.42], [15, 0.27], [31, 0.19], [61, 0.12]]), other = field([[9, 0.42], [20, 0.27], [41, 0.19], [63, 0.12]]), data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) data.set([one[y * S + x], one[((y * 2) % S) * S + ((x * 2) % S)], other[y * S + x], 255], (y * S + x) * 4);
  return bitmap(data, S, S, true, RGBAFormat);
}

/** One channel from bytes. Row 0 is v = 0. */
export const grey = (data: Uint8Array, w: number, h: number): Texture => bitmap(data, w, h, false, RedFormat);

function bitmap(data: Uint8Array, w: number, h: number, tiles: boolean, format: PixelFormat): Texture {
  const t = new DataTexture(data, w, h, format, UnsignedByteType);
  if (tiles) t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------------- leaves

export const ATLAS_W = 2048, ATLAS_H = 1024;
/** Cells of the picture of leaves and bark: x, y of the upper left corner, width, height in pixels. */
const CELLS = {
  birchBark: [0, 0, 128, 1024], darkBark: [128, 0, 128, 1024],
  sprayA: [256, 0, 448, 512], sprayB: [704, 0, 448, 512], round: [1152, 0, 448, 512], spruce: [1600, 0, 448, 512],
  bush: [256, 512, 448, 512], tuft: [704, 512, 448, 512], reed: [1152, 512, 448, 512], top: [1600, 512, 448, 512],
} as const;
export type Cell = keyof typeof CELLS;

/** Texture rectangle of a cell: u0, v0, u1, v1 with v up. A pixel is kept free at the rim. */
export const cellUv = (cell: Cell): [number, number, number, number] => {
  const [x, y, w, h] = CELLS[cell], bark = h === ATLAS_H, e = bark ? 6 : 1.5, t = bark ? 0 : 1.5;
  return [(x + e) / ATLAS_W, 1 - (y + h - t) / ATLAS_H, (x + w - e) / ATLAS_W, 1 - (y + t) / ATLAS_H];
};

/**
 * What the leaves of a cell cover, as a polygon in shares of the cell, v up. Empty corners cost as
 * much time as leaves: a wood is many layers of them. Taken from the picture with 9 px to spare; a
 * cell that is not here is full.
 */
export const OUTLINE: Partial<Record<Cell, readonly (readonly [number, number])[]>> = {
  sprayA: [[0.328, 0], [0.803, 0], [0.941, 0.708], [0.552, 0.914], [0.175, 0.846], [0.073, 0.125]],
  sprayB: [[0.571, 0], [0.724, 0], [0.889, 0.596], [0.62, 0.933], [0.219, 0.925], [0.147, 0.284]],
  round: [[0.022, 0.269], [0.477, 0.096], [0.989, 0.171], [0.989, 0.501], [0.785, 0.903], [0.022, 0.859]],
  bush: [[0.018, 0.268], [0.435, 0], [0.784, 0], [0.998, 0.392], [0.769, 0.959], [0.018, 0.715]],
  tuft: [[0.04, 0], [0.712, 0], [0.976, 0.297], [0.989, 0.813], [0.243, 0.868], [0.033, 0.558]],
  top: [[0.167, 0], [0.889, 0], [0.808, 0.445], [0.59, 0.979], [0.39, 0.979], [0.123, 0.339]],
};

type Sketch = (b: Brush, w: number, h: number, rng: () => number) => void;

/** One hanging leaf, pale: every tree has a colour of its own. */
const leaf = (b: Brush, x: number, y: number, r: number, a: number, k: number): void => void b.leaf(x, y, r * 1.12, r * 0.72, a, times([255, 248, 232], k));

/** A bough of birch: thin twigs that hang down, leaves along them, sky in between. */
const spray = (strands: number, size: number): Sketch => (b, w, h, rng) => {
  const ox = w / 2, oy = h * 0.1;
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < strands; i++) {
      const way = ((i + rng()) / strands - 0.5) * 2, n = 22 + rng() * 16, drops: [number, number][] = [];
      let x = ox + way * w * 0.13, y = oy + rng() * h * 0.3, vx = way * (5 + rng() * 5), vy = -2 + rng() * 3;
      for (let k = 0; k < n; k++) {
        const px = x, py = y;
        vx *= 0.93;
        vy = Math.min(11, vy + 0.75);
        x += vx + (rng() - 0.5) * 3;
        y += vy;
        if (x < 14 || x > w - 14 || y > h - 16) break;
        b.line(px, py, x, y, 1.8, [70 + pass * 24, 54 + pass * 18, 44 + pass * 12]);
        drops.push([x, y]);
      }
      for (const [px, py] of drops) for (let q = 0; q < 2; q++) leaf(b, px + (rng() - 0.5) * 21, py + (rng() - 0.5) * 17, size * (0.75 + 0.6 * rng()), rng() * 3.2, (pass ? 0.74 : 0.5) + 0.27 * rng());
    }
};

/** A lump of leaves without gaps in the middle: maple, oak, bushes. */
function lump(b: Brush, w: number, h: number, rng: () => number, n: number, size: number, low = false): void {
  for (let i = 0; i < n; i++) {
    const a = rng() * 6.283, r = Math.sqrt(rng()), edge = 0.8 + 0.2 * Math.sin(a * 5 + 1) * Math.cos(a * 3);
    const x = w / 2 + Math.cos(a) * r * w * 0.46 * edge, y = (low ? h * 0.6 : h / 2) + Math.sin(a) * r * h * (low ? 0.38 : 0.45) * edge;
    leaf(b, x, y, size * (0.7 + 0.7 * rng()), rng() * 3.2, 0.42 + 0.34 * (i / n) + 0.24 * rng() * (1 - r * 0.3) + 0.08 * (1 - y / h));
  }
}

const bark = (white: boolean): Sketch => (b, w, h, rng) => {
  b.rect(0, 0, w, h, white ? [228, 222, 208] : [92, 74, 58]);
  for (let i = 0; i < 900; i++) {
    const k = white ? 200 + rng() * 50 : 60 + rng() * 60;
    if (white) b.rect(rng() * w - 10, rng() * h, 10 + rng() * 60, 1 + rng() * 3, [k, k * 0.96, k * 0.9], 0.45);
    else b.rect(rng() * w, rng() * h - 20, 1 + rng() * 3, 20 + rng() * 70, [k, k * 0.8, k * 0.62], 0.6);
  }
  if (!white) return;
  // Black lips across the bark, more and wider towards the foot, where it is all rough and dark.
  for (let i = 0; i < 230; i++) {
    const y = h * Math.pow(rng(), 0.72), x = rng() * w, l = (4 + rng() * 26) * (0.5 + (0.9 * y) / h), t = 1.5 + rng() * 4 * (0.4 + y / h);
    for (const o of [0, -w, w]) b.ellipse(x + o, y, l, t, 0, [30, 25, 24], 0.7 + 0.3 * rng());
  }
  // Rough black wedges climb up from the ground, white shows between them.
  for (let i = 0; i < 70; i++) {
    const x = rng() * w, up = h * (0.012 + 0.10 * rng() ** 2.2), t = 3 + rng() * 9;
    for (const o of [0, -w, w]) b.leaf(x + o, h - 4, up, t, Math.PI / 2, times([44, 37, 33], 0.7 + 0.6 * rng()), 0.92);
  }
};

const SKETCH: Record<Cell, Sketch> = {
  birchBark: bark(true),
  darkBark: bark(false),
  sprayA: spray(17, 6.6),
  sprayB: spray(13, 7.2),
  round: (b, w, h, rng) => lump(b, w, h, rng, 1250, 11),
  top: (b, w, h, rng) => {
    b.line(w / 2, h, w / 2 + 6, h * 0.08, 3, [150, 142, 130]);
    for (let i = 0; i < 520; i++) {
      const t = rng(), y = h * (0.05 + 0.92 * t), wide = w * (0.05 + 0.3 * Math.sin(Math.min(1, t * 1.2) * 1.7));
      leaf(b, w / 2 + (rng() + rng() - 1) * wide, y, 6.6 * (0.7 + 0.6 * rng()), rng() * 3.2, 0.55 + 0.42 * rng());
    }
  },
  spruce: (b, w, h, rng) => {
    // A row of boughs side by side, needles down.
    for (let i = 0; i < 9; i++) {
      const x0 = ((i + 0.5) / 9) * w, len = h * (0.74 + 0.24 * rng());
      for (let k = 0; k < 260; k++) {
        const t = k / 260, y = t * len, half = w * 0.085 * (0.35 + 0.95 * Math.sin(Math.min(1, t * 1.15 + 0.1) * 2.6)), x = x0 + (rng() - 0.5) * 2 * half, v = 0.42 + 0.5 * t * rng() + 0.18 * rng();
        b.line(x, y, x + (x - x0) * 0.4, y + 10 + rng() * 12, 3.4, times([255, 255, 250], v));
      }
    }
  },
  bush: (b, w, h, rng) => {
    for (let i = 0; i < 16; i++) b.line(w / 2 + (rng() - 0.5) * 40, h, w * (0.1 + 0.8 * rng()), h * (0.12 + 0.3 * rng()), 1.5 + rng() * 2, [84, 66, 54], 1, (rng() - 0.5) * 60);
    lump(b, w, h, rng, 780, 9.5, true);
  },
  tuft: (b, w, h, rng) => {
    // Thin blades that part from one root and bow over at the ends.
    for (let i = 0; i < 150; i++) {
      const root = (rng() + rng() - 1) * w * 0.2, lean = (rng() + rng() - 1) * w * 0.34 + root * 0.8, tall = h * (0.22 + 0.72 * rng() * (0.55 + 0.45 * rng())), k = 0.45 + 0.52 * rng();
      b.line(w / 2 + root, h + 3, w / 2 + root + lean, h - tall, 2 + rng() * 2.6, times([255, 238, 176], k), 1, -Math.sign(lean) * Math.abs(lean) * (0.1 + 0.25 * rng()));
    }
  },
  reed: (b, w, h, rng) => {
    for (let i = 0; i < 90; i++) {
      const x = w * (0.08 + 0.84 * rng()), lean = (rng() - 0.5) * 70, top = h * (0.05 + 0.4 * rng()), k = 0.42 + 0.5 * rng();
      b.line(x, h + 2, x + lean, top, 3 + rng() * 2, times([255, 230, 160], k), 1, -lean * 0.2);
      if (rng() < 0.3) b.ellipse(x + lean, top + 18, 5, 21, lean * 0.004, [92, 62, 44]);
    }
  },
};

/** Bark and boughs of every plant. Clear pixels have the colour of a pale leaf, or every leaf would have a dark rim. */
export function leafAtlas(renderer: WebGLRenderer): Texture {
  const b = new Brush(ATLAS_W, ATLAS_H, false);
  (Object.keys(CELLS) as Cell[]).forEach((name, i) => {
    const [x, y, w, h] = CELLS[name];
    SKETCH[name](b.clip(x, y, w, h), w, h, makeRng(200 + i));
  });
  const t = b.paint(renderer, [180, 176, 168], 0, 0, 1);
  // The "1999" look: leaves of a few pixels each, the way a console drew a wood.
  t.userData.retroTexels = 512;
  return t;
}
