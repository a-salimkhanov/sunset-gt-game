import { Group, Mesh, type Material } from 'three';
import { saturate } from '../../core/math';
import type { RacingLine } from '../../track/line';
import { makeFrame, type Track } from '../../track/track';
import { StripBuilder } from './ribbon';

export interface RoadMaterials {
  asphalt: Material;
  kerb: Material;
  verge: Material;
}

/** Sun visibility and ambient at a world point, both 0..1. */
export type Bake = (x: number, y: number, z: number, s: number) => { sun: number; ambient: number };

/** Track samples per chunk (about 2 m each); chunks are culled one by one. */
export const CHUNK = 48;
/** How far the verge continues behind the barrier, where the terrain takes over. */
export const VERGE_OVERLAP = 2.2;

/** Asphalt, kerbs and verges, built from the same Track.profile the physics uses. */
export function buildRoad(track: Track, line: RacingLine, mats: RoadMaterials, bake: Bake): Group {
  const group = new Group();
  group.name = 'road';
  const f = makeFrame();
  const prof = { h: 0, slope: 0, surface: 0 };
  const kw = track.data.kerbWidth;
  const ACROSS = 10;

  for (let start = 0; start < track.count; start += CHUNK) {
    const end = Math.min(start + CHUNK, track.count);
    const asphalt = new StripBuilder(), kerb = new StripBuilder(), verge = new StripBuilder();
    const rowsA: number[][] = [], rowsV: number[][][] = [[], []], rowsK: (number[] | null)[][] = [[], []];

    for (let i = start; i <= end; i++) {
      const s = i * track.ds;
      track.frameAt(s, f);
      const at = (lat: number): [number, number, number] => {
        track.profile(f, lat, prof);
        return [f.x + f.lx * lat, f.y + prof.h, f.z + f.lz * lat];
      };
      const mid = bake(f.x, f.y + 0.5, f.z, s);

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
        const c = worn * edge * b.ambient;
        row.push(asphalt.vertex(x, y, z, u, s / 9, c, c, c, b.sun));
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
            kr.push(kerb.vertex(x, y, z, t, s / 2.4, mid.ambient, mid.ambient, mid.ambient, mid.sun));
          }
          rowsK[side].push(kr);
        } else rowsK[side].push(null);

        const inner = f.half + (has ? kw : 0) + 2e-4;
        const outer = barrier + VERGE_OVERLAP;
        const vr: number[] = [];
        for (const t of [0, 0.2, 0.5, 0.8, 1]) {
          const lat = sign * (inner + (outer - inner) * t);
          const [x, y, z] = at(lat);
          const b = bake(x, y + 0.3, z, s);
          const tone = (0.86 + 0.14 * Math.sin(s * 0.13 + t * 5) * Math.cos(s * 0.041)) * b.ambient;
          vr.push(verge.vertex(x, y, z, lat / 3, s / 3, tone, tone, tone, b.sun));
        }
        rowsV[side].push(vr);
      }
    }

    for (let r = 0; r + 1 < rowsA.length; r++) {
      const a = rowsA[r], b = rowsA[r + 1];
      for (let k = 0; k < ACROSS; k++) asphalt.quad(a[k], a[k + 1], b[k + 1], b[k]);
      for (const side of [0, 1]) {
        const strips: [StripBuilder, number[] | null, number[] | null][] = [
          [verge, rowsV[side][r], rowsV[side][r + 1]],
          [kerb, rowsK[side][r], rowsK[side][r + 1]],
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
      group.add(mesh);
    }
  }
  return group;
}
