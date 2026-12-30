import { DoubleSide, Group, HemisphereLight, Mesh, MeshLambertMaterial, Vector3, type Camera, type Material, type WebGLRenderer } from 'three';
import type { RacingLine } from '../../../track/line';
import { makeFrame, type Track } from '../../../track/track';
import type { CarAtNight, Street, StreetLight } from '../../street';
import { buildBarriers, startLine } from '../barriers';
import { buildDecals } from '../decals';
import { TIME, withBakedSun, type Air } from '../materials';
import { buildRoad, type Bake } from '../road';
import { buildSigns } from '../signs';
import { Eye, followingSun, shadowMover, stageOf, sunDirection, type WorldView } from '../stage';
import { asphaltTexture, glossTexture, kerbTexture, vergeTexture } from '../textures';
import { cityAtlas } from './atlas';
import { Beams, litByCars } from './beams';
import { cityMaterials, mirrored, type Fabric } from './fabric';
import { buildBay, buildGround } from './ground';
import { buildHouses, buildSkyline, planHouses } from './houses';
import { Crowd, planLandmarks } from './landmarks';
import { ROADSIDE } from './layout';
import { buildLines, buildPoles, placeLamps } from './lighting';
import { WetMirror } from './mirror';
import { HAZE, makeEnvironment, makeMirror, makeSky } from './sky';
import { strollers } from './people';
import { Site } from './site';
import { bayWater, wetRoad } from './wet';
import { Wheel } from './wheel';

/** How much stronger the lamp that throws the shadow is than all other light where it shines alone. */
const LAMP_SHARE = 3.2;

