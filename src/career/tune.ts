import { clamp, lerp } from '../core/math';
import { gravelKit } from '../sim/gravel';
import type { AxleSpec, CarSpec, DifferentialSpec, DriveLayout, TireSpec } from '../sim/spec';
import type { TrackData } from '../track/types';
import { offer } from './catalog';

/**
 * Part groups. Every group holds one fitted stage at a time; 0 or nothing means the factory part. The gravel kit is not
 * part of the car on asphalt, so `tune` knows nothing of it: it waits in the garage, and `dressed` puts it on where it is needed.
 */
export const SLOTS = ['engine', 'turbo', 'exhaust', 'weight', 'gearbox', 'suspension', 'bars', 'diff', 'brakes', 'tires', 'aero', 'gravel'] as const;
export type Slot = (typeof SLOTS)[number];

/** Base price of every stage, credits. The length is the number of stages. */
const PRICES: Record<Slot, number[]> = {
  engine: [900, 3200, 9000],
  turbo: [3800, 9500],
  exhaust: [450, 1300, 3000],
  weight: [700, 2100, 5500],
  gearbox: [1400, 4800],
  suspension: [900, 3400],
  bars: [800],
  diff: [1200, 3200],
  brakes: [600, 2200],
  tires: [650, 1800, 4400],
  aero: [1200, 4600],
  gravel: [2400],
};

export const stagesOf = (slot: Slot): number => PRICES[slot].length;

export const partPrice = (model: string, slot: Slot, stage: number): number =>
  Math.round((PRICES[slot][stage - 1] * offer(model).partsFactor) / 10) * 10;

export type Fitted = Partial<Record<Slot, number>>;

export const GEAR_KEYS = ['gear1', 'gear2', 'gear3', 'gear4', 'gear5', 'gear6'] as const;
export type SliderKey =
  | 'boost' | 'final' | (typeof GEAR_KEYS)[number]
  | 'springF' | 'springR' | 'damping' | 'height'
  | 'barF' | 'barR' | 'lockPower' | 'lockCoast' | 'centre' | 'bias' | 'wingF' | 'wingR';

/** Slider positions. A missing one stands at its neutral value. */
export type Setup = Partial<Record<SliderKey, number>>;

export interface Slider {
  key: SliderKey;
  slot: Slot;
  /** Needs at least this stage. */
  stage: number;
  min: number;
  max: number;
  step: number;
  neutral: number;
  layout?: DriveLayout;
}

const gear = (key: SliderKey): Slider => ({ key, slot: 'gearbox', stage: 2, min: 0.8, max: 1.2, step: 0.01, neutral: 1 });

/** Most values are multipliers of what the fitted part brings; height is in metres, bias and centre are shares. */
export const SLIDERS: readonly Slider[] = [
  { key: 'boost', slot: 'turbo', stage: 1, min: 0.3, max: 1, step: 0.05, neutral: 1 },
  { key: 'final', slot: 'gearbox', stage: 1, min: 0.75, max: 1.25, step: 0.01, neutral: 1 },
  ...GEAR_KEYS.map(gear),
  { key: 'springF', slot: 'suspension', stage: 2, min: 0.6, max: 1.5, step: 0.05, neutral: 1 },
  { key: 'springR', slot: 'suspension', stage: 2, min: 0.6, max: 1.5, step: 0.05, neutral: 1 },
  { key: 'damping', slot: 'suspension', stage: 2, min: 0.6, max: 1.5, step: 0.05, neutral: 1 },
  { key: 'height', slot: 'suspension', stage: 2, min: -0.02, max: 0.02, step: 0.002, neutral: 0 },
  { key: 'barF', slot: 'bars', stage: 1, min: 0.3, max: 2, step: 0.05, neutral: 1 },
  { key: 'barR', slot: 'bars', stage: 1, min: 0.3, max: 2, step: 0.05, neutral: 1 },
  { key: 'lockPower', slot: 'diff', stage: 2, min: 0, max: 0.8, step: 0.02, neutral: 0.45 },
  { key: 'lockCoast', slot: 'diff', stage: 2, min: 0, max: 0.6, step: 0.02, neutral: 0.25 },
  { key: 'centre', slot: 'diff', stage: 2, min: 0.25, max: 0.6, step: 0.01, neutral: 0.42, layout: 'AWD' },
  { key: 'bias', slot: 'brakes', stage: 2, min: 0.5, max: 0.8, step: 0.01, neutral: 0.66 },
  { key: 'wingF', slot: 'aero', stage: 2, min: 0, max: 1, step: 0.05, neutral: 0.5 },
  { key: 'wingR', slot: 'aero', stage: 2, min: 0, max: 1, step: 0.05, neutral: 0.5 },
];

/** Neutral position of a slider on this car: shares start from the factory value. */
export const neutralOf = (s: Slider, base: CarSpec): number =>
  s.key === 'bias' ? base.brakes.frontBias : s.key === 'centre' ? base.differential.centerFront : s.neutral;

