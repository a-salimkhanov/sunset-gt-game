import { S, W, wheelAt, type CarState } from '../core/carstate';

/**
 * What a ghost remembers of a car: one row of numbers per frame. Engine, grip and dirt are left out, nobody sees them on
 * a ghost; how far the wheels have turned follows from the way the car went.
 */
export const C = { x: 0, y: 1, z: 2, qx: 3, qy: 4, qz: 5, qw: 6, steer: 7, /** Four of them, FL FR RL RR. */ travel: 8, flags: 12 } as const;
export const CHANNELS = 13;
/** Bits of `flags`: the brake lamps, then one for every wheel that stands on something. */
export const BRAKING = 1, GROUNDED = 2;

/** Frames a second. Fewer would save little: the closer two frames are, the smaller the numbers between them. */
export const HZ = 30;
/** Raised when the columns below change. `GHOST_FORMAT` is about the file around them. */
const LAYOUT = 1;

interface Column {
  /** Whole steps in one metre or radian. */
  fine: number;
  /** 2: a frame is guessed from the way the last two went. 1: it is like the one before. */
  guess: 1 | 2;
  /** No car gets beyond this. */
  most: number;
}
const place: Column = { fine: 500, guess: 2, most: 20_000 };
const turn: Column = { fine: 8192, guess: 2, most: 1.01 };
const spring: Column = { fine: 1000, guess: 1, most: 1 };
const COLUMNS: readonly Column[] = [place, place, place, turn, turn, turn, turn, { fine: 500, guess: 1, most: 1.6 }, spring, spring, spring, spring, { fine: 1, guess: 1, most: 31 }];

/** Writes the row of a car into `out` at `o`. */
export function rowOf(s: CarState, out: Float32Array, o: number): void {
  for (let i = 0; i < 3; i++) out[o + i] = s[S.x + i];
  for (let i = 0; i < 4; i++) out[o + C.qx + i] = s[S.qx + i];
  out[o + C.steer] = (wheelAt(s, 0, W.steer) + wheelAt(s, 1, W.steer)) / 2;
  let flags = s[S.brake] > 0.02 ? BRAKING : 0;
  for (let i = 0; i < 4; i++) {
    out[o + C.travel + i] = wheelAt(s, i, W.travel);
    if (wheelAt(s, i, W.surface) >= 0) flags |= GROUNDED << i;
  }
  out[o + C.flags] = flags;
}

/** Column after column, as the small differences to the guess: gzip makes little of those. */
export function packFrames(rows: Float32Array): Uint8Array {
  const n = rows.length / CHANNELS, out = new Uint8Array(1 + rows.length * 5);
  let at = 0;
  out[at++] = LAYOUT;
  COLUMNS.forEach(({ fine, guess }, c) => {
    let last = 0, step = 0;
    for (let k = 0; k < n; k++) {
      const v = Math.round(rows[k * CHANNELS + c] * fine), off = v - last - step;
      // Small numbers of either sign take one byte, seven bits in each.
      let u = off < 0 ? -off * 2 - 1 : off * 2;
      for (; u > 127; u = Math.floor(u / 128)) out[at++] = (u % 128) | 128;
      out[at++] = u;
      if (guess === 2 && k) step = v - last;
      last = v;
    }
  });
  return out.slice(0, at);
}

/** The rows again, or null: the file may come from anybody, so every number is checked and nothing may be left over. */
export function unpackFrames(body: Uint8Array, frames: number): Float32Array | null {
  // Not one byte per number: no need to make room for them.
  if (body[0] !== LAYOUT || frames < 2 || body.length < 1 + frames * CHANNELS) return null;
  const rows = new Float32Array(frames * CHANNELS);
  let at = 1;
  for (let c = 0; c < CHANNELS; c++) {
    const { fine, guess, most } = COLUMNS[c];
    let last = 0, step = 0;
    for (let k = 0; k < frames; k++) {
      let u = 0, scale = 1, b: number;
      do {
        if (at >= body.length || scale > 2 ** 28) return null;
        b = body[at++];
        u += (b & 127) * scale;
        scale *= 128;
      } while (b > 127);
      const v = last + step + (u % 2 ? -(u + 1) / 2 : u / 2);
      if (Math.abs(v) > most * fine) return null;
      rows[k * CHANNELS + c] = v / fine;
      if (guess === 2 && k) step = v - last;
      last = v;
    }
  }
  if (at !== body.length) return null;
  for (let o = 0; o < rows.length; o += CHANNELS) {
    const size = Math.hypot(rows[o + C.qx], rows[o + C.qy], rows[o + C.qz], rows[o + C.qw]);
    if (Math.abs(size - 1) > 0.01 || rows[o + C.flags] < 0) return null;
  }
  return rows;
}
