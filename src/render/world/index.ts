import {
  BufferAttribute, Color, DirectionalLight, DoubleSide, FogExp2, Group, HemisphereLight, Mesh, MeshLambertMaterial, PlaneGeometry, Scene, Vector3,
  type PerspectiveCamera, type ShaderMaterial, type Texture, type WebGLRenderer,
} from 'three';
import type { RacingLine } from '../../track/line';
import { lerp, smoothstep } from '../../core/math';
import { makeFrame, type Track } from '../../track/track';
import { buildBarriers } from './barriers';
import { buildDecals } from './decals';
import { buildLife } from './life';
import { SHADOW_RANGE, TIME, patchShaders, withBakedSun } from './materials';
import { buildRoad, type Bake } from './road';
import { buildScatter } from './scatter';
import { buildScenery } from './scenery';
import { buildSigns } from './signs';
import { makeEnvironment, makeMirror, makeSky } from './sky';
import { HeightGrid, Terrain, noise2 } from './terrain';
import { asphaltTexture, glossTexture, kerbTexture, vergeTexture } from './textures';
import { LAMP_COLOUR, lampLight } from './tunnel';
import { buildLake } from './water';

/** Everything static around the cars, plus the light. */
export interface WorldView {
  readonly group: Group;
  /** Puts the world into the scene with its fog and light. One world is in at a time. */
  enter(scene: Scene): void;
  leave(scene: Scene): void;
  /** Unit vector towards the sun. */
  readonly sunDir: Vector3;
  /** The sky dome; other scenes may clone it. */
  readonly sky: Mesh;
  /** Prefiltered sky for reflections. */
  readonly environment: Texture;
  /** Call every frame with the point the shadows should be sharp around. */
  update(focus: Vector3, camera: PerspectiveCamera, dt: number): void;
  /** Ambient level at a lap distance, 0..1: 1 outside, low inside tunnels. */
  lightAt(s: number): number;
  /** 0..1 visibility of the sun at a point: 0 behind a mountain or in a tunnel. */
  sunAt(x: number, y: number, z: number, s: number): number;
}

/** Ambient inside a tunnel relative to the open road. */
const TUNNEL_AMBIENT = 0.2;

export const sunDirection = (azimuth: number, elevation: number): Vector3 => {
  const az = (azimuth * Math.PI) / 180, el = (elevation * Math.PI) / 180;
  return new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
};