/** Sliders the fitted parts unlock on this car. */
export const slidersFor = (base: CarSpec, fitted: Fitted): Slider[] =>
  SLIDERS.filter((s) => {
    if ((fitted[s.slot] ?? 0) < s.stage || (s.layout && s.layout !== base.layout)) return false;
    const g = (GEAR_KEYS as readonly string[]).indexOf(s.key);
    return g < base.gearbox.ratios.length;
  });

const round = (v: number, step: number): number => Math.round(v / step) * step;

/**
 * Grip of a softer compound. The gain shrinks towards `limit`, so the same tyre does a lot
 * for a city car and little for a car that already runs on slicks. A tall narrow car gets a
 * lower limit: with full slicks it would tip over instead of sliding. Loose stones do not care how
 * soft the rubber is: on gravel every compound holds like the factory tyre.
 */
const compound = (t: TireSpec, share: number, limit: number): TireSpec => {
  const mu = t.mu + Math.max(0, limit - t.mu) * share;
  return { ...t, mu, gravel: ((t.gravel ?? 1) * t.mu) / mu, peakSlipAngle: t.peakSlipAngle * (1 - share * 0.25), rollingResistance: t.rollingResistance * (1 + share * 0.3) };
};

/**
 * Turns a car and its fitted parts into the car that drives. Pure: the same input gives
 * the same spec, and nothing in `base` changes. `wear` 0..0.12 is the share of power an
 * old engine has lost; tired pads cost some brake torque as well.
 */
