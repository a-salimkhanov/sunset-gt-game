import {
  BufferAttribute, CircleGeometry, Color, DirectionalLight, DoubleSide, FogExp2, Group, HemisphereLight, Mesh, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, Scene, Vector3,
  type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';
import type { RacingLine } from '../../track/line';
import { lerp } from '../../core/math';
import { makeFrame, type Track } from '../../track/track';
import { buildBarriers } from './barriers';
import { SHADOW_RANGE, TIME, patchShaders, withBakedSun } from './materials';
import { buildRoad, type Bake } from './road';
import { buildScatter } from './scatter';
import { makeEnvironment, makeSky } from './sky';
import { HeightGrid, Terrain, WATER_Y, noise2 } from './terrain';
import { asphaltTexture, kerbTexture, vergeTexture } from './textures';

/** Everything static around the cars, plus the light. */
export interface WorldView {
  readonly group: Group;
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
const TUNNEL_AMBIENT = 0.3;

export const sunDirection = (azimuth: number, elevation: number): Vector3 => {
  const az = (azimuth * Math.PI) / 180, el = (elevation * Math.PI) / 180;
  return new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
};

export function buildWorld(scene: Scene, track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  const group = new Group();
  group.name = 'world';
  const sunDir = sunDirection(track.data.sun.azimuth, track.data.sun.elevation);
  patchShaders(sunDir);
  const environment = makeEnvironment(renderer, sunDir);

  scene.background = null;
  scene.fog = new FogExp2('#000', 0.00072);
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
  const lightAt = (s: number): number => 1 - (1 - TUNNEL_AMBIENT) * track.tunnelAt(s);
  const sunAt = (x: number, y: number, z: number, s: number): number => {
    const t = track.tunnelAt(s);
    return t >= 1 ? 0 : grid.sunVisibility(x, y, z, sunDir) * (1 - t);
  };
  const bake: Bake = (x, y, z, s) => ({ sun: sunAt(x, y, z, s), ambient: lightAt(s) });

  const scatter = buildScatter(track, terrain, (x, y, z) => grid.sunVisibility(x, y, z, sunDir));
  group.add(
    buildRoad(track, line, {
      asphalt: withBakedSun(new MeshStandardMaterial({ map: asphaltTexture(), vertexColors: true, roughness: 0.72, envMap: environment, envMapIntensity: 0.35 })),
      kerb: withBakedSun(new MeshLambertMaterial({ map: kerbTexture(), vertexColors: true })),
      verge: withBakedSun(new MeshLambertMaterial({ map: vergeTexture(), vertexColors: true })),
    }, bake),
    terrain.build(withBakedSun(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), (x, y, z) => grid.sunVisibility(x, y, z, sunDir)),
    buildBarriers(track, bake),
    scatter.group,
    lake(environment),
    horizon(sunDir),
  );
  scene.add(group);

  // The shadow frustum moves in whole texels, otherwise shadow edges crawl.
  const right = new Vector3(0, 1, 0).cross(sunDir).normalize();
  const up = sunDir.clone().cross(right).normalize();
  const texel = (2 * SHADOW_RANGE) / 2048;
  const ahead = new Vector3(), centre = new Vector3();
  const eye = new EyeAdaptation(scene, track, sunDir, sunAt);
  return {
    group, sunDir, sky, environment, lightAt, sunAt,
    update(focus, camera, dt) {
      TIME.value += dt;
      scatter.update(camera.position);
      camera.getWorldDirection(ahead);
      eye.update(camera.position, ahead, dt);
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
  private value = 1;
  private s = NaN;
  private readonly last = new Vector3(Infinity, 0, 0);
  private readonly f = makeFrame();

  constructor(
    private readonly scene: Scene,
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
    const sun = this.sunAt(at.x, at.y, at.z, this.s);
    const glare = Math.max(0, looking.dot(this.sunDir)) ** 6 * sun;
    const want = lerp(lerp(1.16, 1, sun) - 0.14 * glare, 2.1, tunnel);
    // Eyes close faster than they open.
    this.value = jump ? want : this.value + (want - this.value) * (1 - Math.exp(-dt * (want < this.value ? 1.7 : 1.1)));
    this.scene.userData.exposure = this.value;
  }
}

/** Flat water in the valley: mostly a mirror for the sunset. */
function lake(environment: Texture): Mesh {
  const water = new Mesh(
    new CircleGeometry(5200, 48),
    new MeshStandardMaterial({ color: '#1c2436', roughness: 0.16, metalness: 0.55, envMap: environment, envMapIntensity: 0.9 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.matrixAutoUpdate = false;
  water.updateMatrix();
  water.name = 'lake';
  return water;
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
