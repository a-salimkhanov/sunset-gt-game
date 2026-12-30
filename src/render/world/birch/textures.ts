import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RedFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType, type Texture } from 'three';
import { makeRng } from '../../../core/math';
import { texture, type Paint } from '../textures';

/** Metres of ground one picture covers. The pictures lie on the map of the world, not along the road. */
export const GRAVEL_M = 4.6, TURF_M = 4.2, LITTER_M = 3.2;

type C = CanvasRenderingContext2D;
type RGB = readonly [number, number, number];

const css = ([r, g, b]: RGB, k = 1, a = 1): string => `rgba(${(r * k) | 0},${(g * k) | 0},${(b * k) | 0},${a})`;

/** Calls back once for every copy of a spot that reaches into the picture, so that it tiles. */
function wrapped(c: C, x: number, y: number, r: number, w: number, h: number, draw: () => void): void {
  for (const ox of x < r ? [0, w] : x > w - r ? [0, -w] : [0])
    for (const oy of y < r ? [0, h] : y > h - r ? [0, -h] : [0]) {
      c.save();
      c.translate(x + ox, y + oy);
      draw();
      c.restore();
    }
}

/**
 * The ground is flat and the sun never moves, so the light and the shadow of every stone, blade
 * and leaf are part of the picture. `sun` is the direction to it on the map, x and z.
 */
const lit = (sun: { x: number; z: number }): { x: number; y: number } => {
  const l = Math.hypot(sun.x, sun.z);
  // A canvas counts its rows from the top, the picture on the ground from the bottom.
  return { x: sun.x / l, y: -sun.z / l };
};

export const gravelTexture = (sun: { x: number; z: number }): Texture =>
  texture(1024, 1024, 71, (c, w, h, rng) => {
    const d = lit(sun);
    c.fillStyle = 'rgb(182,164,134)';
    c.fillRect(0, 0, w, h);
    // Damp and dry, coarse and fine.
    for (let i = 0; i < 70; i++) {
      const x = rng() * w, y = rng() * h, r = 40 + rng() * 120, dark = rng() < 0.5;
      wrapped(c, x, y, r, w, h, () => {
        const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, dark ? 'rgba(128,108,82,0.17)' : 'rgba(226,210,180,0.17)');
        g.addColorStop(1, 'rgba(180,160,130,0)');
        c.fillStyle = g;
        c.fillRect(-r, -r, 2 * r, 2 * r);
      });
    }
    const img = c.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rng() + rng() - 1) * 34;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n * 0.9;
    }
    c.putImageData(img, 0, 0);
    const tones: RGB[] = [[196, 180, 152], [168, 150, 124], [206, 196, 178], [150, 140, 128], [184, 160, 124], [132, 118, 100]];
    const stone = (r: number): void => {
      const x = rng() * w, y = rng() * h, flat = 0.62 + rng() * 0.3, turn = rng() * 3.2, tone = tones[Math.floor(rng() * tones.length)];
      wrapped(c, x, y, r * 3, w, h, () => {
        c.fillStyle = 'rgba(72,58,48,0.42)';
        c.beginPath();
        c.ellipse(-d.x * r * 0.75, -d.y * r * 0.75, r * 1.25, r * 0.85, Math.atan2(d.y, d.x), 0, 7);
        c.fill();
        c.fillStyle = css(tone, 0.94);
        c.beginPath();
        c.ellipse(0, 0, r, r * flat, turn, 0, 7);
        c.fill();
        c.fillStyle = css(tone, 1.24, 0.9);
        c.beginPath();
        c.ellipse(d.x * r * 0.3, d.y * r * 0.3, r * 0.62, r * flat * 0.55, turn, 0, 7);
        c.fill();
      });
    };
    for (let i = 0; i < 9000; i++) stone(0.9 + rng() * 1.5);
    for (let i = 0; i < 1500; i++) stone(2 + rng() * 1.8);
    for (let i = 0; i < 170; i++) stone(3.4 + rng() * rng() * 4);
  }, 8);

