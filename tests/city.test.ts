import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/ai/autopilot';
import { createRivals } from '../src/ai/rivals';
import { CARS, carById } from '../src/data/cars';
import { TRACKS } from '../src/data/tracks';
import { Session } from '../src/game/session';
import { Skin } from '../src/render/world/city/atlas';
import { Beams } from '../src/render/world/city/beams';
import { APART, planHouses } from '../src/render/world/city/houses';
import { Crowd, planLandmarks } from '../src/render/world/city/landmarks';
import { TUNNEL, inside } from '../src/render/world/city/layout';
import { placeLamps } from '../src/render/world/city/lighting';
import type { Around } from '../src/render/world/city/lamps';
import { Fabric, mirrored, reflection, roomReach, wholeWindows } from '../src/render/world/city/fabric';
import { Movers } from '../src/render/world/city/movers';
import { Site } from '../src/render/world/city/site';
import { RacingLine } from '../src/track/line';
import { Track, makeFrame } from '../src/track/track';

const track = new Track(TRACKS.find((t) => t.id === 'neon-bay')!);

/** What a city planner can get wrong without anybody seeing it for a while. No browser needed: only the plan is made. */
describe('Neon Bay', () => {
  const site = new Site(track);
  // In the order of `buildCity`: the viaduct is there before the houses.
  const movers = new Movers(site);
  const viaduct = site.hulls.length;
  planLandmarks(site, new Crowd(site));
  placeLamps(site);
  const houses = planHouses(site);

  it('nothing solid stands between the fences', () => {
    expect(houses.length).toBeGreaterThan(80);
    for (let s = 0; s < track.length; s += 3) {
      const f = track.frameAt(s, makeFrame());
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const l = f.barrierRight + (f.barrierLeft - f.barrierRight) * k;
        for (const up of [0.5, 2.5, 4.5]) expect(site.blocked(f.x + f.lx * l, f.y + up, f.z + f.lz * l, 0), `s ${s}, lateral ${l.toFixed(1)}, ${up} m up`).toBe(false);
      }
    }
  });

  it('the viaduct leaves room for the road, and houses leave room for the viaduct', () => {
    const line = site.hulls.slice(0, viaduct);
    expect(line.length).toBeGreaterThan(60);
    for (const h of line) {
      const { d, s } = site.nearest(h.x, h.z), f = track.frameAt(s, makeFrame());
      // Everything of it over the road is a deck, high enough for the arms of the street lamps.
      if (d < 11 + Math.max(h.w, h.d) / 2) expect(h.y0, `over the road at s ${s.toFixed(0)}`).toBeGreaterThan(f.y + 6.5);
    }
    for (const o of houses) for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0]]) {
      const x = o.x + u * o.w * Math.cos(o.yaw) + v * o.d * Math.sin(o.yaw), z = o.z - u * o.w * Math.sin(o.yaw) + v * o.d * Math.cos(o.yaw);
      for (const h of line) {
        const dx = x - h.x, dz = z - h.z;
        expect(Math.abs(dx * h.cos - dz * h.sin) < h.w / 2 && Math.abs(dx * h.sin + dz * h.cos) < h.d / 2, `house at s ${o.s.toFixed(0)}`).toBe(false);
      }
    }
  });

  it('the airliner comes and goes without a flash, and its belly lamp blinks', () => {
    const plain = new MeshBasicMaterial() as unknown as ShaderMaterial;
    movers.build(plain, plain, plain, new Group(), new Scene());
    const { plane } = movers as unknown as { plane: Mesh }, light = plane.geometry.getAttribute('light');
    const now = (): { x: number; z: number; on: number } => ({ x: plane.matrix.elements[12], z: plane.matrix.elements[14], on: plane.visible ? light.getX(8) : 0 });
    movers.move(0);
    let last = now(), dark = 0, blinks = false;
    for (let t = 0.1; t < 260; t += 0.1) {
      movers.move(t);
      const at = now();
      if (at.on && last.on) expect(Math.hypot(at.x - last.x, at.z - last.z), `${t.toFixed(1)} s`).toBeLessThan(10);
      expect(Math.abs(at.on - last.on), `${t.toFixed(1)} s`).toBeLessThan(0.1);
      if (!at.on) dark += 0.1;
      // The shader lets pure red lamps blink: see `cityMaterials`.
      for (let i = 0; i < light.count; i++) blinks ||= light.getX(i) > 0.8 && light.getY(i) + light.getZ(i) < 0.15;
      last = at;
    }
    expect(dark).toBeGreaterThan(80);
    expect(blinks).toBe(true);
    // The clock may run backwards, and everything is back where it was.
    movers.move(20);
    const there = now();
    movers.move(130);
    movers.move(20);
    expect(now()).toEqual(there);
  });

  it('a look straight into a shop window reaches the back wall, whatever the last digit of its slope', () => {
    // The formula of the shader, as JavaScript.
    const reach = new Function('slope', 'p', 'lo', 'hi', 'max', 'min', `return ${roomReach('slope', 'p', 'lo', 'hi')};`) as (slope: number, p: number, lo: number, hi: number, max: typeof Math.max, min: typeof Math.min) => number;
    for (const slope of [0, 1e-7, 1e-5, 9e-5, 2e-4])
      for (const s of [slope, -slope]) for (const p of [0.11, 0.34, 0.5, 0.79]) expect(reach(s, p, 0.1, 0.8, Math.max, Math.min), `slope ${s}, at ${p}`).toBeGreaterThan(3);
    expect(reach(0.1, 0.5, 0.1, 0.8, Math.max, Math.min)).toBeCloseTo(3);
    expect(reach(-0.1, 0.5, 0.1, 0.8, Math.max, Math.min)).toBeCloseTo(4);
  });

  it('the wet road leaves out only what a mirror cannot show', () => {
    const fabric = new Fabric(site.lamps);
    const count = (): [all: number, bold: number] => {
      const g = reflection(fabric.build());
      return [g.getIndex()!.count / 3, (g.userData.bold as number) / 3];
    };
    // Four walls of a house stay, its roof does not.
    fabric.at(0, 0, 0).box(0, 0, 0, 10, 12, 8);
    expect(count()).toEqual([8, 8]);
    // A cellar is under the road.
    fabric.box(0, -3, 0, 10, 3, 8);
    expect(count()).toEqual([8, 8]);
    // A beam above eye level shows its belly. Small dark sides are drawn near the camera only, a lit one always.
    fabric.box(20, 5, 0, 0.3, 0.3, 0.3);
    expect(count()).toEqual([18, 8]);
    fabric.box(30, 5, 0, 0.3, 0.3, 0.3, { emit: 1 });
    expect(count()).toEqual([28, 18]);
    // The shade of a street lamp has no light of its own in the skin: its corners are bright.
    fabric.box(40, 5, 0, 0.3, 0.3, 0.3, { flat: 7 });
    expect(count()).toEqual([38, 28]);
  });

  it('a long lens by the road sees the small things in the wet road from further away', () => {
    const fabric = new Fabric(site.lamps).at(0, 0, 0);
    fabric.box(0, 0, 0, 10, 12, 8).box(20, 5, 0, 0.3, 0.3, 0.3);
    const wall = new Mesh(fabric.build()), g = reflection(wall.geometry), mirror = mirrored(wall, new ShaderMaterial(), 0, g);
    const drawn = (fov: number, away: number): number => {
      const camera = new PerspectiveCamera(fov, 16 / 9);
      camera.position.set(0, 1, away);
      mirror.onBeforeRender(null!, null!, camera, null!, null!, null!);
      return Math.min(g.drawRange.count, g.getIndex()!.count) / 3;
    };
    expect(drawn(60, 100)).toBe(18);
    expect(drawn(60, 400)).toBe(8);
    expect(drawn(7, 400)).toBe(18);
  });

  it('headlights of the cars behind do not bleach the road, those that come towards the camera shine', () => {
    const beams = new Beams(), car = (x: number, dirX: number) => ({ x, y: 0, z: 0, dirX, dirZ: 0, brake: false, width: 1.8, length: 4.4, height: 1.3 });
    beams.aim([car(0, 1), car(-12, 1), car(40, -1)], new Vector3(), new Vector3(1, 0, 0));
    const strength = (i: number): number => beams['power'].getY(i);
    expect(strength(1)).toBeLessThan(0.5);
    expect(strength(0)).toBe(strength(1));
    expect(strength(2)).toBeCloseTo(1);
  });

  it('the echo of the engine is on where the tunnel stands', () => {
    for (let s = 0; s < track.length; s += 2) {
      const amount = track.tunnelAt(s);
      expect(amount > 0, `s ${s}`).toBe(inside(track, s, TUNNEL) && s !== TUNNEL.from && s !== TUNNEL.to);
      if (inside(track, s, TUNNEL, -14)) expect(amount, `s ${s}`).toBe(1);
    }
  });

  it('neither the pavement nor a corner cuts a window of a house', () => {
    // Windows across, and floors, in the picture of each skin.
    const grid = (skin: Skin): number => (skin === Skin.Old ? 4 : skin === Skin.Tower ? 16 : 8);
    expect(houses.some((h) => h.skin === Skin.Old && !h.fronts.length)).toBe(true);
    for (const h of houses) for (const k of [0, 0.125, 0.25, 0.5])
      for (const edge of wholeWindows(h.skin, h.w, h.h, h.glow + k, h.glow * 8)) expect(edge * grid(h.skin), `s ${h.s.toFixed(0)}`).toBeCloseTo(Math.round(edge * grid(h.skin)), 6);
  });

  it('no shop window stands next to its twin', () => {
    const shops = houses.filter((h) => h.fronts.length);
    expect(shops.length).toBeGreaterThan(50);
    // Houses come street by street, the fronts of each one left to right: on the right of the road that is against the lap.
    for (const side of [1, -1]) {
      const row = shops.filter((h) => h.end === -side);
      const windows = row.flatMap((h) => (side > 0 ? h.fronts[0] : [...h.fronts[0]].reverse()).map((c) => ({ c, s: h.s })));
      windows.forEach((a, i) => windows.slice(i + 1, i + APART).forEach((b) => {
        if (track.delta(a.s, b.s) > 60) return;
        expect(a.c, `the same window twice at s ${a.s.toFixed(0)} and ${b.s.toFixed(0)}`).not.toBe(b.c);
      }));
    }
    // Round the corner as well.
    for (const h of shops) {
      const [front, right, left] = h.fronts;
      const around = [...left, ...front, ...right];
      around.forEach((c, i) => expect(c, `s ${h.s.toFixed(0)}`).not.toBe(around[i + 1]));
    }
  });

  it('the road is lit all the way round', () => {
    const at: Around = { r: 0, g: 0, b: 0, share: 0, lamp: null, row: null };
    for (let s = 0; s < track.length; s += 5) {
      const f = track.frameAt(s, makeFrame());
      site.lamps.ground(f.x, f.y, f.z, at);
      expect(Math.max(at.r, at.g, at.b), `s ${s}`).toBeGreaterThan(0.3);
    }
  });

  it('six cars race a lap without a pile-up', () => {
    const line = new RacingLine(track), player = carById('vela');
    const rivals = createRivals({ line, player, pool: CARS, count: 5, difficulty: 0.6, seed: 1 });
    const s = new Session(track, line, [{ spec: player, driver: new Autopilot(line, player), grid: 5 }, ...rivals], { laps: 1, countdown: 3 });
    let fence = 0, worst = 0, standing = 0;
    for (let i = 0; i < 120 * 200 && !s.race!.complete; i++) {
      s.step();
      for (const e of s.events) if (e.type === 'impact') {
        if (e.with === 'car') worst = Math.max(worst, e.speed);
        else fence++;
      }
      if (s.race!.time > 6) standing += s.participants.filter((p) => p.car.speed < 5 && s.race!.progress(p) < track.length).length;
    }
    expect(s.race!.complete).toBe(true);
    expect(fence).toBe(0);
    expect(standing).toBe(0);
    expect(worst).toBeLessThan(7);
  });
});
