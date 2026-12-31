import type { SessionContext } from '../app/module';
import { S, W, type CarState } from '../core/carstate';
import { clamp, makeRng, saturate } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { Surface, type GroundSample } from '../sim/types';
import { Daylight } from './daylight';
import { Dust, type Cloud } from './dust';
import { Tap, dustRate, gravelDust, rutOf, rutWidth, splashRate, sprayRate, stoneRate } from './emit';
import { RUTS, Worn, rutMaterial } from './ruts';
import { Skids } from './skids';
import { DUST, EARTH, SPRAY } from './soil';
import { Stones } from './stones';

/** Metres of tarmac over which a tyre still brings dust and leaves prints. */
const CARRY = 38;
/** Beyond this a plume is a few large clouds, m; beyond FAR nothing. */
const NEAR = 70, FAR = 520;

/** Optical depth of the dust the eye may have to look through: exp( - 0.9 ) lets 40 % of the light from the road ahead pass. */
export const CLEAR = { road: 0.9, car: 1.7 };

/** One wheel at work, as `Effects` found it. */
export interface Foot {
  car: number;
  wheel: number;
  state: CarState;
  spec: CarSpec;
  slide: number;
  surface: number;
  /** Where it touches the ground. */
  x: number;
  y: number;
  z: number;
  ground: GroundSample;
}

const drives = ({ layout }: CarSpec, wheel: number): boolean => layout === 'AWD' || (layout === 'FWD') === wheel < 2;

