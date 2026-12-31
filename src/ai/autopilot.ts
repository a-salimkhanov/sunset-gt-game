import { clamp, lerp, makeRng, saturate, smoothstep, wrapAngle } from '../core/math';
import type { Driver, Surroundings } from '../core/driver';
import type { CarSpec } from '../sim/spec';
import { SURFACES, gripOn } from '../sim/tire';
import { GRAVITY, Surface, isDirt } from '../sim/types';
import type { Vehicle } from '../sim/vehicle';
import type { RacingLine } from '../track/line';
import { NEUTRAL, type Character } from './character';
import { LANES, LINE, lanesOf, sampleAt, type Lanes } from './lanes';
import { SpeedPlan, airPress, gripShare } from './plan';
import { DRIFT, Tactics } from './tactics';

/** Steps between two looks at the traffic. */
const THINK = 12;

/** Cornering force he trusts the tyres with when he is off his path, share of their friction. */
const ARC = 1.05;

/** Share of what the car can do that he dares to use beside the racing line. */
const EDGE = 0.95;

/** Share of the grip he spends on moving over, on a straight and at the limit. */
const FREE = 0.6;
const TIGHT = 0.15;

/** How far ahead he sees a slide coming, s. */
const CATCH = 0.12;
const TAIL = 0.25;
/** How fast he gives way to somebody alongside, m/s. */
const GIVE = 6;

/** On gravel he lets the tail hang out: body slip he wants at the limit of the tyres, rad, less where the gas alone would push it further. */
const HANG = { FWD: 0.4, AWD: 0.4, RWD: 0.28 } as const;
/** How hard he steers for it, and how much of the gas he gives up for every radian too much. */
const STEADY = 0.8, FOOT = 4;
/** Slip angle of the front tyres at the limit there, share of the one at the peak. */
const BITE = 0.6;

type Slip = 'late' | 'wide' | 'lift';

/**
 * A computer driver: follows the racing line, races whoever is near and gets himself out of trouble.
 * He drives the same car as the player through the same controls. Without `Surroundings` he drives as
 * if alone. Deterministic: the same seed and the same race give the same drive.
 */
export class Autopilot implements Driver {
  /** Speeds on the racing line. */
  readonly plan: SpeedPlan;
  readonly tactics: Tactics;
  /** The path he is on or moving to, an index into the lanes. */
  path = LINE;
  stranded = false;
  private readonly lanes: Lanes;
  private readonly plans: SpeedPlan[];
  private readonly press: number;
  private readonly target = { x: 0, z: 0 };
  private rng: () => number;

  /** Share of each path in the way he takes now, and in the way he left. */
  private readonly mix: Float64Array;
  private readonly from: Float64Array;
  private blend = 1;
  private blendTime = 1;
  private pedal = 0;
  /** How far the others push him off his path, here and at the point he steers for, m. */
  private aside = 0;
  private asideAhead = 0;
  /** Curvature of the arc he is steering, smoothed. */
  private arc = 0;
  /** 0..1 how far he has given up on the corner to get rid of speed. */
  private panic = 0;
  private drift = 0;
  private sliding = 0;
  /** 0 on asphalt, 1 on gravel, and the body slip he is after. */
  private loose = 0;
  private hang = 0;
  private tick = 0;
  private clock = 0;
  private wait = 0;
  private cooling = 0;

  private slip: Slip | null = null;
  /** A mistake waiting for the right place. */
  private due: Slip | null = null;
  private slipLeft = 0;
  private slipSize = 0;
  private nextSlip = Infinity;

  private rescue: 'none' | 'turn' | 'back' = 'none';
  private rescueTime = 0;
  private idle = 0;
  private helpless = 0;
  private anchorS = NaN;

  /** Share of the grip he uses. Nobody gets more out of a car than its tyres hold. */
  readonly skill: number;

