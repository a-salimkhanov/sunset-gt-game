import { makeRng } from '../core/math';
import { bandpass, filter, highpass, lowpass, mean, noise, rms } from './dsp';
import type { Drum, Instrument, Section, Tune } from './score';

/** Plays a section of music into two channels. Everything is computed, nothing is recorded. */
export const MUSIC_RATE = 32000;
/** Notes and echo ring on for this long after a section; the next one starts under them. */
export const RING = 3;

/** Loudness of a tune, the same for all its sections so that they join evenly. */
const GAIN: Record<Tune, number> = { menu: 0.5, race: 0.5, results: 0.5 };

interface Seat {
  gain: number;
  /** -1 left, 1 right. */
  pan: number;
  /** Share sent to the room. */
  room: number;
}

const SEATS: Record<Instrument, Seat> = {
  keys: { gain: 0.16, pan: -0.25, room: 0.22 },
  vibes: { gain: 0.24, pan: 0.18, room: 0.4 },
  guitar: { gain: 0.5, pan: 0.22, room: 0.3 },
  lead: { gain: 0.22, pan: 0.05, room: 0.34 },
  pad: { gain: 0.05, pan: 0, room: 0.4 },
  bass: { gain: 0.4, pan: 0, room: 0.04 },
  slap: { gain: 0.44, pan: 0, room: 0.03 },
  kick: { gain: 0.7, pan: 0, room: 0.03 },
  thump: { gain: 0.5, pan: 0, room: 0.05 },
  snare: { gain: 0.52, pan: 0.05, room: 0.2 },
  rim: { gain: 0.75, pan: 0.3, room: 0.3 },
  hat: { gain: 0.6, pan: 0.32, room: 0.05 },
  open: { gain: 0.55, pan: 0.32, room: 0.08 },
  shaker: { gain: 0.42, pan: -0.4, room: 0.1 },
  ride: { gain: 0.17, pan: -0.35, room: 0.12 },
  crash: { gain: 0.3, pan: -0.3, room: 0.25 },
};

const SINE = Float32Array.from({ length: 4097 }, (_, i) => Math.sin((2 * Math.PI * i) / 4096));
/** Sine of a phase in turns, not below zero. */
function sin(turns: number): number {
  const u = turns * 4096, w = u | 0, i = w & 4095;
  return SINE[i] + (SINE[i + 1] - SINE[i]) * (u - w);
}

/** One turn of a soft saw with its first partials only, so it cannot alias. */
function soft(partials: number, fall: number): Float32Array {
  const t = new Float32Array(2049);
  for (let i = 0; i < t.length; i++) for (let k = 1; k <= partials; k++) t[i] += Math.sin((2 * Math.PI * k * i) / 2048) / k ** fall;
  return t;
}
const LEAD = soft(9, 1.25), PAD = soft(6, 1.5);
function turn(table: Float32Array, turns: number): number {
  const u = turns * 2048, w = u | 0, i = w & 2047;
  return table[i] + (table[i + 1] - table[i]) * (u - w);
}

export const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
/** Factor per sample of something that dies away in `s` seconds. */
const dies = (s: number): number => Math.exp(-1 / (s * MUSIC_RATE));

/** Fades in over `rise` seconds and out over `fall` after the key is let go. */
function hold(t: number, len: number, rise: number, fall: number): number {
  const a = t < rise ? t / rise : 1, b = t < len ? 1 : Math.max(0, 1 - (t - len) / fall);
  return a * b * b;
}

/** Instruments with a pitch. `start` is the time within the tune, `from` the pitch the note slides from. */
type Voice = (hz: number, len: number, vel: number, start: number, from: number) => [Float32Array, Float32Array?];
const seconds = (s: number): Float32Array => new Float32Array(Math.ceil(s * MUSIC_RATE));
const DT = 1 / MUSIC_RATE;

