import { makeRng } from '../core/math';
import { bandpass, filter, highpass, level, lowpass, mix, noise, scale, wobble } from './dsp';

/** Everything that is not an engine. Loops join end to start; hits begin and end at zero. */
export const RATE = 32000;

export type LoopName = 'squeal' | 'scrub' | 'grass' | 'kerb' | 'road' | 'wind' | 'scrape' | 'whistle';
export type HitName = 'thud' | 'rail' | 'shift' | 'blowoff' | 'beep' | 'go';

/** Speed at which the kerb loop plays at its natural pace, m/s. */
export const KERB_SPEED = 20;

const LOOPS: Record<LoopName, (rng: () => number) => Float32Array> = {
  // Rubber singing: three unsteady tones that are not quite in tune, roughened by noise.
  squeal(rng) {
    const n = RATE * 2.4, x = new Float32Array(n);
    [[742, 1, 9], [1010, 0.55, 13], [1485, 0.3, 17]].forEach(([hz, a, knots]) => {
      const f = wobble(n, knots, rng), g = wobble(n, knots * 2 + 3, rng), fine = wobble(n, 170, rng);
      // A whole number of turns keeps the loop closed: spread the leftover over its length.
      let turns = 0;
      const step = new Float64Array(n);
      for (let i = 0; i < n; i++) turns += step[i] = (hz * (1 + 0.035 * f[i] + 0.022 * fine[i])) / RATE;
      const fix = (Math.round(turns) - turns) / n;
      let p = 0;
      for (let i = 0; i < n; i++) {
        p += step[i] + fix;
        const s = Math.sin(2 * Math.PI * p);
        x[i] += a * (0.68 + 0.32 * g[i]) * (s + 0.25 * s * s * s);
      }
    });
    mix(x, filter(noise(n, rng), bandpass(950, 1.6, RATE), true), 1.3);
    return level(filter(x, lowpass(2600, 0.7, RATE), true), 0.2);
  },
  // The dull part of a slide.
  scrub(rng) {
    const n = RATE * 2.1, w = wobble(n, 60, rng), x = noise(n, rng);
    for (let i = 0; i < n; i++) x[i] *= 0.7 + 0.3 * w[i];
    return level(filter(filter(x, bandpass(420, 0.7, RATE), true), lowpass(1500, 0.7, RATE), true), 0.2);
  },
  grass(rng) {
    const n = RATE * 2.3, low = filter(noise(n, rng), lowpass(150, 0.7, RATE), true), x = scale(low, 5);
    // Stalks and stones.
    for (let k = 0; k < 420; k++) {
      const at = Math.floor(rng() * n), a = rng() * rng() * 1.6, len = 60 + rng() * 260;
      for (let i = 0; i < len; i++) x[(at + i) % n] += a * (rng() * 2 - 1) * Math.exp((-4 * i) / len);
    }
    return level(filter(filter(x, lowpass(1900, 0.7, RATE), true), highpass(45, 0.7, RATE), true), 0.2, 0.8);
  },
  // Ribs of the kerb, 0.42 m apart, at KERB_SPEED.
  kerb(rng) {
    const ribs = 40, per = Math.round((0.42 / KERB_SPEED) * RATE), n = ribs * per, x = new Float32Array(n);
    for (let k = 0; k < ribs; k++) {
      const a = 0.85 + rng() * 0.3;
      for (let i = 0; i < per; i++) x[k * per + i] += a * Math.sin((2 * Math.PI * 95 * i) / RATE) * Math.exp(-i / (per * 0.28)) + a * 0.35 * (rng() * 2 - 1) * Math.exp(-i / (per * 0.08));
    }
    return level(filter(x, lowpass(900, 0.7, RATE), true), 0.2, 0.8);
  },
  road(rng) {
    const n = RATE * 3.1, x = filter(filter(noise(n, rng), lowpass(210, 0.7, RATE), true), highpass(42, 0.7, RATE), true);
    return level(x, 0.2);
  },
  wind(rng) {
    const n = RATE * 3.7, x = filter(noise(n, rng), bandpass(520, 0.5, RATE), true), w = wobble(n, 11, rng);
    for (let i = 0; i < n; i++) x[i] *= 0.82 + 0.18 * w[i];
    return level(filter(x, lowpass(1500, 0.6, RATE), true), 0.2);
  },
  // Bodywork along the rail.
  scrape(rng) {
    const n = RATE * 1.7, src = noise(n, rng), w = wobble(n, 90, rng), x = new Float32Array(n);
    for (const [hz, a] of [[340, 1], [910, 0.7], [1720, 0.4]]) mix(x, filter(src, bandpass(hz, 5, RATE), true), a * 3);
    for (let i = 0; i < n; i++) x[i] *= 0.6 + 0.4 * w[i];
    return level(filter(x, lowpass(2600, 0.7, RATE), true), 0.2);
  },
  // Turbo: a breathy sine at 1 kHz; the mixer moves it up to 5 kHz.
  whistle(rng) {
    const n = RATE * 1.5, x = new Float32Array(n), w = wobble(n, 40, rng);
    for (let i = 0; i < n; i++) x[i] = Math.sin((2 * Math.PI * 1500 * i) / n) * (0.9 + 0.1 * w[i]);
    return level(mix(x, filter(noise(n, rng), bandpass(1000, 9, RATE), true), 1.2), 0.2);
  },
};