/** Autumn grass, wet with dew, a few leaves blown over it. */
export const turfTexture = (sun: { x: number; z: number }): Texture =>
  texture(1024, 1024, 72, (c, w, h, rng) => {
    const d = lit(sun);
    c.fillStyle = 'rgb(74,72,38)';
    c.fillRect(0, 0, w, h);
    const blades: RGB[] = [[126, 124, 58], [104, 112, 50], [158, 142, 78], [92, 98, 44], [176, 156, 92], [116, 108, 56]];
    for (let i = 0; i < 17000; i++) {
      const x = rng() * w, y = rng() * h, a = rng() * 6.283, l = 7 + rng() * 17, k = 0.55 + 0.6 * (i / 17000) + 0.22 * rng();
      c.strokeStyle = css(blades[Math.floor(rng() * blades.length)], k);
      c.lineWidth = 1 + rng() * 1.4;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * l * 0.6, y + Math.sin(a) * l * 0.6, x + Math.cos(a + 0.5) * l, y + Math.sin(a + 0.5) * l);
      c.stroke();
    }
    leaves(c, w, h, rng, d, 420, 5.2);
  }, 4);

const FALLEN: RGB[] = [[214, 160, 52], [196, 128, 34], [226, 184, 84], [160, 92, 34], [128, 76, 36], [206, 146, 40], [178, 70, 30]];

function leaves(c: C, w: number, h: number, rng: () => number, d: { x: number; y: number }, n: number, size: number): void {
  for (let i = 0; i < n; i++) {
    const x = rng() * w, y = rng() * h, r = size * (0.7 + 0.6 * rng()), a = rng() * 6.283, tone = FALLEN[Math.floor(rng() * FALLEN.length)], k = 0.72 + 0.5 * rng();
    wrapped(c, x, y, r * 2.4, w, h, () => {
      c.fillStyle = 'rgba(28,20,14,0.5)';
      c.beginPath();
      c.ellipse(-d.x * r * 0.5, -d.y * r * 0.5, r * 1.15, r * 0.8, a, 0, 7);
      c.fill();
      c.fillStyle = css(tone, k);
      c.beginPath();
      c.moveTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3);
      c.quadraticCurveTo(Math.cos(a + 1.4) * r, Math.sin(a + 1.4) * r, Math.cos(a + 3.14) * r, Math.sin(a + 3.14) * r);
      c.quadraticCurveTo(Math.cos(a - 1.4) * r, Math.sin(a - 1.4) * r, Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3);
      c.fill();
    });
  }
}

/** The floor of the birch wood: last week's leaves on the brown ones of the week before. */
export const litterTexture = (sun: { x: number; z: number }): Texture =>
  texture(1024, 1024, 73, (c, w, h, rng) => {
    const d = lit(sun);
    c.fillStyle = 'rgb(70,50,30)';
    c.fillRect(0, 0, w, h);
    c.globalAlpha = 0.75;
    leaves(c, w, h, rng, d, 2600, 8);
    c.globalAlpha = 1;
    leaves(c, w, h, rng, d, 2300, 7);
  }, 4);

/** Tileable value noise in four octaves, red channel: uneven edges, puddles, dapples of light. */
export function noiseTexture(): Texture {
  const N = 256, rng = makeRng(74), lattice = Array.from({ length: 64 * 64 }, () => rng()), data = new Uint8Array(N * N);
  const at = (a: number, b: number, p: number): number => lattice[(b % p) * 64 + (a % p)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let n = 0;
      for (const [p, a] of [[7, 0.42], [15, 0.27], [31, 0.19], [61, 0.12]] as const) {
        const u = (x / N) * p, v = (y / N) * p, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = s * s * (3 - 2 * s), l = t * t * (3 - 2 * t);
        n += a * ((at(i, j, p) * (1 - k) + at(i + 1, j, p) * k) * (1 - l) + (at(i, j + 1, p) * (1 - k) + at(i + 1, j + 1, p) * k) * l);
      }
      data[y * N + x] = Math.max(0, Math.min(255, 255 * (0.5 + (n - 0.5) * 2.1)));
    }
  return grey(data, N, N, true);
}

