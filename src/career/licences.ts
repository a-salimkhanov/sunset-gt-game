import { Autopilot } from '../ai/autopilot';
import type { Driver } from '../core/driver';
import { clamp } from '../core/math';
import { carById } from '../data/cars';
import { GRAVITY, SIM_DT, Surface, type SimEvent } from '../sim/types';
import type { CarSpec } from '../sim/spec';
import type { Vehicle } from '../sim/vehicle';
import { World } from '../sim/world';
import type { RacingLine } from '../track/line';
import type { Track } from '../track/track';
import MEDALS from './medals.json';

/** One licence test on a stretch of the lap. Always starts from rest. */
export interface LicenceTest {
  id: string;
  /** Car of the driving school. */
  car: string;
  /** Start line, m along the lap. */
  from: number;
  /** Distance to the finish line, or to the start of the stop zone. The lap may wrap over the line. */
  length: number;
  /** Length of the box to stop in. Missing: the test ends at the finish line. */
  zone?: number;
}

/** Letters on the plates, the same in every language. */
export const LETTERS = ['B', 'A', 'S'] as const;

/** Tests per licence: index 0 is B, 1 is A, 2 is S. */
export const LICENCES: readonly (readonly LicenceTest[])[] = [
  [
    { id: 'b1', car: 'piko', from: 60, length: 330, zone: 22 },
    { id: 'b2', car: 'nori', from: 1790, length: 370 },
    { id: 'b3', car: 'tarn', from: 830, length: 550 },
    { id: 'b4', car: 'piko', from: 1330, length: 350 },
    { id: 'b5', car: 'nori', from: 2620, length: 960 },
  ],
  [
    { id: 'a1', car: 'ostra', from: 3880, length: 660, zone: 18 },
    { id: 'a2', car: 'vela', from: 1210, length: 480 },
    { id: 'a3', car: 'fjell', from: 1690, length: 520 },
    { id: 'a4', car: 'tarn', from: 2840, length: 760 },
    { id: 'a5', car: 'vela', from: 0, length: 0 },
  ],
  [
    { id: 's1', car: 'rook', from: 3870, length: 680, zone: 14 },
    { id: 's2', car: 'corvo', from: 560, length: 1130 },
    { id: 's3', car: 'ostra', from: 1700, length: 1500 },
    { id: 's4', car: 'fjell', from: 2560, length: 1330 },
    { id: 's5', car: 'rook', from: 0, length: 0 },
  ],
];

export const allTests = (): LicenceTest[] => LICENCES.flat();

/** Distance to the finish; a length of 0 means one whole lap. */
export const distanceOf = (test: LicenceTest, track: Track): number => test.length || track.length;

/** Times of gold, silver and bronze, s. Written by `npm run medals`. */
export const medalTimes = (id: string): readonly [number, number, number] => (MEDALS as unknown as Record<string, [number, number, number]>)[id] ?? [0, 0, 0];

/** A time as the clock shows it. Medals are judged by it. */
export const hundredths = (time: number): number => Math.round(time * 100) / 100;

/** 3 gold, 2 silver, 1 bronze, 0 too slow. */
export function medalFor(id: string, time: number): number {
  const [gold, silver, bronze] = medalTimes(id);
  const shown = hundredths(time);
  return shown <= gold ? 3 : shown <= silver ? 2 : shown <= bronze ? 1 : 0;
}

/** The school's own car: stock, with an id of its own so that it leaves the player's records alone. */
export const schoolCar = (test: LicenceTest): CarSpec => ({ ...carById(test.car), id: `${test.car}~school` });

export type TestFail = 'off' | 'wall' | 'past' | 'late';

/** Watches one attempt. The clock starts with the first press of the throttle. */
export class TestRun {
  phase: 'ready' | 'running' | 'passed' | 'failed' = 'ready';
  fail: TestFail | null = null;
  time = 0;
  /** Metres driven from the start line. */
  progress = 0;
  readonly distance: number;
  private last: number;
  private grass = 0;

  constructor(readonly test: LicenceTest, private readonly track: Track, private readonly limit = Infinity) {
    this.distance = distanceOf(test, track);
    this.last = track.wrap(test.from);
  }

  get done(): boolean {
    return this.phase === 'passed' || this.phase === 'failed';
  }

