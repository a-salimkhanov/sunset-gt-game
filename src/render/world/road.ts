import { Group, Mesh, type Material } from 'three';
import { saturate } from '../../core/math';
import type { RacingLine } from '../../track/line';
import { makeFrame, type Track } from '../../track/track';
import { StripBuilder } from './ribbon';
import { within, type Roadside } from './roadside';

export interface RoadMaterials {
  asphalt: Material;
  kerb: Material;
  verge: Material;
}

/** Light that never changes: sun visibility 0..1 and the ambient light with the tunnel lamps in it. */
export interface Baked {
  sun: number;
  r: number;
  g: number;
  b: number;
}
export type Bake = (x: number, y: number, z: number, s: number) => Baked;

/** Track samples per chunk (about 2 m each); chunks are culled one by one. */
export const CHUNK = 96;
/** How far the verge continues behind the barrier, where the terrain takes over. */
export const VERGE_OVERLAP = 2.2;

const dampAt = (track: Track, plan: Roadside, s: number): number => plan.damp.reduce((v, d) => Math.max(v, d.amount * within(track, s, d, 45)), plan.dampBase);

/**
 * Asphalt, kerbs, paved run-off and verges, built from the same Track.profile the physics
 * uses. `skyAhead` tells how much open sky a driver sees mirrored in the road, 0..1.
 */
