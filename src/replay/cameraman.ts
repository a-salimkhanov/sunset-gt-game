import { Euler, InstancedMesh, Matrix4, Quaternion, Raycaster, Vector3, type Mesh, type Object3D, type PerspectiveCamera } from 'three';
import type { SessionContext } from '../app/module';
import { S, type CarState } from '../core/carstate';
import { clamp, wrapAngle } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { BOARD } from '../render/world/barriers';
import { makeGroundSample } from '../sim/types';
import { Director, ON_BOARD, Operator, SEEN, Scout, onTripod, runsOver, type Segment, type Sees, type ShotKind, type Spot } from './director';

export const MODES = ['tv', 'board', 'chase'] as const;
export type Mode = (typeof MODES)[number];

/** Sight lines drawn per frame while the next shots are prepared, and at once after a jump. */
const SCOUT_PER_FRAME = 1, SCOUT_AT_ONCE = 12;
/** On a dirt road the next picture comes this long after the car has left a camera that lies still, s. */
const EMPTY = 1;

const car = new Vector3(), vel = new Vector3(), q = new Quaternion(), v = new Vector3(), w = new Vector3(), up = new Vector3(0, 1, 0), m = new Matrix4(), e = new Euler(0, 0, 0, 'YXZ');

/** Holds the camera of a replay: tripods, flights and brackets on the car. */
export class Cameraman {
  mode: Mode = 'tv';
  readonly director: Director;
  private readonly scout: Scout;
  private readonly operator = new Operator();
  private readonly ground = makeGroundSample();
  private readonly sees: Sees;
  private kind: ShotKind = 'pan';
  private segment: Segment;
  /** Where the tripod of the running shot stands. */
  private place: Spot | null = null;
  /** How long a camera that does not turn after the car has been looking at an empty road, s. */
  private empty = 0;
  private heading = 0;
  private side = 1;
  private readonly near: number;
  private stale = true;

  constructor(private readonly ctx: SessionContext) {
    this.director = new Director(ctx.track);
    this.segment = this.director.segments[0];
    this.near = ctx.camera.near;
    const { sunDir, solidAt, group } = ctx.world, loose = ctx.track.data.road === 'gravel', ray = sightLine(group, loose);
    // A crown is a handful of cards: a sight line slips through between them where the eye sees nothing but leaves.
    this.sees = loose && solidAt ? (spot, x, y, z) => airy(solidAt, spot, x, y, z) && ray(spot, x, y, z) : ray;
    this.scout = new Scout(ctx.track, this.sees, sunDir.x, sunDir.z);
  }

  /** Something the audio and the effects may ask for: SessionContext.view during a replay. */
  get view(): string {
    if (this.mode === 'chase') return 'chase';
    if (this.kind === 'air') return 'air';
    return onTripod(this.kind) ? 'trackside' : 'onboard';
  }

  /** Start a new picture on the next frame, after a jump in time or another car. */
  cut(): void {
    this.director.cut();
    this.stale = true;
  }

  dispose(): void {
    this.ctx.camera.near = this.near;
  }

  /** Lap distance of the followed car as recorded; the live car stands somewhere else. */
  get s(): number {
    return this.ground.s;
  }

