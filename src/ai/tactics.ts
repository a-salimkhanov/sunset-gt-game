import { clamp, saturate } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { AIR_DENSITY, GRAVITY } from '../sim/types';
import type { Vehicle } from '../sim/vehicle';
import type { Character } from './character';
import { LINE, sampleAt, type Lanes } from './lanes';
import { wheelPower, type SpeedPlan } from './plan';

/** The look-ahead: 5 seconds in quarter-second steps. */
const STEP = 0.25;
const STEPS = 20;
/** Sideways speed of a lane change, m/s. */
export const DRIFT = 2.4;
/** Cars further behind than this do not matter, m. */
const BEHIND = 28;

/** Another car as this driver sees it, with a guess where it is going. */
export class Other {
  /** Metres ahead along the lap, centre to centre. */
  along = 0;
  lateral = 0;
  speed = 0;
  /** Speed change he shows right now, m/s². */
  accel = 0;
  /** Bumper to bumper and side to side at contact, m: the reach of both cars along and across the road. */
  long: number;
  wide: number;
  near = false;
  /** 1 when he follows the swing of the racing line, 0 when he keeps to his lane. Learned by watching. */
  habit = 1;
  /** His speed through corners compared with what this driver would do there. Learned as well. */
  pace = 1;
  private lastS = NaN;
  private lastY = 0;
  private lastV = 0;
  private drift = 0;
  /** Guess per look-ahead step: distance ahead of where I am now, speed, and the strip of road he may be on. */
  readonly s = new Float64Array(STEPS);
  readonly v = new Float64Array(STEPS);
  readonly lo = new Float64Array(STEPS);
  readonly hi = new Float64Array(STEPS);

  constructor(readonly car: Vehicle, private readonly me: CarSpec) {
    this.long = (car.spec.body.length + me.body.length) / 2;
    this.wide = (car.spec.body.width + me.body.width) / 2;
  }

  /** Call every step: where he is now. */
  see(me: Vehicle, lanes: Lanes): void {
    const { car } = this;
    this.along = lanes.line.track.delta(me.ground.s, car.ground.s);
    this.lateral = car.ground.lateral;
    // Along the lap: a car sliding sideways or facing the wrong way is judged by where it goes.
    this.speed = car.vel.z * car.ground.leftX - car.vel.x * car.ground.leftZ;
    // Standing across the road he takes up more of it than his width.
    const { length, width } = car.spec.body;
    const turned = clamp((Math.abs(car.fwd.x * car.ground.leftX + car.fwd.z * car.ground.leftZ) - 0.1) / 0.9, 0, 1);
    const straight = Math.sqrt(1 - turned * turned);
    this.long = (straight * length + turned * width + this.me.body.length) / 2;
    this.wide = (straight * width + turned * length + this.me.body.width) / 2;
    const v = Math.max(0, me.speed);
    this.near = this.along > -BEHIND && this.along < 45 + (v * v) / 13;
  }

