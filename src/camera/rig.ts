import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { S, type CarState } from '../core/carstate';
import { clamp, wrapAngle } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { hoodEye } from './eyes';
import { Rough } from './rough';
import { shot } from './shot';

export const VIEWS = ['chase', 'hood'] as const;
export type View = (typeof VIEWS)[number];

const q = new Quaternion();
const fwd = new Vector3();
const up = new Vector3();
const pos = new Vector3();
const look = new Vector3();
const m = new Matrix4();
const WORLD_UP = new Vector3(0, 1, 0);

/**
 * How far above the roof the chase camera hangs, m. At roof height the car hides the road ahead of it: from 1.5 m
 * the tall ones covered 70 to 190 m. From here the middle of the road comes out from behind any car 13 m ahead.
 */
const OVER_ROOF = 0.6;

/** Follows a CarState, so it works the same for a live car and for a replay. */
export class CameraRig {
  view: View = 'chase';
  private yaw = 0;
  private pitch = 0;
  private height = 0;
  private lastSpeed = 0;
  private pull = 0;
  private fresh = true;
  private readonly rough = new Rough();

  constructor(readonly camera: PerspectiveCamera) {}

  cycle(): View {
    this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
    this.fresh = true;
    return this.view;
  }

  /** Skip smoothing on the next update, e.g. after a reset. */
  cut(): void {
    this.fresh = true;
  }

  /**
   * `dirt`: on a dirt track, whatever tyres the car came with. `raced`: seconds of the race in this frame;
   * a replay on hold must not shake.
   */
  update(state: CarState, spec: CarSpec, dt: number, dirt = spec.kit === 'gravel', raced = dt): void {
    const { camera } = this;
    if (shot.cut) this.fresh = true;
    shot.cut = false;
    if (shot.take) {
      shot.take(camera, dt);
      camera.updateProjectionMatrix();
      this.fresh = true;
      return;
    }
    q.set(state[S.qx], state[S.qy], state[S.qz], state[S.qw]);
    fwd.set(0, 0, 1).applyQuaternion(q);
    up.set(0, 1, 0).applyQuaternion(q);
    pos.set(state[S.x], state[S.y], state[S.z]);
    const speed = state[S.speed];
    if (this.fresh) {
      this.lastSpeed = speed;
      this.pull = 0;
      this.rough.cut();
    }
    const { rough } = this;
    if (dirt) rough.update(state, raced);
    const accel = dt > 0 ? (speed - this.lastSpeed) / dt : 0;
    this.lastSpeed = speed;
    this.pull += (clamp(accel, -10, 7) - this.pull) * Math.min(1, dt * 4);

    const heading = Math.atan2(fwd.x, fwd.z);
    if ((shot.view ?? this.view) === 'hood') {
      const [h, ahead] = hoodEye(spec);
      camera.position.copy(pos).addScaledVector(up, h).addScaledVector(fwd, ahead);
      look.copy(camera.position).add(fwd).addScaledVector(up, -0.02);
      m.lookAt(camera.position, look, up);
      camera.quaternion.setFromRotationMatrix(m);
      // The head of the driver trembles less than the car around it.
      if (rough.y || rough.roll) this.shake(0.5);
      camera.fov = 66 + clamp(speed * 0.12, 0, 7);
    } else {
      // Look between where the car points and where it goes, so slides are visible.
      const hs = Math.hypot(state[S.vx], state[S.vz]);
      let target = heading;
      if (hs > 4 && speed > 0) target += wrapAngle(Math.atan2(state[S.vx], state[S.vz]) - heading) * 0.55;
      const slope = Math.asin(clamp(fwd.y, -1, 1));
      if (this.fresh) {
        this.yaw = target;
        this.pitch = slope;
        this.height = pos.y;
      }
      this.yaw += wrapAngle(target - this.yaw) * (1 - Math.exp(-dt * 7.5));
      this.pitch += (slope - this.pitch) * (1 - Math.exp(-dt * 4));
      // In a jump the car leaves the camera behind and climbs in the picture.
      this.height += (pos.y - this.height) * (1 - Math.exp(-dt * (18 - 12.5 * rough.air)));
      const dist = 5.1 + clamp(speed * 0.012, 0, 0.8) + this.pull * 0.045;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      const base = this.height - spec.cgHeight;
      camera.position.set(pos.x - sy * dist, base + spec.body.height + (spec.lift ?? 0) + OVER_ROOF - Math.sin(this.pitch) * dist, pos.z - cy * dist);
      look.set(pos.x + sy * 4, base + 1 + Math.sin(this.pitch) * 4, pos.z + cy * 4);
      m.lookAt(camera.position, look, WORLD_UP);
      camera.quaternion.setFromRotationMatrix(m);
      if (rough.y || rough.roll) this.shake(1);
      camera.fov = 52 + clamp(speed * 0.2, 0, 13);
    }
    this.fresh = false;
    camera.updateProjectionMatrix();
  }

  /** Adds what the road does to the camera. */
  private shake(k: number): void {
    const { camera, rough } = this;
    camera.translateX(rough.x * k);
    camera.position.y += rough.y * k;
    camera.rotateZ(rough.roll * k);
  }
}
