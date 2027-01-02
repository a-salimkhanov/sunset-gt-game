import { clamp } from '../core/math';
import { makeCarState, lerpState, type CarState } from '../core/carstate';
import type { Driver, Surroundings } from '../core/driver';
import type { CarSpec } from '../sim/spec';
import { SIM_DT, type Assists, type SimEvent } from '../sim/types';
import type { Vehicle } from '../sim/vehicle';
import { World } from '../sim/world';
import type { RacingLine } from '../track/line';
import type { Track } from '../track/track';
import { LapTimer, type LapEvent } from './laps';
import { Race, type RaceRules } from './race';

export interface Entry {
  spec: CarSpec;
  driver: Driver;
  assists?: Partial<Assists>;
  /** Shown in standings and results. Left out for the player. */
  name?: string;
  /** Paint override, #rrggbb. */
  paint?: string;
  bestLap?: number | null;
  /** Grid slot, 0 at the front. Defaults to the order of the entries. */
  grid?: number;
}

/** One car in a session with everything the game knows about it. */
export interface Participant {
  readonly index: number;
  readonly car: Vehicle;
  readonly entry: Entry;
  readonly laps: LapTimer;
  /** Interpolated state for this frame. Read-only for consumers. */
  readonly state: CarState;
  /** Set for the step in which a lap was completed. */
  lapEvent: LapEvent | null;
}

/** Distance of the first grid slot before the line, and between slots. */
const GRID_FIRST = 14;
const GRID_GAP = 9;
/** A car rolls back onto its wheels by itself. One that still lies after this long, or leans on a fence, is wedged in: it is put back on the road, s. */
const WEDGED = 8;
const aslant = ({ up, ground, vel }: Vehicle): boolean =>
  up.x * ground.normal.x + up.y * ground.normal.y + up.z * ground.normal.z < 0.85 && Math.hypot(vel.x, vel.y, vel.z) < 2;

/** Which side of the road a car comes past on, `gap` m further on. On gravel he drifts across it, and the racing line does not tell. */
const headingFor = ({ ground, vel, speed }: Vehicle, gap: number): number =>
  ground.lateral + (vel.x * ground.leftX + vel.z * ground.leftZ) * Math.min(1.5, gap / Math.max(4, speed));

/**
 * A run on a track: free practice, or a race when it is given rules. Owns the simulation, the
 * drivers and the lap timers. Knows nothing about rendering or the DOM.
 */
export class Session {
  readonly world: World;
  readonly participants: Participant[] = [];
  /** Null in free practice. */
  readonly race: Race | null;
  private readonly prev: CarState[] = [];
  private readonly curr: CarState[] = [];
  private readonly around: Surroundings & { held: boolean };
  private acc = 0;
  /** The states to draw lie between two steps: how far behind the lap clock that is, s. */
  lag = 0;
  /** How long each car has lain on its roof or side, or stood aslant, s. */
  private readonly lain: number[] = [];
  /** Counts restarts: anything that remembers the run, like a recording, starts over when it changes. */
  runs = 1;

  constructor(readonly track: Track, readonly line: RacingLine, entries: Entry[], rules?: RaceRules) {
    this.world = new World(track);
    this.around = { cars: this.world.cars, held: false };
    entries.forEach((entry, index) => {
      const car = this.world.addCar(entry.spec, entry.assists);
      this.participants.push({
        index, car, entry,
        laps: new LapTimer(track, entry.bestLap ?? null),
        state: makeCarState(),
        lapEvent: null,
      });
      this.prev.push(makeCarState());
      this.curr.push(makeCarState());
      this.toGrid(index);
      // A driver may come from an earlier session.
      entry.driver.reset?.();
    });
    this.race = rules ? new Race(rules, track.length, this.participants) : null;
  }

  get events(): readonly SimEvent[] {
    return this.world.events;
  }

  /** Places a car on its grid slot and voids its lap. */
  toGrid(index: number): void {
    const slot = this.participants[index].entry.grid ?? index;
    const s = this.track.wrap(-GRID_FIRST - slot * GRID_GAP);
    this.placeAt(index, s, slot % 2 === 0 ? 2.1 : -2.1);
    this.participants[index].laps.reset();
    this.race?.regrid(index);
  }

