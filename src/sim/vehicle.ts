import {
  clamp, copyV, cross, dot, lerp, lookup, moveToward, quat, quatFromBasis, saturate, setV, smoothstep, v3,
  type Quat, type Vec3,
} from '../core/math';
import type { AxleSpec, CarSpec, TireSpec } from './spec';
import { SURFACES, gripOn, looseGrip, pacejka, pacejkaB } from './tire';
import {
  AIR_DENSITY, GRAVITY, SIM_DT, SUBSTEPS, Surface, isDirt, makeControls, makeGroundSample,
  type Assists, type CarControls, type EmitEvent, type GroundQuery, type GroundSample,
} from './types';

/** Wheel order everywhere: 0 FL, 1 FR, 2 RL, 3 RR. */
export const WHEEL_NAMES = ['FL', 'FR', 'RL', 'RR'] as const;

const RPM_TO_RAD = Math.PI / 30;
const MAX_WHEEL_LOAD = 60_000;
/** Transient slip is capped at this multiple of the peak so a stopped wheel regrips quickly. */
const MAX_RHO = 8;
/** Pacejka B on loose ground, where C belongs to the surface. */
const LOOSE_B = Object.values(SURFACES).map((s) => (s.loose ? pacejkaB(s.loose.shape) : 0));

export interface WheelState {
  /** Hub position in the car frame relative to the centre of mass at static ride height. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly front: boolean;
  /** Road-wheel angle, rad, + left. */
  steer: number;
  /** Rolling speed, rad/s, + forward, and accumulated angle for rendering. */
  omega: number;
  spin: number;
  /** Suspension travel from static ride height, m, + compressed. */
  travel: number;
  contact: boolean;
  surface: Surface;
  /** Vertical load, N. */
  load: number;
  /** Tyre forces in the contact plane, N: long + forward, lat + left. */
  fx: number;
  fy: number;
  /** Transient slip ratio and tan(slip angle). */
  slipX: number;
  slipY: number;
  /** Combined slip normalised so that 1 is the grip peak. */
  rho: number;
  /** 0 = gripping, 1 = full slide. Drives squeal, smoke and skid marks. */
  slide: number;
  /** Speed of the contact patch over the ground, m/s. */
  slipSpeed: number;
  /** Contact point in the world. */
  readonly point: Vec3;
  abs: number;
  skidding: boolean;
}

/** A clean car is two thirds as dirty as it gets after this many metres of gravel. */
const DIRT_LENGTH = 4000;

/** A car that lies on its roof or side and does not move for this long rolls back onto its wheels by itself, s. */
const RIGHT_AFTER = 1.5;
/** It tries for this long, s, at this roll rate, rad/s, and lets go at this cosine of the lean: gravity does the rest. */
const RIGHT_LIMIT = 5;
const RIGHT_RATE = 1.3;
const RIGHT_DONE = 0.8;
/** Cosine of the lean from which the wheels carry a car that is getting up. */
const RIGHT_WHEELS = 0.5;
/** Cosine of the lean from which the wheels no longer get it up again. */
const TIPPED = 0.35;

/** Flat snapshot layout used by replays. See writeState. */
export const STATE_SIZE = 3 + 4 + 3 + 6 + 4 * 6 + 2;

export class Vehicle {
  readonly pos: Vec3 = v3();
  readonly q: Quat = quat();
  readonly vel: Vec3 = v3();
  /** World-frame angular velocity, rad/s. */
  readonly angVel: Vec3 = v3();

  /** Car axes in the world, refreshed every substep. */
  readonly left: Vec3 = v3(1, 0, 0);
  readonly up: Vec3 = v3(0, 1, 0);
  readonly fwd: Vec3 = v3(0, 0, 1);

  readonly wheels: WheelState[];
  readonly controls: CarControls = makeControls();

  /** -1 reverse, 0 neutral, 1.. forward. */
  gear = 1;
  /** Crank speed, rad/s. */
  engineOmega: number;
  /** Seconds left of the current shift; the clutch is open meanwhile. */
  shiftTimer = 0;
  /** Pedal positions after aids. */
  throttle = 0;
  brake = 0;
  boost = 0;
  limiting = false;
  /** Net torque at the crank, N·m. */
  engineTorque = 0;

  /** Signed speed along the car, m/s. */
  speed = 0;
  /** Accelerations felt in the car frame, m/s²: + left, + forward. Low-pass filtered. */
  accelLat = 0;
  accelLong = 0;
  /** Ground under the centre of mass. `ground.s` and `ground.lateral` locate the car on the track. */
  readonly ground: GroundSample = makeGroundSample();
  /** Set while hill hold keeps a stopped car from rolling. */
  holding = false;
  /** Share of the oncoming air taken away by a car in front, 0 in clean air. World sets it every step. */
  draft = 0;
  /** How dirty the car is, 0..1. Looks only. It comes off when a session starts anew, not when the car is put back on the road. */
  dirt = 0;
  /** Set while the car rolls itself back onto its wheels. */
  righting = false;
  /** How long it has lain still, or how long it has been getting up, s. */
  private lain = 0;
  /** Which way it rolls to get up: the sign of the turn about `fwd`. */
  private rollTo = 1;

