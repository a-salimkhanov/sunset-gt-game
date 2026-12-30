/** Plain signal processing on Float32Array. No Web Audio in here, so tests can measure every sound in Node. */

/** Second-order filter coefficients, normalised by a0. */
export type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

const norm = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Biquad => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];

/** Band pass with 0 dB at the centre. */
export function bandpass(hz: number, q: number, rate: number): Biquad {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate, a = Math.sin(w) / (2 * q);
  return norm(a, 0, -a, 1 + a, -2 * Math.cos(w), 1 - a);
}

export function lowpass(hz: number, q: number, rate: number): Biquad {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate, a = Math.sin(w) / (2 * q), c = Math.cos(w);
  return norm((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a);
}

export function highpass(hz: number, q: number, rate: number): Biquad {
  const w = (2 * Math.PI * hz) / rate, a = Math.sin(w) / (2 * q), c = Math.cos(w);
  return norm((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a);
}

/**
 * Filters into a new array. With `loop` the signal is treated as endless: the filter runs once
 * to settle and a second time for real, so the end joins the start without a click.
 */
export function filter(x: Float32Array, [b0, b1, b2, a1, a2]: Biquad, loop = false): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++)
    for (let i = 0; i < x.length; i++) {
      const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = v;
      y[i] = v;
    }
  return y;
}

export const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

export function rms(x: Float32Array): number {
  let s = 0;
  for (const v of x) s += v * v;
  return Math.sqrt(s / Math.max(1, x.length));
}

export const mean = (x: Float32Array): number => x.reduce((s, v) => s + v, 0) / Math.max(1, x.length);

export function scale(x: Float32Array, k: number): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
}

export function mix(out: Float32Array, x: Float32Array, k: number): Float32Array {
  for (let i = 0; i < out.length; i++) out[i] += x[i] * k;
  return out;
}

/** Endless noise: white noise whose filters were run in a loop. */
export function noise(n: number, rng: () => number): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = rng() * 2 - 1;
  return x;
}

/** Slow random wobble around 0 (about -1..1) that repeats after n samples; `knots` sets its speed. */
export function wobble(n: number, knots: number, rng: () => number): Float32Array {
  const k = Array.from({ length: knots }, () => rng() * 2 - 1);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i / n) * knots, j = Math.floor(u), t = u - j, s = t * t * (3 - 2 * t);
    x[i] = k[j % knots] * (1 - s) + k[(j + 1) % knots] * s;
  }
  return x;
}

/** Brings a loop to a given loudness; soft-clips whatever sticks out above `ceiling`. */
export function level(x: Float32Array, target: number, ceiling = 0.9): Float32Array {
  const dc = mean(x);
  for (let i = 0; i < x.length; i++) x[i] -= dc;
  scale(x, target / (rms(x) || 1));
  const knee = ceiling * 0.6;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > knee) x[i] = Math.sign(x[i]) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)));
  }
  return x;
}

/** Power spectrum of the first 2^k samples with a Hann window. Bin i is i * rate / size Hz. */
export function spectrum(x: Float32Array, size = 1 << Math.floor(Math.log2(x.length))): Float32Array {
  const re = new Float64Array(size), im = new Float64Array(size);
  const bits = Math.log2(size);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0, v = i; b < bits; b++, v >>= 1) r = (r << 1) | (v & 1);
    re[r] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  }
  for (let len = 2; len <= size; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < size; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
        const n = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = n;
      }
    }
  }
  const out = new Float32Array(size / 2);
  for (let i = 0; i < out.length; i++) out[i] = re[i] * re[i] + im[i] * im[i];
  return out;
}

/** Share of the power between two frequencies. */
export function band(power: Float32Array, rate: number, lo: number, hi: number): number {
  const hz = rate / 2 / power.length;
  let part = 0, all = 0;
  for (let i = 1; i < power.length; i++) {
    all += power[i];
    if (i * hz >= lo && i * hz < hi) part += power[i];
  }
  return all ? part / all : 0;
}