  /** Call after every simulation step. */
  step(car: Vehicle, events: readonly SimEvent[]): void {
    if (this.done) return;
    if (this.phase === 'ready') {
      if (car.controls.throttle < 0.05 && Math.abs(car.speed) < 0.3) return;
      this.phase = 'running';
    }
    this.time += SIM_DT;
    const s = car.ground.s;
    const moved = this.track.delta(this.last, s);
    this.last = s;
    this.progress += moved;

    if (events.some((e) => e.type === 'impact' && e.car === car.index && e.with === 'barrier')) return this.stop('wall');
    // A kerb is fine and so is a touch of the verge; driving on it is not.
    this.grass = car.wheels.filter((w) => w.contact && w.surface === Surface.Grass).length >= 2 ? this.grass + SIM_DT : 0;
    if (this.grass > 0.2) return this.stop('off');

    const { zone } = this.test;
    if (zone !== undefined) {
      if (this.progress > this.distance + zone) return this.stop('past');
      if (this.progress >= this.distance && Math.abs(car.speed) < 0.3) this.phase = 'passed';
    } else if (this.progress >= this.distance) {
      this.time -= moved > 0 ? ((this.progress - this.distance) / moved) * SIM_DT : 0;
      this.phase = 'passed';
    }
    if (!this.done && this.time > this.limit) this.stop('late');
  }

  private stop(why: TestFail): void {
    this.phase = 'failed';
    this.fail = why;
  }
}

/** The autopilot with a braking point: flat out, then to a stop in the zone. */
class StopPilot implements Driver {
  private readonly pilot: Autopilot;
  private braking = false;

  constructor(line: RacingLine, private readonly run: TestRun, spec: CarSpec, private readonly courage: number) {
    this.pilot = new Autopilot(line, spec, 0.95);
  }

  drive(car: Vehicle, dt: number): void {
    this.pilot.drive(car, dt);
    const { spec } = car;
    const left = Math.max(0.1, this.run.distance + (this.run.test.zone ?? 0) * 0.35 - this.run.progress);
    const need = (car.speed * car.speed) / (2 * left);
    // The deceleration this driver dares to plan with; the pedal then keeps to the plan.
    const plan = GRAVITY * spec.tires.front.mu * this.courage;
    if (need > plan) this.braking = true;
    if (!this.braking) {
      car.controls.throttle = 1;
      car.controls.brake = 0;
      return;
    }
    // Drag may slow the car more than planned: then roll on instead of stopping short.
    const short = this.run.progress < this.run.distance + 0.5 && car.speed < 4;
    car.controls.throttle = short ? 0.35 : 0;
    // The last metre is pressed out: a plan with no distance left would let the car creep on.
    car.controls.brake = short ? 0 : car.speed < 1.5 || left < 1 ? 1 : clamp(this.courage + 6 * (need / plan - 1), 0, 1);
  }
}

/** How brave the autopilot is for gold, silver and bronze: grip it uses in corners, and how late it brakes. */
export const PACE: readonly { skill: number; courage: number }[] = [
  { skill: 0.93, courage: 0.84 },
  { skill: 0.84, courage: 0.62 },
  { skill: 0.74, courage: 0.42 },
];

/** Drives a test with the autopilot. Returns the time, or null when it did not pass. */
export function pilotTime(test: LicenceTest, track: Track, line: RacingLine, pace: { skill: number; courage: number }): number | null {
  const world = new World(track);
  const spec = schoolCar(test);
  const car = world.addCar(spec);
  const p = { x: 0, y: 0, z: 0 };
  track.point(test.from, line.offsetAt(test.from), p);
  car.place(track, p.x, p.z, track.yawAt(test.from), test.from);
  const run = new TestRun(test, track, 300);
  const driver = test.zone !== undefined ? new StopPilot(line, run, spec, pace.courage) : new Autopilot(line, spec, pace.skill);
  while (!run.done) {
    driver.drive(car, SIM_DT);
    world.step();
    run.step(car, world.events);
  }
  return run.phase === 'passed' ? run.time : null;
}

/**
 * Silver and bronze stay at least this far behind gold: some tests are mostly full throttle, where the autopilots
 * differ little. Bronze of the first licence is for a beginner on a keyboard who gets through without a mistake.
 */
const SPREAD = [[1, 1.06, 1.2], [1, 1.03, 1.1], [1, 1.02, 1.05]];

/** Medal times for every test, rounded up to a twentieth of a second. */
export function computeMedals(track: Track, line: RacingLine): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const test of allTests()) {
    const spread = SPREAD[LICENCES.findIndex((l) => l.includes(test))];
    let gold = 0;
    out[test.id] = PACE.map((pace, i) => {
      const t = pilotTime(test, track, line, pace);
      if (t === null) throw new Error(`The autopilot fails test ${test.id} at skill ${pace.skill}`);
      gold ||= t;
      return Math.ceil(Math.max(t, gold * spread[i]) * 20) / 20;
    }) as [number, number, number];
  }
  return out;
}
