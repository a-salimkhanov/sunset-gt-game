import type { Driver } from '../src/core/driver';
import { clamp, wrapAngle } from '../src/core/math';
import type { Session } from '../src/game/session';
import type { RawInput } from '../src/input/devices';
import { PlayerDriver } from '../src/input/player';
import type { CarSpec } from '../src/sim/spec';
import type { Vehicle } from '../src/sim/vehicle';
import { sampleAt } from '../src/ai/lanes';
import { SpeedPlan } from '../src/ai/plan';
import { TRACKS, trackById } from '../src/data/tracks';
import { RacingLine } from '../src/track/line';
import { Track } from '../src/track/track';

export const DEG = 180 / Math.PI;

export const track = new Track(TRACKS[0]);
export const line = new RacingLine(track);

const lines = new Map([[track.data.id, line]]);
/** Racing line of any track, made once. */
export function lineOf(id: string): RacingLine {
  let l = lines.get(id);
  if (!l) lines.set(id, (l = new RacingLine(new Track(trackById(id)))));
  return l;
}

/**
 * A plain human on a keyboard: looks ahead, presses left, right, gas or brake as
 * on/off keys and only changes its mind every 0.1 s. Goes through the same
 * PlayerDriver as real keys, so it tests the input shaping as well as the car.
 */
export class KeyboardBot implements Driver {
  readonly raw: RawInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true };
  private readonly player = new PlayerDriver(this.raw);
  private readonly plan: SpeedPlan;
  private tick = 0;
  private readonly p = { x: 0, y: 0, z: 0 };

  /** `react`: steps between two decisions. `margin`: share of the racing line's way to the edges he dares to use. `on`: the line of another track. */
  constructor(spec: CarSpec, skill = 0.8, private readonly react = 12, private readonly margin = 1, private readonly on = line) {
    this.plan = new SpeedPlan(on, spec, skill);
  }

  drive(car: Vehicle, dt: number): void {
    if (this.tick++ % this.react === 0) {
      const s = car.ground.s;
      const v = Math.max(car.speed, 0);
      const at = s + 6 + v * 0.55;
      const { on } = this;
      if (this.margin < 1) on.track.point(on.track.wrap(at), on.offsetAt(at) * this.margin, this.p);
      else on.pointAt(at, this.p);
      const dx = this.p.x - car.pos.x, dz = this.p.z - car.pos.z;
      const f = dx * car.fwd.x + dz * car.fwd.z, l = dx * car.left.x + dz * car.left.z;
      const need = (2 * l) / (f * f + l * l);
      const have = car.angVel.y / Math.max(v, 5);
      const err = need - have;
      this.raw.steer = Math.abs(err) < 0.0025 ? 0 : Math.sign(err);
      const want = this.plan.at(s + v * 0.35);
      this.raw.throttle = v < want ? 1 : 0;
      this.raw.brake = v > want + 2 ? 1 : 0;
    }
    this.player.drive(car, dt);
  }
}

/** The player driving slowly down the middle of the road, blind to everybody. */
export class Dawdler implements Driver {
  constructor(private readonly speed: number) {}

  drive(car: Vehicle): void {
    const g = car.ground;
    const off = wrapAngle(Math.atan2(car.fwd.x, car.fwd.z) - Math.atan2(-g.leftZ, g.leftX));
    const bend = car.spec.wheelbase * sampleAt(line, track.curvature, g.s + 4);
    const c = car.controls;
    c.steer = clamp(bend / car.spec.steering.maxAngle - off * 2 - g.lateral * 0.08, -1, 1);
    c.throttle = car.speed < this.speed ? 0.5 : 0;
    c.brake = car.speed > this.speed + 2 ? 0.4 : 0;
  }
}

export interface RaceLog {
  /** Closing speeds of contacts between cars, m/s, and who took part. */
  contacts: { speed: number; a: number; b: number }[];
  /** Times one car got ahead of another after the first ten seconds. */
  passes: number;
  /** Times the marshals had to put a car back on the road. */
  rescues: number;
  /** Largest coordinate or speed seen; NaN shows up here. */
  sane: boolean;
}

/** Runs a race until everybody has finished, or for `limit` seconds. */
export function runRace(session: Session, limit: number, each?: () => void): RaceLog {
  const race = session.race!;
  const log: RaceLog = { contacts: [], passes: 0, rescues: 0, sane: true };
  const recover = session.recover.bind(session);
  session.recover = (i) => {
    log.rescues++;
    recover(i);
  };
  let order: number[] = [];
  for (let i = 0; i < limit * 120 && !race.complete; i++) {
    session.step();
    each?.();
    for (const e of session.events)
      if (e.type === 'impact' && e.with === 'car' && e.car < e.other!) log.contacts.push({ speed: e.speed, a: e.car, b: e.other! });
    if (i % 30) continue;
    for (const { car } of session.participants) if (!(Math.abs(car.speed) < 110 && Math.abs(car.pos.y) < 200 && car.angVel.y ** 2 < 400)) log.sane = false;
    const now = race.standings.map((st) => st.index);
    if (race.time > 10) now.forEach((x, a) => now.slice(a + 1).forEach((y) => (log.passes += order.indexOf(x) > order.indexOf(y) ? 1 : 0)));
    order = now;
  }
  session.recover = recover;
  return log;
}