  /** Decides on the shot. Call once per frame after the states are filled; `hasty` while scrubbing. */
  plan(lap: number, hasty = false): void {
    const { ctx, director, scout, ground } = this, { state } = ctx.focus;
    ctx.track.sample(state[S.x], state[S.z], this.stale ? NaN : ground.s, ground);
    const { place } = this;
    if (place && this.segment.loose && (this.empty > EMPTY || ctx.session.participants.some((p) => runsOver(place, p.state, p.car.spec)))) director.skip();
    const { segment, kind, fresh } = director.update(ground.s, lap);
    if (fresh || this.stale) {
      this.stale = false;
      this.empty = 0;
      this.segment = segment;
      this.kind = this.mode === 'board' ? ON_BOARD[(segment.index >> 1) % ON_BOARD.length] : kind;
      this.operator.cut();
      this.side = segment.index % 2 ? 1 : -1;
      this.heading = Math.atan2(state[S.vx], state[S.vz] || 1e-6);
      if (this.kind === 'air' && !hasty && !this.clearSky(segment)) this.kind = 'pan';
      if (this.kind === 'tail' && segment.loose) this.kind = 'right';
      this.place = onTripod(this.kind) ? scout.spot(segment, this.kind, hasty ? 0 : SCOUT_AT_ONCE) : null;
      // Trees or houses all along the road: then the picture comes from the car.
      if (segment.loose && (this.kind === 'pan' || this.kind === 'still') && scout.share(segment, this.kind) < SEEN) {
        this.kind = this.side > 0 ? 'left' : 'right';
        this.place = null;
      }
    }
    if (this.mode === 'tv')
      for (const ahead of [1, 2]) {
        const n = director.next(ahead);
        // A flight that turns out to be blocked becomes a tripod shot, so prepare that one.
        if (onTripod(n.kind) || n.kind === 'air') scout.want(n.segment, onTripod(n.kind) ? n.kind : 'pan');
      }
    scout.work(SCOUT_PER_FRAME);
  }

  /** A flight needs an open sky over the whole segment. */
  private clearSky({ from, to }: Segment): boolean {
    const p = { x: 0, y: 0, z: 0 }, { track, world } = this.ctx;
    const fly = (s: number): Vector3 => {
      track.point(s, 0, p);
      return this.airPlace(p.x, p.y, p.z, track.yawAt(s), v);
    };
    // Between houses the way of the camera matters as much as what it sees.
    if (world.solidAt)
      for (let d = from; d <= to; d += 4) {
        const { x, y, z } = fly(track.wrap(d));
        if (world.solidAt(x, y, z, 2.5)) return false;
      }
    for (const u of [0.05, 0.35, 0.65, 0.95]) {
      const s = track.wrap(from + (to - from) * u);
      if (track.tunnelAt(s) > 0) return false;
      fly(s);
      if (!this.sees({ x: v.x, y: v.y, z: v.z, s, lateral: 0 }, p.x, p.y + 0.9, p.z)) return false;
    }
    return true;
  }

  private airPlace(x: number, y: number, z: number, yaw: number, out: Vector3): Vector3 {
    // Behind and to the side; on gravel ahead of the car, which leaves its cloud in the background.
    const a = this.segment.loose ? yaw + this.side * 0.8 : yaw + Math.PI + this.side * 0.75;
    return out.set(x + Math.sin(a) * 20, y + 7, z + Math.cos(a) * 20);
  }

  /** Puts the camera where the shot wants it. */
  shoot(camera: PerspectiveCamera, dt: number): void {
    const { ctx, kind, segment, operator } = this, { state } = ctx.focus, { spec } = ctx.focus.car;
    car.set(state[S.x], state[S.y], state[S.z]);
    vel.set(state[S.vx], state[S.vy], state[S.vz]);
    if (this.place) {
      const spot = this.place;
      camera.near = 0.5;
      camera.position.set(spot.x, spot.y, spot.z);
      if (kind === 'still') {
        // The camera lies on the ground and looks up the road; only the eye of the editor follows.
        const p = { x: 0, y: 0, z: 0 };
        ctx.track.point(ctx.track.wrap(segment.from + (segment.to - segment.from) * 0.45), 0, p);
        const base = Math.atan2(p.x - spot.x, p.z - spot.z);
        const turn = clamp(wrapAngle(Math.atan2(car.x - spot.x, car.z - spot.z) - base), -0.3, 0.3);
        const d = Math.hypot(p.x - spot.x, p.z - spot.z);
        operator.update(Math.sin(base + turn) * d, p.y + 1.1 - spot.y, Math.cos(base + turn) * d, d * 0.66, dt);
        const wide = Math.atan(Math.tan((operator.fov * Math.PI) / 360) * camera.aspect), off = Math.abs(wrapAngle(Math.atan2(car.x - spot.x, car.z - spot.z) - operator.yaw));
        this.empty = off > wide && ctx.track.delta(spot.s, this.ground.s) > 0 ? this.empty + dt : 0;
      } else {
        // Aim a little ahead, which takes back the lag of the operator.
        v.copy(car).addScaledVector(vel, 0.07).sub(camera.position);
        if (kind === 'low') this.overCrest(v);
        // Down on the verge the car comes over the crest and fills the picture.
        operator.update(v.x, v.y + (kind === 'low' ? 0.25 : -0.05), v.z, kind === 'low' ? Math.min(6.4, this.frameHeight()) : this.frameHeight(), dt);
      }
      this.point(camera);
      return;
    }
    if (kind === 'air') {
      camera.near = 0.5;
      const target = vel.lengthSq() > 9 ? Math.atan2(vel.x, vel.z) : this.heading;
      this.heading += wrapAngle(target - this.heading) * (1 - Math.exp(-dt / 0.7));
      this.airPlace(car.x, car.y, car.z, this.heading, camera.position);
      v.copy(car).addScaledVector(vel, 0.12).sub(camera.position);
      operator.update(v.x, v.y, v.z, this.frameHeight() * 1.7, dt);
      this.point(camera);
      return;
    }
    camera.near = this.near;
    bracket(camera, kind, state, spec);
  }

