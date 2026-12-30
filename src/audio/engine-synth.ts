import { makeRng } from '../core/math';
import { bandpass, filter, highpass, level, lowpass, mix } from './dsp';
import type { Voice } from './voices';

/** Rate the loops are made at: nothing in an engine note needs more than 10 kHz. */
export const LOOP_RATE = 32000;

/** One steady engine note. Holds a whole number of engine cycles, so it repeats without a seam. */
export interface EngineLoop {
  samples: Float32Array;
  /** Exact engine speed of the recording. */
  rpm: number;
}

/** Same loudness for every loop; the mixer decides how loud each engine state is. */
export const LOOP_RMS = 0.2;

/** Engine speeds to record between idle and the limiter: about a musical fourth apart. */
export function layerSpeeds(idle: number, limiter: number): number[] {
  const n = Math.max(3, Math.ceil(Math.log(limiter / idle) / Math.log(1.36)) + 1);
  return Array.from({ length: n }, (_, i) => idle * Math.pow(limiter / idle, i / (n - 1)));
}

/**
 * A pipe with a reflecting end: every pulse comes back upside down, duller and weaker, again
 * and again. Runs in a loop until the echoes have settled.
 */
function pipe(x: Float32Array, delay: number, back: number): Float32Array {
  const n = x.length, y = new Float32Array(n), whole = Math.floor(delay), part = delay - whole;
  let soft = 0;
  for (let i = -Math.min(n, Math.ceil(delay * 14)); i < n; i++) {
    const at = i < 0 ? i + n : i, j = at - whole;
    const echo = y[(j + n) % n] * (1 - part) + y[(j - 1 + n) % n] * part;
    soft += (echo - soft) * 0.42;
    y[at] = x[at] - back * soft;
  }
  return y;
}

/**
 * Builds the note from the inside out: every cylinder sends a pressure pulse and some hiss
 * into its exhaust bank, the pipes echo, box and intake ring, and the sum is overdriven.
 * `load` 1 is full throttle, 0 a closed one.
 */
export function engineLoop(voice: Voice, wantedRpm: number, load: 0 | 1, seed: number): EngineLoop {
  const rate = LOOP_RATE, cycle = 120 / wantedRpm;
  const cycles = Math.max(6, Math.ceil(0.7 / cycle));
  const n = Math.round(cycles * cycle * rate);
  const rpm = (cycles * 120 * rate) / n;
  const per = n / cycles;
  const rng = makeRng(seed + Math.round(wantedRpm) * 7 + load);
  const banks = [new Float32Array(n), new Float32Array(n)];
  const gasp = new Float32Array(n);

  // The valve opens at once, the pressure leaves slowly: a steep front makes the harmonics.
  const tau = (voice.pulse / 1000) * rate * Math.pow(2500 / wantedRpm, 0.3), rise = (load ? 0.00009 : 0.0002) * rate;
  const uneven = 0.05 + 0.1 * Math.max(0, 1 - wantedRpm / 2500);
  for (let c = 0; c < cycles; c++)
    for (const [deg, bank, power] of voice.fire) {
      const at = (c + deg / 720) * per;
      let a = power * (1 + (rng() - 0.5) * 2 * uneven);
      const pop = load === 0 && wantedRpm > 2200 && rng() < voice.crackle * 0.12;
      if (pop) a *= 1.8 + rng() * 0.8;
      const start = Math.ceil(at), out = banks[bank];
      for (let k = 0; k < tau * 6; k++) {
        const t = start + k - at, i = (start + k) % n;
        out[i] += a * (Math.exp(-t / tau) - Math.exp(-t / rise));
        gasp[i] += (rng() * 2 - 1) * a * Math.exp((-t * 0.7) / tau) * (load ? 1 : pop ? 1.1 : 0.4);
      }
    }

  const sum = new Float32Array(n), [ms, back] = voice.pipe, [longer, second] = voice.second;
  banks.forEach((x, b) => {
    if (b && voice.fire.every(([, bank]) => bank === 0)) return;
    const [along, loud] = b ? [longer, second] : [1, 1];
    mix(sum, pipe(mix(x, gasp, voice.breath * (b ? 0.25 : 0.5)), (ms / 1000) * rate * along, back), loud);
  });
  const dry = filter(sum, highpass(60, 0.7, rate), true);
  const wet = mix(new Float32Array(n), dry, 0.5);
  for (const [hz, q, w] of voice.body) mix(wet, filter(dry, bandpass(hz, q, rate), true), w * (load ? 1 : hz > 400 ? 0.5 : 1));
  if (load) {
    const [hz, q, w] = voice.intake;
    mix(wet, filter(mix(mix(mix(new Float32Array(n), banks[0], 1), banks[1], 1), gasp, 0.5), bandpass(hz, q, rate), true), w);
  }
  // Valve gear: a faint tick at twice the firing rate.
  const ticks = new Float32Array(n), every = per / voice.fire.length / 2;
  for (let k = 0; k * every < n - 1; k++) for (let j = 0; j < 24; j++) ticks[(Math.floor(k * every) + j) % n] += (rng() * 2 - 1) * Math.exp(-j / 6);
  mix(wet, filter(ticks, bandpass(2300, 1.2, rate), true), voice.ticks);

  level(wet, 0.35, 4);
  const drive = load ? voice.drive : 0.8;
  for (let i = 0; i < n; i++) wet[i] = Math.tanh(wet[i] * drive * 1.4 + 0.1) / drive;
  // The deepest notes are felt more than heard and only eat headroom.
  const top = load ? voice.bright : voice.bright * 0.42;
  return { samples: level(filter(filter(wet, lowpass(top, 0.6, rate), true), highpass(55, 0.6, rate), true), LOOP_RMS, 0.85), rpm };
}
