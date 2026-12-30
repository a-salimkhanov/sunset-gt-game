import { Group, Mesh, MeshLambertMaterial } from 'three';
import { makeRng, saturate } from '../../core/math';
import type { RacingLine } from '../../track/line';
import { makeFrame, type Track } from '../../track/track';
import { withBakedSun } from './materials';
import { StripBuilder } from './ribbon';
import type { Bake } from './road';
import { decalTexture } from './textures';

/** The mountain part of the lap is a public road: it has a broken centre line. */
const PUBLIC_ROAD = { from: 830, to: 2240 };
/** Painted triangles at both edges before the corner after the crest: they grow and close in. */
const TEETH = { from: 1868, to: 1938 };
const GRID_SLOTS = 8, GRID_FIRST = 14, GRID_GAP = 9;

/** Rubber and paint on the road: skid marks where people brake, grid boxes, centre line. */
export function buildDecals(track: Track, line: RacingLine, bake: Bake): Group {
  const group = new Group();
  group.name = 'decals';
  const rng = makeRng(404);
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };
  const REGION = 340;
  const regions = new Map<number, StripBuilder>();
  const at = (s: number): StripBuilder => {
    const k = Math.floor(track.wrap(s) / REGION);
    return regions.get(k) ?? regions.set(k, new StripBuilder()).get(k)!;
  };

  /** A strip along the road: `lat(d)` is its centre, `w` its width, `tone` its strength (alpha is in the texture, colour 1 = paint). */
  const strip = (from: number, length: number, lat: (d: number) => number, w: number, paint: boolean, tone: number): void => {
    const b = at(from);
    const n = Math.max(1, Math.ceil(length / 2));
    let prev: [number, number] | null = null;
    for (let i = 0; i <= n; i++) {
      const d = (i / n) * length;
      const s = track.wrap(from + d);
      const l = lat(d);
      const light = bake(0, 0, 0, s);
      const row = [l + w / 2, l - w / 2].map((x, k) => {
        track.point(s, x, p);
        const sun = bake(p.x, p.y + 0.3, p.z, s).sun;
        const u = paint ? 0.56 + 0.4 * k : 0.02 + 0.46 * k;
        return b.vertex(p.x, p.y + 0.004, p.z, u, d / 5 + from * 0.37, light.r * tone, light.g * tone, light.b * tone, sun);
      }) as [number, number];
      if (prev) b.quad(prev[0], prev[1], row[1], row[0]);
      prev = row;
    }
  };

  // Skid marks: find where the line starts to turn in hard, and brake before it.
  const N = track.count;
  let quiet = 1e9;
  for (let i = 0; i < N; i++) {
    const s = i * track.ds;
    const k = Math.abs(line.curvatureAt(s + 14));
    if (k < 0.0085) {
      quiet += track.ds;
      continue;
    }
    if (quiet > 45) {
      const peak = Math.max(...Array.from({ length: 40 }, (_, j) => Math.abs(line.curvatureAt(s + j * 3))));
      const zone = 34 + 1500 * peak;
      const marks = Math.round(4 + 130 * peak);
      const out = -Math.sign(line.curvatureAt(s + 14));
      for (let m = 0; m < marks; m++) {
        const length = 9 + rng() * rng() * 46;
        const from = s + 10 - rng() * zone - length * 0.5;
        const drift = rng() < 0.3 ? out * (0.5 + rng() * 2.2) : (rng() - 0.5) * 0.5;
        const shift = (rng() - 0.5) * 1.3;
        const lat = (d: number): number => {
          const sNow = track.wrap(from + d);
          track.frameAt(sNow, f);
          const x = line.offsetAt(sNow) + shift + drift * (d / length) ** 2;
          return Math.max(-f.half + 1, Math.min(f.half - 1, x));
        };
        const dark = 0.55 + 0.45 * rng();
        for (const wheel of rng() < 0.75 ? [0.74, -0.74] : [0.74]) strip(from, length, (d) => lat(d) + wheel, 0.17 + rng() * 0.05, false, dark);
      }
    }
    quiet = 0;
  }

  for (let s = PUBLIC_ROAD.from; s < PUBLIC_ROAD.to; s += 9) strip(s, 3.2, () => 0, 0.13, true, 0.74);

  // Dragon's teeth.
  for (let s = TEETH.from; s < TEETH.to; s += 4.2) {
    const size = 0.7 + 1.1 * saturate((s - TEETH.from) / (TEETH.to - TEETH.from));
    const b = at(s);
    for (const side of [1, -1]) {
      track.frameAt(s, f);
      const edge = f.half - 0.42;
      const v = ([[0, edge], [2.3, edge], [1.15, edge - size]] as const).map(([d, l]) => {
        track.point(track.wrap(s + d), side * l, p);
        const light = bake(p.x, p.y + 0.3, p.z, s);
        return b.vertex(p.x, p.y + 0.004, p.z, 0.76, d / 5, light.r, light.g, light.b, light.sun);
      });
      if (side > 0) b.tri(v[0], v[2], v[1]);
      else b.tri(v[0], v[1], v[2]);
    }
  }

  // Grid boxes, matching the slots of Session.toGrid.
  for (let slot = 0; slot < GRID_SLOTS; slot++) {
    const s = track.wrap(-GRID_FIRST - slot * GRID_GAP), l = slot % 2 === 0 ? 2.1 : -2.1;
    strip(s + 2.3, 0.18, () => l, 2.3, true, 1);
    for (const e of [1.06, -1.06]) strip(s + 1.1, 1.3, () => l + e, 0.16, true, 1);
  }

  const material = withBakedSun(new MeshLambertMaterial({ map: decalTexture(), vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  for (const b of regions.values()) {
    if (b.empty) continue;
    const mesh = new Mesh(b.build(), material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // Before the transparent things of other modules, such as smoke and live tyre marks.
    mesh.renderOrder = -1;
    group.add(mesh);
  }
  return group;
}
