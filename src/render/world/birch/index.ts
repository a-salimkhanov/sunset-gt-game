import { Color, DoubleSide, Group, HemisphereLight, MeshLambertMaterial, Vector3, type WebGLRenderer } from 'three';
import { lerp, makeRng } from '../../../core/math';
import type { RacingLine } from '../../../track/line';
import { makeFrame, type Track } from '../../../track/track';
import { buildBarriers } from '../barriers';
import { TIME, withBakedSun, type Air } from '../materials';
import { birds, type Flock } from '../pass/life';
import { buildSigns } from '../signs';
import { Eye, followingSun, shadowMover, stageOf, sunDirection, type WorldView } from '../stage';
import { buildBreath } from './breath';
import { buildFences } from './fences';
import type { Morning } from './flora';
import { buildForest } from './forest';
import { Covers, buildLand, buildRoadway } from './ground';
import { Hulls } from './hulls';
import { Kit } from './kit';
import { Land } from './land';
import { ROADSIDE, dampAt } from './layout';
import { buildPaint } from './paint';
import { Shade } from './shade';
import { HAZE, MIST, makeEnvironment, makeMirror, makeSky } from './sky';
import { Site } from './site';
import { makeSkin, soil } from './soil';
import { GRAVEL_M } from './textures';
import { growTufts } from './tufts';
import { waresTexture } from './wares';
import { buildWater } from './water';
import { plantWoods } from './woods';

/** Crows over the fields and the wood. */
const CROWS: readonly Flock[] = [[300, 62, -960, 60, 9], [80, 58, -640, 90, 11], [560, 46, -700, 70, 7], [330, 60, -260, 80, 8]];
const SUN = '#ffd49a', SUNLIGHT = 5.6, SKY = '#a9c0ea', EARTH = '#8a6a3e', SKYLIGHT = 1.9;
const linear = (colour: string, k: number): Vector3 => {
  const c = new Color(colour);
  return new Vector3(c.r, c.g, c.b).multiplyScalar(k);
};

/** Birch Hollow: a gravel lap through a golden birch wood, early on a cold autumn morning. */
export function buildBirch(track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  const group = new Group();
  group.name = 'world';
  const sunDir = sunDirection(track.data.sun.azimuth, track.data.sun.elevation);
  const air: Air = { sunDir, fog: HAZE, mist: MIST, grade: { dark: [0.90, 0.97, 1.13], light: [1.04, 1.0, 0.94] }, glare: 1, bloom: 0.07 };
  const environment = makeEnvironment(renderer, sunDir), sky = makeSky(renderer, sunDir);
  const sun = followingSun(SUN, SUNLIGHT);
  group.add(sky, sun, sun.target, new HemisphereLight(SKY, EARTH, SKYLIGHT));

  const land = new Land(track), shade = new Shade(track, land, sunDir), hulls = new Hulls(), covers = new Covers(track);
  const site = new Site(track, land, hulls, shade);
  const trees = plantWoods(track, land, shade, hulls);
  hulls.grow(trees);
  // What the lights above give a surface that three does not light, see flora.ts.
  const morning: Morning = { dir: sunDir, sun: linear(SUN, SUNLIGHT / Math.PI), sky: linear(SKY, SKYLIGHT / Math.PI), earth: linear(EARTH, SKYLIGHT / Math.PI) };
  const forest = buildForest(trees, growTufts(track, land, shade, hulls), morning, renderer);
  const mirror = makeMirror(renderer, sunDir), skin = makeSkin(renderer, shade, sunDir, mirror);
  const kit = new Kit((x, z, up) => shade.sunAt(x, z, up)), crowd = site.build(kit);
  buildFences(track, land, kit, shade);
  const wares = withBakedSun(new MeshLambertMaterial({ map: waresTexture(), vertexColors: true, alphaTest: 0.5, side: DoubleSide }));
  const openSun = (x: number, _y: number, z: number): number => shade.sunAt(x, z, 1.5), breath = buildBreath(track, land, shade, morning, site.smoke);
  group.add(buildRoadway(track, line, land, covers, soil(skin, true), 1 / GRAVEL_M), buildLand(track, land, covers, soil(skin, false), 1 / GRAVEL_M), forest.group,
    kit.build(wares), crowd, buildWater(land, skin.noise, mirror, morning), buildPaint(track, shade), breath.group, birds(makeRng(88), CROWS),
    buildBarriers(track, ROADSIDE, (x, _y, z) => ({ sun: shade.sunAt(x, z, 1.5), r: 1, g: 1, b: 1 })), buildSigns(track, ROADSIDE, openSun));

  const f = makeFrame();
  const sunAt = (x: number, y: number, z: number, s: number): number => shade.sunAt(x, z, Math.max(0, y - track.frameAt(s, f).y));
  const stage = stageOf(renderer, group, air), aim = shadowMover(sun, sunDir), ahead = new Vector3();
  const eye = new Eye(track, sunAt, ({ sun: seen }, looking) => lerp(1.12, 1, seen) - 0.10 * Math.max(0, looking.dot(sunDir)) ** 6 * seen);
  return {
    group, air, sunDir, sky, environment, lightAt: () => 1, sunAt,
    solidAt: (x, y, z, room) => hulls.solid(x, y, z, room),
    // The dark patches the ground is painted with.
    dampAt: (_x, _z, s) => dampAt(track, s),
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
      camera.getWorldDirection(ahead);
      eye.update(camera.position, ahead, dt);
      forest.update(camera.position);
      breath.update(camera.position, focus, passed);
      aim(focus, ahead);
    },
  };
}