  /** The operator hears the car before the hill lets it be seen, and waits with the lens on the top of the road. */
  private overCrest(way: Vector3): void {
    const { ctx: { track }, segment: { scene }, place } = this;
    if (scene?.kind !== 'crest' || !place) return;
    const p = { x: 0, y: 0, z: 0 };
    track.point(scene.s, 0, p);
    const lift = (p.y + 0.5 - place.y) / Math.hypot(p.x - place.x, p.z - place.z);
    // Once the car is over the top it is what counts again.
    const past = clamp(1 - track.delta(this.ground.s, scene.s) / 6, 0, 1), flat = Math.hypot(way.x, way.z);
    way.y = Math.max(way.y, lift * flat * (1 - past) + way.y * past);
  }

  /** Metres of scene from the bottom to the top of the picture: more when others are close. */
  private frameHeight(): number {
    const { focus, session } = this.ctx;
    let near = 0;
    for (const p of session.participants) if (p !== focus && Math.hypot(p.state[S.x] - focus.state[S.x], p.state[S.z] - focus.state[S.z]) < 16) near++;
    return 5.6 + ((this.segment.index * 7) % 5) * 0.65 + Math.min(near, 3) * 1.3;
  }

  private point(camera: PerspectiveCamera): void {
    const { yaw, pitch, fov, sway } = this.operator;
    // A camera looks along -Z.
    camera.quaternion.setFromEuler(e.set(pitch + sway[1], yaw + Math.PI + sway[0], 0));
    camera.fov = fov;
  }
}

/** Cameras screwed to the bodywork: position and target in the frame of the car, m from the ground and the middle of the wheelbase. */
function bracket(camera: PerspectiveCamera, kind: ShotKind, state: CarState, { body, cgHeight, lift = 0, wheelbase, frontWeight }: CarSpec): void {
  const mid = -wheelbase * (frontWeight - 0.5), half = body.width / 2, nose = body.centerZ + body.length / 2, end = body.centerZ - body.length / 2;
  // +X is left.
  if (kind === 'left' || kind === 'right') {
    const side = kind === 'left' ? 1 : -1;
    v.set(side * (half + 0.8), 0.95, end - 0.15);
    w.set(side * (half - 0.1), 0.42, nose + 0.6);
  } else if (kind === 'nose') {
    v.set(0.55, 1.02, nose + 1.15);
    w.set(0.05, body.height * 0.6, 0);
  } else {
    v.set(-0.35, body.height + 0.62, end - 1.9);
    w.set(0, body.height * 0.72, nose + 4);
  }
  q.set(state[S.qx], state[S.qy], state[S.qz], state[S.qw]);
  for (const p of [v, w]) {
    p.y += lift - cgHeight;
    p.z += mid;
    p.applyQuaternion(q);
  }
  camera.position.set(state[S.x], state[S.y], state[S.z]).add(v);
  w.add(car);
  up.set(0, 1, 0).applyQuaternion(q);
  camera.quaternion.setFromRotationMatrix(m.lookAt(camera.position, w, up));
  camera.fov = kind === 'nose' ? 52 : 58;
}

