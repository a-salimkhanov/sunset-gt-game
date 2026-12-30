import type { RGB } from '../materials';

/** A light that never moves. `power` is its strength in all directions: irradiance on a surface that faces it from 1 m. */
export interface Lamp {
  x: number;
  y: number;
  z: number;
  colour: RGB;
  power: number;
  /** Nothing is lit farther away than this, m. */
  reach: number;
  /** Lamps that stand in a row: distance from one to the next, m. */
  step?: number;
}

export interface Around {
  r: number;
  g: number;
  b: number;
  /** Part of the light that comes from `lamp`. */
  share: number;
  lamp: Lamp | null;
  row: Lamp | null;
}

const CELL = 32;
const NONE = new Float64Array(0);

/** Light of the clouds over a big city: what reaches a place no lamp shines on. Up, then sideways. */
export const DUSK: RGB = [0.125, 0.115, 0.235];
const DUSK_SIDE: RGB = [0.10, 0.085, 0.17];

/**
 * All lamps of the city. There are hundreds of them, so none is a light source for the graphics
 * card: their light is worked out once for every corner of every surface near the road.
 */
export class Lamps {
  readonly all: Lamp[] = [];
  private readonly cells = new Map<number, Lamp[]>();
  /** The numbers of the lamps of a cell in a row, made when it is asked for: hundreds of thousands of corners read them. */
  private readonly packed = new Map<number, Float64Array>();
  private last = NaN;
  private row: Float64Array = NONE;
  private readonly out: [number, number, number] = [0, 0, 0];

  add(x: number, y: number, z: number, colour: RGB, power: number, reach = Math.min(52, 9 + Math.sqrt(power) * 4), step?: number): void {
    const l: Lamp = { x, y, z, colour, power, reach, step };
    this.all.push(l);
    this.last = NaN;
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++)
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        const k = i * 4096 + j;
        this.packed.delete(k);
        const cell = this.cells.get(k);
        if (cell) cell.push(l);
        else this.cells.set(k, [l]);
      }
  }

  private near(x: number, z: number): readonly Lamp[] {
    return this.cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) ?? [];
  }

  private numbers(x: number, z: number): Float64Array {
    const k = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
    if (k === this.last) return this.row;
    let row = this.packed.get(k);
    if (!row) this.packed.set(k, (row = Float64Array.from((this.cells.get(k) ?? []).flatMap((l) => [l.x, l.y, l.z, l.reach * l.reach, l.power, ...l.colour]))));
    this.last = k;
    return (this.row = row);
  }

  /** Light on a surface with the unit normal n. The result is reused by the next call. */
  on(x: number, y: number, z: number, nx: number, ny: number, nz: number): readonly [number, number, number] {
    const { out } = this, up = 0.5 + 0.5 * ny, row = this.numbers(x, z);
    let r = DUSK_SIDE[0] + (DUSK[0] - DUSK_SIDE[0]) * up, g = DUSK_SIDE[1] + (DUSK[1] - DUSK_SIDE[1]) * up, b = DUSK_SIDE[2] + (DUSK[2] - DUSK_SIDE[2]) * up;
    for (let i = 0; i < row.length; i += 8) {
      const dx = row[i] - x, dy = row[i + 1] - y, dz = row[i + 2] - z, d2 = dx * dx + dy * dy + dz * dz, r2 = row[i + 3];
      if (d2 >= r2) continue;
      const d = Math.sqrt(d2) + 0.01, w = 1 - d2 / r2;
      // A little light bounces around, so nothing next to a lamp is black.
      const facing = Math.max(0, (dx * nx + dy * ny + dz * nz) / d) * 0.9 + 0.1;
      const e = (row[i + 4] * facing * w * w) / (d2 + 1.5);
      r += e * row[i + 5];
      g += e * row[i + 6];
      b += e * row[i + 7];
    }
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }

  /** Light on level ground, and how much of it comes from the one lamp that hangs above. */
  ground(x: number, y: number, z: number, out: { r: number; g: number; b: number; share: number }): void {
    const row = this.numbers(x, z);
    let best = 0, sum = 0, r = DUSK[0], g = DUSK[1], b = DUSK[2];
    for (let i = 0; i < row.length; i += 8) {
      const dx = row[i] - x, dy = row[i + 1] - y, dz = row[i + 2] - z, d2 = dx * dx + dy * dy + dz * dz, r2 = row[i + 3];
      if (d2 >= r2) continue;
      const w = 1 - d2 / r2, k = row[i + 4] * w * w, e = (k * (Math.max(0, dy / (Math.sqrt(d2) + 0.01)) * 0.9 + 0.1)) / (d2 + 1.5), a = k / (d2 + 4);
      r += e * row[i + 5];
      g += e * row[i + 6];
      b += e * row[i + 7];
      sum += a;
      if (dy > 2 && a > best) best = a;
    }
    out.r = r;
    out.g = g;
    out.b = b;
    out.share = sum > 0 ? best / (sum + 0.25) : 0;
  }

  /** Light around a point from all sides, for cars and smoke, the one lamp that shines most, and the nearest one of a row. */
  around(x: number, y: number, z: number, out: Around): void {
    let best = 0, sum = 0, near = Infinity;
    out.r = DUSK[0];
    out.g = DUSK[1];
    out.b = DUSK[2];
    out.lamp = out.row = null;
    for (const l of this.near(x, z)) {
      const dx = l.x - x, dy = l.y - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz, r2 = l.reach * l.reach;
      if (d2 >= r2) continue;
      const w = 1 - d2 / r2, e = (l.power * w * w) / (d2 + 4);
      out.r += 0.55 * e * l.colour[0];
      out.g += 0.55 * e * l.colour[1];
      out.b += 0.55 * e * l.colour[2];
      sum += e;
      // Only what hangs above throws a shadow on the road.
      if (dy > 2 && e > best) {
        best = e;
        out.lamp = l;
      }
      if (l.step && d2 < near) {
        near = d2;
        out.row = l;
      }
    }
    out.share = sum > 0 ? best / (sum + 0.25) : 0;
  }
}
