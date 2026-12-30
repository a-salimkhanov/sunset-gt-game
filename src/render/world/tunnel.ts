import { Color, Group, Mesh, MeshBasicMaterial, type Material } from 'three';
import { makeFrame, type Track } from '../../track/track';
import { halo, haloGeometry, type Halo } from './halo';
import { StripBuilder } from './ribbon';
import type { Bake } from './road';

/** Metres between pairs of lamps, their height and lateral place as a share of the wall distance. */
const LAMP_STEP = 12;
const LAMP_Y = 5.15;
const LAMP_SIDE = 0.72;
/** Colour of sodium light, linear. */
export const LAMP_COLOUR = [1.0, 0.5, 0.16] as const;

type TunnelRange = Track['data']['tunnels'][number];

const lampCount = (track: Track, t: TunnelRange): number => Math.max(1, Math.floor(track.wrap(t.to - t.from) / LAMP_STEP) - 1);
const lampS = (track: Track, t: TunnelRange, i: number): number => {
  const len = track.wrap(t.to - t.from);
  return track.wrap(t.from + (len - (lampCount(track, t) - 1) * LAMP_STEP) / 2 + i * LAMP_STEP);
};

/** Light of the lamps on the road and walls at lap distance s, 0..1: a pool under every pair. */
export function lampLight(track: Track, s: number): number {
  let sum = 0;
  for (const t of track.data.tunnels) {
    const len = track.wrap(t.to - t.from), d = track.wrap(s - t.from);
    if (d > len + 30 && d < track.length - 30) continue;
    for (let i = 0; i < lampCount(track, t); i++) {
      const k = track.delta(lampS(track, t, i), s) / 3.4;
      if (Math.abs(k) < 4) sum += Math.exp(-k * k);
    }
  }
  return Math.min(1, sum);
}

