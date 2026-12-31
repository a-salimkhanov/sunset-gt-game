import type { Vec3 } from '../core/math';

/** Fixed simulation step. Controls, events and replays all work per step. */
export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;
/** Tyres and the driveline are integrated this many times per step. */
export const SUBSTEPS = 4;
export const GRAVITY = 9.81;
export const AIR_DENSITY = 1.2;

export enum Surface {
  Asphalt = 0,
  Kerb = 1,
  Grass = 2,
  /** Road of a dirt track: loose stones on hard ground. */
  Gravel = 3,
  /** Deck of a timber bridge on a dirt track. Grit on wood: it holds like the road before it, but nothing flies off it. */
  Planks = 4,
}

/** What the road of a dirt track is made of, tarmac aside: a car drives the same on all of it. */
export const isDirt = (surface: number): boolean => surface === Surface.Gravel || surface === Surface.Planks;

/** Filled by GroundQuery.sample. Reused, so copy what you need to keep. */
export interface GroundSample {
  /** Ground height at the queried x, z. */
  height: number;
  normal: Vec3;
  surface: Surface;
  /** Distance along the centre line, m, and offset from it, + is left of the direction of travel. */
  s: number;
  lateral: number;
  /** Lateral position of the barriers on both sides (left > 0, right < 0). */
  barrierLeft: number;
  barrierRight: number;
  /** Unit vector pointing left across the road, horizontal. */
  leftX: number;
  leftZ: number;
}

/**
 * What the physics needs to know about the world. TrackSurface implements it;
 * tests use an infinite plane.
 */
export interface GroundQuery {
  /** `hintS` is the last known s of the caller, or NaN for a global search. */
  sample(x: number, z: number, hintS: number, out: GroundSample): void;
  /** Lap length in metres, or Infinity for an open plane. */
  readonly length: number;
}

export const makeGroundSample = (): GroundSample => ({
  height: 0,
  normal: { x: 0, y: 1, z: 0 },
  surface: Surface.Asphalt,
  s: NaN,
  lateral: 0,
  barrierLeft: Infinity,
  barrierRight: -Infinity,
  leftX: 1,
  leftZ: 0,
});

/** What a driver (player, autopilot, replay) feeds a car for one step. */
export interface CarControls {
  /** -1..1 of the maximum road-wheel angle. Positive steers LEFT. */
  steer: number;
  throttle: number;
  /**
   * How far down the driver means the gas pedal, when the foot gives less than that to hold a slide: an automatic
   * goes by this, or it would shift up every time the tail steps out. Written every step, 0 = nothing to add.
   */
  pedal: number;
  brake: number;
  handbrake: number;
  /** One-step pulses. Ignored by the automatic except for reverse handling. */
  shiftUp: boolean;
  shiftDown: boolean;
}

export const makeControls = (): CarControls => ({
  steer: 0,
  throttle: 0,
  pedal: 0,
  brake: 0,
  handbrake: 0,
  shiftUp: false,
  shiftDown: false,
});

/** Driver aids. They belong to the car instance, not to the spec. */
export interface Assists {
  automatic: boolean;
  /** 0 = off, 1 = strongest. */
  tractionControl: number;
}

/**
 * Discrete things that happened during a step. World.events is cleared at the
 * start of every step; audio, smoke and UI read it after the step.
 * Continuous signals (tyre squeal, engine note) come from Vehicle state instead:
 * wheel.slide, wheel.load, wheel.surface, vehicle.rpm, vehicle.throttle.
 */
export type SimEvent =
  | { type: 'shift'; car: number; from: number; to: number }
  | { type: 'limiter'; car: number }
  | { type: 'impact'; car: number; x: number; y: number; z: number; /** N·s */ impulse: number; /** m/s into the wall */ speed: number; with: 'barrier' | 'ground' | 'car'; /** Index of the other car. */ other?: number }
  | { type: 'skidStart'; car: number; wheel: number; surface: Surface }
  | { type: 'skidEnd'; car: number; wheel: number }
  | { type: 'surface'; car: number; wheel: number; from: Surface; to: Surface };

export type EmitEvent = (e: SimEvent) => void;