const PITCHED: Record<Exclude<Instrument, Drum>, Voice> = {
  // Electric piano: two-operator FM, a tine that dies at once and a slow pan from side to side.
  keys(hz, len, vel, start) {
    const l = seconds(len + 0.22), r = new Float32Array(l.length), d = hz * DT;
    const kb = dies(0.3), kt = dies(0.05), kv = dies(1.5 * (220 / hz) ** 0.35);
    let bend = 0.42 * vel * vel, tine = 0.2 * vel, v = vel;
    for (let i = 0, p = 0; i < l.length; i++, p += d) {
      const t = i * DT;
      const s = (sin(p + (0.02 + bend) * sin(p)) + tine * sin(p * 7.01)) * v * hold(t, len, 0.004, 0.22);
      const w = 0.22 * sin((start + t) * 0.7);
      l[i] = s * (1 + w);
      r[i] = s * (1 - w);
      bend *= kb;
      tine *= kt;
      v *= kv;
    }
    return [l, r];
  },
  // Vibraphone: a bar rings at 1, 4 and 10 times its pitch, the fans in the pipes make it breathe.
  vibes(hz, len, vel, start) {
    const x = seconds(len + 0.5), d = hz * DT, kv = dies(1.5), k4 = dies(0.22), k10 = dies(0.035);
    let v = vel, b = 0.26, c = hz * 10 < 11000 ? 0.09 : 0;
    for (let i = 0, p = 0; i < x.length; i++, p += d) {
      const t = i * DT;
      x[i] = (sin(p) + b * sin(p * 4) + c * sin(p * 10)) * v * hold(t, len, 0.0025, 0.5) * (0.86 + 0.14 * sin((start + t) * 5.1));
      v *= kv;
      b *= k4;
      c *= k10;
    }
    return [x];
  },
  // Nylon string: a burst of noise runs round a delay line and grows duller with every turn.
  guitar(hz, len, vel) {
    const x = seconds(len + 0.12), round = MUSIC_RATE / hz - 0.5, n = Math.ceil(round) + 2;
    const rng = makeRng(Math.round(hz * 10)), line = filter(noise(n, rng), lowpass(1400 + 1800 * vel, 0.7, MUSIC_RATE), true);
    const keep = 0.001 ** (1 / (hz * 2.6)), dc = mean(line), loud = 0.55 / (rms(line) || 1);
    for (let i = 0; i < n; i++) line[i] = (line[i] - dc) * loud;
    let old = 0;
    for (let i = 0; i < x.length; i++) {
      const back = i - round + n * 4, j = Math.floor(back), f = back - j;
      const v = line[j % n] * (1 - f) + line[(j + 1) % n] * f, s = (v + old) * 0.5 * keep;
      old = v;
      line[i % n] = s;
      x[i] = s * vel * hold(i * DT, len, 0.002, 0.12);
    }
    return [x];
  },
  // Singing synthesizer: slides into the note, vibrato comes late.
  lead(hz, len, vel, _start, from) {
    const x = seconds(len + 0.14), ks = dies(0.018), ko = dies(0.25), kv = dies(0.5);
    let p = 0, q = 0, y = 0, slide = from / hz - 1, open = 0.22 * vel, v = 0.25;
    for (let i = 0; i < x.length; i++) {
      const t = i * DT, f = hz * DT * (1 + slide) * (1 + (t < 0.18 ? 0 : 0.006 * Math.min(1, (t - 0.18) * 4) * sin(t * 5.4)));
      p += f;
      q += f * 1.004;
      // The filter opens with the attack and settles.
      y += (0.12 + open) * (turn(LEAD, p) + 0.7 * turn(LEAD, q) - y);
      x[i] = y * 0.6 * vel * hold(t, len, 0.016, 0.14) * (0.75 + v);
      slide *= ks;
      open *= ko;
      v *= kv;
    }
    return [x];
  },
  pad(hz, len, vel, start) {
    const l = seconds(len + 1), r = new Float32Array(l.length), d = hz * DT;
    for (let i = 0; i < l.length; i++) {
      const t = i * DT, p = i * d, g = vel * hold(t, len, 0.7, 1) * (0.9 + 0.1 * sin((start + t) * 0.05));
      const both = turn(PAD, p);
      l[i] = (both + turn(PAD, p * 1.0035)) * g;
      r[i] = (both + turn(PAD, p * 0.9968)) * g;
    }
    return [l, r];
  },
  // Round, half acoustic bass.
  bass: (hz, len, vel) => [string(hz, len + 0.09, [1, 0.75, 0.55, 0.36, 0.22, 0.13], (k) => 1 / (0.7 + k * k * 0.3), (t) => vel * hold(t, len, 0.006, 0.09))],
  // Plucked harder: more of the upper partials, gone in a tenth of a second.
  slap: (hz, len, vel) => [string(hz, len + 0.05, [0.8, 0.52, 0.4, 0.34 * vel, 0.3 * vel, 0.26 * vel, 0.22 * vel, 0.18 * vel, 0.14 * vel], (k) => (k < 4 ? 1 / (0.6 + k * 0.9) : 0.6 / k), (t) => vel * hold(t, len, 0.004, 0.05))],
};