/** Arched concrete shell with lamps, their reflections on the road, and a portal at each end. */
export function buildTunnels(track: Track, bake: Bake, concrete: Material): Group {
  const group = new Group();
  group.name = 'tunnels';
  const f = makeFrame();
  const lampMaterial = new MeshBasicMaterial({ color: new Color(5.2, 2.7, 1.0) });
  for (const t of track.data.tunnels) {
    const len = track.wrap(t.to - t.from);
    const n = Math.round(len / 3);
    const shell = new StripBuilder(), lights = new StripBuilder();
    // Cross-section from the left foot over the roof to the right foot: [lateral 0..1, height].
    const arch: [number, number][] = [[1, -0.3], [1, 1.1], [1, 3.2], [0.88, 4.7], [0.6, 5.7], [0.25, 6.15], [-0.25, 6.15], [-0.6, 5.7], [-0.88, 4.7], [-1, 3.2], [-1, 1.1], [-1, -0.3]];
    const place = (s: number, l: number, h: number): [number, number, number] => {
      track.frameAt(s, f);
      const lat = l > 0 ? l * (f.barrierLeft + 0.02) : l * (-f.barrierRight + 0.02);
      return [f.x + f.lx * lat, f.y + h, f.z + f.lz * lat];
    };
    let prev: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const s = track.wrap(t.from + (i / n) * len);
      const b = bake(0, 0, 0, s);
      const near = lampLight(track, s);
      const row = arch.map(([l, h], k) => {
        const [x, y, z] = place(s, l, h);
        // Bright beside the lamps, a pale band of tiles at eye level, a dark dado along the bottom.
        const reach = Math.exp(-((h - LAMP_Y) ** 2) / 5) * near;
        const base = h > 4 ? 0.9 : h > 2 ? 1.05 : h > 0.8 ? 0.95 : 0.42;
        return shell.vertex(
          x, y, z, (i * 3) / 5, k / 3,
          base * b.r + LAMP_COLOUR[0] * reach * 1.5, base * b.g + LAMP_COLOUR[1] * reach * 1.5, base * b.b + LAMP_COLOUR[2] * reach * 1.5, 0,
        );
      });
      if (prev) for (let k = 0; k + 1 < row.length; k++) shell.quad(prev[k], row[k], row[k + 1], prev[k + 1]);
      prev = row;
    }
    const mirror: Halo[] = [];
    for (let i = 0; i < lampCount(track, t); i++) {
      const s = lampS(track, t, i);
      for (const side of [LAMP_SIDE, -LAMP_SIDE]) {
        const a = track.wrap(s - 1.2), b = track.wrap(s + 1.2);
        const w = Math.sign(side) * 0.05;
        const v = [place(a, side + w, LAMP_Y - 0.12), place(a, side - w, LAMP_Y + 0.12), place(b, side - w, LAMP_Y + 0.12), place(b, side + w, LAMP_Y - 0.12)].map(([x, y, z]) => lights.vertex(x, y, z, 0, 0));
        if (side > 0) lights.quad(v[3], v[2], v[1], v[0]);
        else lights.quad(v[0], v[1], v[2], v[3]);
        // The lamp seen upside down in damp tarmac: a soft upright streak below the road.
        const [x, y, z] = place(s, side * 0.86, -LAMP_Y - 0.4);
        mirror.push({ x, y, z, size: 0.75, tall: 5.2, turn: Math.atan2(f.lz, f.lx), colour: LAMP_COLOUR });
      }
    }
    const inner = new Mesh(shell.build(), concrete);
    inner.name = 'tunnel';
    // Drawn right after the road and before everything else, without a depth test: whatever
    // stands in front of the road is painted over it later.
    // Far ones would pile up into one bright knot at the end of the road.
    const wet = halo(85);
    wet.depthTest = false;
    // Not in the transparent pass: that one comes after the cars.
    wet.transparent = false;
    wet.color.setScalar(0.34);
    const reflection = new Mesh(haloGeometry(mirror, 12), wet);
    reflection.renderOrder = -1;
    reflection.name = 'lamp-reflections';
    group.add(inner, new Mesh(lights.build(), lampMaterial), reflection);

    // Portal: a stone frame around the arch, up to the hill above.
    for (const [s, dir] of [[track.wrap(t.from), -1], [track.wrap(t.to), 1]] as const) {
      const face = new StripBuilder();
      track.frameAt(s, f);
      const b = bake(f.x + f.tx * dir * 3, f.y + 5, f.z + f.tz * dir * 3, track.wrap(s + dir * 14));
      const off = dir * 0.35;
      const vert = (x: number, y: number, z: number, d: number, u: number, v: number, tone = 1): number =>
        face.vertex(x + f.tx * d, y, z + f.tz * d, u, v, tone * b.r, tone * b.g, tone * b.b, b.sun);
      const outer: [number, number][] = [[2.5, -2], [2.5, 1.5], [2.5, 5], [2.4, 8.5], [1.6, 11.6], [0.5, 12.6], [-0.5, 12.6], [-1.6, 11.6], [-2.4, 8.5], [-2.5, 5], [-2.5, 1.5], [-2.5, -2]];
      const ring = (pts: [number, number][], d: number, tone: number): number[] =>
        pts.map(([l, h]) => {
          const [x, y, z] = place(s, l, h);
          track.frameAt(s, f);
          return vert(x, y, z, d, l * 2.4, h / 3, tone);
        });
      const inn = ring(arch, off, 1), out = ring(outer, off, 0.92), back = ring(outer, -dir * 3.5, 0.8), lip = ring(arch, -dir * 0.1, 0.6);
      for (let k = 0; k + 1 < arch.length; k++) {
        const quads: [number[], number[]][] = [[inn, out], [out, back], [lip, inn]];
        for (const [a, c] of quads)
          if (dir < 0) face.quad(a[k], a[k + 1], c[k + 1], c[k]);
          else face.quad(a[k + 1], a[k], c[k], c[k + 1]);
      }
      const mesh = new Mesh(face.build(), concrete);
      mesh.name = 'portal';
      group.add(mesh);
    }
  }
  return group;
}
