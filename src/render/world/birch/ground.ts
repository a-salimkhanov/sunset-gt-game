import Delaunator from 'delaunator';
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { lerp, makeRng, saturate, smoothstep } from '../../../core/math';
import type { RacingLine } from '../../../track/line';
import { makeFrame, type Track } from '../../../track/track';
import { within } from '../roadside';
import { VERGE, type Land, type Place } from './land';
import { DAMP, FIELDS, MEADOWS, PADS, padAt, woodAt } from './layout';

/** Track samples per piece of road, about 2 m each. */
const CHUNK = 64;
const TILE = 230;

/** Fallen leaves, stubble, water, open sky: what lies on the ground at a place. */
type Cover = [number, number, number, number];

/** Knows the cover of every place, so that the road mesh and the land agree where they meet. */
export class Covers {
  private readonly wood = { near: 0, dense: 0, dark: 0, light: 0 };
  private readonly pads = Object.values(PADS);

  constructor(private readonly track: Track) {}

  at(s: number, side: number, d: number, out: Cover = [0, 0, 0, 1]): Cover {
    const { track, wood } = this;
    woodAt(track, s, side, wood);
    const under = smoothstep(-5, 5, d - wood.near) * Math.min(1, wood.dense * 1.15);
    const clear = Math.max(padAt(track, MEADOWS, s, side, d, 12), padAt(track, this.pads, s, side, d, 8));
    out[0] = saturate(under * 0.95 * (1 - 0.35 * wood.dark)) * (1 - clear);
    out[1] = padAt(track, FIELDS, s, side, d, 5) * smoothstep(0.5, 3, d);
    out[2] = 0;
    // Under crowns less of the sky gives light.
    out[3] = 1 - 0.42 * under * (1 - clear);
    return out;
  }
}

class Sheet {
  private readonly pos: number[] = [];
  private readonly extra: Record<string, number[]> = {};
  readonly idx: number[] = [];

  constructor(names: readonly string[]) {
    for (const n of names) this.extra[n] = [];
  }

  vertex(x: number, y: number, z: number, extra: Record<string, readonly number[]>): number {
    this.pos.push(x, y, z);
    for (const n in extra) this.extra[n].push(...extra[n]);
    return this.pos.length / 3 - 1;
  }

