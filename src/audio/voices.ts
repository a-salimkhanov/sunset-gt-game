/** What makes one engine sound different from another. All invented, tuned by numbers and spectra. */
export interface Voice {
  /** Firing order over two turns of the crank: angle in degrees, exhaust bank, strength. */
  fire: readonly (readonly [deg: number, bank: 0 | 1, power: number])[];
  /** Exhaust pipe: time for a pulse to run to the end and back, ms, and how much of it returns, 0..1. */
  pipe: readonly [ms: number, back: number];
  /** Second bank against the first: how much longer its pipe is, and how loud it is at the tail. */
  second: readonly [longer: number, level: number];
  /** Resonances of box and body: Hz, Q, weight against the direct sound. */
  body: readonly (readonly [hz: number, q: number, weight: number])[];
  /** Resonance of the intake, heard with an open throttle. */
  intake: readonly [hz: number, q: number, weight: number];
  /** Decay of one combustion pulse, ms. Short is dry, long is fat. */
  pulse: number;
  /** Hiss carried by every pulse, 0..1, and tick of the valve gear. */
  breath: number;
  ticks: number;
  /** Overdrive: how rough it gets at full throttle. */
  drive: number;
  /** Where the top end is cut, Hz, at full throttle. */
  bright: number;
  /** Pops on a closed throttle, 0..1. */
  crackle: number;
  /** Turbo whistle and blow-off, 0..1. */
  turbo: number;
  /** Straight-cut gears, 0..1. */
  whine: number;
  /** Loudness against the others. */
  gain: number;
}

const inline = (...power: number[]): Voice['fire'] => power.map((p, i) => [(720 / power.length) * i, 0, p] as const);
const vee = (banks: string, ...power: number[]): Voice['fire'] => power.map((p, i) => [(720 / power.length) * i, Number(banks[i]) as 0 | 1, p] as const);

const FOUR: Voice = {
  fire: inline(1, 0.82, 1.08, 0.9), pipe: [3.4, 0.34], second: [1, 1], body: [[210, 1.2, 0.9], [640, 1.5, 0.8], [1500, 1.6, 0.5]],
  intake: [520, 1.3, 0.6], pulse: 1.1, breath: 0.3, ticks: 0.05, drive: 1.5, bright: 3200, crackle: 0.1, turbo: 0, whine: 0, gain: 1,
};

/** By model file, so a tuned copy of a car keeps its voice. */
export const VOICES: Readonly<Record<string, Voice>> = {
  // Three cylinders: a busy, lopsided thrum from a pipe as thin as a finger.
  nori: { ...FOUR, fire: inline(1, 0.58, 0.84), pipe: [2.3, 0.3], body: [[290, 1.3, 1], [820, 1.6, 0.7], [1700, 1.6, 0.35]], intake: [700, 1.4, 0.45], pulse: 0.8, breath: 0.24, ticks: 0.08, drive: 1.1, bright: 2700, crackle: 0, turbo: 0.12, gain: 0.8 },
  // Sixteen valves: raspy, eager, intake bark.
  piko: { ...FOUR, pipe: [2.9, 0.36], body: [[230, 1.2, 0.8], [720, 1.6, 1], [1650, 1.6, 0.6]], intake: [610, 1.4, 0.9], pulse: 0.9, drive: 1.8, bright: 3500, gain: 0.92 },
  // Bigger pipe, softer top: a warm four.
  tarn: { ...FOUR, fire: inline(1, 0.72, 1.12, 0.82), pipe: [4.1, 0.36], body: [[170, 1.2, 1], [480, 1.5, 0.9], [1150, 1.6, 0.45]], intake: [430, 1.4, 0.7], pulse: 1.4, breath: 0.34, drive: 1.6, bright: 2800, crackle: 0.18, gain: 0.94 },
  // Straight six: even and silky, climbs into a howl.
  vela: { ...FOUR, fire: inline(1, 0.93, 1.05, 0.95, 1.02, 0.9), pipe: [3.1, 0.36], body: [[240, 1.3, 0.8], [690, 2, 1.1], [1380, 2.2, 0.7]], intake: [560, 1.7, 0.8], pulse: 0.95, breath: 0.2, drive: 1.4, bright: 3500, crackle: 0.15, gain: 0.95 },
  // Turbo four with unequal pipes: pulses arrive in pairs, the rally burble.
  fjell: { ...FOUR, fire: [[0, 0, 1], [180, 1, 0.92], [360, 0, 0.9], [540, 1, 1.04]], pipe: [4.4, 0.32], second: [1.3, 0.8], body: [[150, 1.2, 1.1], [420, 1.4, 0.9], [980, 1.5, 0.45]], intake: [390, 1.3, 0.5], pulse: 1.6, breath: 0.4, drive: 1.9, bright: 2600, crackle: 0.45, turbo: 1, gain: 1 },
  // V6 behind the seats: two banks a little apart, metallic wail.
  corvo: { ...FOUR, fire: vee('010101', 1, 0.94, 0.98, 1.03, 0.92, 0.97), pipe: [2.6, 0.36], second: [1.07, 0.88], body: [[260, 1.3, 0.7], [840, 2.1, 1.1], [1720, 2.2, 0.8]], intake: [680, 1.7, 1], pulse: 0.8, breath: 0.24, drive: 1.8, bright: 3900, crackle: 0.25, gain: 1 },
  // Cross-plane V8: each bank fires unevenly, so it rumbles below its firing note.
  ostra: { ...FOUR, fire: vee('01101001', 1, 0.95, 1.04, 0.97, 1, 1.03, 0.93, 0.98), pipe: [5.2, 0.3], second: [1.2, 0.56], body: [[125, 1.1, 1.1], [310, 1.3, 1], [760, 1.5, 0.55]], intake: [310, 1.3, 0.6], pulse: 1.8, breath: 0.32, drive: 1.7, bright: 2400, crackle: 0.4, gain: 1.08 },
  // Racing six: hard, dry, with gear whine on top.
  rook: { ...FOUR, fire: inline(1, 0.88, 1.08, 0.93, 1.05, 0.86), pipe: [2.4, 0.36], body: [[280, 1.3, 0.6], [950, 1.6, 1.4], [1900, 1.8, 1.3]], intake: [610, 1.6, 0.6], pulse: 0.75, breath: 0.4, drive: 2.4, bright: 4200, crackle: 0.6, turbo: 0.6, whine: 0.7, gain: 1.05 },
};

export const voiceOf = (model: string): Voice => VOICES[model.replace(/\.glb$/, '')] ?? FOUR;
