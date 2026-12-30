import { DirectionalLight, FogExp2, Vector3, type Group, type Mesh, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer } from 'three';
import type { RacingLine } from '../../track/line';
import { makeFrame, type Track } from '../../track/track';
import { SHADOW_RANGE, type Air } from './materials';

/** Everything static around the cars, plus the light. */
export interface WorldView {
  readonly group: Group;
  /** Puts the world into the scene with its haze and light. One world is in at a time. */
  enter(scene: Scene): void;
  leave(scene: Scene): void;
  /** Haze, colour grade and glow; a scene that borrows the sky takes them along. */
  readonly air: Air;
  /** Unit vector towards the sun. */
  readonly sunDir: Vector3;
  /** The sky dome; other scenes may clone it. */
  readonly sky: Mesh;
  /** Prefiltered sky for reflections. */
  readonly environment: Texture;
  /** Settles when the last pictures that others paint beside the main thread have arrived. A world without it is complete at once. */
  readonly complete?: Promise<void>;
  /**
   * Call every frame with the point the shadows should be sharp around. `passed`: seconds that went by in the
   * world, fewer than `dt` in slow motion and none in a replay on hold. Eyes get used to the dark in `dt` all the same.
   */
  update(focus: Vector3, camera: PerspectiveCamera, dt: number, passed: number): void;
  /** Ambient level at a lap distance, 0..1: 1 outside, low inside tunnels. */
  lightAt(s: number): number;
  /** 0..1 visibility of the sun at a point: 0 behind a mountain or in a tunnel. */
  sunAt(x: number, y: number, z: number, s: number): number;
  /** Light of the lamps around a point, linear, for smoke. A world without it has only `lightAt` and the sun. */
  lampsAt?(x: number, y: number, z: number): readonly [number, number, number];
  /** 0..1 how wet the road is at a point: 0 dust, 1 a puddle. Wheels throw up spray instead of dust there. A world without it is dry. */
  dampAt?(x: number, z: number, s: number): number;
  /** True where a camera must not fly: inside of a building or closer than `room` to one. */
  solidAt?(x: number, y: number, z: number, room: number): boolean;
}

export type WorldBuilder = (track: Track, line: RacingLine, renderer: WebGLRenderer) => WorldView;

export const sunDirection = (azimuth: number, elevation: number): Vector3 => {
  const az = (azimuth * Math.PI) / 180, el = (elevation * Math.PI) / 180;
  return new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
};

/**
 * Near things first, so that land hidden behind them is not shaded. In steps of distance
 * and by material within a step: a change of material costs the CPU more than overdraw the GPU.
 */
const step = (z: number): number => (z < 45 ? 0 : z < 220 ? 1 : 2);
const nearFirst: Parameters<WebGLRenderer['setOpaqueSort']>[0] = (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || step(a.z) - step(b.z) || a.material.id - b.material.id || a.z - b.z || a.id - b.id;

/** What every world does to a scene when it comes and goes. */
export function stageOf(renderer: WebGLRenderer, group: Group, air: Air): Pick<WorldView, 'enter' | 'leave'> {
  const fog = new FogExp2('#000', air.fog.density);
  return {
    enter(scene) {
      renderer.setOpaqueSort(nearFirst);
      scene.background = null;
      scene.fog = fog;
      scene.userData.air = air;
      scene.add(group);
    },
    leave(scene) {
      scene.remove(group);
    },
  };
}

const SHADOW_MAP = 2048;

/** A light far away whose sharp shadows follow the player. */
export function followingSun(colour: string, intensity: number): DirectionalLight {
  const sun = new DirectionalLight(colour, intensity);
  sun.castShadow = true;
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -SHADOW_RANGE;
  cam.right = cam.top = SHADOW_RANGE;
  cam.near = 1;
  cam.far = 330;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 1.6;
  return sun;
}

/** Moves the shadow of a light from `dir` to where it is needed. In whole texels, otherwise shadow edges crawl. */
export function shadowMover(sun: DirectionalLight, dir: Vector3): (focus: Vector3, ahead: Vector3) => void {
  const right = new Vector3(0, 1, 0).cross(dir).normalize();
  const up = dir.clone().cross(right).normalize();
  const texel = (2 * SHADOW_RANGE) / SHADOW_MAP;
  const centre = new Vector3();
  return (focus, ahead) => {
    centre.copy(focus).addScaledVector(ahead, SHADOW_RANGE * 0.55);
    const a = Math.round(centre.dot(right) / texel) * texel, b = Math.round(centre.dot(up) / texel) * texel;
    centre.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(dir, focus.dot(dir));
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(dir, 170);
    sun.target.updateMatrixWorld();
  };
}

/** Where the camera is on the lap, and the exposure that follows the light there like an eye does. */
export class Eye {
  /** Lap distance of the camera and how much sun reaches it. */
  s = NaN;
  sun = 1;
  /** Where the exposure goes; null while another world is in. The post pipelines read `userData.exposure`. */
  scene: Scene | null = null;
  private value = 1;
  private readonly last = new Vector3(Infinity, 0, 0);
  private readonly f = makeFrame();

  /** `want`: the exposure for a direction of view, once `s` and `sun` are known. */
  constructor(
    private readonly track: Track,
    private readonly sunAt: WorldView['sunAt'],
    private readonly want: (eye: Eye, looking: Vector3) => number,
  ) {}

  update(at: Vector3, looking: Vector3, dt: number): void {
    const jump = !(this.last.distanceToSquared(at) < 1600);
    this.last.copy(at);
    this.track.project(at.x, at.z, jump ? NaN : this.s, this.f);
    this.s = this.f.s;
    this.sun = this.sunAt(at.x, at.y, at.z, this.s);
    const want = this.want(this, looking);
    // Eyes close faster than they open.
    this.value = jump ? want : this.value + (want - this.value) * (1 - Math.exp(-dt * (want < this.value ? 1.7 : 1.1)));
    if (this.scene) this.scene.userData.exposure = this.value;
  }
}