/** Partials of a string, each with a loudness and a life of its own. */
function string(hz: number, s: number, loud: number[], life: (k: number) => number, shape: (t: number) => number): Float32Array {
  const x = seconds(s), d = hz * DT, a = [...loud], k = loud.map((_, i) => dies(life(i + 1)));
  for (let i = 0; i < x.length; i++) {
    let v = 0;
    for (let j = 0; j < a.length; j++) {
      v += a[j] * sin(i * d * (j + 1));
      a[j] *= k[j];
    }
    x[i] = v * shape(i * DT);
  }
  return x;
}

/** Noise through a filter that dies away. */
function burst(rng: () => number, s: number, fall: number, ...filters: Parameters<typeof filter>[1][]): Float32Array {
  let x: Float32Array = noise(Math.ceil(s * MUSIC_RATE), rng);
  for (const f of filters) x = filter(x, f);
  for (let i = 0; i < x.length; i++) x[i] *= Math.min(1, i / 24) * Math.exp(-i / MUSIC_RATE / fall) * (1 - i / x.length);
  return x;
}
/** Metal: many partials that fit no scale. */
function metal(rng: () => number, s: number, fall: number, low: number): Float32Array {
  const x = burst(rng, s, fall, highpass(low, 0.7, MUSIC_RATE));
  for (const m of [1, 1.342, 1.681, 2.013, 2.427, 2.71]) {
    const d = (low * 0.62 * m) / MUSIC_RATE, p = rng();
    for (let i = 0; i < x.length; i++) x[i] += 0.16 * sin(p + i * d) * Math.min(1, i / 24) * Math.exp(-i / MUSIC_RATE / fall / 0.8) * (1 - i / x.length);
  }
  return filter(x, lowpass(9500, 0.7, MUSIC_RATE));
}
/** A skin: a sine whose pitch drops. */
function skin(s: number, from: number, to: number, drop: number, fall: number): Float32Array {
  const x = seconds(s);
  for (let i = 0, p = 0; i < x.length; i++) {
    const t = i / MUSIC_RATE;
    p += (to + (from - to) * Math.exp(-t / drop)) / MUSIC_RATE;
    x[i] = sin(p) * Math.min(1, i / 40) * Math.exp(-t / fall) * (1 - i / x.length);
  }
  return x;
}

const DRUMS: Record<Drum, (rng: () => number) => Float32Array> = {
  kick(rng) {
    const x = skin(0.32, 150, 48, 0.022, 0.12), click = burst(rng, 0.02, 0.004, lowpass(2600, 0.7, MUSIC_RATE));
    click.forEach((v, i) => (x[i] += v * 0.6));
    return x;
  },
  thump(rng) {
    const x = skin(0.3, 118, 58, 0.026, 0.09), felt = burst(rng, 0.03, 0.008, lowpass(700, 0.7, MUSIC_RATE));
    felt.forEach((v, i) => (x[i] += v * 0.8));
    return x;
  },
  snare(rng) {
    const x = burst(rng, 0.24, 0.07, bandpass(2300, 0.45, MUSIC_RATE)), body = skin(0.14, 260, 185, 0.012, 0.05);
    body.forEach((v, i) => (x[i] += v * 0.55));
    return x;
  },
  rim(rng) {
    const x = skin(0.07, 900, 820, 0.01, 0.014), wood = burst(rng, 0.03, 0.006, bandpass(1900, 1.2, MUSIC_RATE));
    wood.forEach((v, i) => (x[i] += v * 1.2));
    return x;
  },
  hat: (rng) => metal(rng, 0.07, 0.016, 5200),
  open: (rng) => metal(rng, 0.32, 0.09, 5000),
  shaker(rng) {
    // Beads arrive together, not at once.
    const x = burst(rng, 0.09, 0.05, bandpass(5200, 0.8, MUSIC_RATE));
    for (let i = 0; i < x.length; i++) x[i] *= Math.sin(Math.min(1, i / 900) * (Math.PI / 2));
    return x;
  },
  ride: (rng) => metal(rng, 0.7, 0.2, 4300),
  crash: (rng) => metal(rng, 1.8, 0.55, 3000),
};
const kit = new Map<Drum, Float32Array>();
function drum(by: Drum): Float32Array {
  let x = kit.get(by);
  if (!x) kit.set(by, (x = DRUMS[by](makeRng(by.length * 131 + by.charCodeAt(0)))));
  return x;
}