  /** Call once per plan, `dt` seconds after the last one: learns his habits and guesses his next seconds. */
  predict(me: Vehicle, lanes: Lanes, plan: SpeedPlan, dt: number): void {
    const { line } = lanes;
    const { s } = this.car.ground;
    const here = sampleAt(line, line.offset, s);
    if (this.lastS === this.lastS) {
      const swing = here - sampleAt(line, line.offset, this.lastS);
      const moved = this.lateral - this.lastY;
      if (Math.abs(swing) > 0.02) this.habit += (clamp(moved / swing, 0, 1) - this.habit) * Math.min(1, Math.abs(swing) * 0.8);
      this.drift = clamp((moved - this.habit * swing) / dt, -3, 3);
      this.accel = clamp((this.speed - this.lastV) / dt, -11, 6);
    }
    this.lastS = s;
    this.lastY = this.lateral;
    this.lastV = this.speed;

    const { track } = line;
    // Only corners tell: on a straight everybody is flat out.
    const mine = plan.speed[Math.floor(track.wrap(s) / track.ds) % track.count];
    const bend = Math.abs(line.curvature[Math.floor(track.wrap(s) / track.ds) % track.count]) > 0.004;
    if (bend && this.speed > mine * 0.6) this.pace += (clamp(this.speed / mine, 0.7, 1.05) - this.pace) * 0.06;
    // Door to door he may hold his lane or swing with the line, but he stays on his side of me.
    const beside = Math.abs(this.along) < this.long + 1.5;
    const left = this.lateral > me.ground.lateral;
    let at = this.along, v = this.speed;
    for (let k = 0; k < STEPS; k++) {
      const t = (k + 1) * STEP;
      // He keeps doing what he does for a moment, then drives like everybody else.
      const a = this.accel < -1 ? (t < 0.8 ? this.accel : 0) : this.accel * Math.max(0, 1 - t / 4);
      const i = Math.floor(track.wrap(s + at - this.along) / track.ds) % track.count;
      v = Math.max(0, Math.min(v + a * STEP, Math.max(this.speed * 0.5, plan.speed[i] * this.pace)));
      at += v * STEP;
      this.s[k] = at;
      this.v[k] = v;
      const swing = line.offset[Math.floor(track.wrap(s + at - this.along) / track.ds) % track.count] - here;
      const edge = track.half[i] - 0.6;
      const push = this.lateral + this.drift * Math.min(t, 0.7);
      const guess = clamp(push + this.habit * swing, -edge, edge);
      this.lo[k] = this.hi[k] = guess;
      if (beside) {
        const free = push + swing;
        const his = left ? Math.max(free, Math.min(push, me.ground.lateral + this.wide)) : Math.min(free, Math.max(push, me.ground.lateral - this.wide));
        this.lo[k] = clamp(Math.min(push, his), -edge, edge);
        this.hi[k] = clamp(Math.max(push, his), -edge, edge);
      }
    }
  }
}

/**
 * Picks the way round: the racing line or one of the fixed lanes. Every option is driven through in
 * a rough simulation against the guessed movement of the others; the one that gets furthest without
 * touching anybody wins. Following, overtaking and leaving room all come out of that one comparison.
 */
export class Tactics {
  readonly others: Other[] = [];
  /** Grows while he is stuck behind the same bumper and makes him bolder, 0..1. */
  private urge = 0;
  private readonly power: number;
  private readonly drag: number;
  private readonly launch: number;
  readonly scores: Float64Array;

  constructor(private readonly lanes: Lanes, private readonly plans: readonly SpeedPlan[], private readonly spec: CarSpec, private readonly who: Character) {
    this.scores = new Float64Array(lanes.paths.length);
    this.power = wheelPower(spec) / spec.mass;
    this.drag = (0.5 * AIR_DENSITY * spec.aero.cdA) / spec.mass;
    this.launch = GRAVITY * (spec.layout === 'AWD' ? 0.55 : 0.4);
  }

  /** How pushy he is right now. */
  get nerve(): number {
    return Math.min(1, this.who.aggression + 0.6 * this.urge);
  }

  /** Bumper gap he keeps at a speed, m. */
  headway(v: number): number {
    return 1.2 + v * (0.2 - 0.12 * this.nerve);
  }

  see(me: Vehicle, cars: readonly Vehicle[]): void {
    if (this.others.length !== cars.length - 1 || this.others.some((o) => cars[o.car.index] !== o.car)) {
      this.urge = 0;
      this.others.length = 0;
      for (const c of cars) if (c !== me) this.others.push(new Other(c, this.spec));
    }
    for (const o of this.others) o.see(me, this.lanes);
  }

  get alone(): boolean {
    return !this.others.some((o) => o.near);
  }