export function buildRoad(track: Track, line: RacingLine, plan: Roadside, mats: RoadMaterials, bake: Bake, skyAhead: (x: number, y: number, z: number, tx: number, tz: number) => number): Group {
  const group = new Group();
  group.name = 'road';
  const f = makeFrame();
  const prof = { h: 0, slope: 0, surface: 0 };
  const kw = track.data.kerbWidth;
  const ACROSS = 10;

  for (let start = 0; start < track.count; start += CHUNK) {
    const end = Math.min(start + CHUNK, track.count);
    const asphalt = new StripBuilder(), kerb = new StripBuilder(), verge = new StripBuilder();
    let inTunnel = false;
    const rowsA: number[][] = [], rowsV: (number[] | null)[][] = [[], []], rowsK: (number[] | null)[][] = [[], []], rowsP: (number[] | null)[][] = [[], []];

    for (let i = start; i <= end; i++) {
      const s = i * track.ds;
      track.frameAt(s, f);
      const at = (lat: number): [number, number, number] => {
        track.profile(f, lat, prof);
        return [f.x + f.lx * lat, f.y + prof.h, f.z + f.lz * lat];
      };
      const mid = bake(f.x, f.y + 0.5, f.z, s);
      const damp = dampAt(track, plan, s);
      const inside = track.tunnelAt(s);
      inTunnel ||= inside > 0;
      const sky = skyAhead(f.x, f.y, f.z, f.tx, f.tz) * (1 - 0.93 * inside);

      // Asphalt, darker where tyres run.
      const groove = line.offsetAt(s);
      const row: number[] = [];
      for (let k = 0; k <= ACROSS; k++) {
        const u = k / ACROSS;
        const lat = f.half - u * 2 * f.half;
        const [x, y, z] = at(lat * 0.99999);
        const d = Math.abs(lat - groove);
        const worn = 1 - 0.3 * saturate(1.25 - d / 1.5);
        const edge = 1 - 0.06 * saturate((Math.abs(lat) - f.half + 1) / 1);
        const b = bake(x, y + 0.3, z, s);
        const c = worn * edge;
        row.push(asphalt.vertex(x, y, z, u, s / 9, c * b.r, c * b.g, c * b.b, b.sun));
        // Tyres dry their own lane first.
        asphalt.shine(damp * (0.8 + 0.2 * saturate(d / 2.5 - 0.3)), sky);
      }
      // A skirt under the kerbs and the verge: where the "1999" look snaps both edges of
      // a seam to different pixels, dark tarmac shows through and not the sky.
      for (const side of [1, -1]) {
        const beside = Math.max(kw, side > 0 ? f.pavedLeft : f.pavedRight) + 0.5;
        const [x, y, z] = at(side * (f.half + beside));
        const v = asphalt.vertex(x, y - 0.2, z, side > 0 ? 0 : 1, s / 9, 0.6 * mid.r, 0.6 * mid.g, 0.6 * mid.b, 0);
        asphalt.shine(0, 0);
        if (side > 0) row.unshift(v);
        else row.push(v);
      }
      rowsA.push(row);

      for (const side of [0, 1]) {
        const sign = side === 0 ? 1 : -1;
        const amount = side === 0 ? f.kerbLeft : f.kerbRight;
        const has = amount > 0.25;
        const barrier = Math.abs(side === 0 ? f.barrierLeft : f.barrierRight);
        if (has) {
          const kr: number[] = [];
          for (const t of [0, 0.4, 0.75, 1]) {
            const [x, y, z] = at(sign * (f.half + t * kw * 0.9999 + 1e-4));
            kr.push(kerb.vertex(x, y, z, t, s / 2.4, mid.r, mid.g, mid.b, mid.sun));
          }
          rowsK[side].push(kr);
        } else rowsK[side].push(null);

        let inner = f.half + (has ? kw : 0) + 2e-4;
        // Paved run-off: older, paler tarmac without lines.
        const outer = barrier + VERGE_OVERLAP;
        const paved = Math.min(outer, f.half + (side === 0 ? f.pavedLeft : f.pavedRight));
        if (paved > inner + 0.05) {
          const pr: number[] = [];
          for (const t of [0, 0.5, 1]) {
            const lat = sign * (inner + (paved - inner) * t);
            const [x, y, z] = at(lat);
            const b = bake(x, y + 0.3, z, s);
            const c = 1.22 - 0.1 * t;
            // u stays between the edge lines of the texture.
            pr.push(asphalt.vertex(x, y, z, 0.16 + 0.06 * Math.abs(lat), s / 9 + 0.37, c * b.r, c * b.g * 0.98, c * b.b * 0.94, b.sun));
            asphalt.shine(damp * 0.5, sky);
          }
          rowsP[side].push(pr);
          inner = paved + 2e-4;
        } else rowsP[side].push(null);
        if (outer - inner < 0.05) {
          rowsV[side].push(null);
          continue;
        }
        const vr: number[] = [];
        for (const t of [0, 0.2, 0.5, 0.8, 1]) {
          const lat = sign * (inner + (outer - inner) * t);
          const [x, y, z] = at(lat);
          const b = bake(x, y + 0.3, z, s);
          const tone = 0.86 + 0.14 * Math.sin(s * 0.13 + t * 5) * Math.cos(s * 0.041);
          vr.push(verge.vertex(x, y, z, lat / 3, s / 3, tone * b.r, tone * b.g, tone * b.b, b.sun));
        }
        rowsV[side].push(vr);
      }
    }

    for (let r = 0; r + 1 < rowsA.length; r++) {
      const a = rowsA[r], b = rowsA[r + 1];
      for (let k = 0; k + 1 < a.length; k++) asphalt.quad(a[k], a[k + 1], b[k + 1], b[k]);
      for (const side of [0, 1]) {
        const strips: [StripBuilder, number[] | null, number[] | null][] = [
          [verge, rowsV[side][r], rowsV[side][r + 1]],
          [kerb, rowsK[side][r], rowsK[side][r + 1]],
          [asphalt, rowsP[side][r], rowsP[side][r + 1]],
        ];
        for (const [builder, p, q] of strips) {
          if (!p || !q) continue;
          for (let k = 0; k + 1 < p.length; k++)
            if (side === 0) builder.quad(p[k + 1], p[k], q[k], q[k + 1]);
            else builder.quad(p[k], p[k + 1], q[k + 1], q[k]);
        }
      }
    }

    for (const [builder, mat, name] of [[asphalt, mats.asphalt, 'asphalt'], [kerb, mats.kerb, 'kerb'], [verge, mats.verge, 'verge']] as const) {
      if (builder.empty) continue;
      const mesh = new Mesh(builder.build(), mat);
      mesh.name = `${name}-${start}`;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      // The tunnel lamps are mirrored onto the road before anything can hide them, see tunnel.ts.
      if (mat === mats.asphalt && inTunnel) mesh.renderOrder = -2;
      group.add(mesh);
    }
  }
  return group;
}