  build(scale: number): BufferGeometry {
    const g = new BufferGeometry(), n = this.pos.length / 3, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      uv[i * 2] = this.pos[i * 3] * scale;
      uv[i * 2 + 1] = this.pos[i * 3 + 2] * scale;
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    for (const [k, v] of Object.entries(this.extra)) g.setAttribute(k, new BufferAttribute(new Float32Array(v), v.length / n));
    g.setIndex(this.idx);
    if (!g.hasAttribute('normal')) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const lay = (g: BufferGeometry, material: Material, name: string): Mesh => {
  const mesh = new Mesh(g, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
};

/** Road, shoulders and the bank beside it. The bridge deck is left out: it is built of planks. */
export function buildRoadway(track: Track, line: RacingLine, land: Land, covers: Covers, material: Material, uv: number): Group {
  const group = new Group(), f = makeFrame(), prof = { h: 0, slope: 0, surface: 0 };
  group.name = 'road';
  const cover: Cover = [0, 0, 0, 1], other: Cover = [0, 0, 0, 1];
  for (let start = 0; start < track.count; start += CHUNK) {
    const end = Math.min(start + CHUNK, track.count), sheet = new Sheet(['cover', 'lane', 'rim']);
    let prev: number[] | null = null, air = 0;
    for (let i = start; i <= end; i++) {
      const s = track.wrap(i * track.ds);
      track.frameAt(s, f);
      const groove = line.offsetAt(s), bend = f.curvature, damp = DAMP.reduce((v, d) => Math.max(v, d.amount * within(track, s, d, 30)), 0) * f.gravel;
      // Cars throw stones to the outside of bends.
      const heap = (side: number): number => f.gravel * (0.22 + 0.78 * smoothstep(0.003, 0.016, -bend * side));
      const rim = [f.lx, f.lz, heap(1), heap(-1)], span = land.span(s), row: number[] = [];
      const wide = f.half, L = f.barrierLeft, R = -f.barrierRight;
      const lats = [
        L + VERGE, L + 1.5, L + 0.7, L + 0.25, L - 0.35, lerp(wide, L, 0.45), wide + 0.05, wide * 0.72, wide * 0.36, 0,
        -wide * 0.36, -wide * 0.72, -wide - 0.05, -lerp(wide, R, 0.45), -R + 0.35, -R - 0.25, -R - 0.7, -R - 1.5, -R - VERGE,
      ];
      for (const lat of lats) {
        let y: number;
        const side = lat >= 0 ? 1 : -1, wall = side > 0 ? L : R;
        if (Math.abs(lat) > wall - 0.6) y = land.verge(f, lat);
        else {
          track.profile(f, lat, prof);
          y = f.y + prof.h;
        }
        covers.at(s, side, Math.abs(lat) - wall - VERGE, cover);
        // In the middle both sides of the wood have a say.
        if (Math.abs(lat) < wide) {
          covers.at(s, -side, -Math.abs(lat) - wall - VERGE, other);
          for (let k = 0; k < 4; k++) cover[k] = lerp(cover[k], (cover[k] + other[k]) / 2, 1 - Math.abs(lat) / wide);
        }
        cover[2] = damp;
        row.push(sheet.vertex(f.x + f.lx * lat, y, f.z + f.lz * lat, { cover, lane: [lat, f.half, groove, f.gravel], rim }));
      }
      if (prev && !(span > 0.5 && air > 0.5)) for (let k = 0; k + 1 < row.length; k++) sheet.idx.push(prev[k], prev[k + 1], row[k + 1], prev[k], row[k + 1], row[k]);
      prev = row;
      air = span;
    }
    if (sheet.idx.length) group.add(lay(sheet.build(uv), material, `road-${start}`));
  }
  return group;
}

/** The land as a mesh that shares its inner edge with the road mesh. */
export function buildLand(track: Track, land: Land, covers: Covers, material: Material, uv: number): Group {
  const pts: number[] = [], ys: number[] = [], p = { x: 0, y: 0, z: 0 }, f = makeFrame(), at: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 }, places: Place[] = [];
  const add = (x: number, z: number, y: number, place: Place): void => {
    pts.push(x, z);
    ys.push(y);
    places.push({ ...place });
  };
  const rows = [0, 1.7, 4, 8, 14, 22, 32, 44], gap = [1, 2, 2, 3, 4, 6, 8, 10];
  for (let r = 0; r < rows.length; r++)
    for (let i = 0; i < track.count; i += gap[r])
      for (const side of [1, -1] as const) {
        const s = i * track.ds, lat = side * (land.edgeAt(s, side) + rows[r]);
        track.frameAt(s, f);
        p.x = f.x + f.lx * lat;
        p.z = f.z + f.lz * lat;
        if (r === 0) {
          add(p.x, p.z, land.verge(f, lat), { s, lateral: lat, dist: Math.abs(lat), side, d: 0 });
          continue;
        }
        land.nearest(p.x, p.z, at);
        // Not where another part of the lap, or the inside of a hairpin, is closer.
        if (at.dist < Math.abs(lat) - 0.6) continue;
        add(p.x, p.z, land.height(p.x, p.z, at), at);
      }
  // Shores need more points than fields, the far hills fewer.
  const rng = makeRng(12), { minX, maxX, minZ, maxZ } = land.bounds, M = 520;
  for (const [step, from, to] of [[6, 0, 60], [16, 44, 150], [31, 150, 330], [64, 330, 1200]] as const)
    for (let x = minX - M; x <= maxX + M; x += step)
      for (let z = minZ - M; z <= maxZ + M; z += step) {
        const qx = x + (rng() - 0.5) * step * 0.7, qz = z + (rng() - 0.5) * step * 0.7;
        if (step === 6 && Math.abs(land.shore(qx, qz)) > 11) continue;
        land.nearest(qx, qz, at);
        if (step === 6 ? at.d < 3 || at.dist > 460 : at.dist < from + 9 || at.dist > to) continue;
        add(qx, qz, land.height(qx, qz, at), at);
      }

  const tri = new Delaunator(Float64Array.from(pts)).triangles, tiles = new Map<number, number[]>();
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2];
    const cx = (pts[a * 2] + pts[b * 2] + pts[c * 2]) / 3, cz = (pts[a * 2 + 1] + pts[b * 2 + 1] + pts[c * 2 + 1]) / 3;
    // Three points of the inner edge may still span the road.
    if (places[a].d < 0.1 && places[b].d < 0.1 && places[c].d < 0.1 && land.nearest(cx, cz, at).d < -0.05) continue;
    const key = Math.floor(cx / TILE) * 1000 + Math.floor(cz / TILE), up = (pts[b * 2 + 1] - pts[a * 2 + 1]) * (pts[c * 2] - pts[a * 2]) - (pts[b * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]);
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, (tile = []));
    if (up > 0) tile.push(a, b, c);
    else tile.push(a, c, b);
  }

  const group = new Group(), cover: Cover = [0, 0, 0, 1];
  group.name = 'land';
  // Normals over the whole land, or the light would break along the borders of the tiles.
  const normal = new Float32Array(ys.length * 3);
  for (const tile of tiles.values())
    for (let t = 0; t < tile.length; t += 3) {
      const [a, b, c] = [tile[t], tile[t + 1], tile[t + 2]];
      const ux = pts[b * 2] - pts[a * 2], uy = ys[b] - ys[a], uz = pts[b * 2 + 1] - pts[a * 2 + 1], vx = pts[c * 2] - pts[a * 2], vy = ys[c] - ys[a], vz = pts[c * 2 + 1] - pts[a * 2 + 1];
      for (const i of [a, b, c]) {
        normal[i * 3] += uy * vz - uz * vy;
        normal[i * 3 + 1] += uz * vx - ux * vz;
        normal[i * 3 + 2] += ux * vy - uy * vx;
      }
    }
  for (const [key, tile] of tiles) {
    const sheet = new Sheet(['cover', 'normal']), index = new Map<number, number>();
    for (const i of tile) {
      let k = index.get(i);
      if (k === undefined) {
        const { s, side, d } = places[i], l = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]) || 1;
        covers.at(s, side, d, cover);
        k = sheet.vertex(pts[i * 2], ys[i], pts[i * 2 + 1], { cover, normal: [normal[i * 3] / l, normal[i * 3 + 1] / l, normal[i * 3 + 2] / l] });
        index.set(i, k);
      }
      sheet.idx.push(k);
    }
    const g = sheet.build(uv);
    group.add(lay(g, material, `land-${key}`));
  }
  return group;
}