  private readonly wheelGround: GroundSample[] = [0, 1, 2, 3].map(makeGroundSample);
  private readonly driveShare: number[];
  private readonly tireB: [number, number];
  private readonly nominalLoad: number;
  private readonly staticComp: [number, number];
  private sinceShift = 10;
  private tcCut = 1;
  private readonly omegaFree = [0, 0, 0, 0];

  // scratch
  private readonly force = v3();
  private readonly torque = v3();
  private readonly r = v3();
  private readonly tmp = v3();
  private readonly tmp2 = v3();
  private readonly tf = v3();
  private readonly tl = v3();

  constructor(
    readonly index: number,
    readonly spec: CarSpec,
    readonly assists: Assists,
    private readonly emit: EmitEvent,
  ) {
    const L = spec.wheelbase;
    const zf = L * (1 - spec.frontWeight);
    const zr = zf - L;
    const y = spec.wheel.radius - spec.cgHeight;
    const { front, rear } = spec.suspension;
    const wheel = (x: number, z: number, isFront: boolean): WheelState => ({
      x, y, z, front: isFront,
      steer: 0, omega: 0, spin: 0, travel: 0, contact: true, surface: Surface.Asphalt,
      load: 0, fx: 0, fy: 0, slipX: 0, slipY: 0, rho: 0, slide: 0, slipSpeed: 0,
      point: v3(), abs: 1, skidding: false,
    });
    this.wheels = [
      wheel(front.track / 2, zf, true),
      wheel(-front.track / 2, zf, true),
      wheel(rear.track / 2, zr, false),
      wheel(-rear.track / 2, zr, false),
    ];
    const cf = spec.layout === 'FWD' ? 1 : spec.layout === 'RWD' ? 0 : spec.differential.centerFront;
    this.driveShare = [cf / 2, cf / 2, (1 - cf) / 2, (1 - cf) / 2];
    this.tireB = [pacejkaB(spec.tires.front.shape), pacejkaB(spec.tires.rear.shape)];
    this.nominalLoad = (spec.mass * GRAVITY) / 4;
    this.staticComp = [
      (spec.mass * GRAVITY * spec.frontWeight) / 2 / front.springRate,
      (spec.mass * GRAVITY * (1 - spec.frontWeight)) / 2 / rear.springRate,
    ];
    this.engineOmega = spec.engine.idleRpm * RPM_TO_RAD;
  }

  get rpm(): number {
    return this.engineOmega / RPM_TO_RAD;
  }

  /** Angle between where the car points and where it goes, rad, + when sliding to the left. */
  get bodySlip(): number {
    const f = dot(this.vel, this.fwd);
    const l = dot(this.vel, this.left);
    return Math.abs(f) + Math.abs(l) < 1 ? 0 : Math.atan2(l, Math.abs(f));
  }

  /** Puts the car at rest on the ground at x, z facing `yaw` (0 = +Z, + turns left). */
  place(ground: GroundQuery, x: number, z: number, yaw: number, hintS = NaN): void {
    const g = this.ground;
    ground.sample(x, z, hintS, g);
    const up = copyV(this.up, g.normal);
    const f = setV(this.fwd, Math.sin(yaw), 0, Math.cos(yaw));
    const d = dot(f, up);
    f.x -= up.x * d;
    f.y -= up.y * d;
    f.z -= up.z * d;
    const l = Math.hypot(f.x, f.y, f.z);
    f.x /= l;
    f.y /= l;
    f.z /= l;
    cross(this.left, up, f);
    quatFromBasis(this.q, this.left, up, f);
    const h = this.spec.cgHeight;
    setV(this.pos, x + up.x * h, g.height + up.y * h, z + up.z * h);
    setV(this.vel, 0, 0, 0);
    setV(this.angVel, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.omega = w.spin = w.slipX = w.slipY = w.steer = w.travel = 0;
      w.load = w.fx = w.fy = w.rho = w.slide = w.slipSpeed = 0;
      w.abs = 1;
      // `skidding` stays: the next step sees no slide and reports the end of the skid.
      const hub = this.localToWorld(this.tmp, w.x, w.y, w.z);
      ground.sample(hub.x, hub.z, g.s, this.wheelGround[i]);
      w.surface = this.wheelGround[i].surface;
      w.contact = true;
    }
    this.gear = 1;
    this.shiftTimer = 0;
    this.sinceShift = 10;
    this.engineOmega = this.spec.engine.idleRpm * RPM_TO_RAD;
    this.boost = 0;
    this.accelLat = this.accelLong = 0;
    this.speed = 0;
    this.holding = true;
    this.limiting = false;
    this.tcCut = 1;
    this.throttle = this.brake = this.engineTorque = this.draft = 0;
    this.righting = false;
    this.lain = 0;
    Object.assign(this.controls, makeControls());
  }