export function tune(base: CarSpec, fitted: Fitted = {}, setup: Setup = {}, wear = 0): CarSpec {
  const { headroom } = offer(base.id);
  const at = (slot: Slot): number => clamp(Math.round(fitted[slot] ?? 0), 0, stagesOf(slot));
  const open = new Map(slidersFor(base, fitted).map((s) => [s.key, s]));
  /** Slider position, or its neutral value when the part does not allow it. */
  const set = (key: SliderKey): number => {
    const def = SLIDERS.find((s) => s.key === key)!;
    const v = open.has(key) ? setup[key] : undefined;
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, def.min, def.max) : neutralOf(def, base);
  };
  const gain = (v: number): number => 1 + (v - 1) * headroom;

  // ---- engine: `low` and `high` are the gains at idle and at the redline, `revs` stretches the rpm range
  const engineStage = at('engine'), turboStage = at('turbo'), exhaustStage = at('exhaust');
  const [low, high, revs] = [[1, 1, 1], [1.05, 1.06, 1], [1.06, 1.14, 1.035], [1.1, 1.24, 1.07]][engineStage];
  const [xLow, xHigh] = [[1, 1], [1, 1.025], [0.99, 1.05], [0.98, 1.08]][exhaustStage];
  const [tLow, tMid, tHigh] = [[1, 1, 1], [0.98, 1.2, 1.18], [0.92, 1.36, 1.38]][turboStage];
  const boost = set('boost');
  const { idleRpm, redlineRpm } = base.engine;
  const stretch = gain(revs);
  const rpmAt = (rpm: number): number => Math.round(idleRpm + (rpm - idleRpm) * stretch);
  let top = 1;
  const torque = base.engine.torque.map(([rpm, nm]): [number, number] => {
    const u = clamp((rpm - idleRpm) / (redlineRpm - idleRpm), 0, 1);
    const turbo = u < 0.4 ? lerp(tLow, tMid, u / 0.4) : lerp(tMid, tHigh, (u - 0.4) / 0.6);
    const k = gain(lerp(low, high, u)) * gain(lerp(xLow, xHigh, u)) * gain(1 + (turbo - 1) * (turbo > 1 ? boost : 1));
    top = Math.max(top, k);
    return [rpm < idleRpm ? rpm : rpmAt(rpm), round(nm * k * (1 - wear), 0.1)];
  });
  const engine: CarSpec['engine'] = {
    ...base.engine,
    torque,
    redlineRpm: round(rpmAt(redlineRpm), 50),
    limiterRpm: round(rpmAt(base.engine.limiterRpm), 50),
    inertia: base.engine.inertia * [1, 1, 0.92, 0.84][engineStage],
    turboLag: turboStage ? Math.max(base.engine.turboLag, 0.1) + [0, 0.14, 0.3][turboStage] : base.engine.turboLag,
  };

  // ---- mass
  const lighter = 1 - [0, 0.04, 0.08, 0.13][at('weight')] * headroom;
  const mass = Math.round(base.mass * lighter - [0, 3, 6, 11][exhaustStage]);
  const k = mass / base.mass;

  // ---- gearbox
  const box = at('gearbox');
  const gearbox: CarSpec['gearbox'] = {
    ...base.gearbox,
    ratios: base.gearbox.ratios.map((r, i) => r * set(GEAR_KEYS[Math.min(i, GEAR_KEYS.length - 1)])),
    final: base.gearbox.final * set('final'),
    shiftTime: base.gearbox.shiftTime * [1, 0.62, 0.34][box],
    efficiency: Math.min(0.97, base.gearbox.efficiency + [0, 0.008, 0.02][box]),
    clutchTorque: base.gearbox.clutchTorque * top * [1, 1.1, 1.25][box],
  };
  // The next gear must stay longer than the one before it.
  for (let i = 1; i < gearbox.ratios.length; i++) gearbox.ratios[i] = Math.min(gearbox.ratios[i], gearbox.ratios[i - 1] * 0.96);

  // ---- suspension. Sticky tyres come on wider wheels that stand a little further out.
  const share = [0, 0.11, 0.22, 0.34][at('tires')];
  const wider = [0, 0.012, 0.028, 0.044][at('tires')];
  const kit = at('suspension');
  const drop = [0, 0.012, 0.024][kit] - set('height');
  const barStage = at('bars');
  const axle = (a: AxleSpec, spring: number, bar: number): AxleSpec => {
    const stiff = [1, 1.3, 1.65][kit] * spring;
    // Damping follows the spring so that the car neither floats nor hops.
    const damp = [1, 1.18, 1.36][kit] * Math.sqrt(spring) * set('damping');
    return {
      ...a,
      track: a.track + wider,
      springRate: a.springRate * stiff,
      bump: a.bump * damp,
      rebound: a.rebound * damp,
      antiRoll: a.antiRoll * [1, 1.6][barStage] * bar,
      bumpTravel: Math.max(0.025, a.bumpTravel - drop * 0.6),
    };
  };

  // ---- tyres. Better suspension geometry keeps the tread flat, so a loaded tyre loses less grip.
  const flat = [1, 0.9, 0.8][kit];
  const cgHeight = Math.max(0.25, base.cgHeight - drop);
  const tipping = (Math.min(base.suspension.front.track, base.suspension.rear.track) + wider) / 2 / cgHeight;
  const limit = Math.min(1.68, tipping * 1.04);
  const tire = (t: TireSpec): TireSpec => {
    const c = share ? compound(t, share, limit) : { ...t };
    return { ...c, loadSensitivity: c.loadSensitivity * flat };
  };

  // ---- differential
  const lsd = at('diff');
  const lock = (d: DifferentialSpec, driven: boolean): DifferentialSpec => {
    if (!driven || !lsd) return { ...d };
    if (lsd === 1) return { preload: Math.max(d.preload, 60), lockPower: Math.max(d.lockPower, 0.35), lockCoast: Math.max(d.lockCoast, 0.2) };
    return { preload: 60, lockPower: set('lockPower'), lockCoast: set('lockCoast') };
  };

  // ---- brakes and aerodynamics
  const pads = at('brakes'), wing = at('aero');
  // A car that already flies on downforce gains less from another wing.
  const left = (clA: number): number => (clA < -0.2 ? 0.5 : 1);
  const [dfFront, dfRear, drag] = [[0, 0, 0], [0.14, 0.17, 0.012], [0.08 + 0.42 * set('wingF'), 0.1 + 0.6 * set('wingR'), 0.02 + 0.03 * set('wingF') + 0.07 * set('wingR')]][wing];

  return {
    ...base,
    mass,
    cgHeight,
    inertia: { pitch: base.inertia.pitch * k, yaw: base.inertia.yaw * k, roll: base.inertia.roll * k },
    body: { ...base.body, clearance: Math.max(0.05, base.body.clearance - drop) },
    suspension: { front: axle(base.suspension.front, set('springF'), set('barF')), rear: axle(base.suspension.rear, set('springR'), set('barR')) },
    wheel: { ...base.wheel, inertia: base.wheel.inertia * [1, 0.95, 0.88][pads] },
    tires: { front: tire(base.tires.front), rear: tire(base.tires.rear) },
    engine,
    gearbox,
    differential: {
      front: lock(base.differential.front, base.layout !== 'RWD'),
      rear: lock(base.differential.rear, base.layout !== 'FWD'),
      centerFront: base.layout === 'AWD' ? set('centre') : base.differential.centerFront,
      center: { ...base.differential.center },
    },
    brakes: {
      ...base.brakes,
      maxTorque: base.brakes.maxTorque * (pads ? [1, 1.15, 1.35][pads] : 1 - wear * 2.4),
      frontBias: set('bias'),
    },
    aero: {
      cdA: base.aero.cdA + drag,
      clAFront: base.aero.clAFront - dfFront * left(base.aero.clAFront),
      clARear: base.aero.clARear - dfRear * left(base.aero.clARear),
    },
  };
}

/** The car as it comes to the start of this track: on dirt the gravel kit is on, elsewhere nothing changes. */
export const dressed = (spec: CarSpec, track: Pick<TrackData, 'road'>): CarSpec => (track.road === 'gravel' ? gravelKit(spec) : spec);

/** Peak power in metric horsepower: the figure series limits use. */
export function horsepower(spec: CarSpec): number {
  let w = 0;
  for (const [rpm, nm] of spec.engine.torque) w = Math.max(w, (nm * rpm * Math.PI) / 30);
  return w / 735.5;
}