  constructor(private readonly line: RacingLine, spec: CarSpec, skill = 0.88, readonly who: Character = NEUTRAL, private readonly seed = 1) {
    const most = gripShare(spec);
    this.skill = skill = Math.min(skill, most);
    this.press = airPress(spec);
    this.lanes = lanesOf(line);
    this.mix = new Float64Array(this.lanes.paths.length);
    this.from = new Float64Array(this.lanes.paths.length);
    // The lanes run along the edges and leave no road to drift out on, so the last few per cent stay in hand there.
    this.plans = this.lanes.paths.map((p) => new SpeedPlan(p, spec, p === line ? skill : Math.min(skill, most * EDGE)));
    this.plan = this.plans[LINE];
    this.tactics = new Tactics(this.lanes, this.plans, spec, who);
    this.rng = makeRng(seed);
    this.reset();
  }

  reset(): void {
    this.rng = makeRng(this.seed);
    this.mix.fill(0);
    this.mix[LINE] = 1;
    this.path = LINE;
    this.blend = 1;
    this.pedal = this.aside = this.asideAhead = this.arc = this.panic = this.drift = this.sliding = this.loose = this.hang = this.tick = this.clock = this.cooling = 0;
    this.wait = this.who.reaction;
    this.slip = this.due = null;
    this.planSlip();
    this.rescue = 'none';
    this.idle = this.helpless = this.rescueTime = 0;
    this.anchorS = NaN;
    this.stranded = false;
    this.tactics.others.length = 0;
  }

  finish(): void {
    this.cooling = 1e-3;
  }

  drive(car: Vehicle, dt: number, around?: Surroundings): void {
    const c = car.controls;
    c.handbrake = 0;
    if (around?.held) {
      c.throttle = c.brake = c.steer = 0;
      return;
    }
    this.clock += dt;
    if (this.cooling > 0) this.cooling += dt;
    const racing = around !== undefined && around.cars.length > 1;
    if (racing && this.clock < this.wait) {
      c.throttle = c.brake = 0;
      return;
    }
    if (racing) this.tactics.see(car, around.cars);
    if (around && this.recover(car, dt)) return;

    if (racing && this.tick % THINK === (car.index * 2) % THINK) this.think(car);
    this.tick++;
    this.steer(car, dt, racing);
    this.pedals(car, this.wanted(car, dt, racing), dt);
  }

  /** Speed relative to the plans: form of the day, cooling down after the flag. */
  private get pace(): number {
    const form = this.who.waver * Math.sin(this.clock * 0.045 + this.seed);
    return (1 + form) * (1 - 0.3 * smoothstep(1, 20, this.cooling));
  }

  /** Cornering force the front tyres hold at this speed, m/s². A racing car is pressed to the road by the air as well, less so in the wake of another. */
  private hold(car: Vehicle, draft = car.draft): number {
    return (GRAVITY + this.press * (1 - 0.4 * draft) * car.speed * car.speed) * car.spec.tires.front.mu * this.footing(car);
  }

  /** Grip of the road he is on as a share of dry asphalt. Grass does not count: he is on his way off it. */
  private footing(car: Vehicle): number {
    return this.onGravel(car) ? gripOn(Surface.Gravel, car.spec.tires.front) : 1;
  }

  private onGravel(car: Vehicle): boolean {
    return car.wheels.some((w) => isDirt(w.surface));
  }

  // ------------------------------------------------------------------ choosing a way

  private think(car: Vehicle): void {
    const next = this.tactics.choose(car, this.path, THINK / 120, this.pace);
    if (next === this.path) return;
    const s = car.ground.s + car.speed * 0.8;
    const move = Math.abs(this.offsetOn(next, s) - this.mixed(s));
    this.from.set(this.mix);
    this.path = next;
    this.blend = 0;
    // Going sideways takes grip as well, and in a corner or under braking there is little of it left.
    const hold = this.hold(car), v = car.speed;
    const bend = (v * v * Math.abs(this.line.curvatureAt(car.ground.s))) / hold;
    const brake = Math.max(0, v * v - this.planned(car.ground.s + v) ** 2) / (2 * Math.max(v, 4) * hold);
    const use = saturate(Math.hypot(bend, brake) / 0.9);
    this.blendTime = Math.max(0.6, (move / DRIFT) * (1 + 0.6 * use), Math.sqrt((6 * move) / (hold * lerp(FREE, TIGHT, use))));
  }

