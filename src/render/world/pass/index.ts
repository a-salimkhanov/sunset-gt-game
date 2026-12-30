import { BufferAttribute, Color, DoubleSide, Group, HemisphereLight, Mesh, MeshLambertMaterial, PlaneGeometry, Vector3, type ShaderMaterial, type Texture, type WebGLRenderer } from 'three';
import { lerp, smoothstep } from '../../../core/math';
import type { RacingLine } from '../../../track/line';
import type { Track } from '../../../track/track';
import { buildBarriers, buildGantry } from '../barriers';
import { buildDecals } from '../decals';
import { TIME, withBakedSun, type Air } from '../materials';
import { buildRoad, type Bake } from '../road';
import { buildSigns } from '../signs';
import { Eye, followingSun, shadowMover, stageOf, sunDirection, type WorldView } from '../stage';
import { asphaltTexture, glossTexture, kerbTexture, vergeTexture } from '../textures';
import { LAMP_COLOUR, lampLight } from '../tunnel';
import { buildLake } from './lake';
import { buildLandmarks } from './landmarks';
import { ROADSIDE } from './layout';
import { buildLife } from './life';
import { buildScatter } from './scatter';
import { buildScenery } from './scenery';
import { HAZE, makeEnvironment, makeMirror, makeSky } from './sky';
import { HeightGrid, Terrain, noise2 } from './terrain';

/** Ambient inside a tunnel relative to the open road. */
const TUNNEL_AMBIENT = 0.2;

/** Amber Pass: mountains, a lake and the last sun of an autumn evening. */
export function buildPass(track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  const group = new Group();
  group.name = 'world';
  const sunDir = sunDirection(track.data.sun.azimuth, track.data.sun.elevation);
  const air: Air = { sunDir, fog: HAZE, grade: { dark: [0.90, 0.93, 1.17], light: [1.05, 1.0, 0.92] }, glare: 1, bloom: 0.075 };
  const environment = makeEnvironment(renderer, sunDir);
  const sky = makeSky(renderer, sunDir);
  const sun = followingSun('#ffa860', 5.2);
  group.add(sky, sun, sun.target, new HemisphereLight('#a3a8cc', '#80604a', 2.1));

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
  const life = buildLife(track, sunDir);
  group.add(
    buildRoad(track, line, ROADSIDE, {
      asphalt: withBakedSun(new MeshLambertMaterial({ map: asphaltTexture(), vertexColors: true }), { gloss: { mask: gloss, mirror: makeMirror(renderer, sunDir) } }),
      kerb: withBakedSun(new MeshLambertMaterial({ map: kerbTexture(), vertexColors: true })),
      verge: withBakedSun(new MeshLambertMaterial({ map: vergeTexture(), vertexColors: true })),
    }, bake, skyAhead),
    terrain.build(withBakedSun(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), openSun),
    buildDecals(track, line, ROADSIDE, bake),
    buildBarriers(track, ROADSIDE, bake),
    buildGantry(track, bake),
    buildSigns(track, ROADSIDE, openSun, (kit) => buildLandmarks(track, terrain, openSun, kit)),
    scatter.group,
    scenery.group,
    life.group,
    buildLake(track, terrain, openSun, (sky.material as ShaderMaterial).uniforms.map.value as Texture, gloss, sunDir),
    horizon(sunDir),
  );

  const stage = stageOf(renderer, group, air);
  const aim = shadowMover(sun, sunDir);
  const ahead = new Vector3();
  // The tunnel opens up slowly, and the way out is blinding for a moment.
  const eye = new Eye(track, sunAt, ({ s, sun: seen }, looking) => {
    const glare = Math.max(0, looking.dot(sunDir)) ** 6 * seen;
    return lerp(lerp(1.16, 1, seen) - 0.14 * glare, 2.1, track.tunnelAt(s));
  });
  return {
    group, air, sunDir, sky, environment, lightAt, sunAt,
    enter(scene) {
      stage.enter(scene);
      eye.scene = scene;
    },
    leave(scene) {
      stage.leave(scene);
      eye.scene = null;
    },
    update(focus, camera, dt, passed) {
      TIME.value += passed;
      scatter.update(camera.position);
      camera.getWorldDirection(ahead);
      eye.update(camera.position, ahead, dt);
      scenery.update();
      life.update(eye.sun, eye.s);
      aim(focus, ahead);
    },
  };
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