/** Fades both ends so a hit never clicks. */
function tidy(x: Float32Array, target: number, attack = 0.0015, release = 0.03): Float32Array {
  const a = Math.round(attack * RATE), r = Math.round(release * RATE);
  for (let i = 0; i < a; i++) x[i] *= i / a;
  for (let i = 0; i < r; i++) x[x.length - 1 - i] *= i / r;
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  return scale(x, target / (m || 1));
}

const HITS: Record<HitName, (rng: () => number) => Float32Array> = {
  thud(rng) {
    const n = Math.round(RATE * 0.42), x = new Float32Array(n), dull = filter(noise(n, rng), lowpass(420, 0.7, RATE));
    let p = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      p += (48 + 70 * Math.exp(-t * 26)) / RATE;
      x[i] = Math.sin(2 * Math.PI * p) * Math.exp(-t * 11) + dull[i] * 2.2 * Math.exp(-t * 34);
    }
    return tidy(x, 0.8);
  },
  // Steel rail: a few partials that do not belong together.
  rail(rng) {
    const n = Math.round(RATE * 0.75), x = new Float32Array(n), burst = filter(noise(n, rng), bandpass(1100, 0.8, RATE));
    for (const [hz, a, d] of [[212, 1, 9], [387, 0.7, 11], [655, 0.5, 14], [1040, 0.32, 19], [1530, 0.2, 26]])
      for (let i = 0; i < n; i++) x[i] += a * Math.sin((2 * Math.PI * hz * i) / RATE) * Math.exp((-d * i) / RATE);
    for (let i = 0; i < n; i++) x[i] += burst[i] * 2.4 * Math.exp((-40 * i) / RATE);
    return tidy(filter(x, lowpass(2800, 0.7, RATE)), 0.7);
  },
  shift(rng) {
    const n = Math.round(RATE * 0.12), x = new Float32Array(n), burst = filter(noise(n, rng), bandpass(780, 1.2, RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      x[i] = Math.sin(2 * Math.PI * 132 * t) * Math.exp(-t * 48) + burst[i] * 1.5 * (Math.exp(-t * 90) + 0.6 * Math.exp(-Math.abs(t - 0.045) * 160));
    }
    return tidy(x, 0.6);
  },
  // Compressed air let go: noise that sinks in pitch, with a flutter.
  blowoff(rng) {
    const n = Math.round(RATE * 0.5), src = noise(n, rng), x = new Float32Array(n);
    const hi = filter(src, bandpass(2700, 1.4, RATE)), lo = filter(src, bandpass(1300, 1.2, RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE, k = Math.min(1, t / 0.3);
      x[i] = (hi[i] * (1 - k) + lo[i] * (0.3 + k)) * Math.exp(-t * 9) * (0.78 + 0.22 * Math.sin(2 * Math.PI * 31 * t));
    }
    return tidy(x, 0.6, 0.012, 0.08);
  },
  beep: () => tone(660, 0.16),
  go: () => tone(1320, 0.55),
};

function tone(hz: number, seconds: number): Float32Array {
  const n = Math.round(RATE * seconds), x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    x[i] = (Math.sin(2 * Math.PI * hz * t) + 0.18 * Math.sin(4 * Math.PI * hz * t)) * Math.exp(-t * 3);
  }
  return tidy(x, 0.5, 0.004, 0.06);
}

export const LOOP_NAMES = Object.keys(LOOPS) as LoopName[];
export const HIT_NAMES = Object.keys(HITS) as HitName[];
export const renderLoop = (name: LoopName): Float32Array => LOOPS[name](makeRng(900 + LOOP_NAMES.indexOf(name)));
export const renderHit = (name: HitName): Float32Array => HITS[name](makeRng(950 + HIT_NAMES.indexOf(name)));

/** Echo of a concrete tube, one channel: quick first reflections, then a dark tail. */
export function tunnelImpulse(rate: number, channel: 0 | 1): Float32Array {
  const rng = makeRng(990 + channel), n = Math.round(rate * 1.7), raw = noise(n, rng);
  for (let i = 0; i < n; i++) raw[i] *= Math.exp((-3.4 * i) / rate) * Math.min(1, i / (rate * 0.012));
  for (const ms of [17, 23, 38, 52, 71]) raw[Math.round(((ms + channel * 3.1) / 1000) * rate)] += 5 * Math.exp(-ms / 40);
  const x = filter(filter(raw, lowpass(2300, 0.6, rate)), highpass(110, 0.7, rate));
  // Unit energy: the send gain then says directly how loud the echo is.
  let e = 0;
  for (const v of x) e += v * v;
  return scale(x, 1 / Math.sqrt(e));
}