/**
 * Half of the picture that no sign may reach into, m at the car, to the side and up. With others close to him the
 * operator frames some 21 by 12 m, or more when his longest lens is too short for the distance, and into a corner the
 * car goes along the edge of the road. Only the first part of the way counts: further on a sign is small.
 */
const halfWide = (distance: number): number => Math.max(18, distance * 0.11 + 7), halfHigh = (distance: number): number => Math.max(6, distance * 0.062);
const FRONT = 0.45;

/** Middle of every sign and half of its side. Each is a board with four corners in the mesh of all of them. */
function signsOf(world: Object3D): { at: Vector3; half: number }[] {
  const mesh = world.getObjectByName('plates') as Mesh | undefined;
  if (!mesh) return [];
  const p = mesh.geometry.getAttribute('position');
  return Array.from({ length: p.count / 4 }, (_, i) => {
    const at = new Vector3();
    for (let k = 0; k < 4; k++) at.add(v.fromBufferAttribute(p, 4 * i + k));
    at.multiplyScalar(0.25);
    return { at: at.applyMatrix4(mesh.matrixWorld), half: v.fromBufferAttribute(p, 4 * i).applyMatrix4(mesh.matrixWorld).distanceTo(at) * Math.SQRT1_2 };
  });
}

/** The same for the arrow boards of the corners, one instance each. */
function boardsOf(world: Object3D): { at: Vector3; half: number }[] {
  const out: { at: Vector3; half: number }[] = [];
  world.traverse((o) => {
    if (!(o instanceof InstancedMesh) || o.name !== 'boards') return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      out.push({ at: new Vector3().setFromMatrixPosition(m).applyMatrix4(o.matrixWorld), half: BOARD / 2 });
    }
  });
  return out;
}

/** Whether the way to a point leads past everything the world calls solid. */
function airy(solid: NonNullable<SessionContext['world']['solidAt']>, from: Spot, x: number, y: number, z: number): boolean {
  const dx = x - from.x, dy = y - from.y, dz = z - from.z, d = Math.hypot(dx, dy, dz);
  for (let far = 0.7; far < d - 1.5; far += 0.7) if (solid(from.x + (dx * far) / d, from.y + (dy * far) / d, from.z + (dz * far) / d, 0)) return false;
  return true;
}

/**
 * Looks through the world as it is drawn: land, trees, rails and whatever else stands there. Signs stand on the same
 * line behind the rail as the tripods: one that is not in the way of the car itself can still fill half of the picture.
 * So can the arrow boards of a corner; on a dirt road the tripods stand right among them.
 */
export function sightLine(world: Object3D, loose = false): Sees {
  const ray = new Raycaster(), from = new Vector3(), dir = new Vector3(), aside = new Vector3(), above = new Vector3(), to = new Vector3(), signs = loose ? [...signsOf(world), ...boardsOf(world)] : signsOf(world);
  return (spot, x, y, z) => {
    from.set(spot.x, spot.y, spot.z);
    dir.set(x, y, z).sub(from);
    const d = dir.length();
    dir.divideScalar(d);
    aside.set(-dir.z, 0, dir.x).normalize();
    above.crossVectors(aside, dir);
    for (const { at, half } of signs) {
      to.subVectors(at, from);
      const ahead = to.dot(dir), share = ahead / d;
      if (ahead > 0 && share < FRONT && Math.abs(to.dot(aside)) < halfWide(d) * share + half && Math.abs(to.dot(above)) < halfHigh(d) * share + half) return false;
    }
    ray.set(from, dir);
    ray.near = 0.5;
    ray.far = d - 1.2;
    return ray.intersectObject(world, true).length === 0;
  };
}
