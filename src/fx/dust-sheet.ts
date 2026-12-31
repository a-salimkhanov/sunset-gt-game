import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from 'three';
import { makeRng, saturate, smoothstep } from '../core/math';

/** Clouds on the sheet: 2 by 2. */
const SIDE = 2;

/** Smooth noise around 0 with three sizes of lumps, for the ragged look of dust. */
function rags(rng: () => number): (x: number, y: number) => number {
  const m = 32, g = Float32Array.from({ length: m * m }, () => rng() * 2 - 1);
  const one = (x: number, y: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y), tx = smoothstep(0, 1, x - ix), ty = smoothstep(0, 1, y - iy);
    const at = (i: number, j: number): number => g[(((j % m) + m) % m) * m + (((i % m) + m) % m)];
    return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
  };
  return (x, y) => one(x * 3.1, y * 3.1) * 0.55 + one(x * 6.7 + 9, y * 6.7) * 0.3 + one(x * 14.3, y * 14.3 + 5) * 0.2;
}

/**
 * Four clouds of dust as light sees them. Red and green: which way the surface faces, across and up. Blue: how thin it
 * is there, so that the sun behind it shines through. Alpha: how much it hides.
 */
export function paintDust(cell: number): Uint8Array {
  const n = cell * SIDE, out = new Uint8Array(n * n * 4), rng = makeRng(2207);
  for (let k = 0; k < SIDE * SIDE; k++) {
    const rag = rags(rng);
    // A heap of balls, large in the middle and small around it.
    const balls = Array.from({ length: 46 }, (_, i) => {
      const u = i / 45, a = rng() * Math.PI * 2, r = 0.62 * Math.pow(rng(), 0.55) * (0.35 + 0.65 * u), size = (0.36 - 0.22 * u) * (0.75 + 0.5 * rng());
      return { x: Math.cos(a) * r, y: Math.sin(a) * r, z: (rng() - 0.5) * 0.7 * (1 - r), size };
    });
    const thick = new Float32Array(cell * cell), front = new Float32Array(cell * cell).fill(-1);
    for (let j = 0; j < cell; j++)
      for (let i = 0; i < cell; i++) {
        const u = ((i + 0.5) / cell) * 2 - 1, w0 = ((j + 0.5) / cell) * 2 - 1, r = Math.hypot(u, w0);
        // The balls are torn before they are drawn.
        const x = 0.8 * (u + 0.24 * rag(u, w0 + 7)), y = 0.8 * (w0 + 0.24 * rag(u + 11, w0));
        let sum = 0, top = 0, weight = 1e-6;
        for (const b of balls) {
          const q = b.size * b.size - (x - b.x) ** 2 - (y - b.y) ** 2;
          if (q <= 0) continue;
          const h = Math.sqrt(q);
          sum += h * 2;
          // A soft maximum of the fronts: hard seams between balls would look like a heap of eggs.
          const w = Math.exp((b.z + h) * 9);
          top += (b.z + h) * w;
          weight += w;
        }
        // Nothing reaches the edge of the picture.
        thick[j * cell + i] = Math.max(0, sum * (1 + 0.9 * rag(u + 3, w0 + 3)) * (1 - smoothstep(0.62, 0.93, r)));
        front[j * cell + i] = sum > 0 ? top / weight : 0;
      }
    const at = (a: Float32Array, i: number, j: number): number => a[Math.min(cell - 1, Math.max(0, j)) * cell + Math.min(cell - 1, Math.max(0, i))];
    const slope = cell / 8;
    for (let j = 0; j < cell; j++)
      for (let i = 0; i < cell; i++) {
        const x = ((i + 0.5) / cell) * 2 - 1, y = ((j + 0.5) / cell) * 2 - 1;
        // Lumps, and the roundness of the whole.
        const nx = (at(front, i - 1, j) - at(front, i + 1, j)) * slope * 0.55 + x * 0.75, ny = (at(front, i, j - 1) - at(front, i, j + 1)) * slope * 0.55 + y * 0.75;
        const l = Math.max(1, Math.hypot(nx, ny)), d = at(thick, i, j);
        const o = ((((k / SIDE) | 0) * cell + j) * n + (k % SIDE) * cell + i) * 4;
        out[o] = 127.5 + (127.5 * nx) / l;
        out[o + 1] = 127.5 + (127.5 * ny) / l;
        out[o + 2] = 255 * Math.exp(-d * 0.75);
        out[o + 3] = 255 * saturate(1 - Math.exp(-(d ** 1.6) * 0.32));
      }
  }
  return out;
}

let sheet: DataTexture | null = null;

/** Painted on the first visit to a dirt track. */
export function dustSheet(): DataTexture {
  if (sheet) return sheet;
  const cell = 128;
  sheet = new DataTexture(paintDust(cell), cell * SIDE, cell * SIDE, RGBAFormat, UnsignedByteType);
  sheet.magFilter = LinearFilter;
  sheet.minFilter = LinearMipmapLinearFilter;
  sheet.generateMipmaps = true;
  sheet.needsUpdate = true;
  return sheet;
}
