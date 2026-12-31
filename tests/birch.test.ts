import { Mesh, MeshBasicMaterial, type BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { TRACKS } from '../src/data/tracks';
import { buildFences } from '../src/render/world/birch/fences';
import { Hulls } from '../src/render/world/birch/hulls';
import { Kit } from '../src/render/world/birch/kit';
import { Land, VERGE, type Place } from '../src/render/world/birch/land';
import { BRIDGE, WATER_Y, barrierAt, dampAt } from '../src/render/world/birch/layout';
import { BIN, Shade } from '../src/render/world/birch/shade';
import { Site } from '../src/render/world/birch/site';
import { growTufts } from '../src/render/world/birch/tufts';
import { SHAPE, plantWoods } from '../src/render/world/birch/woods';
import { makeFrame, Track } from '../src/track/track';

const track = new Track(TRACKS.find((t) => t.id === 'birch-hollow')!);
const { azimuth, elevation } = track.data.sun, az = (azimuth * Math.PI) / 180, el = (elevation * Math.PI) / 180;

/** What a planner of a wood can get wrong without anybody seeing it for a while. No browser needed: only the plan is made. */
describe('Birch Hollow', () => {
  // In the order of `buildBirch`: buildings take their places before the trees.
  const land = new Land(track), shade = new Shade(track, land, { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el) }), hulls = new Hulls();
  const site = new Site(track, land, hulls, shade), trees = plantWoods(track, land, shade, hulls), tufts = growTufts(track, land, shade, hulls);
  hulls.grow(trees);
  const material = new MeshBasicMaterial(), f = makeFrame(), at: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 }, prof = { h: 0, slope: 0, surface: 0 };
  /** Metres behind the barrier, negative on the road; `f` and `at` tell where. */
  const behind = (x: number, z: number): number => {
    land.nearest(x, z, at);
    track.frameAt(at.s, f);
    return at.lateral > 0 ? at.lateral - f.barrierLeft : f.barrierRight - at.lateral;
  };
  const corners = (kit: Kit): Float32Array[] => kit.build(material).children.map((m) => ((m as Mesh).geometry.getAttribute('position') as BufferAttribute).array as Float32Array);

  it('the deck is where the physics has planks, and stays dry', () => {
    expect(track.data.planks).toEqual([BRIDGE]);
    expect(dampAt(track, (BRIDGE.from + BRIDGE.to) / 2)).toBeLessThan(0.25);
    // The esses in the mist splash, the avenue is dust.
    expect(dampAt(track, 1100)).toBeGreaterThan(0.5);
    expect(dampAt(track, 450)).toBe(0);
  });

  it('nothing solid stands between the barriers, not even under a low branch', () => {
    expect(trees.length).toBeGreaterThan(6000);
    for (let s = 0; s < track.length; s += 2.5) {
      track.frameAt(s, f);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const l = f.barrierRight + (f.barrierLeft - f.barrierRight) * k;
        for (const up of [0.5, 2.5, 4]) expect(hulls.solid(f.x + f.lx * l, f.y + up, f.z + f.lz * l, 0), `s ${s}, lateral ${l.toFixed(1)}, ${up} m up`).toBe(false);
      }
    }
  });

  it('every tree has its trunk behind the barrier, on dry land and outside of the houses', () => {
    for (const t of trees) {
      const d = behind(t.x, t.z), name = `${t.kind} at s ${at.s.toFixed(0)}, ${at.lateral.toFixed(1)}`;
      expect(d, name).toBeGreaterThan(t.h * SHAPE[t.kind].trunk + 0.8);
      expect(land.shore(t.x, t.z), name).toBeGreaterThan(1);
      expect(hulls.blocked(t.x, t.z, t.h * SHAPE[t.kind].trunk), name).toBe(false);
      expect(Math.abs(t.y - land.height(t.x, t.z)), name).toBeLessThan(0.05);
    }
    // Grass may grow in front of the barrier, but never where cars drive.
    for (const t of tufts) {
      behind(t.x, t.z);
      expect(Math.abs(at.lateral), `grass at s ${at.s.toFixed(0)}`).toBeGreaterThan(f.half);
    }
  });

  it('nothing that is built reaches into the road below the height of a truck', () => {
    const kit = new Kit(() => 1);
    (site as unknown as { jobs: ((kit: Kit) => void)[] }).jobs.forEach((job) => job(kit));
    let seen = 0;
    for (const p of corners(kit))
      for (let i = 0; i < p.length; i += 9)
        // Corners and the middle of every edge: a long board may cross the road with both ends beside it.
        for (const [a, b] of [[0, 0], [3, 3], [6, 6], [0, 3], [3, 6], [6, 0]]) {
          const [x, y, z] = [0, 1, 2].map((k) => (p[i + a + k] + p[i + b + k]) / 2);
          if (behind(x, z) > 0) continue;
          seen++;
          expect(y - f.y, `s ${at.s.toFixed(0)}, lateral ${at.lateral.toFixed(1)}`).toBeGreaterThan(4.6);
        }
    // The arch does stand over the line.
    expect(seen).toBeGreaterThan(20);
  });

  it('a fence, bales or logs stand where the physics has the barrier', () => {
    const kit = new Kit(() => 1);
    buildFences(track, land, kit, shade);
    /** Nearest point of a fence to the road for every metre and side, as metres behind the barrier. */
    const face = [new Float32Array(Math.ceil(track.length)).fill(9), new Float32Array(Math.ceil(track.length)).fill(9)];
    for (const p of corners(kit))
      for (let i = 0; i < p.length; i += 3) {
        const d = behind(p[i], p[i + 2]);
        track.profile(f, at.lateral, prof);
        // The deck of the bridge and its piles.
        if (p[i + 1] < f.y + prof.h + 0.1) continue;
        const list = face[at.lateral > 0 ? 0 : 1], k = Math.floor(at.s);
        list[k] = Math.min(list[k], d);
        expect(d, `s ${at.s.toFixed(0)}, lateral ${at.lateral.toFixed(1)}`).toBeGreaterThan(-0.2);
      }
    for (const [i, side] of [[0, 1], [1, -1]] as const)
      for (let s = 6; s < track.length - 6; s++) {
        // Where two kinds meet there may be a gap of one piece.
        if ([-5, -2.5, 0, 2.5, 5].some((d) => barrierAt(track, track.wrap(s + d), side) !== barrierAt(track, s, side))) continue;
        track.frameAt(s, f);
        const wall = side > 0 ? f.barrierLeft : -f.barrierRight;
        if (barrierAt(track, s, side) === 'bank') {
          // An earth bank: steep enough behind the barrier that nobody asks why the car stopped.
          expect(land.verge(f, side * (wall + 0.7)) - land.verge(f, side * (wall - 0.6)), `bank at s ${s}, side ${side}`).toBeGreaterThan(0.3);
          continue;
        }
        let near = 9;
        for (let k = -5; k <= 5; k++) near = Math.min(near, face[i][s + k]);
        expect(near, `${barrierAt(track, s, side)} at s ${s}, side ${side}`).toBeLessThan(0.25);
      }
  });

  it('the land leaves the road alone, and the road stays above the water', () => {
    for (let s = 0; s < track.length; s += 2) {
      track.frameAt(s, f);
      for (const side of [1, -1]) {
        const wall = side > 0 ? f.barrierLeft : -f.barrierRight, lat = side * (wall + VERGE), x = f.x + f.lx * lat, z = f.z + f.lz * lat;
        // On the inside of a bend the place may belong to another part of the lap, and at the bridge the banks fall away.
        if (Math.abs(track.delta(land.nearest(x, z, at).s, s)) > 3 || (s > BRIDGE.from - 10 && s < BRIDGE.to + 10)) continue;
        expect(Math.abs(land.verge(track.frameAt(s, f), lat) - land.height(x, z)), `edge at s ${s}, side ${side}`).toBeLessThan(0.25);
      }
      expect(f.y, `s ${s}`).toBeGreaterThan(WATER_Y + 0.6);
    }
    // And there is water under the bridge.
    const middle = (BRIDGE.from + BRIDGE.to) / 2;
    track.frameAt(middle, f);
    expect(land.shore(f.x, f.z)).toBeLessThan(0);
  });

  it('enough of the low sun gets through the wood to see the road', () => {
    const n = shade.light.length, mean = shade.light.reduce((a, b) => a + b, 0) / n;
    expect(mean).toBeGreaterThan(0.45);
    // A dark stretch is part of the wood, a dark kilometre is not.
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = 0; k < 40; k++) sum += shade.light[(i + k) % n];
      expect(sum / 40, `from s ${i * BIN}`).toBeGreaterThan(0.2);
    }
  });
});