/** One channel from bytes; `tiles` repeats it. Row 0 is v = 0. */
export function grey(data: Uint8Array, w: number, h: number, tiles: boolean): Texture {
  const t = new DataTexture(data, w, h, RedFormat, UnsignedByteType);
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
export const CELLS = {
  birchBark: [0, 0, 128, 1024], darkBark: [128, 0, 128, 1024],
  sprayA: [256, 0, 448, 512], sprayB: [704, 0, 448, 512], round: [1152, 0, 448, 512], spruce: [1600, 0, 448, 512],
  bush: [256, 512, 448, 512], tuft: [704, 512, 448, 512], reed: [1152, 512, 448, 512], top: [1600, 512, 448, 512],
} as const;
export type Cell = keyof typeof CELLS;

/** Texture rectangle of a cell: u0, v0, u1, v1 with v up. A pixel is kept free at the rim. */
export const cellUv = (cell: Cell): [number, number, number, number] => {
  const [x, y, w, h] = CELLS[cell], e = cell === 'birchBark' || cell === 'darkBark' ? 6 : 1.5;
  return [(x + e) / ATLAS_W, 1 - (y + h - (h === ATLAS_H ? 0 : e)) / ATLAS_H, (x + w - e) / ATLAS_W, 1 - (y + (h === ATLAS_H ? 0 : e)) / ATLAS_H];
};

/** One hanging leaf, pale: every tree has a colour of its own. */
function leaf(c: C, x: number, y: number, r: number, a: number, k: number): void {
  c.fillStyle = `rgb(${(255 * k) | 0},${(248 * k) | 0},${(232 * k) | 0})`;
  c.beginPath();
  c.ellipse(x, y, r, r * 0.62, a, 0, 7);
  c.fill();
}

/** A bough of birch: thin twigs that hang down, leaves along them, sky in between. */
function spray(c: C, w: number, h: number, rng: () => number, strands: number, size: number): void {
  const ox = w / 2, oy = h * 0.1;
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < strands; i++) {
      const way = ((i + rng()) / strands - 0.5) * 2;
      let x = ox + way * w * 0.13, y = oy + rng() * h * 0.3, vx = way * (5 + rng() * 5), vy = -2 + rng() * 3;
      const n = 22 + rng() * 16;
      c.strokeStyle = `rgba(${70 + pass * 24},${54 + pass * 18},${44 + pass * 12},1)`;
      c.lineWidth = 1.7;
      c.beginPath();
      c.moveTo(x, y);
      const drops: [number, number][] = [];
      for (let k = 0; k < n; k++) {
        vx *= 0.93;
        vy = Math.min(11, vy + 0.75);
        x += vx + (rng() - 0.5) * 3;
        y += vy;
        if (x < 14 || x > w - 14 || y > h - 16) break;
        c.lineTo(x, y);
        drops.push([x, y]);
      }
      c.stroke();
      for (const [px, py] of drops) for (let q = 0; q < 2; q++) leaf(c, px + (rng() - 0.5) * 21, py + (rng() - 0.5) * 17, size * (0.75 + 0.6 * rng()), rng() * 3.2, (pass ? 0.74 : 0.5) + 0.27 * rng());
    }
}