  /** Sets a rolling start: forward speed, matching wheel speed and gear. */
  launchAt(speed: number): void {
    this.vel.x = this.fwd.x * speed;
    this.vel.y = this.fwd.y * speed;
    this.vel.z = this.fwd.z * speed;
    this.speed = speed;
    this.holding = false;
    for (const w of this.wheels) w.omega = speed / this.spec.wheel.radius;
    this.gear = this.fittingGear();
    this.engineOmega = Math.max(this.drivelineRpm(this.gear), this.spec.engine.idleRpm) * RPM_TO_RAD;
  }

  /** Lowest forward gear the engine can take at this speed. */
  private fittingGear(): number {
    const { ratios } = this.spec.gearbox;
    let gear = 1;
    while (gear < ratios.length && this.drivelineRpm(gear) > this.spec.engine.redlineRpm * 0.85) gear++;
    return gear;
  }

  /** Total ratio crank : wheel. */
  ratio(gear: number): number {
    const g = this.spec.gearbox;
    return gear > 0 ? g.ratios[gear - 1] * g.final : gear < 0 ? -g.reverse * g.final : 0;
  }

  /** Crank rpm the given gear would have at the current road speed. */
  drivelineRpm(gear: number): number {
    return Math.abs((this.speed / this.spec.wheel.radius) * this.ratio(gear)) / RPM_TO_RAD;
  }

  /** One fixed step. World calls this; collisions run between substeps via `afterSubstep`. */
  step(ground: GroundQuery, afterSubstep: (car: Vehicle, dt: number) => void): void {
    this.updateGearbox();
    this.watchRoll();
    const dt = SIM_DT / SUBSTEPS;
    const vx = this.vel.x, vy = this.vel.y, vz = this.vel.z;
    for (let k = 0; k < SUBSTEPS; k++) {
      this.substep(ground, dt);
      afterSubstep(this, dt);
    }
    const ax = (this.vel.x - vx) / SIM_DT;
    const ay = (this.vel.y - vy) / SIM_DT + GRAVITY;
    const az = (this.vel.z - vz) / SIM_DT;
    const k = 0.12;
    this.accelLat += (ax * this.left.x + ay * this.left.y + az * this.left.z - this.accelLat) * k;
    this.accelLong += (ax * this.fwd.x + ay * this.fwd.y + az * this.fwd.z - this.accelLong) * k;
    this.updateSkids();
    let loose = 0;
    for (const w of this.wheels) if (w.contact && w.surface >= Surface.Grass) loose++;
    this.dirt += ((1 - this.dirt) * loose * Math.abs(this.speed) * SIM_DT) / (4 * DIRT_LENGTH);
  }

  /** Decides when a car that lies on its roof or side starts to get up, and when it has done so. */
  private watchRoll(): void {
    const { vel, angVel } = this;
    const lean = dot(this.up, this.ground.normal);
    if (this.righting) {
      this.lain += SIM_DT;
      if (lean > RIGHT_DONE || this.lain > RIGHT_LIMIT) {
        this.righting = false;
        this.lain = 0;
      }
      return;
    }
    this.lain = lean < TIPPED && dot(vel, vel) < 4 && dot(angVel, angVel) < 1 ? this.lain + SIM_DT : 0;
    if (this.lain > RIGHT_AFTER) {
      this.righting = true;
      this.lain = 0;
      // The short way round. Flat on the roof both ways are as long: towards the middle of the road then, away from the fence.
      const { fwd, ground } = this;
      const short = dot(cross(this.tmp, this.up, ground.normal), fwd);
      const inward = -ground.lateral * (fwd.x * ground.leftZ - fwd.z * ground.leftX);
      this.rollTo = (Math.abs(short) > 0.25 ? short : inward) < 0 ? -1 : 1;
    }
  }

  // ------------------------------------------------------------------ gearbox