  private offsetOn(path: number, s: number): number {
    return sampleAt(this.line, this.lanes.paths[path].offset, s);
  }

  private mixed(s: number): number {
    let y = 0;
    for (let i = 0; i < this.mix.length; i++) if (this.mix[i] > 0) y += this.mix[i] * this.offsetOn(i, s);
    return y;
  }

  private planned(s: number): number {
    let v = 0;
    for (let i = 0; i < this.mix.length; i++) if (this.mix[i] > 0) v += this.mix[i] * this.plans[i].at(s);
    return v;
  }

  /** Planned speed for staying at this distance from the centre line, whatever path he would like. */
  private strip(lateral: number, s: number): number {
    const edge = this.offsetOn(LANES - 1, s);
    const u = clamp((lateral / edge + 1) / 2, 0, 1) * (LANES - 1);
    const j = Math.min(LANES - 2, Math.floor(u));
    const a = this.plans[j].at(s);
    return a + (this.plans[j + 1].at(s) - a) * (u - j);
  }

  // ------------------------------------------------------------------ steering

  private steer(car: Vehicle, dt: number, racing: boolean): void {
    const { line, mix } = this;
    const { track } = line;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendTime);
      const b = smoothstep(0, 1, this.blend);
      for (let i = 0; i < mix.length; i++) mix[i] = this.from[i] * (1 - b) + (i === this.path ? b : 0);
    }
    const { s, lateral } = car.ground;
    const v = Math.max(0, car.speed);

    // Whoever is alongside keeps his strip of road: never steer into it, and lean away when it gets tight.
    let away = 0, from = -Infinity, to = Infinity;
    if (racing)
      for (const o of this.tactics.others) {
        if (Math.abs(o.along) > o.long + 0.6) continue;
        const side = lateral - o.lateral;
        const free = Math.abs(side) - o.wide;
        away += Math.max(0, 0.35 + this.who.room - free) * (side >= 0 ? 1 : -1);
        // Nose to tail is no side by side: that is a matter for the brakes.
        if (free < -0.3) continue;
        if (side >= 0) from = Math.max(from, o.lateral + o.wide + this.who.room);
        else to = Math.min(to, o.lateral - o.wide - this.who.room);
      }
    if (from > to) from = to = (from + to) / 2;
    away = clamp(away, -1.6, 1.6);

    // Pure pursuit from the rear axle towards a point ahead.
    const ahead = 5 + v * 0.42;
    const at = s + ahead - (this.slip === 'wide' ? this.slipSize : 0);
    const here = this.mixed(s), there = this.mixed(at);
    // Others pull alongside and drop back from one moment to the next; the wheel must not jump with them.
    const ease = (now: number, wish: number): number => now + clamp(wish - now, -GIVE * dt, GIVE * dt);
    this.aside = ease(this.aside, clamp(here, from, to) + away - here);
    this.asideAhead = ease(this.asideAhead, clamp(there, from, to) + away - there);
    let aim = here + this.aside;
    const waiting = racing && this.mustWait(car);
    if (waiting) {
      // Beside the road with traffic coming: stay there until it has gone by.
      const y = clamp(lateral, car.ground.barrierRight + 1.5, car.ground.barrierLeft - 1.5);
      const p = track.wrap(s + ahead);
      aim = y;
      this.target.x = sampleAt(line, track.px, p) + sampleAt(line, track.tz, p) * y;
      this.target.z = sampleAt(line, track.pz, p) - sampleAt(line, track.tx, p) * y;
    } else if (mix[LINE] === 1 && Math.abs(aim - lateral) < 1 && this.asideAhead === 0 && this.slip !== 'wide') line.pointAt(s + ahead, this.target);
    else {
      const edge = sampleAt(line, track.half, s + ahead) - car.spec.body.width / 2 + (this.path > LINE ? 0.5 : 0.1);
      let y = clamp(there + this.asideAhead, -edge, edge);
      // Far from his path he works his way back instead of swerving, on the grass more gently still.
      const err = lateral - aim;
      const shift = ((car.wheels.some((w) => w.surface === Surface.Grass) ? 0.6 : 1.2) * DRIFT * ahead) / Math.max(v, 4);
      if (Math.abs(err) > shift) y += err - Math.sign(err) * shift;
      this.target.x = sampleAt(line, track.px, s + ahead) + sampleAt(line, track.tz, s + ahead) * y;
      this.target.z = sampleAt(line, track.pz, s + ahead) - sampleAt(line, track.tx, s + ahead) * y;
    }
    const rear = car.wheels[2].z;
    const dx = this.target.x - (car.pos.x + car.fwd.x * rear);
    const dz = this.target.z - (car.pos.z + car.fwd.z * rear);
    let f = dx * car.fwd.x + dz * car.fwd.z;
    let l = dx * car.left.x + dz * car.left.z;
    // In a slide the front wheels point where the car is going, not where it faces.
    const drift = v > 5 ? car.bodySlip : 0;
    this.sliding += ((drift - this.drift) / dt - this.sliding) * Math.min(1, dt * 20);
    this.drift = drift;
    this.loose = clamp(this.loose + (this.onGravel(car) ? 3 : -3) * dt, 0, 1);
    if (this.loose > 0) {
      // Sideways is the way to go here, so the point ahead is judged from where he is going as well.
      const c = Math.cos(drift * this.loose), n = Math.sin(drift * this.loose);
      [f, l] = [f * c + l * n, l * c - f * n];
    }
    // Hopelessly fast: open the steering, so the brakes get their share of the grip.
    const k = ((2 * l) / Math.max(1, f * f + l * l)) * (1 - 0.35 * this.panic);
    this.arc += (k - this.arc) * Math.min(1, dt * 8);
    // Extra lock for the slip angle the front tyres need at this cornering force.
    const use = clamp((v * v * k) / this.hold(car), -1, 1);
    const slip = car.spec.tires.front.peakSlipAngle * 0.35 * use;
    const soon = drift + this.sliding * CATCH;
    const catching = Math.sign(soon) * Math.max(0, Math.abs(soon) - 0.09) * 0.75;
    // Pursuit alone lets a car that understeers settle beside its path.
    const beside = clamp(aim - lateral, -1.5, 1.5) * (0.5 / (5 + v));
    let angle = Math.atan(car.spec.wheelbase * k) + slip + catching + beside - car.angVel.y * 0.02 + v * k * 0.02;
    if (this.loose > 0) {
      const bend = smoothstep(0.35, 0.95, Math.abs(use)) * smoothstep(7, 14, v);
      this.hang += (-Math.sign(use) * HANG[car.spec.layout] * bend - this.hang) * Math.min(1, dt * 5);
      const bite = car.spec.tires.front.peakSlipAngle * SURFACES[Surface.Gravel].slipScale * BITE * use;
      const slide = Math.atan(car.spec.wheelbase * k) + bite + drift + (soon - this.hang) * STEADY + beside - (car.angVel.y - v * k) * 0.05;
      angle = lerp(angle, slide, this.loose);
    } else this.hang = 0;
    car.controls.steer = clamp(angle / car.spec.steering.maxAngle, -1, 1);
  }

  /** Off the asphalt while somebody faster is about to come past. */
  private mustWait(car: Vehicle): boolean {
    const { lateral } = car.ground;
    if (Math.abs(lateral) < sampleAt(this.line, this.line.track.half, car.ground.s) - 0.2) return false;
    return this.tactics.others.some((o) => o.along < o.long && o.along > -60 && -o.along - o.long < (o.speed - Math.max(0, car.speed)) * 2.5 && Math.abs(o.lateral - lateral) < 4.5);
  }

  // ------------------------------------------------------------------ speed

  private wanted(car: Vehicle, dt: number, racing: boolean): number {
    const v = Math.max(0, car.speed);
    this.stumble(car, dt);
    const s = car.ground.s - (this.slip === 'late' ? this.slipSize : 0);
    let want = Math.min(this.planned(s + v * 0.12), this.planned(s + v * 0.3) + 1.5) * (racing || this.cooling > 0 ? this.pace : 1);
    // Behind another car the wings have less air to work with, and it shows in every fast corner.
    if (car.draft > 0) {
      const bend = saturate((v * v * Math.abs(this.line.curvatureAt(s + v * 0.3))) / this.hold(car));
      want *= 1 - (1 - Math.sqrt(this.hold(car) / this.hold(car, 0))) * bend;
    }
    let loose = 0;
    for (const w of car.wheels) if (w.surface === Surface.Grass) loose++;
    if (loose > 2) want = Math.min(want, Math.max(12, want * (1 - 0.07 * loose)));
    if (this.mix[LINE] < 1 || Math.abs(this.mixed(car.ground.s) - car.ground.lateral) > 1) want = Math.min(want, this.astray(car, v));
    if (!racing) return want;
    // Somebody between him and his path: he has to get round where he is.
    const y = car.ground.lateral, aim = this.mixed(car.ground.s + v * 0.6);
    if (this.tactics.others.some((o) => Math.abs(o.along) < o.long + 4 && (o.lateral - y) * (aim - y) > 0 && Math.abs(aim - y) > Math.abs(o.lateral - y) - o.wide))
      want = Math.min(want, this.strip(y, s + v * 0.12) * this.pace);
    // Side by side he leans on the tyres a little harder, as far as he has something in hand.
    if (this.path !== LINE && this.tactics.others.some((o) => o.along > -o.long && o.along < o.long + 12)) want *= 1 + clamp((0.97 - this.skill) * 0.25, 0, 0.025) * this.tactics.nerve;
    return Math.min(want, this.trafficLimit(car, v));
  }

  /** Beside the racing line the planned speed says little: highest speed the tyres allow from here. */
  private astray(car: Vehicle, v: number): number {
    const { track } = this.line;
    const { s, lateral, leftX, leftZ } = car.ground;
    const hold = this.hold(car);
    // No faster than the arc back to his path allows.
    const back = Math.sqrt((ARC * hold) / Math.max(1e-4, Math.abs(this.arc)));
    // Drifting towards the outer edge of a corner takes grip to stop as well.
    const k = sampleAt(this.line, track.curvature, s);
    const out = car.vel.x * leftX + car.vel.z * leftZ;
    if (v < 12 || out * k > 0 || Math.abs(k) < 0.002) return back;
    const left = sampleAt(this.line, track.half, s) - car.spec.body.width / 2 - lateral * Math.sign(out);
    const need = (out * out) / (2 * Math.max(0.3, left));
    return Math.min(back, Math.sqrt(Math.max(0.3 * hold, 0.95 * hold - need) / Math.abs(k)));
  }

  /** Highest speed that still lets him stop closing in on the car he is behind. */
  private trafficLimit(car: Vehicle, v: number): number {
    let limit = Infinity;
    const { lateral, s } = car.ground;
    for (const o of this.tactics.others) {
      if (!o.near || o.along < o.long * 0.7) continue;
      const need = o.wide + 0.2;
      const gap = o.along - o.long;
      const now = need - Math.abs(lateral - o.lateral);
      const later = need - Math.abs(this.mixed(s + o.along) - o.lateral);
      if (now <= 0 && later <= 0) continue;
      // His speed in a moment: brake lights count more than the speed he still has.
      const his = Math.max(0, o.speed + Math.min(0, o.accel) * 0.3);
      if (later <= 0) {
        // Already pulling out: no need to lift if the way is clear in time.
        const clear = now / DRIFT;
        if (gap > (v - his) * clear * 1.2 + 0.5) continue;
      }
      // Squeezing past somebody who stands still takes less than following him.
      const keep = this.tactics.headway(v) * (his < 0.5 && later <= 0 ? 0.25 : 0.6);
      const spare = gap - keep;
      const soft = 5.5 + 1.5 * this.tactics.nerve;
      limit = Math.min(limit, spare > 0 ? his + Math.sqrt(2 * soft * spare) * 0.8 : Math.max(0, his + spare * 0.8));
    }
    return limit;
  }

  private pedals(car: Vehicle, want: number, dt: number): void {
    const c = car.controls;
    const v = Math.max(0, car.speed);
    const err = want - v;
    let p = clamp(err > 0 ? 0.25 + err * 0.55 : err * 0.32, -1, 1);
    // Leaning hard into a corner the tyres have little left for the brakes, and a closed throttle upsets the car.
    const use = saturate((v * Math.abs(car.angVel.y)) / (this.hold(car) * 0.92));
    if (p < 0 && use > 0.5) p = err > -0.5 ? 0.1 : Math.max(p, -Math.max(0.25, Math.sqrt(1 - use * use)));
    // The tail starts to come round: off the brakes before it does. Next to others he takes no chances.
    this.panic = clamp(this.panic + (err < -5 && use > 0.6 ? 4 : -3) * dt, 0, 1);
    const tail = Math.abs(this.drift - this.hang + this.sliding * TAIL) - (this.mix[LINE] < 1 ? 0.08 : 0.1) - 0.06 * this.loose;
    if (p < 0 && v > 7 && tail > 0) p = Math.max(p, tail > 0.06 ? 0.06 : -0.25 * (1 - tail / 0.06));
    if (this.panic > 0.5 && tail < 0.06) p = Math.min(p, -0.5);
    // Two wheels on the grass and a full brake pedal end in a spin.
    if (p < -0.25 && car.wheels[0].surface !== car.wheels[1].surface) p = -0.25;
    // Ease off while the driven end is sliding, but keep pulling when getting away from the verge.
    const slide = Math.max(...car.wheels.map((w) => (w.slipX > 0 ? w.rho : 0)));
    if (p > 0) p *= clamp(1.9 - slide * 0.8, v < 4 ? 0.6 : 0.15, 1);
    if (p > 0 && v > 7 && Math.abs(car.bodySlip - this.hang) > 0.12 + 0.08 * this.loose) p *= 0.5;
    // More sideways than he meant to be on gravel: the gas goes before the slide costs him his speed.
    if (p > 0 && v > 7 && this.loose > 0) p *= clamp(1 - (Math.abs(this.drift + this.sliding * CATCH) - Math.abs(this.hang) - 0.05) * FOOT * this.loose, 0.1, 1);
    if (this.slip === 'lift') p = Math.min(p, 0.1);
    this.pedal += clamp(p - this.pedal, -9 * dt, 5 * dt);
    c.throttle = Math.max(0, this.pedal);
    c.brake = Math.max(0, -this.pedal);
  }

  // ------------------------------------------------------------------ mistakes

  private planSlip(): void {
    const mean = this.who.errors > 0 ? 30 / this.who.errors : Infinity;
    this.nextSlip = this.clock + 6 - Math.log(1 - this.rng()) * mean;
  }

  /** Now and then he brakes too late, turns in too late or misses a gear, always where it shows. */
  private stumble(car: Vehicle, dt: number): void {
    if (this.slip) {
      this.slipLeft -= dt;
      if (this.slipLeft <= 0) this.slip = null;
      return;
    }
    if (this.nextSlip === Infinity) return;
    // Somebody in the mirror makes mistakes likelier.
    if (this.tactics.others.some((o) => o.along < 0 && o.along > -12)) this.nextSlip -= dt * 0.8;
    if (this.clock < this.nextSlip) return;
    if (!this.due) {
      const r = this.rng();
      this.due = r < 0.45 ? 'late' : r < 0.75 ? 'wide' : 'lift';
      this.slipSize = this.rng();
    }
    const { s } = car.ground;
    const v = car.speed, size = this.slipSize;
    if (this.due === 'late' && v > 22 && this.planned(s + v * 0.6) < v - 1 && this.planned(s + v * 2) < v - 6) [this.slipLeft, this.slipSize] = [2.2, 6 + 9 * size];
    else if (this.due === 'wide' && v > 15 && Math.abs(this.line.curvatureAt(s)) < 0.005 && Math.abs(this.line.curvatureAt(s + v * 0.8)) > 0.009) [this.slipLeft, this.slipSize] = [1.6, 7 + 8 * size];
    else if (this.due === 'lift' && v > 15 && car.throttle > 0.9) [this.slipLeft, this.slipSize] = [0.5 + 0.7 * size, 0];
    else return;
    this.slip = this.due;
    this.due = null;
    this.planSlip();
  }

  // ------------------------------------------------------------------ getting out of trouble

  /** Turns the car round after a spin and backs away from walls. Returns true while he is busy with it. */
  private recover(car: Vehicle, dt: number): boolean {
    const c = car.controls;
    const { track } = this.line;
    const g = car.ground;
    const v = car.speed;

    // No ground covered for long, or lying on the roof for longer than the car takes to roll back by itself: he needs a hand.
    if (!(Math.abs(track.delta(this.anchorS, g.s)) < 12)) {
      this.anchorS = g.s;
      this.helpless = 0;
    } else this.helpless += dt;
    this.stranded = this.helpless > (car.up.y < 0.3 ? 6 : 14);

    const off = wrapAngle(Math.atan2(car.fwd.x, car.fwd.z) - Math.atan2(-g.leftZ, g.leftX));
    const lost = Math.abs(off) > 1.1;
    // The shorter way round, but facing backwards by the edge the way that leads across the road.
    const way = Math.abs(off) > 2.4 && Math.abs(g.lateral) > 1 ? Math.sign(g.lateral) : off > 0 ? -1 : 1;
    this.rescueTime += dt;
    if (this.rescue === 'none') {
      this.idle = Math.abs(v) < 0.8 ? this.idle + dt : 0;
      if (lost && Math.abs(v) < 6) this.enter('turn');
      else if (this.idle > 1.1 && !this.blocked()) this.enter('back');
      else return false;
    }

    if (this.rescue === 'turn') {
      if (Math.abs(off) < 0.5) {
        if (car.gear < 1) c.shiftUp = true;
        else {
          this.rescue = 'none';
          this.idle = 0;
          return false;
        }
      }
      if (car.gear < 1) c.shiftUp = true;
      // The nose is against something, or the wall is coming up.
      const wall = Math.sin(off) > 0 ? g.barrierLeft - g.lateral : g.lateral - g.barrierRight;
      this.idle = Math.abs(v) < 0.6 ? this.idle + dt : 0;
      if (this.idle > 1.6 || (this.rescueTime > 0.8 && wall < 2.9 && v < 3 && Math.abs(Math.sin(off)) > 0.5)) this.enter('back');
      c.steer = way;
      c.throttle = car.gear < 1 ? 0 : v < 4.5 ? 0.75 : 0.1;
      c.brake = car.gear < 1 || v > 7 ? 0.6 : 0;
    } else {
      if (car.gear > -1) {
        c.throttle = 0;
        c.brake = Math.abs(v) > 0.5 ? 0.8 : 0;
        if (Math.abs(v) < 1.5) c.shiftDown = true;
        c.steer = 0;
        if (this.rescueTime > 2.5) this.rescueTime = 0;
        return true;
      }
      this.idle = Math.abs(v) < 0.5 ? this.idle + dt : 0;
      c.steer = Math.abs(off) < 0.15 ? 0 : -way;
      c.throttle = v < -3.5 ? 0 : 0.75;
      c.brake = 0;
      const wall = Math.sin(off) > 0 ? g.lateral - g.barrierRight : g.barrierLeft - g.lateral;
      if (this.rescueTime > (this.runUp() ? 6 : 3) || this.idle > 1.6 || (this.rescueTime > 1 && wall < 2.9 && v < -0.5 && Math.abs(Math.sin(off)) > 0.5)) this.enter('turn');
    }
    this.pedal = 0;
    return true;
  }

  private enter(state: 'turn' | 'back'): void {
    this.rescue = state;
    this.rescueTime = 0;
    this.idle = 0;
  }

  /** Past somebody who stands on a narrow road he has to go by its very edge, and that takes a longer run-up. */
  private runUp(): boolean {
    return this.lanes.paths.length > LINE + 1 && this.tactics.others.some((o) => o.along > 0 && o.along < o.long + 14 && Math.abs(o.speed) < 0.5);
  }

  /** Somebody stands right in front: waiting or steering round him beats backing off. */
  private blocked(): boolean {
    return this.tactics.others.some((o) => o.along > 0 && o.along < o.long + 2.5 && o.speed > 0.5);
  }
}