/** A lump of leaves without gaps in the middle: maple, oak, bushes. */
function lump(c: C, w: number, h: number, rng: () => number, n: number, size: number, low = false): void {
  for (let i = 0; i < n; i++) {
    const a = rng() * 6.283, r = Math.sqrt(rng()), edge = 0.8 + 0.2 * Math.sin(a * 5 + 1) * Math.cos(a * 3);
    const x = w / 2 + Math.cos(a) * r * w * 0.46 * edge, y = (low ? h * 0.6 : h / 2) + Math.sin(a) * r * h * (low ? 0.38 : 0.45) * edge;
    leaf(c, x, y, size * (0.7 + 0.7 * rng()), rng() * 3.2, 0.42 + 0.34 * (i / n) + 0.24 * rng() * (1 - r * 0.3) + 0.08 * (1 - y / h));
  }
}

const bark = (c: C, w: number, h: number, rng: () => number, white: boolean): void => {
  c.fillStyle = white ? 'rgb(228,222,208)' : 'rgb(92,74,58)';
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    const k = white ? 200 + rng() * 50 : 60 + rng() * 60;
    c.fillStyle = white ? `rgba(${k},${k * 0.96},${k * 0.9},0.4)` : `rgba(${k},${k * 0.8},${k * 0.62},0.55)`;
    if (white) c.fillRect(rng() * w - 10, rng() * h, 10 + rng() * 60, 1 + rng() * 3);
    else c.fillRect(rng() * w, rng() * h - 20, 1 + rng() * 3, 20 + rng() * 70);
  }
  if (!white) return;
  // Black lips across the bark, more and wider towards the foot, where it is all rough and dark.
  for (let i = 0; i < 230; i++) {
    const y = h * Math.pow(rng(), 0.72), x = rng() * w, l = (4 + rng() * 26) * (0.5 + (0.9 * y) / h), t = 1.5 + rng() * 4 * (0.4 + y / h);
    c.fillStyle = `rgba(30,25,24,${0.6 + 0.4 * rng()})`;
    for (const o of [0, -w, w]) {
      c.beginPath();
      c.ellipse(x + o, y, l, t, (rng() - 0.5) * 0.12, 0, 7);
      c.fill();
    }
  }
  for (let i = 0; i < 260; i++) {
    const y = h * (1 - 0.13 * rng() * rng());
    c.fillStyle = `rgba(${34 + rng() * 26},${28 + rng() * 20},${26 + rng() * 16},0.8)`;
    c.fillRect(rng() * w - 6, y - 10, 6 + rng() * 20, 6 + rng() * 22);
  }
};