  private updateGearbox(): void {
    const { engine, gearbox } = this.spec;
    const c = this.controls;
    this.sinceShift += SIM_DT;
    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - SIM_DT);
      return;
    }
    const top = gearbox.ratios.length;
    const slow = Math.abs(this.speed) < 2;

    if (!this.assists.automatic) {
      if (c.shiftUp && this.gear < top && (this.gear >= 0 || slow)) this.shift(this.gear + 1);
      else if (c.shiftDown) {
        const next = this.gear - 1;
        if (next === -1 ? slow : next === 0 || (next > 0 && this.drivelineRpm(next) < engine.limiterRpm)) this.shift(next);
      }
      return;
    }

    if (this.gear < 0) {
      if (c.shiftUp && slow) this.shift(1);
      return;
    }
    // Neutral is left over from the manual box. An automatic would never get out of it.
    if (this.gear === 0) {
      this.shift(this.fittingGear());
      return;
    }
    if (c.shiftDown && slow) {
      this.shift(-1);
      return;
    }
    const thr = Math.max(c.throttle, c.pedal);
    const roadRpm = this.drivelineRpm(this.gear);
    if (this.gear < top) {
      const upAt = engine.redlineRpm * (0.6 + 0.4 * thr);
      // Judging by road speed too keeps the box from shifting up on wheelspin.
      if ((thr > 0.2 && this.rpm > upAt && roadRpm > upAt * 0.75 && this.sinceShift > 0.35) || roadRpm > engine.limiterRpm) {
        this.shift(this.gear + 1);
        return;
      }
    }
    if (this.gear > 1 && this.sinceShift > 0.45) {
      // On gravel the wheels spin up to the next gear long before the car is that fast: without a gap it would go up and down for ever.
      const share = c.brake > 0.1 ? 0.8 : Math.min(0.42 + 0.36 * thr, this.onGravel ? 0.66 : 1);
      if (this.drivelineRpm(this.gear - 1) < engine.redlineRpm * share) this.shift(this.gear - 1);
    }
  }

  private get onGravel(): boolean {
    return this.wheels.some((w, i) => this.driveShare[i] > 0 && isDirt(w.surface));
  }

  private shift(to: number): void {
    this.emit({ type: 'shift', car: this.index, from: this.gear, to });
    this.gear = to;
    this.shiftTimer = this.spec.gearbox.shiftTime;
    this.sinceShift = 0;
  }

  // ------------------------------------------------------------------ dynamics

  private refreshAxes(): void {
    const { x, y, z, w } = this.q;
    setV(this.left, 1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w));
    setV(this.up, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w));
    setV(this.fwd, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y));
  }

  /** World point of a car-frame offset from the centre of mass. */
  localToWorld(out: Vec3, x: number, y: number, z: number): Vec3 {
    const { left, up, fwd, pos } = this;
    return setV(
      out,
      pos.x + left.x * x + up.x * y + fwd.x * z,
      pos.y + left.y * x + up.y * y + fwd.y * z,
      pos.z + left.z * x + up.z * y + fwd.z * z,
    );
  }

  private addForceAt(px: number, py: number, pz: number, fx: number, fy: number, fz: number): void {
    const rx = px - this.pos.x, ry = py - this.pos.y, rz = pz - this.pos.z;
    this.force.x += fx;
    this.force.y += fy;
    this.force.z += fz;
    this.torque.x += ry * fz - rz * fy;
    this.torque.y += rz * fx - rx * fz;
    this.torque.z += rx * fy - ry * fx;
  }

  private substep(ground: GroundQuery, dt: number): void {
    const { spec, force, torque, wheels, up, fwd, left, vel, angVel, controls } = this;
    this.refreshAxes();
    this.speed = dot(vel, fwd);
    setV(force, 0, -spec.mass * GRAVITY, 0);
    setV(torque, 0, 0, 0);

    ground.sample(this.pos.x, this.pos.z, this.ground.s, this.ground);

    // Hill hold: a stopped car with no throttle stays where it is.
    if (controls.throttle > 0.02) this.holding = false;
    else if (Math.abs(this.speed) < 0.25 && Math.hypot(vel.x, vel.z) < 0.4) this.holding = true;

    this.throttle = saturate(controls.throttle);
    this.brake = saturate(controls.brake);

    // Steering with a finite rack speed and Ackermann geometry.
    const st = spec.steering;
    const centre = clamp(controls.steer, -1, 1) * st.maxAngle;
    for (let i = 0; i < 2; i++) {
      const w = wheels[i];
      let target = centre;
      if (Math.abs(centre) > 1e-4 && st.ackermann > 0) {
        const radius = spec.wheelbase / Math.tan(centre);
        const ideal = Math.atan(spec.wheelbase / (radius - w.x));
        target = centre + (ideal - centre) * st.ackermann;
      }
      w.steer = moveToward(w.steer, target, 7 * dt);
    }

    this.suspension(ground);
    for (let i = 0; i < 4; i++) this.tire(i, dt);
    this.driveline(dt);

    // Aerodynamics.
    const v2 = dot(vel, vel);
    const v = Math.sqrt(v2);
    const qdyn = 0.5 * AIR_DENSITY;
    const drag = qdyn * spec.aero.cdA * v * (1 - this.draft);
    force.x -= drag * vel.x;
    force.y -= drag * vel.y;
    force.z -= drag * vel.z;
    const vf2 = this.speed * this.speed;
    for (const [cl, z] of [[spec.aero.clAFront, wheels[0].z], [spec.aero.clARear, wheels[2].z]] as const) {
      const lift = qdyn * cl * vf2 * (1 - 0.4 * this.draft);
      const p = this.localToWorld(this.tmp, 0, 0, z);
      this.addForceAt(p.x, p.y, p.z, up.x * lift, up.y * lift, up.z * lift);
    }

    // Getting up: a steady roll about the long axis. No more torque than lifts the car over its edge.
    if (this.righting) {
      const most = spec.mass * GRAVITY * spec.body.width;
      const t = clamp((this.rollTo * RIGHT_RATE - dot(angVel, fwd)) * spec.inertia.roll * 40, -most, most);
      torque.x += fwd.x * t;
      torque.y += fwd.y * t;
      torque.z += fwd.z * t;
    }

    // Integrate: semi-implicit Euler, angular part in the car frame with the gyroscopic term.
    const im = dt / spec.mass;
    vel.x += force.x * im;
    vel.y += force.y * im;
    vel.z += force.z * im;

    const I = spec.inertia;
    const wx = dot(angVel, left), wy = dot(angVel, up), wz = dot(angVel, fwd);
    const tx = dot(torque, left) - (I.roll - I.yaw) * wy * wz;
    const ty = dot(torque, up) - (I.pitch - I.roll) * wz * wx;
    const tz = dot(torque, fwd) - (I.yaw - I.pitch) * wx * wy;
    const nx = wx + (tx / I.pitch) * dt;
    const ny = wy + (ty / I.yaw) * dt;
    const nz = wz + (tz / I.roll) * dt;
    setV(
      angVel,
      left.x * nx + up.x * ny + fwd.x * nz,
      left.y * nx + up.y * ny + fwd.y * nz,
      left.z * nx + up.z * ny + fwd.z * nz,
    );

    this.pos.x += vel.x * dt;
    this.pos.y += vel.y * dt;
    this.pos.z += vel.z * dt;
    this.rotate(angVel.x * dt, angVel.y * dt, angVel.z * dt);
    this.refreshAxes();
  }

  /** Applies a small world-frame rotation vector to the orientation. */
  rotate(rx: number, ry: number, rz: number): void {
    const q = this.q;
    const hx = rx / 2, hy = ry / 2, hz = rz / 2;
    const x = q.x + hx * q.w + hy * q.z - hz * q.y;
    const y = q.y + hy * q.w + hz * q.x - hx * q.z;
    const z = q.z + hz * q.w + hx * q.y - hy * q.x;
    const w = q.w - hx * q.x - hy * q.y - hz * q.z;
    const l = Math.sqrt(x * x + y * y + z * z + w * w);
    q.x = x / l;
    q.y = y / l;
    q.z = z / l;
    q.w = w / l;
  }

  /** Spring, damper, anti-roll bar and bump stop per wheel; sets load, travel and contact point. */
  private suspension(ground: GroundQuery): void {
    const { spec, wheels, up, vel, angVel, pos } = this;
    const R = spec.wheel.radius;

    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const g = this.wheelGround[i];
      const hub = this.localToWorld(this.tmp, w.x, w.y, w.z);
      ground.sample(hub.x, hub.z, g.s, g);
      if (g.surface !== w.surface) {
        if (w.contact) this.emit({ type: 'surface', car: this.index, wheel: i, from: w.surface, to: g.surface });
        w.surface = g.surface;
      }
      const surf = SURFACES[g.surface];
      let h = g.height;
      if (surf.roughness > 0) {
        const k = (2 * Math.PI) / surf.roughLength;
        h += surf.roughness * Math.sin(g.s * k) * Math.cos(g.lateral * k * 0.37 + g.s * k * 0.31);
      }
      const n = g.normal;
      const cosU = Math.max(0.2, dot(up, n));
      // Distance along the strut from the static hub position to the ground.
      const gap = ((hub.y - h) * n.y) / cosU;
      const travel = R - gap;
      const axle = w.front ? 0 : 1;
      // A car that is getting up stands on its shell until the wheels are under it: a strut that lies flat would push it back.
      w.contact = (this.righting ? dot(up, n) > RIGHT_WHEELS : up.y > 0) && travel > -this.staticComp[axle];
      w.travel = Math.max(travel, -this.staticComp[axle]);
      setV(w.point, hub.x - up.x * gap, hub.y - up.y * gap, hub.z - up.z * gap);
    }

    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const axle: AxleSpec = w.front ? spec.suspension.front : spec.suspension.rear;
      if (!w.contact) {
        w.load = 0;
        continue;
      }
      const n = this.wheelGround[i].normal;
      const r = setV(this.r, w.point.x - pos.x, w.point.y - pos.y, w.point.z - pos.z);
      const vp = cross(this.tmp, angVel, r);
      const closing = -((vp.x + vel.x) * n.x + (vp.y + vel.y) * n.y + (vp.z + vel.z) * n.z) / Math.max(0.2, dot(up, n));
      const other = wheels[i ^ 1];
      let f = axle.springRate * (w.travel + this.staticComp[w.front ? 0 : 1]);
      f += (closing > 0 ? axle.bump : axle.rebound) * closing;
      f += axle.antiRoll * (w.travel - other.travel);
      const over = w.travel - axle.bumpTravel;
      if (over > 0) f += axle.springRate * 8 * over;
      w.load = clamp(f, 0, MAX_WHEEL_LOAD);
      if (w.load > 0) this.addForceAt(w.point.x, w.point.y, w.point.z, n.x * w.load, n.y * w.load, n.z * w.load);
    }
  }

  /** Combined-slip tyre force with relaxation; stays well defined down to standstill. */
  private tire(i: number, dt: number): void {
    const { spec, vel, angVel, pos, fwd, left } = this;
    const w = this.wheels[i];
    const R = spec.wheel.radius;
    if (!w.contact || w.load <= 0) {
      w.fx = w.fy = w.rho = w.slide = w.slipSpeed = 0;
      w.slipX *= 0.9;
      w.slipY *= 0.9;
      return;
    }
    const t: TireSpec = w.front ? spec.tires.front : spec.tires.rear;
    const b = this.tireB[w.front ? 0 : 1];
    const surf = SURFACES[w.surface];
    const n = this.wheelGround[i].normal;

    // Rolling direction in the ground plane.
    const c = Math.cos(w.steer), s = Math.sin(w.steer);
    const f = setV(this.tf, fwd.x * c + left.x * s, fwd.y * c + left.y * s, fwd.z * c + left.z * s);
    const fn = dot(f, n);
    f.x -= n.x * fn;
    f.y -= n.y * fn;
    f.z -= n.z * fn;
    const fl = Math.sqrt(dot(f, f)) || 1;
    f.x /= fl;
    f.y /= fl;
    f.z /= fl;
    const l = cross(this.tl, n, f);

    const r = setV(this.r, w.point.x - pos.x, w.point.y - pos.y, w.point.z - pos.z);
    const vp = cross(this.tmp2, angVel, r);
    vp.x += vel.x;
    vp.y += vel.y;
    vp.z += vel.z;
    const vx = dot(vp, f);
    const vsx = w.omega * R - vx;
    const vsy = -dot(vp, l);
    const roll = Math.max(Math.abs(vx), Math.abs(w.omega * R));

    const { loose } = surf;
    const relax = loose ? loose.relax : 1;
    const relaxLong = t.relaxLong * relax, relaxLat = t.relaxLat * relax;
    w.slipX = (w.slipX + (dt * vsx) / relaxLong) / (1 + (dt * roll) / relaxLong);
    w.slipY = (w.slipY + (dt * vsy) / relaxLat) / (1 + (dt * roll) / relaxLat);

    const px = t.peakSlipRatio * surf.slipScale;
    const py = Math.tan(t.peakSlipAngle) * surf.slipScale;
    const cap = Math.hypot(w.slipX / px, w.slipY / py) / MAX_RHO;
    if (cap > 1) {
      w.slipX /= cap;
      w.slipY /= cap;
    }
    // Below walking pace the relaxation has no damping of its own, so add some.
    const fade = 1 - smoothstep(0.5, 3, roll);
    let sx = (w.slipX + 0.03 * vsx * fade) / px;
    if (loose && sx * vx > 0) sx /= 1 + loose.dig * Math.max(0, Math.abs(sx) - 1);
    const sy = (w.slipY + 0.08 * vsy * fade) / py;
    const rho = Math.sqrt(sx * sx + sy * sy);

    const mu = t.mu * gripOn(w.surface, t) * Math.max(0.4, 1 - t.loadSensitivity * (w.load / this.nominalLoad - 1));
    const k = rho > 1e-6 ? (mu * w.load * (loose ? looseGrip(rho, loose, LOOSE_B[w.surface]) : pacejka(rho, t.shape, b))) / rho : 0;
    w.fx = k * sx * t.longGrip;
    w.fy = k * sy;
    if (loose) {
      // A wheel that is dragged along or sideways pushes a ridge of stones before it. A spinning one throws them behind.
      const dx = Math.min(0, sx * Math.sign(vx)) * Math.sign(vx), d = Math.hypot(dx, sy);
      const ridge = d > 1 ? (loose.plough * w.load * saturate((d - 1) / 1.5) * saturate(Math.hypot(vsx, vsy) / 4)) / d : 0;
      w.fx += ridge * dx;
      w.fy += ridge * sy;
    }
    w.rho = rho;
    w.slipSpeed = Math.hypot(vsx, vsy);
    w.slide = saturate((rho - 0.85) / 1.6) * saturate(w.slipSpeed / 2.5);
    this.addForceAt(
      w.point.x, w.point.y, w.point.z,
      f.x * w.fx + l.x * w.fy, f.y * w.fx + l.y * w.fy, f.z * w.fx + l.z * w.fy,
    );
  }

  /**
   * Engine, clutch, gearbox, differentials and brakes. Every coupling is solved
   * as a clamped impulse on the velocities at the end of the step, so locked
   * clutches, locked diffs and locked wheels are all stable at any stiffness.
   */
  private driveline(dt: number): void {
    const { spec, wheels, omegaFree: om, driveShare, controls } = this;
    const { engine, gearbox, differential, brakes } = spec;
    const Iw = spec.wheel.inertia;
    const R = spec.wheel.radius;
    const idle = engine.idleRpm * RPM_TO_RAD;

    // Traction control trims the throttle when a driven wheel passes the peak.
    if (this.assists.tractionControl > 0) {
      let worst = 0;
      for (let i = 0; i < 4; i++)
        if (driveShare[i] > 0 && wheels[i].slipX > 0) {
          const t = wheels[i].front ? spec.tires.front : spec.tires.rear;
          worst = Math.max(worst, wheels[i].slipX / (t.peakSlipRatio * SURFACES[wheels[i].surface].slipScale));
        }
      const limit = 2.2 - 1.4 * this.assists.tractionControl;
      const target = clamp(1 - (worst - limit) * 1.2, 0.05, 1);
      this.tcCut = moveToward(this.tcCut, target, dt * (target < this.tcCut ? 14 : 5));
      this.throttle *= this.tcCut;
    }

    // Crank torque.
    const rpm = this.rpm;
    if (this.limiting) {
      if (rpm < engine.limiterRpm - 180) this.limiting = false;
    } else if (rpm > engine.limiterRpm) {
      this.limiting = true;
      this.emit({ type: 'limiter', car: this.index });
    }
    let thr = this.limiting ? 0 : this.throttle;
    if (this.shiftTimer > 0) thr = 0;
    this.boost += (thr - this.boost) * (engine.turboLag > 0 ? Math.min(1, dt / engine.turboLag) : 1);
    const full = lookup(engine.torque, rpm) * (engine.turboLag > 0 ? 0.6 + 0.4 * this.boost : 1);
    const friction = (engine.brakingBase + (engine.brakingSlope * rpm) / 1000) * saturate((rpm - engine.idleRpm * 0.9) / 400);
    let te = full * thr - friction * (1 - thr);
    if (rpm < engine.idleRpm) te += (idle - this.engineOmega) * engine.inertia * 25;
    this.engineTorque = te;

    // Wheel speeds with only the tyre reaction applied.
    for (let i = 0; i < 4; i++) om[i] = wheels[i].omega - (dt * wheels[i].fx * R) / Iw;

    // Clutch.
    const G = this.ratio(this.gear);
    let shaft = 0; // torque at the gearbox output, N·m
    let we = this.engineOmega + (dt * te) / engine.inertia;
    if (G !== 0) {
      let wd = 0, inv = 0;
      for (let i = 0; i < 4; i++) {
        wd += driveShare[i] * om[i];
        inv += (driveShare[i] * driveShare[i]) / Iw;
      }
      wd *= G;
      if (this.shiftTimer > 0) {
        // Synchronise the crank with the next gear, i.e. lift off going up and blip going down.
        we += (Math.max(Math.abs(wd), idle) - we) * Math.min(1, dt * 14);
      } else {
        // Pulling away in first: let the clutch slip and hold the revs up, more so with more throttle.
        const launchOmega = gearbox.launchRpm * RPM_TO_RAD;
        const low = Math.abs(this.gear) === 1 ? this.throttle : 0;
        const rolling = smoothstep(lerp(idle * 0.95, launchOmega * 0.8, low), lerp(idle * 1.5, launchOmega, low), wd);
        const bite = lerp(idle * 1.15, launchOmega * 0.8, low);
        const launching = saturate((we - bite) / (launchOmega * 0.45));
        const settle = saturate(this.sinceShift / (gearbox.shiftTime + 0.12));
        const cap = gearbox.clutchTorque * Math.max(rolling, launching) * settle;
        const eff = gearbox.efficiency;
        const tc = clamp((we - wd) / (dt * (1 / engine.inertia + G * G * inv * eff)), -cap, cap);
        we -= (dt * tc) / engine.inertia;
        shaft = tc * G * eff;
        for (let i = 0; i < 4; i++) om[i] += (dt * shaft * driveShare[i]) / Iw;
      }
    }
    this.engineOmega = clamp(we, idle * 0.5, engine.limiterRpm * 1.25 * RPM_TO_RAD);

    // Differentials: friction clutches that resist speed differences.
    const lockTorque = (d: { preload: number; lockPower: number; lockCoast: number }, input: number): number =>
      d.preload + (input * this.speed >= 0 ? d.lockPower : d.lockCoast) * Math.abs(input);
    const front = driveShare[0] * 2, rear = driveShare[2] * 2;
    if (front > 0 && rear > 0) {
      const cap = lockTorque(differential.center, shaft);
      const diff = (om[0] + om[1] - om[2] - om[3]) / 2;
      const t = clamp((diff * Iw) / dt, -cap, cap);
      const d = (dt * t) / (2 * Iw);
      om[0] -= d;
      om[1] -= d;
      om[2] += d;
      om[3] += d;
    }
    for (let a = 0; a < 2; a++) {
      const share = a === 0 ? front : rear;
      if (share <= 0) continue;
      const cap = lockTorque(a === 0 ? differential.front : differential.rear, shaft * share);
      const l = a * 2, r = l + 1;
      const t = clamp(((om[l] - om[r]) * Iw) / (2 * dt), -cap, cap);
      om[l] -= (dt * t) / Iw;
      om[r] += (dt * t) / Iw;
    }

    // Brakes, handbrake, hill hold and rolling resistance can stop a wheel but never reverse it.
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const t = w.front ? spec.tires.front : spec.tires.rear;
      let tb = (this.brake * brakes.maxTorque * (w.front ? brakes.frontBias : 1 - brakes.frontBias)) / 2;
      if (brakes.abs) {
        const peak = t.peakSlipRatio * SURFACES[w.surface].slipScale;
        const over = Math.abs(this.speed) > 1.5 ? Math.abs(Math.min(0, w.slipX * Math.sign(this.speed))) / peak : 0;
        w.abs = moveToward(w.abs, clamp(1.9 - over * 0.9, 0.15, 1), dt * 30);
        tb *= w.abs;
      }
      if (!w.front) tb += (saturate(controls.handbrake) * brakes.handbrakeTorque) / 2;
      if (this.holding) tb = Math.max(tb, brakes.maxTorque * 0.2);
      tb += (t.rollingResistance + SURFACES[w.surface].drag) * w.load * R;
      om[i] -= clamp(om[i], (-tb * dt) / Iw, (tb * dt) / Iw);
      w.omega = om[i];
      w.spin += om[i] * dt;
      if (w.spin > 6283.185307179586) w.spin -= 6283.185307179586;
      else if (w.spin < -6283.185307179586) w.spin += 6283.185307179586;
    }
  }

  private updateSkids(): void {
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w.skidding && w.slide > 0.35) {
        w.skidding = true;
        this.emit({ type: 'skidStart', car: this.index, wheel: i, surface: w.surface });
      } else if (w.skidding && w.slide < 0.12) {
        w.skidding = false;
        this.emit({ type: 'skidEnd', car: this.index, wheel: i });
      }
    }
  }

  // ------------------------------------------------------------------ impulses

  /** World-frame inverse-inertia times a vector. */
  private invInertia(out: Vec3, t: Vec3): Vec3 {
    const I = this.spec.inertia;
    const a = dot(t, this.left) / I.pitch, b = dot(t, this.up) / I.yaw, c = dot(t, this.fwd) / I.roll;
    return setV(
      out,
      this.left.x * a + this.up.x * b + this.fwd.x * c,
      this.left.y * a + this.up.y * b + this.fwd.y * c,
      this.left.z * a + this.up.z * b + this.fwd.z * c,
    );
  }

  /** Velocity of the body at an offset r from the centre of mass. */
  velocityAt(out: Vec3, r: Vec3): Vec3 {
    cross(out, this.angVel, r);
    out.x += this.vel.x;
    out.y += this.vel.y;
    out.z += this.vel.z;
    return out;
  }

  /** Inverse of the effective mass seen by an impulse along n at offset r. */
  inverseMassAt(r: Vec3, n: Vec3): number {
    const rn = cross(this.tmp, r, n);
    const k = this.invInertia(this.tmp2, rn);
    return 1 / this.spec.mass + dot(rn, k);
  }

  applyImpulse(r: Vec3, n: Vec3, j: number): void {
    this.vel.x += (n.x * j) / this.spec.mass;
    this.vel.y += (n.y * j) / this.spec.mass;
    this.vel.z += (n.z * j) / this.spec.mass;
    const rn = cross(this.tmp, r, n);
    const k = this.invInertia(this.tmp2, rn);
    this.angVel.x += k.x * j;
    this.angVel.y += k.y * j;
    this.angVel.z += k.z * j;
  }

  // ------------------------------------------------------------------ replay

  /** Everything the renderer and audio need, as STATE_SIZE floats. */
  writeState(out: Float32Array, o = 0): void {
    const { pos, q, vel } = this;
    out.set([pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w, vel.x, vel.y, vel.z], o);
    out.set([this.rpm, this.gear, this.throttle, this.brake, this.speed, this.engineTorque], o + 10);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      out.set([w.spin, w.steer, w.travel, w.slide, w.contact ? w.surface : -1, w.omega], o + 16 + i * 6);
    }
    out[o + 40] = this.draft;
    out[o + 41] = this.dirt;
  }
}