/** What a gravel road does to the air and to itself: the plume, flying stones, spray and ruts. Only dirt tracks have one. */
export class GravelRoad {
  private readonly daylight: Daylight;
  private readonly dust: Dust;
  private readonly stones: Stones;
  private readonly material = rutMaterial();
  private readonly live = new Skids(this.material, RUTS.pieces, RUTS.step);
  private readonly shown = new Skids(this.material, RUTS.pieces, RUTS.step);
  private readonly dug: { live: Worn; shown: Worn };
  private readonly taps: { dust: Tap; stones: Tap; drops: Tap; spray: Tap }[];
  /** Dust in the tread of every wheel, 0..1. */
  private readonly tread: Float32Array;
  private readonly rng = makeRng(17);
  private readonly cloud: Cloud = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, grown: 1, r: 1, g: 1, b: 1, alpha: 1, sun: 1, sky: 1 };

  constructor(private readonly ctx: SessionContext) {
    this.daylight = new Daylight(ctx.world.group);
    this.dust = new Dust(ctx.world.sunDir, this.daylight);
    this.stones = new Stones(this.daylight);
    const wheels = ctx.session.participants.length * 4;
    this.taps = Array.from({ length: wheels }, () => ({ dust: new Tap(), stones: new Tap(), drops: new Tap(), spray: new Tap() }));
    this.tread = new Float32Array(wheels);
    this.dug = { live: new Worn(ctx.track.length, wheels), shown: new Worn(ctx.track.length, wheels) };
    ctx.scene.add(...this.meshes);
  }

  private get meshes(): (Dust | Stones | Skids)['mesh'][] {
    return [this.live.mesh, this.shown.mesh, this.dust.mesh, this.stones.mesh];
  }

  /** Before the wheels of a frame. `replay` has ruts of its own; `cut` is a jump in time. */
  begin(dt: number, replay: boolean, cut: boolean): void {
    if (cut) {
      this.dust.clear();
      this.stones.clear();
      this.shown.clear();
      this.dug.shown.clear();
      this.live.lift();
      this.tread.fill(0);
    }
    this.live.mesh.visible = !replay;
    this.shown.mesh.visible = replay;
    this.dust.update(dt, dt > 0 ? this.excess(replay) : 0);
    this.stones.update(dt);
  }

  /**
   * How much too much dust there is between the eye and what it has to see, 1 = just as much as allowed. In a race that is
   * the road ahead of the car; the cloud around its own tail may be thicker. In a replay it is the car itself.
   */
  private excess(replay: boolean): number {
    const { ctx, dust } = this, { state } = ctx.focus, { x, y, z } = ctx.camera.position, cx = state[S.x], cy = state[S.y] + 0.3, cz = state[S.z];
    const own = dust.thickness(x, y, z, cx, cy, cz) / CLEAR.car;
    if (replay) return own;
    const v = Math.max(1, Math.hypot(state[S.vx], state[S.vz])), dx = state[S.vx] / v, dz = state[S.vz] / v, d = clamp(v * 0.9, 12, 30);
    return Math.max(own, dust.thickness(cx + dx * 2, cy, cz + dz * 2, cx + dx * d, cy, cz + dz * d) / CLEAR.road);
  }

  wheel(foot: Foot, dt: number, replay: boolean): void {
    const { ctx, rng, cloud } = this, { state, spec, slide, surface, wheel, ground } = foot, key = foot.car * 4 + wheel, front = wheel < 2;
    const marks = replay ? this.shown : this.live, speed = state[S.speed], vx = state[S.vx], vz = state[S.vz], v = Math.hypot(vx, vz);
    const { x, y, z } = foot, eye = ctx.camera.position, distance = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    // Heading of the wheel, and how far off its path that is.
    const qx = state[S.qx], qy = state[S.qy], qz = state[S.qz], qw = state[S.qw], steer = state[S.wheel + wheel * S.wheelStride + W.steer];
    const yaw = Math.atan2(2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy)) + steer, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const long = vx * fx + vz * fz, skew = v > 0.5 ? (vx * fz - vz * fx) / v : 0;
    const spin = state[S.wheel + wheel * S.wheelStride + W.omega] * spec.wheel.radius - long;

    const loose = surface === Surface.Gravel, damp = loose ? saturate(ctx.world.dampAt?.(x, z, ground.s) ?? 0) : 0;
    if (loose) this.tread[key] = 1;
    else if (surface >= 0) this.tread[key] *= Math.exp((-Math.abs(speed) * dt) / CARRY);
    // On tarmac the last of it still flies, planks only get dirty.
    const wood = surface === Surface.Planks, print = surface === Surface.Asphalt || wood ? this.tread[key] : 0;

    // The rear wheels run over the ruts of the front ones; only a slide leaves four.
    const deep = loose ? rutOf(slide, surface) : print * 0.42, alone = !front || slide > 0.25;
    if (deep > 0.04 && alone && distance < FAR) {
      const dug = (replay ? this.dug.shown : this.dug.live).dig(key, ground.s, ground.lateral, deep, marks.made);
      marks.draw(key, x, ground.height, z, ground.normal, spec.wheel.width * (loose ? rutWidth(slide, skew) * 1.15 : 0.9), dug, !loose);
    } else marks.draw(key, 0, 0, 0, ground.normal, 0, 0, false);

    if (dt <= 0 || distance > FAR || surface < 0) return;
    const share = distance < NEAR ? 1 : distance < 200 ? 0.55 : 0.3, large = distance < NEAR ? 1 : distance < 200 ? 1.3 : 1.7;
    const tap = this.taps[key], turf = surface === Surface.Grass;
    const puffs = tap.dust.take((loose ? gravelDust(slide, speed, damp, front) : turf ? dustRate(slide, surface, speed) * 0.6 : wood ? 0 : print * 7 * saturate(v / 14)) * share, dt);
    const slip = Math.hypot(spin, skew * v), stones = distance < 90 && (loose || turf) ? tap.stones.take(stoneRate(slide, speed, slip, drives(spec, wheel)) * (turf ? 0.4 : 1 - 0.5 * damp), dt) : 0;
    const drops = distance < 120 ? tap.drops.take(splashRate(speed, damp), dt) : 0;
    const sprays = distance < 200 ? tap.spray.take(sprayRate(speed, damp) * share, dt) : 0;
    if (!puffs && !stones && !drops && !sprays) return;

    const sun = ctx.world.sunAt(x, y + 0.6, z, ground.s), sky = ctx.world.lightAt(ground.s);
    const torn = saturate((slide - 0.15) / 0.6), side = wheel % 2 === 0 ? 1 : -1;
    // Which way the tread throws: backwards when it spins, forwards under the brakes, outwards in a slide.
    const back = clamp(spin, -14, 14), out = skew * v;
    const throwX = -fx * back * 0.42 + fz * out * 0.3, throwZ = -fz * back * 0.42 - fx * out * 0.3;
    for (let n = 0; n < puffs + sprays; n++) {
      const wet = n >= puffs, k = rng(), brisk = saturate(v / 28);
      const c = wet ? SPRAY : turf ? EARTH : DUST;
      cloud.x = x + (rng() - 0.5) * 0.35;
      cloud.z = z + (rng() - 0.5) * 0.35;
      // Dragged along in the wake of the car, and out to its sides.
      const drag = 0.2 + 0.16 * rng(), aside = (rng() - 0.3) * (0.9 + 1.1 * brisk) * side;
      cloud.vx = vx * drag + throwX * 0.5 + fz * aside + (rng() - 0.5) * 1.3;
      cloud.vz = vz * drag + throwZ * 0.5 - fx * aside + (rng() - 0.5) * 1.3;
      cloud.vy = wet ? 1.1 + 2.1 * brisk * (0.5 + 0.5 * rng()) : 0.5 + (0.9 + 1.1 * brisk + 0.7 * torn) * rng();
      if (wet) {
        // A sheet of water leaves the tyre sideways and falls back at once.
        cloud.vx += fz * side * (1 + 2.4 * brisk);
        cloud.vz -= fx * side * (1 + 2.4 * brisk);
      }
      cloud.life = wet ? 0.42 + 0.3 * k : (1.5 + 2.6 * k * k) * (0.75 + 0.45 * brisk);
      cloud.size = (0.26 + 0.16 * rng()) * (0.8 + 0.5 * torn) * (front ? 0.75 : 1);
      cloud.grown = (wet ? 0.85 + 0.45 * brisk : 1.15 + 0.9 * k + 0.35 * brisk + 0.35 * torn) * large;
      cloud.y = ground.height + cloud.size * 0.65;
      const tone = 0.88 + 0.22 * rng();
      cloud.r = c[0] * tone;
      cloud.g = c[1] * tone;
      cloud.b = c[2] * tone;
      cloud.alpha = wet ? (front ? 0.45 : 0.68) : (turf ? 0.45 : 0.5 + 0.2 * brisk + 0.15 * torn) * (front ? 0.7 : 1) * (loose || turf ? 1 : 0.6 * print);
      cloud.sun = sun;
      cloud.sky = sky;
      this.dust.add(cloud);
    }
    for (let n = stones + drops; n > 0; n--) {
      const drop = n > stones, a = rng(), force = drop ? 0.4 * v + 1.5 : 2 + 0.55 * Math.min(14, slip) + 0.05 * v;
      const drag = drop ? 0.45 : 0.55, spread = drop ? 2.6 : 1.3;
      this.stones.add(
        x + (rng() - 0.5) * 0.2, ground.height + 0.04, z + (rng() - 0.5) * 0.2,
        vx * drag * (0.6 + 0.5 * a) + throwX * (0.5 + 0.8 * a) + fz * side * rng() * spread + (rng() - 0.5) * 1.6,
        force * (0.18 + 0.36 * rng()),
        vz * drag * (0.6 + 0.5 * a) + throwZ * (0.5 + 0.8 * a) - fx * side * rng() * spread + (rng() - 0.5) * 1.6,
        drop ? 0.55 + 0.3 * rng() : 0.7 + 0.8 * rng(), drop ? -(0.005 + 0.008 * rng()) : 0.006 + 0.014 * rng() * rng(), rng(), sun, sky,
      );
    }
  }

  dispose(): void {
    this.ctx.scene.remove(...this.meshes);
    for (const e of [this.live, this.shown, this.dust, this.stones, this.material]) e.dispose();
  }
}