const CELL_PAINT: Record<Cell, Paint> = {
  birchBark: (c, w, h, rng) => bark(c, w, h, rng, true),
  darkBark: (c, w, h, rng) => bark(c, w, h, rng, false),
  sprayA: (c, w, h, rng) => spray(c, w, h, rng, 17, 6.6),
  sprayB: (c, w, h, rng) => spray(c, w, h, rng, 13, 7.2),
  round: (c, w, h, rng) => lump(c, w, h, rng, 1250, 11),
  top: (c, w, h, rng) => {
    c.strokeStyle = 'rgb(150,142,130)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(w / 2, h);
    c.lineTo(w / 2 + 6, h * 0.08);
    c.stroke();
    for (let i = 0; i < 520; i++) {
      const t = rng(), y = h * (0.05 + 0.92 * t), wide = w * (0.05 + 0.3 * Math.sin(Math.min(1, t * 1.2) * 1.7));
      leaf(c, w / 2 + (rng() + rng() - 1) * wide, y, 6.6 * (0.7 + 0.6 * rng()), rng() * 3.2, 0.55 + 0.42 * rng());
    }
  },
  spruce: (c, w, h, rng) => {
    // A row of boughs side by side, needles down.
    for (let i = 0; i < 9; i++) {
      const x0 = ((i + 0.5) / 9) * w, len = h * (0.74 + 0.24 * rng());
      for (let k = 0; k < 170; k++) {
        const t = k / 170, y = t * len, half = w * 0.085 * (0.35 + 0.95 * Math.sin(Math.min(1, t * 1.15 + 0.1) * 2.6)), x = x0 + (rng() - 0.5) * 2 * half, v = 0.42 + 0.5 * t * rng() + 0.18 * rng();
        c.strokeStyle = `rgb(${(255 * v) | 0},${(255 * v) | 0},${(250 * v) | 0})`;
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (x - x0) * 0.4, y + 10 + rng() * 12);
        c.stroke();
      }
    }
  },
  bush: (c, w, h, rng) => {
    c.strokeStyle = 'rgb(84,66,54)';
    for (let i = 0; i < 16; i++) {
      c.lineWidth = 1.5 + rng() * 2;
      c.beginPath();
      c.moveTo(w / 2 + (rng() - 0.5) * 40, h);
      c.quadraticCurveTo(w / 2 + (rng() - 0.5) * 160, h * 0.6, w * (0.1 + 0.8 * rng()), h * (0.12 + 0.3 * rng()));
      c.stroke();
    }
    lump(c, w, h, rng, 780, 9.5, true);
  },
  tuft: (c, w, h, rng) => {
    for (let i = 0; i < 210; i++) {
      const x = w / 2 + (rng() + rng() - 1) * w * 0.34, lean = (rng() - 0.5) * 170 + (x - w / 2) * 0.55, top = h * (0.06 + 0.62 * rng() * rng() + 0.12 * rng()), k = 0.45 + 0.5 * rng();
      c.strokeStyle = `rgb(${(255 * k) | 0},${(238 * k) | 0},${(176 * k) | 0})`;
      c.lineWidth = 2.2 + rng() * 2.4;
      c.beginPath();
      c.moveTo(x, h);
      c.quadraticCurveTo(x + lean * 0.2, h * 0.5, x + lean, top);
      c.stroke();
    }
  },
  reed: (c, w, h, rng) => {
    for (let i = 0; i < 90; i++) {
      const x = w * (0.08 + 0.84 * rng()), lean = (rng() - 0.5) * 70, top = h * (0.05 + 0.4 * rng()), k = 0.42 + 0.5 * rng();
      c.strokeStyle = `rgb(${(255 * k) | 0},${(230 * k) | 0},${(160 * k) | 0})`;
      c.lineWidth = 3 + rng() * 2;
      c.beginPath();
      c.moveTo(x, h);
      c.quadraticCurveTo(x, h * 0.5, x + lean, top);
      c.stroke();
      if (rng() < 0.3) {
        c.fillStyle = 'rgb(92,62,44)';
        c.beginPath();
        c.ellipse(x + lean, top + 18, 5, 21, lean * 0.004, 0, 7);
        c.fill();
      }
    }
  },
};

/** Bark and boughs of every plant. Clear pixels keep the colour of the leaves around them, or every leaf would have a dark rim. */
export function leafAtlas(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  (Object.keys(CELLS) as Cell[]).forEach((name, i) => {
    const [x, y, w, h] = CELLS[name];
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x, y);
    CELL_PAINT[name](c, w, h, makeRng(200 + i));
    c.restore();
  });
  const src = new Uint32Array(c.getImageData(0, 0, ATLAS_W, ATLAS_H).data.buffer), out = new Uint32Array(src.length);
  for (let y = 0; y < ATLAS_H; y++) for (let x = 0; x < ATLAS_W; x++) {
    const v = src[y * ATLAS_W + x];
    // Pale leaf where nothing was painted, needles in their own cell.
    out[(ATLAS_H - 1 - y) * ATLAS_W + x] = v >>> 24 < 8 ? 0x00a8b0b4 : v;
  }
  const t = new DataTexture(new Uint8Array(out.buffer), ATLAS_W, ATLAS_H, RGBAFormat, UnsignedByteType);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  // The "1999" look: leaves of a few pixels each, the way a console drew a wood.
  t.userData.retroTexels = 512;
  t.needsUpdate = true;
  return t;
}