/** Builds what stands around a track. It stays out of sight until `enter`. */
export function buildWorld(track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  const group = new Group();
  group.name = 'world';
  const sunDir = sunDirection(track.data.sun.azimuth, track.data.sun.elevation);
  patchShaders(sunDir);
  const environment = makeEnvironment(renderer, sunDir);

  // Near things first, so that land hidden behind them is not shaded. In steps of distance
  // and by material within a step: a change of material costs the CPU more than overdraw the GPU.
  const step = (z: number): number => (z < 45 ? 0 : z < 220 ? 1 : 2);
  const nearFirst: Parameters<WebGLRenderer['setOpaqueSort']>[0] = (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || step(a.z) - step(b.z) || a.material.id - b.material.id || a.z - b.z || a.id - b.id;
  const fog = new FogExp2('#000', 0.00072);
  const sky = makeSky(renderer, sunDir);
  group.add(sky);

  const sun = new DirectionalLight('#ffa860', 5.2);
  sun.castShadow = true;
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -SHADOW_RANGE;
  cam.right = cam.top = SHADOW_RANGE;
  cam.near = 1;
  cam.far = 330;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 1.6;
  group.add(sun, sun.target, new HemisphereLight('#a3a8cc', '#80604a', 2.1));

  const terrain = new Terrain(track);
  const grid = new HeightGrid(terrain);
  // Reflections on cars flare up under every pair of lamps.
  const lightAt = (s: number): number => {
    const t = track.tunnelAt(s);
    return t > 0 ? 1 - t * (1 - TUNNEL_AMBIENT - 0.5 * lampLight(track, s)) : 1;
  };
  const sunAt = (x: number, y: number, z: number, s: number): number => {
    const t = track.tunnelAt(s);
    return t >= 1 ? 0 : grid.sunVisibility(x, y, z, sunDir) * (1 - t);
  };
  const bake: Bake = (x, y, z, s) => {
    const t = track.tunnelAt(s);
    const day = 1 - (1 - TUNNEL_AMBIENT) * t;
    const lamp = t > 0 ? lampLight(track, s) * t * 1.25 : 0;
    return { sun: sunAt(x, y, z, s), r: day + lamp * LAMP_COLOUR[0], g: day + lamp * LAMP_COLOUR[1], b: day + lamp * LAMP_COLOUR[2] };
  };
  // A road mirrors what stands ahead of it: hills down the road take the shine away.
  const skyAhead = (x: number, y: number, z: number, tx: number, tz: number): number => {
    let steepest = 0;
    for (let d = 40; d < 420; d += 20) steepest = Math.max(steepest, (grid.at(x + tx * d, z + tz * d) - y) / d);
    return 1 - 0.75 * smoothstep(0.06, 0.34, steepest);
  };

  const gloss = glossTexture();
  const openSun = (x: number, y: number, z: number): number => grid.sunVisibility(x, y, z, sunDir);
  const scatter = buildScatter(track, terrain, openSun);
  const scenery = buildScenery(track, terrain, openSun);
  const life = buildLife(track);
  group.add(
    buildRoad(track, line, {
      asphalt: withBakedSun(new MeshLambertMaterial({ map: asphaltTexture(), vertexColors: true }), { gloss: { mask: gloss, mirror: makeMirror(renderer, sunDir) } }),
      kerb: withBakedSun(new MeshLambertMaterial({ map: kerbTexture(), vertexColors: true })),
      verge: withBakedSun(new MeshLambertMaterial({ map: vergeTexture(), vertexColors: true })),
    }, bake, skyAhead),
    terrain.build(withBakedSun(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), openSun),
    buildDecals(track, line, bake),
    buildBarriers(track, bake),
    buildSigns(track, terrain, openSun),
    scatter.group,
    scenery.group,
    life.group,
    buildLake(track, terrain, openSun, (sky.material as ShaderMaterial).uniforms.map.value as Texture, gloss),
    horizon(sunDir),
  );

  // The shadow frustum moves in whole texels, otherwise shadow edges crawl.
  const right = new Vector3(0, 1, 0).cross(sunDir).normalize();
  const up = sunDir.clone().cross(right).normalize();
  const texel = (2 * SHADOW_RANGE) / 2048;
  const ahead = new Vector3(), centre = new Vector3();
  const eye = new EyeAdaptation(track, sunDir, sunAt);
  return {
    group, sunDir, sky, environment, lightAt, sunAt,
    enter(scene) {
      patchShaders(sunDir);
      renderer.setOpaqueSort(nearFirst);
      scene.background = null;
      scene.fog = fog;
      scene.add(group);
      eye.scene = scene;
    },
    leave(scene) {
      scene.remove(group);
      eye.scene = null;
    },
    update(focus, camera, dt) {
      TIME.value += dt;
      scatter.update(camera.position);
      camera.getWorldDirection(ahead);
      eye.update(camera.position, ahead, dt);
      scenery.update();
      life.update(eye.sun, eye.s);
      centre.copy(focus).addScaledVector(ahead, SHADOW_RANGE * 0.55);
      const a = Math.round(centre.dot(right) / texel) * texel, b = Math.round(centre.dot(up) / texel) * texel;
      centre.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(sunDir, focus.dot(sunDir));
      sun.target.position.copy(centre);
      sun.position.copy(centre).addScaledVector(sunDir, 170);
      sun.target.updateMatrixWorld();
    },
  };
}

/**
 * Exposure that follows the light like an eye does: the tunnel opens up slowly, and the
 * way out is blinding for a moment. The post pipelines read `scene.userData.exposure`.
 */
class EyeAdaptation {
  /** Lap distance of the camera and how much sun reaches it. */
  s = NaN;
  sun = 1;
  /** Where the exposure goes; null while another world is in. */
  scene: Scene | null = null;
  private value = 1;
  private readonly last = new Vector3(Infinity, 0, 0);
  private readonly f = makeFrame();

  constructor(
    private readonly track: Track,
    private readonly sunDir: Vector3,
    private readonly sunAt: (x: number, y: number, z: number, s: number) => number,
  ) {}

  update(at: Vector3, looking: Vector3, dt: number): void {
    const jump = !(this.last.distanceToSquared(at) < 1600);
    this.last.copy(at);
    this.track.project(at.x, at.z, jump ? NaN : this.s, this.f);
    this.s = this.f.s;
    const tunnel = this.track.tunnelAt(this.s);
    const sun = (this.sun = this.sunAt(at.x, at.y, at.z, this.s));
    const glare = Math.max(0, looking.dot(this.sunDir)) ** 6 * sun;
    const want = lerp(lerp(1.16, 1, sun) - 0.14 * glare, 2.1, tunnel);
    // Eyes close faster than they open.
    this.value = jump ? want : this.value + (want - this.value) * (1 - Math.exp(-dt * (want < this.value ? 1.7 : 1.1)));
    if (this.scene) this.scene.userData.exposure = this.value;
  }
}

/** Two rings of distant ridges that the fog turns into silhouettes. */
function horizon(sunDir: Vector3): Group {
  const group = new Group();
  for (const [radius, height, seed] of [[1900, 210, 31], [3000, 390, 32]] as const) {
    const n = 200;
    const g = new PlaneGeometry(1, 1, n, 1);
    const p = g.getAttribute('position') as BufferAttribute;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.sin(a), z = Math.cos(a);
      // Lower towards the sun so it sets behind a gap.
      const open = Math.max(0, x * sunDir.x + z * sunDir.z);
      const w = i === n ? 0 : i;
      const r = 0.35 + 0.65 * noise2(w / 5.5, seed, seed) + 0.25 * noise2(w / 1.7, seed, seed + 1);
      p.setXYZ(i, x * radius, height * r * (1 - 0.62 * open ** 3), z * radius);
      p.setXYZ(i + n + 1, x * radius, -60, z * radius);
    }
    g.computeVertexNormals();
    const mesh = new Mesh(g, new MeshLambertMaterial({ color: new Color('#3b3440'), side: DoubleSide }));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}