  /** Returns the best path. `now` is the current one, `pace` the driver's speed relative to his plans. */
  choose(me: Vehicle, now: number, dt: number, pace: number): number {
    const near = this.others.filter((o) => o.near);
    if (!near.length) return LINE;
    for (const o of near) o.predict(me, this.lanes, this.plans[LINE], dt);
    const stuck = near.some((o) => o.along > 0 && o.along - o.long < 4 + me.speed * 0.4);
    this.urge = clamp(this.urge + (stuck ? dt / 25 : -dt / 6), 0, 1);
    // The verge is only for getting past somebody who stands in the way.
    const ways = now > LINE || near.some((o) => o.along > 0 && Math.abs(o.speed) < 2) ? this.lanes.paths.length : LINE + 1;
    let best = now, top = -Infinity;
    for (let p = 0; p < ways; p++) {
      // Changing one's mind must be worth it, and the racing line is where the grip is.
      const score = this.score(me, p, near, pace) + (p === now ? 2.5 : 0) + (p === LINE ? 1 : p > LINE ? -4 : 0);
      this.scores[p] = score;
      if (score > top) {
        top = score;
        best = p;
      }
    }
    return best;
  }

  /** Metres gained in the look-ahead on this path, less the risks taken. */
  private score(me: Vehicle, path: number, near: readonly Other[], pace: number): number {
    const { track } = this.lanes.line;
    const { offset, stretch } = this.lanes.paths[path];
    const { speed } = this.plans[path];
    const { room } = this.who;
    const { nerve } = this;
    const s0 = me.ground.s;
    let s = 0, v = Math.max(1, me.speed), y = me.ground.lateral, cost = 0;
    const gap = this.headway(v);
    const first = y;
    for (let k = 0; k < STEPS; k++) {
      const i = Math.floor(track.wrap(s0 + s) / track.ds) % track.count;
      const want = speed[(i + Math.round((v * 0.15) / track.ds)) % track.count] * pace;
      let tow = 0;
      for (const o of near) {
        const d = (k ? o.s[k - 1] : o.along) - s - o.long;
        if (d > 0 && d < 40 && Math.abs(y - (k ? o.lo[k - 1] : o.lateral)) < 0.9) tow = Math.max(tow, 0.35 * (1 - d / 45));
      }
      const push = Math.min(this.power / Math.max(v, 4), this.launch) - this.drag * v * v * (1 - tow) - GRAVITY * track.grade[i];
      v = v < want ? Math.min(want, v + push * STEP) : Math.max(want, v - 9 * STEP);
      // Too fast for this way: he would not stay on it.
      if (v > want + 1) cost += 0.6 * (v - want - 1);
      const before = s;
      s += (v * STEP) / stretch[i];
      const j = Math.floor(track.wrap(s0 + s) / track.ds) % track.count;
      y += clamp(offset[j] - y, -DRIFT * STEP, DRIFT * STEP);

      const soon = 1 - k / STEPS;
      for (const o of near) {
        const ahead = o.s[k] - s;
        if (ahead > o.long + gap || ahead < -o.long - 3) continue;
        // Ahead of him: a way too narrow for his own brakes (`trafficLimit`) would leave him standing there.
        const need = o.wide + (path > LINE ? 0.25 : o.along > o.long * 0.7 ? Math.max(room, 0.25) : room);
        const side = Math.max(o.lo[k] - y, y - o.hi[k], 0);
        if (side >= need) continue;
        const bite = (need - side) / need;
        if (o.along > o.long - 0.3) {
          // Stuck behind him.
          const hold = o.s[k] - o.long - gap * 0.6;
          if (s > hold) {
            s = Math.max(before, hold);
            v = Math.min(v, o.v[k]);
          }
        } else if (o.along > -o.long) {
          // Door to door: this way leads into him.
          cost += 22 * bite * soon;
        } else {
          // Pulling out in front of somebody who arrives faster.
          const closing = o.v[k] - v;
          if (ahead > -o.long - 1 || closing > 0) cost += (4 + 8 * clamp(closing / 6, 0, 1)) * bite * soon * (1.3 - 0.8 * nerve);
        }
      }
    }
    // A place is worth more than the metres, and so is the speed carried out of the look-ahead.
    let places = 0;
    for (const o of near) {
      const end = o.s[STEPS - 1] - s;
      const won = saturate(0.5 - end / (2 * o.long));
      places += o.along > 0 ? won : won - 1;
    }
    return s + v * 0.8 + places * (4 + 9 * nerve) - cost - 0.35 * Math.abs(first - offset[Math.floor(track.wrap(s0 + v) / track.ds) % track.count]);
  }
}