/** One note alone, for tests. */
export const strike = (by: Instrument, midi: number, len: number, vel: number): Float32Array =>
  by in PITCHED ? PITCHED[by as keyof typeof PITCHED](hertz(midi), len, vel, 0, hertz(midi))[0] : drum(by as Drum);

/** A small wooden room: four delays that feed each other, darker with every pass. */
function room(send: Float32Array, l: Float32Array, r: Float32Array): void {
  const lines = [1123, 1327, 1559, 1823].map((n) => new Float32Array(n)), dull = [0, 0, 0, 0], v = [0, 0, 0, 0];
  const keep = lines.map((x) => 0.001 ** (x.length / MUSIC_RATE / 1.5)), pre = 420;
  for (let i = 0; i < send.length; i++) {
    for (let k = 0; k < 4; k++) dull[k] += 0.42 * (lines[k][i % lines[k].length] * keep[k] - dull[k]);
    const half = (dull[0] + dull[1] + dull[2] + dull[3]) * 0.5, x = i >= pre ? send[i - pre] : 0;
    for (let k = 0; k < 4; k++) {
      v[k] = x + dull[k] - half;
      lines[k][i % lines[k].length] = v[k];
    }
    l[i] += (dull[0] - dull[2]) * 0.8;
    r[i] += (dull[1] - dull[3]) * 0.8;
  }
}

/** The section and its ring, left and right. `start` is where it stands in the tune, seconds. */
export function perform(tune: Tune, section: Section, start = 0): [Float32Array, Float32Array] {
  const n = Math.ceil((section.seconds + RING) * MUSIC_RATE);
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)], [l, r] = out, send = new Float32Array(n);
  let sung = 0;
  for (const { by, at, len, midi, vel } of section.notes) {
    const { gain, pan, room: wet } = SEATS[by], from = Math.round(at * MUSIC_RATE);
    const pitched = (PITCHED as Partial<Record<Instrument, Voice>>)[by], hz = hertz(midi);
    const [a, b = a] = pitched ? pitched(hz, len, vel, start + at, by === 'lead' && sung ? sung : hz) : [drum(by as Drum)];
    if (by === 'lead') sung = hz;
    // Drums are recorded once at full strength.
    const g = GAIN[tune] * gain * (pitched ? 1 : vel), angle = ((pan + 1) * Math.PI) / 4, gl = g * Math.cos(angle) * Math.SQRT2, gr = g * Math.sin(angle) * Math.SQRT2;
    const end = Math.min(a.length, n - from);
    for (let i = 0; i < end; i++) {
      l[from + i] += a[i] * gl;
      r[from + i] += b[i] * gr;
      send[from + i] += (a[i] + b[i]) * g * wet * 0.5;
    }
  }
  room(send, l, r);
  const fade = MUSIC_RATE * 0.4;
  return out.map((x) => {
    const y = filter(x, highpass(34, 0.7, MUSIC_RATE));
    for (let i = 0; i < n; i++) {
      const a = Math.abs(y[i]);
      // Rounds off the rare peak where everybody plays at once.
      if (a > 0.5) y[i] = Math.sign(y[i]) * (0.5 + 0.35 * Math.tanh((a - 0.5) / 0.35));
      if (i > n - fade) y[i] *= (n - i) / fade;
    }
    return y;
  }) as [Float32Array, Float32Array];
}