/** Neon Bay: a city by the water at night, an hour after the rain. */
export function buildCity(track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  const group = new Group();
  group.name = 'world';
  const glowDir = sunDirection(track.data.sun.azimuth, track.data.sun.elevation);
  const air: Air = { sunDir: glowDir, fog: HAZE, grade: { dark: [0.90, 0.95, 1.16], light: [1.04, 1.0, 0.97] }, glare: 0, bloom: 0.05 };
  const T0 = performance.now(); let T1 = T0; const lap = (n: string): void => { const t = performance.now(); console.log('CITY', n, Math.round(t - T1)); T1 = t; };
  const environment = makeEnvironment(renderer, glowDir), sky = makeSky(renderer, glowDir), mirror = makeMirror(renderer, glowDir);

  lap('sky');
  // First everything that shines, then everything it shines on.
  const site = new Site(track), { lamps } = site;
  lap('site');
  const wheel = new Wheel(site), crowd = new Crowd(site), buildLandmarks = planLandmarks(site, crowd), poles = placeLamps(site), houses = planHouses(site);
  lap('plan');
  buildGround(site);
  lap('ground');
  buildHouses(site, houses);
  lap('houses');
  buildSkyline(site);
  lap('skyline');
  buildPoles(site, poles);
  buildLines(site);
  buildLandmarks();
  lap('landmarks');

  const beams = new Beams(), wet = new WetMirror(), materials = cityMaterials(cityAtlas(), beams.uniforms);
  lap('atlas');
  wheel.build(materials.wall, group, wet.scene);
  const put = (fabric: Fabric, name: string, ground: number): void => {
    if (fabric.empty) return;
    const mesh = new Mesh(fabric.build(), materials.wall);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    // Lines of sight are checked against `screens`.
    mesh.raycast = () => {};
    group.add(mesh);
    wet.scene.add(mirrored(mesh, materials.wallMirror, ground));
  };
  site.parts.forEach((f, i) => put(f, `city-${i}`, 6));
  put(site.downtown, 'downtown', 4);
  put(site.distant, 'skyline', 0);
  const halos = site.glows.build(materials.glow);
  group.add(halos, site.screens());
  wet.scene.add(mirrored(halos, materials.glowMirror, 0));

  lap('meshes');
  // A soft light from everywhere times the colour baked into the corners, and one lamp whose shadow moves around the car.
  const lamp = followingSun('#ffffff', 1);
  group.add(sky, lamp, lamp.target, new HemisphereLight('#ffffff', '#ffffff', Math.PI));
  const here = { r: 0, g: 0, b: 0, share: 0, lamp: null as (typeof lamps.all)[number] | null };
  const onRoad: Bake = (x, y, z) => {
    lamps.around(x, y, z, here);
    const [r, g, b] = lamps.on(x, y, z, 0, 1, 0), sun = 0.85 * here.share, k = 1 / (1 + LAMP_SHARE * sun);
    return { sun, r: r * k, g: g * k, b: b * k };
  };
  // The film of water makes paint as dark as the tarmac around it.
  const onPaint: Bake = (x, y, z, s) => {
    const { sun, r, g, b } = onRoad(x, y, z, s);
    return { sun, r: r * 0.6, g: g * 0.6, b: b * 0.6 };
  };
  // Fences stand upright: light from the road side reaches them, and no shadow of the lamp.
  const onFence: Bake = (x, y, z) => {
    lamps.around(x, y, z, here);
    return { sun: 0, r: here.r * 0.7, g: here.g * 0.7, b: here.b * 0.7 };
  };

  const gloss = glossTexture();
  const lit = <T extends Material>(m: T): T => litByCars(m, beams.uniforms);
  const lambert = (map: MeshLambertMaterial['map']): MeshLambertMaterial => lit(withBakedSun(new MeshLambertMaterial({ map, vertexColors: true })));
  const road = buildRoad(track, line, ROADSIDE, {
    asphalt: wetRoad(new MeshLambertMaterial({ map: asphaltTexture(), vertexColors: true }), gloss, mirror, wet.uniforms, beams.uniforms),
    kerb: lambert(kerbTexture()),
    verge: lambert(vergeTexture()),
  }, onRoad, () => 1);
  lap('road');
  const decals = buildDecals(track, line, ROADSIDE, onPaint), fences = buildBarriers(track, ROADSIDE, onFence);
  lap('decals, fences');
  const signs = buildSigns(track, ROADSIDE, () => 0, undefined, (x, y, z, nx, ny, nz) => lamps.on(x, y, z, nx, ny, nz));
  lap('signs');
  const fans = new Mesh(crowd.strip.build(), withBakedSun(new MeshLambertMaterial({ map: strollers(), vertexColors: true, alphaTest: 0.5, side: DoubleSide }), { crowd: true }));
  fans.name = 'crowd';
  fans.raycast = () => {};
  const zero = track.frameAt(0, makeFrame()), start = new Group();
  start.position.set(zero.x, zero.y, zero.z);
  start.rotation.y = Math.atan2(zero.tx, zero.tz);
  const chequers = startLine(zero.half), light = onRoad(zero.x, zero.y, zero.z, 0);
  chequers.material.color.setRGB(light.r, light.g, light.b);
  start.add(chequers);
  const done = new Set<Material>();
  for (const g of [decals, fences, signs, fans, start])
    g.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      // Only cars throw shadows here: the one lamp that has them follows the player.
      o.castShadow = false;
      const m = o.material as Material;
      if (done.has(m)) return;
      done.add(m);
      lit(m);
    });
  group.add(road, decals, fences, signs, fans, start, buildBay(bayWater(gloss, mirror, wet.uniforms)));

  lap('road and fences');
  // ------------------------------------------------------------------ cars

  let cars: CarAtNight[] = [];
  const street: Street = {
    meet(car, out: StreetLight) {
      cars.push({ ...car });
      lamps.around(car.x, car.y + 0.6, car.z, here);
      const { lamp: l, share } = here, k = 0.34 * (1 - 0.7 * share);
      out.around = [here.r * k, here.g * k, here.b * k];
      const e = l ? share * (here.r + here.g + here.b) * 0.24 : 0;
      out.lamp = l ? [e * l.colour[0], e * l.colour[1], e * l.colour[2]] : [0, 0, 0];
      out.row = [8, 6, 31, 1];
      out.rowColour = l ? [...l.colour] : [1, 0.7, 0.4];
    },
  };
  environment.userData.street = street;

  const lampDir = new Vector3(0.2, 0.97, 0).normalize(), want = new Vector3();
  let aim = shadowMover(lamp, lampDir);
  /** The lamp above the player: his shadow swings round as he passes under it. */
  const follow = (focus: Vector3): void => {
    lamps.around(focus.x, focus.y, focus.z, here);
    const { lamp: l, share } = here;
    if (l) {
      want.set(l.x - focus.x, l.y - focus.y, l.z - focus.z).normalize();
      if (want.y < 0.5) want.set(want.x, 0, want.z).normalize().multiplyScalar(0.866).setY(0.5);
      lampDir.copy(want);
      aim = shadowMover(lamp, lampDir);
    }
    lamp.shadow.intensity = Math.min(1, Math.max(0, (share - 0.30) / 0.25));
    lamp.intensity = (Math.PI * LAMP_SHARE) / lampDir.y;
  };

  const stage = stageOf(renderer, group, air), ahead = new Vector3();
  const eye = new Eye(track, () => 0, ({ s }) => 1.12 - 0.12 * track.tunnelAt(s));
  const reflect = (camera: Camera, width: number, height: number): void => {
    beams.render(renderer);
    wet.render(renderer, camera, width, height);
  };
  return {
    group, air, sunDir: glowDir, sky, environment,
    lightAt: () => 0.4,
    sunAt: () => 0,
    enter(scene) {
      stage.enter(scene);
      scene.userData.before = reflect;
      eye.scene = scene;
    },
    leave(scene) {
      stage.leave(scene);
      delete scene.userData.before;
      eye.scene = null;
    },
    update(focus, camera, dt) {
      TIME.value += dt;
      camera.getWorldDirection(ahead);
      eye.update(camera.position, ahead, dt);
      wheel.update(dt);
      follow(focus);
      aim(focus, ahead);
      beams.aim(cars, focus, ahead);
      wet.aim(cars);
      cars = [];
    },
  };
}
