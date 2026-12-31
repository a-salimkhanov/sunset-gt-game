import { makeRng } from '../core/math';
import { bandpass, filter, highpass, level, lowpass, mix, noise, scale, wobble } from './dsp';

/** Everything that is not an engine. Loops join end to start; hits begin and end at zero. */
export const RATE = 32000;

export type LoopName = 'squeal' | 'scrub' | 'grass' | 'kerb' | 'road' | 'wind' | 'scrape' | 'whistle' | 'gravel' | 'plough' | 'stones' | 'lugs' | 'deck';
export type HitName = 'thud' | 'rail' | 'shift' | 'blowoff' | 'beep' | 'go' | 'land' | 'bump';

/** Speed at which the kerb loop plays at its natural pace, m/s. */
export const KERB_SPEED = 20;
/** The same for the hum of a gravel tyre on tarmac: its blocks meet the road 0.124 m apart. */
export const LUG_SPEED = 20;
/** The same for the boards of a timber bridge, 0.25 m wide. */
export const DECK_SPEED = 20;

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
  // New sounds go below: the place in this list seeds the noise of a loop.

  // Loose stones under rolling tyres: a dull rush and thousands of small crunches.
  gravel(rng) {
    const n = RATE * 2.9, x = scale(filter(noise(n, rng), bandpass(240, 0.45, RATE), true), 1.5), w = wobble(n, 130, rng), grains = new Float32Array(n);
    for (let k = 0; k < 5200; k++) {
      const at = Math.floor(rng() * n), a = 0.25 + rng() ** 4 * 2.4, len = 30 + Math.floor(rng() * 170), way = rng() < 0.5 ? -1 : 1;
      for (let i = 0; i < len; i++) grains[(at + i) % n] += a * way * (rng() - 0.25) * Math.exp((-5 * i) / len);
    }
    for (let i = 0; i < n; i++) x[i] = x[i] * (0.75 + 0.25 * w[i]) + grains[i] * 0.42;
    return level(filter(filter(x, lowpass(2300, 0.6, RATE), true), highpass(70, 0.7, RATE), true), 0.2, 0.85);
  },
  // Tyres that plough sideways through it: deeper, rougher, in heaves.
  plough(rng) {
    const n = RATE * 2.7, src = noise(n, rng), heave = wobble(n, 34, rng), rough = wobble(n, 210, rng);
    const x = scale(filter(src, bandpass(190, 0.8, RATE), true), 2.2);
    mix(x, filter(src, bandpass(620, 0.6, RATE), true), 1.5);
    for (let i = 0; i < n; i++) x[i] *= (0.7 + 0.3 * heave[i]) * (0.65 + 0.35 * rough[i]);
    for (let k = 0; k < 900; k++) {
      const at = Math.floor(rng() * n), a = 0.3 + rng() ** 3 * 1.5, len = 90 + Math.floor(rng() * 420);
      for (let i = 0; i < len; i++) x[(at + i) % n] += a * (rng() * 2 - 1) * Math.exp((-4.5 * i) / len);
    }
    return level(filter(filter(x, lowpass(1700, 0.6, RATE), true), highpass(60, 0.7, RATE), true), 0.2, 0.85);
  },
  // Stones that hit the arches, which ring like a bucket, and the floor, which booms.
  stones(rng) {
    const n = Math.round(RATE * 4.1), x = new Float32Array(n);
    const knock = (at: number, a: number, hz: number, decay: number): void => {
      const len = Math.round(RATE * decay * 5), turn = rng() * 6.28;
      for (let i = 0; i < len; i++) x[(at + i) % n] += a * Math.min(1, i / 12) * Math.sin((2 * Math.PI * hz * i) / RATE + turn) * Math.exp(-i / (RATE * decay));
    };
    for (let k = 0; k < 260; k++) {
      const at = Math.floor(rng() * n), a = 0.12 + rng() ** 3, floor = rng() < 0.3;
      if (floor) knock(at, a * 1.5, 150 + rng() * 90, 0.026);
      else {
        const hz = 380 + rng() * 420;
        knock(at, a, hz, 0.012 + rng() * 0.01);
        knock(at, a * 0.6, hz * 2.37, 0.007);
      }
      knock(at, a * 0.9, 1900 + rng() * 1500, 0.0024);
    }
    return level(filter(filter(x, lowpass(3600, 0.6, RATE), true), highpass(80, 0.7, RATE), true), 0.2, 0.85);
  },
  // Coarse tread on tarmac at LUG_SPEED: a growl whose note is the speed of the car.
  lugs(rng) {
    const blocks = 320, per = Math.round((0.124 / LUG_SPEED) * RATE), n = blocks * per, x = new Float32Array(n);
    for (let k = 0; k < blocks; k++) {
      // Every sixteenth block is the same one again; none is quite like its neighbour.
      const a = 0.8 + 0.25 * Math.sin(((k % 16) / 16) * 2 * Math.PI) + 0.2 * rng();
      for (let i = 0; i < per; i++) {
        const t = i / per;
        x[k * per + i] += a * (Math.sin(2 * Math.PI * t) + 0.5 * Math.sin(4 * Math.PI * t + 0.8) + 0.22 * Math.sin(6 * Math.PI * t + 1.7));
      }
    }
    mix(x, filter(noise(n, rng), bandpass(340, 0.8, RATE), true), 0.9);
    return level(filter(filter(x, lowpass(1100, 0.7, RATE), true), highpass(60, 0.7, RATE), true), 0.2, 0.8);
  },
  // Boards of a bridge at DECK_SPEED: every one knocks, a few lie loose and clap, and the hollow under them booms.
  deck(rng) {
    const boards = 128, per = Math.round((0.25 / DECK_SPEED) * RATE), n = boards * per, x = new Float32Array(n);
    const knock = (at: number, a: number, hz: number, decay: number): void => {
      const len = Math.round(RATE * decay * 5), turn = rng() * 6.28;
      for (let i = 0; i < len; i++) x[(at + i) % n] += a * Math.min(1, i / 16) * Math.sin((2 * Math.PI * hz * i) / RATE + turn) * Math.exp(-i / (RATE * decay));
    };
    for (let k = 0; k < boards; k++) {
      const slack = rng() < 0.2, a = slack ? 1.5 : 0.7 + 0.4 * rng(), at = k * per + Math.floor(rng() * per * 0.12);
      knock(at, a, 150 + 70 * rng(), 0.016);
      knock(at, a * 0.5, 390 + 190 * rng(), 0.008);
      if (slack) knock(at + Math.floor(per * 0.4), 0.7, 760 + 300 * rng(), 0.005);
    }
    mix(x, filter(noise(n, rng), bandpass(125, 1.4, RATE), true), 1.6);
    return level(filter(filter(x, lowpass(1900, 0.6, RATE), true), highpass(60, 0.7, RATE), true), 0.2, 0.85);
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
  // As with the loops, new ones go to the end.

  // A car comes down from a jump: the body drops onto its springs, the tyres burst into the stones.
  land(rng) {
    const n = Math.round(RATE * 0.62), x = new Float32Array(n), crunch = filter(noise(n, rng), bandpass(700, 0.6, RATE)), rush = filter(noise(n, rng), lowpass(300, 0.7, RATE));
    let p = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      p += (44 + 58 * Math.exp(-t * 19)) / RATE;
      const second = Math.max(0, t - 0.07);
      x[i] = Math.sin(2 * Math.PI * p) * Math.exp(-t * 8.5) + rush[i] * 2.4 * Math.exp(-t * 15) + crunch[i] * (1.5 * Math.exp(-t * 26) + (second > 0 ? 0.8 * Math.exp(-second * 14) : 0));
    }
    return tidy(filter(x, lowpass(2400, 0.7, RATE)), 0.8, 0.002, 0.08);
  },
  // The end of the spring: rubber stop, then the guard under the engine along the ground.
  bump(rng) {
    const n = Math.round(RATE * 0.3), x = new Float32Array(n), src = noise(n, rng), plate = filter(src, bandpass(880, 3, RATE)), low = filter(src, bandpass(360, 2, RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE, drag = Math.exp(-Math.abs(t - 0.05) * 32);
      x[i] = Math.sin(2 * Math.PI * (84 - 60 * t) * t) * Math.exp(-t * 17) + 0.55 * Math.sin(2 * Math.PI * 212 * t) * Math.exp(-t * 34) + (plate[i] * 1.5 + low[i] * 1.4) * drag;
    }
    return tidy(filter(x, lowpass(2600, 0.7, RATE)), 0.75, 0.0015, 0.05);
  },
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
