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
import { cityRooms, citySkins } from './atlas';
import { Beams, litByCars } from './beams';
import { cityMaterials, mirrored, reflection, type Fabric } from './fabric';
import { buildBay, buildGround } from './ground';
import { buildHouses, buildSkyline, planHouses } from './houses';
import { Crowd, planLandmarks } from './landmarks';
import { ROADSIDE } from './layout';
import { buildLines, buildPoles, placeLamps } from './lighting';
import { WetMirror } from './mirror';
import { Movers } from './movers';
import type { Around } from './lamps';
import { searchlights } from './searchlights';
import { HAZE, makeEnvironment, makeMirror, makeSky } from './sky';
import { buildParapet } from './parapet';
import { strollers } from './people';
import { Site } from './site';
import { bayWater, wetRoad } from './wet';
import { Wheel } from './wheel';

/** How much stronger the lamp that throws the shadow is than all other light where it shines alone. */
const LAMP_SHARE = 3.2;

/** Neon Bay: a city by the water at night, an hour after the rain. */
export function buildCity(track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  // Painted by a worker, so it is asked for before anything else.
  const { rooms, painted } = cityRooms(), group = new Group();
  group.name = 'world';
  const glowDir = sunDirection(track.data.sun.azimuth, track.data.sun.elevation);
  const air: Air = { sunDir: glowDir, fog: HAZE, grade: { dark: [0.90, 0.95, 1.16], light: [1.04, 1.0, 0.97] }, glare: 0, bloom: 0.05 };
  const environment = makeEnvironment(renderer, glowDir), sky = makeSky(renderer, glowDir), mirror = makeMirror(renderer, glowDir);

  // First everything that shines, then everything it shines on.
  const site = new Site(track), { lamps } = site;
  const wheel = new Wheel(site), movers = new Movers(site), crowd = new Crowd(site), buildLandmarks = planLandmarks(site, crowd), poles = placeLamps(site), houses = planHouses(site);
  buildGround(site);
  buildHouses(site, houses);
  buildSkyline(site);
  buildPoles(site, poles);
  buildLines(site);
  buildLandmarks();

  const beams = new Beams(), wet = new WetMirror(), materials = cityMaterials({ skins: citySkins(), rooms }, beams.uniforms);
  wheel.build(materials.wall, group, wet.scene);
  movers.build(materials.wall, materials.glow, materials.glowMirror, group, wet.scene);
  const put = (fabric: Fabric, name: string, ground: number | null): void => {
    if (fabric.empty) return;
    const mesh = new Mesh(fabric.build(), materials.wall);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    // Lines of sight are checked against `screens`.
    mesh.raycast = () => {};
    group.add(mesh);
    if (ground !== null) wet.scene.add(mirrored(mesh, materials.wallMirror, ground, reflection(mesh.geometry)));
  };
  site.parts.forEach((f, i) => put(f, `city-${i}`, 6));
  buildParapet(site).forEach((f, i) => put(f, `wall-${i}`, null));
  put(site.downtown, 'downtown', 4);
  put(site.distant, 'skyline', 0);
  const halos = site.glows.build(materials.glow);
  group.add(halos, searchlights(site), site.screens());
  wet.scene.add(mirrored(halos, materials.glowMirror, 0));

  // A soft light from everywhere times the colour baked into the corners, and one lamp whose shadow moves around the car.
  const lamp = followingSun('#ffffff', 1);
  group.add(sky, lamp, lamp.target, new HemisphereLight('#ffffff', '#ffffff', Math.PI));
  const here: Around = { r: 0, g: 0, b: 0, share: 0, lamp: null, row: null };
  const onRoad: Bake = (x, y, z) => {
    lamps.ground(x, y, z, here);
    const sun = 0.85 * here.share, k = 1 / (1 + LAMP_SHARE * sun);
    return { sun, r: here.r * k, g: here.g * k, b: here.b * k };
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
  const lit = <T extends Material>(m: T, upright = false): T => litByCars(m, beams.uniforms, upright);
  const lambert = (map: MeshLambertMaterial['map']): MeshLambertMaterial => lit(withBakedSun(new MeshLambertMaterial({ map, vertexColors: true })));
  const road = buildRoad(track, line, ROADSIDE, {
    asphalt: wetRoad(new MeshLambertMaterial({ map: asphaltTexture(), vertexColors: true }), gloss, mirror, wet.uniforms, beams.uniforms),
    kerb: lambert(kerbTexture()),
    verge: lambert(vergeTexture()),
  }, onRoad, () => 1);
  const decals = buildDecals(track, line, ROADSIDE, onPaint), fences = buildBarriers(track, ROADSIDE, onFence);
  const signs = buildSigns(track, ROADSIDE, () => 0, undefined, (x, y, z, nx, ny, nz) => lamps.on(x, y, z, nx, ny, nz));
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
      lit(m, g !== decals && g !== start);
    });
  group.add(road, decals, fences, signs, fans, start, buildBay(bayWater(gloss, mirror, wet.uniforms)));

  // ------------------------------------------------------------------ cars

  /** Cars of the frame being put together, and of the one before: that is who shines on whom. */
  let cars: CarAtNight[] = [], before: CarAtNight[] = [];
  const street: Street = {
    meet(car, out: StreetLight) {
      // The cars come in the same order every frame. A car's own place of the frame before is not somebody behind it:
      // at speed, after a lost frame or in a recording that is being wound it lies metres back.
      const self = cars.push({ ...car }) - 1;
      lamps.around(car.x, car.y + 0.6, car.z, here);
      const { lamp: l, row, share } = here, k = 0.34 * (1 - 0.7 * share), e = l ? share * (here.r + here.g + here.b) * 0.24 : 0;
      let beam = 0;
      for (let i = 0; i < before.length; i++) {
        if (i === self) continue;
        const o = before[i], dx = car.x - o.x, dz = car.z - o.z, d = Math.hypot(dx, dz);
        if (d < 2 || d > 45) continue;
        const facing = (dx * o.dirX + dz * o.dirZ) / d;
        if (facing > 0.93) beam += ((facing - 0.93) / 0.07) * Math.exp(-d / 14);
      }
      beam = Math.min(0.5, beam * 0.55);
      out.around[0] = here.r * k + beam;
      out.around[1] = here.g * k + beam * 0.89;
      out.around[2] = here.b * k + beam * 0.72;
      for (let c = 0; c < 3; c++) {
        out.lamp[c] = l ? e * l.colour[c] : 0;
        out.rowColour[c] = row ? row.colour[c] : 0;
      }
      // The paint mirrors the row of lamps the car passes, each one at the moment it is overhead.
      if (row) {
        const dx = row.x - car.x, dz = row.z - car.z, step = row.step ?? 30;
        out.row[0] = Math.max(2, row.y - car.y - 1);
        out.row[1] = Math.min(11, Math.max(1.5, Math.abs(dx * car.dirZ - dz * car.dirX)));
        out.row[2] = step;
        out.phase = step / 2 - (dx * car.dirX + dz * car.dirZ);
      }
      out.row[3] = 1;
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

  const smoke: [number, number, number] = [0, 0, 0];
  const stage = stageOf(renderer, group, air), ahead = new Vector3();
  /** When the player came to the city: the first trains are due when he reaches the embankment. */
  let since = TIME.value;
  const eye = new Eye(track, () => 0, ({ s }) => 1.12 - 0.12 * track.tunnelAt(s));
  const reflect = (camera: Camera, width: number, height: number): void => {
    beams.render(renderer);
    wet.render(renderer, camera, width, height);
  };
  return {
    group, air, sunDir: glowDir, sky, environment, complete: painted,
    lightAt: () => 0.4,
    sunAt: () => 0,
    lampsAt(x, y, z) {
      lamps.around(x, y, z, here);
      smoke[0] = Math.min(1.1, here.r * 0.4);
      smoke[1] = Math.min(1.1, here.g * 0.4);
      smoke[2] = Math.min(1.1, here.b * 0.4);
      return smoke;
    },
    solidAt: (x, y, z, room) => site.blocked(x, y, z, room),
    enter(scene) {
      stage.enter(scene);
      since = TIME.value;
      scene.userData.before = reflect;
      eye.scene = scene;
    },
    leave(scene) {
      stage.leave(scene);
      delete scene.userData.before;
      eye.scene = null;
    },
    update(focus, camera, dt, passed) {
      // The one clock of the city: water, crowd, signs and lights read it in their shaders, wheel, trains, boats and the airliner here.
      TIME.value += passed;
      const now = TIME.value - since;
      camera.getWorldDirection(ahead);
      eye.update(camera.position, ahead, dt);
      wheel.turn(now);
      movers.move(now);
      follow(focus);
      aim(focus, ahead);
      beams.aim(cars, focus, ahead);
      wet.aim(cars);
      [before, cars] = [cars, before];
      cars.length = 0;
    },
  };
}