  /** Runs the same race again from the grid, or voids the lap in free practice. Best laps stay. */
  restart(): void {
    for (const p of this.participants) {
      p.car.dirt = 0;
      this.toGrid(p.index);
      p.laps.restart();
      p.lapEvent = null;
      p.entry.driver.reset?.();
    }
    this.world.restart();
    this.race?.restart();
    this.acc = 0;
    this.runs++;
  }

  /** Puts a car at rest on the road at (s, lateral), facing along the lap. */
  placeAt(index: number, s: number, lateral = 0): void {
    const { car, laps } = this.participants[index];
    const p = { x: 0, y: 0, z: 0 };
    this.track.point(s, lateral, p);
    car.place(this.track, p.x, p.z, this.track.yawAt(s), s);
    laps.relocate(this.track.wrap(s));
    this.snap(index);
  }

  /** Reset key: back onto the road at the nearest point, lap clock keeps running. */
  recover(index: number): void {
    const { car, entry } = this.participants[index];
    const { s, lateral, barrierLeft, barrierRight } = car.ground;
    const p = { x: 0, y: 0, z: 0 };
    const others = this.world.cars.filter((c) => c !== car);
    // Gravel takes nearly twice the way to stop, and the road leaves less room beside the car.
    const dirt = this.track.data.road === 'gravel', brakes = dirt ? 9 : 16, wall = dirt ? 1.05 : 1.3;
    let next: Vehicle | null = null, gap = Infinity;
    for (const c of others) {
      const d = this.track.delta(c.ground.s, s), v = Math.max(0, c.speed);
      if (d > 0 && d < gap && d < v * 0.5 + (v * v) / brakes) [next, gap] = [c, d];
    }
    // With a clear road the car goes to the middle, or to either side of it. Who is too close to brake has already
    // chosen his way past a car that stands: it only turns round where it is. He counts on one that still slides to
    // go on, so that one makes room for him, at the wall away from the racing line.
    const left = barrierLeft - wall, right = barrierRight + wall, sliding = Math.hypot(car.vel.x, car.vel.z) > 5;
    const sides = !next ? [0, 2.6, -2.6] : sliding ? [(dirt ? headingFor(next, gap) : this.line.offsetAt(s)) > 0 ? right : left] : [clamp(lateral, right, left)];
    // Not on top of somebody: the best side first, then the others, then a little further back.
    for (let i = 0; i < sides.length * 4; i++) {
      const at = s - Math.floor(i / sides.length) * 7, side = sides[i % sides.length];
      this.track.point(at, side, p);
      if (others.every((c) => Math.hypot(c.pos.x - p.x, c.pos.z - p.z) > 5.2)) {
        this.placeAt(index, this.track.wrap(at), side);
        break;
      }
      if (i === sides.length * 4 - 1) this.placeAt(index, s, sides[0]);
    }
    entry.driver.reset?.();
    // His race is over: he goes on cooling down.
    if (this.race?.finished(index)) entry.driver.finish?.();
  }

  /** Call after teleporting a car so the renderer does not blend across the jump. */
  snap(index: number): void {
    const { car, state } = this.participants[index];
    car.writeState(this.prev[index]);
    car.writeState(this.curr[index]);
    car.writeState(state);
  }

  /** Exactly one simulation step. */
  step(): void {
    const held = this.race?.phase === 'grid';
    this.around.held = held;
    for (const p of this.participants) {
      this.lain[p.index] = aslant(p.car) ? (this.lain[p.index] ?? 0) + SIM_DT : 0;
      if (p.entry.driver.stranded || this.lain[p.index] > WEDGED) this.recover(p.index);
      p.entry.driver.drive(p.car, SIM_DT, this.around);
      if (held) Object.assign(p.car.controls, { throttle: 0, brake: 0, handbrake: 1 });
    }
    this.world.step();
    for (const p of this.participants) {
      this.prev[p.index].set(this.curr[p.index]);
      p.car.writeState(this.curr[p.index]);
      p.lapEvent = p.laps.step(p.car.ground.s);
    }
    this.race?.step();
  }

  /** Runs the steps that fit into `dt` of real time, then blends states for rendering. */
  advance(dt: number, onStep: () => void): void {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= SIM_DT) {
      this.acc -= SIM_DT;
      this.step();
      onStep();
    }
    this.blend(this.acc / SIM_DT);
  }

  blend(alpha: number): void {
    this.lag = (1 - alpha) * SIM_DT;
    for (const p of this.participants) lerpState(this.prev[p.index], this.curr[p.index], alpha, p.state);
  }
}
