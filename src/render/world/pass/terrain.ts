import Delaunator from 'delaunator';
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { clamp, lerp, makeRng, saturate, smoothstep } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { VERGE_OVERLAP } from '../road';
import { within } from '../roadside';
import { LAKE_VIEW, PADS, VILLAGE, openAt } from './layout';

/** Smooth value noise in 0..1 on an integer lattice, deterministic. */
export function noise2(x: number, z: number, seed = 0): number {
  const xi = Math.floor(x), zi = Math.floor(z);
  const h = (a: number, b: number): number => {
    let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const u = x - xi, v = z - zi;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return lerp(lerp(h(xi, zi), h(xi + 1, zi), a), lerp(h(xi, zi + 1), h(xi + 1, zi + 1), a), b);
}

/** Water level of the lake in the valley, m. */
export const WATER_Y = 2;

/**
 * The land around the road as a height function, then as a mesh that shares its
 * inner edge with the verge. Terrain never enters the road corridor: the mesh is
 * a Delaunay triangulation whose first row of points is the outer verge edge.
 */
export class Terrain {
  private readonly f = makeFrame();
  private readonly prof = { h: 0, slope: 0, surface: 0 };
  /** Every fourth track sample, for the broad height blend and the coarse search. */
  private readonly nodes: { x: number; y: number; z: number; s: number }[] = [];
  private readonly centre = { x: 0, z: 0 };
  private readonly sunX: number;
  private readonly sunZ: number;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };

  constructor(readonly track: Track) {
    const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let i = 0; i < track.count; i += 4) {
      const x = track.px[i], z = track.pz[i];
      this.nodes.push({ x, y: track.py[i], z, s: i * track.ds });
      b.minX = Math.min(b.minX, x);
      b.maxX = Math.max(b.maxX, x);
      b.minZ = Math.min(b.minZ, z);
      b.maxZ = Math.max(b.maxZ, z);
    }
    this.bounds = b;
    this.centre.x = (b.minX + b.maxX) / 2;
    this.centre.z = (b.minZ + b.maxZ) / 2;
    const az = (track.data.sun.azimuth * Math.PI) / 180;
    this.sunX = Math.sin(az);
    this.sunZ = Math.cos(az);
  }

  /** Lateral distance from the centre line where the verge mesh ends, per side. */
  edgeAt(s: number, side: number): number {
    const f = this.track.frameAt(s, this.f);
    return (side > 0 ? f.barrierLeft : -f.barrierRight) + VERGE_OVERLAP;
  }

  /** Closest point of the lap: distance along, signed offset, plain distance. */
  nearest(x: number, z: number): { s: number; lateral: number; dist: number } {
    let best = Infinity, s = 0;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < best) {
        best = d;
        s = n.s;
      }
    }
    if (best > 90 * 90) {
      const f = this.track.frameAt(s, this.f);
      return { s, lateral: Math.sign((x - f.x) * f.lx + (z - f.z) * f.lz) * Math.sqrt(best), dist: Math.sqrt(best) };
    }
    const lateral = this.track.project(x, z, s, this.f);
    return { s: this.f.s, lateral, dist: Math.hypot(x - this.f.x, z - this.f.z) };
  }

  /** How much of a rock wall stands beside the road at s, 0..1 per side. */
  wallAt(s: number, side: number): number {
    const { track } = this;
    let v = smoothstep(0.52, 0.72, noise2(s / 95, side * 7.3 + 20, 5));
    // Tunnels start and end in a rock face.
    for (const t of track.data.tunnels) {
      const before = track.wrap(t.from - s), after = track.wrap(s - t.to);
      v = Math.max(v, 1 - smoothstep(25, 80, Math.min(before, after)));
    }
    // Nothing tall between the low sun and the start straight.
    const near = Math.min(track.wrap(s), track.wrap(-s));
    return v * smoothstep(140, 260, near) * (side < 0 ? 1 : 0.9) * (1 - openAt(track, s, side));
  }

  /** 0..1 how much a point `d` metres behind the verge belongs to a levelled building site. */
  padAt(s: number, side: number, d: number): number {
    let v = 0;
    for (const p of Object.values(PADS)) if (p.side === side) v = Math.max(v, within(this.track, s, p, 16) * (1 - smoothstep(p.far, p.far + 16, d)));
    return smoothstep(0, 1, v);
  }

  /** Broad shape: the road's own height far and wide, plus mountains and the valley. */
  private broad(x: number, z: number, dist: number): number {
    let sum = 0, w = 0;
    for (const n of this.nodes) {
      const d2 = (n.x - x) ** 2 + (n.z - z) ** 2 + 700;
      const k = 1 / (d2 * Math.sqrt(d2));
      sum += n.y * k;
      w += k;
    }
    const road = sum / w;
    const dx = x - this.centre.x, dz = z - this.centre.z;
    const r = Math.hypot(dx, dz) || 1;
    // 1 towards the sun, where the land falls to the lake; 0 behind, where the mountains are.
    const sunward = smoothstep(0.1, 0.75, (dx * this.sunX + dz * this.sunZ) / r) * smoothstep(250, 620, r);
    const ridge = 1 - Math.abs(2 * noise2(x / 210, z / 210, 1) - 1);
    const detail = noise2(x / 60, z / 60, 2);
    const far = smoothstep(25, 330, dist);
    const mountains = far * (18 + 95 * ridge * ridge + 26 * detail) + Math.max(0, dist - 260) * 0.12 * ridge;
    const valley = lerp(road, -14 + 8 * detail, smoothstep(20, 260, dist));
    const small = (detail - 0.5) * 9 * smoothstep(6, 40, dist);
    const land = lerp(road + mountains, valley, sunward) + small;
    const off = Math.hypot(x - VILLAGE.x, (z - VILLAGE.z) * 1.25);
    if (off > VILLAGE.radius * 1.5) return land;
    return Math.max(land, lerp(-14, WATER_Y + VILLAGE.height + 5 * (detail - 0.5), smoothstep(VILLAGE.radius * 1.4, VILLAGE.radius * 0.3, off)));
  }

  height(x: number, z: number): number {
    const n = this.nearest(x, z);
    const side = n.lateral >= 0 ? 1 : -1;
    const edge = this.edgeAt(n.s, side);
    const d = Math.max(0, n.dist - edge);
    const land = this.broad(x, z, n.dist);
    const inside = this.track.tunnelAt(n.s);
    const f = this.track.frameAt(n.s, this.f);
    const roadY = f.y;
    let edgeY = roadY;
    {
      this.track.profile(f, side * edge, this.prof);
      edgeY += this.prof.h;
    }
    const wall = this.wallAt(n.s, side);
    // Rock face: straight up behind the barrier, a rough shelf, then into the hillside.
    const crag = noise2(x / 9, z / 9, 3);
    const face = wall * (6 + 5 * noise2(n.s / 31, side * 3, 4)) * smoothstep(0.2, 3.2, d) * (1 - smoothstep(16, 55, d)) + wall * crag * 2.2 * saturate(d / 4) * (1 - smoothstep(30, 60, d));
    let y = lerp(edgeY - 0.05, land, smoothstep(0, 42, d)) + face + (crag - 0.5) * 1.1 * saturate(d / 7);
    if (side === LAKE_VIEW.side) {
      const view = within(this.track, n.s, LAKE_VIEW, 70);
      if (view > 0) y = lerp(y, Math.min(y, lerp(edgeY - 0.05, WATER_Y + 2.2, smoothstep(1, 75, d)) + (crag - 0.5) * 1.2 * saturate(d / 7)), smoothstep(0, 1, view));
    }
    const pad = this.padAt(n.s, side, d);
    if (pad > 0) y = lerp(y, edgeY - 0.05, pad);
    if (inside > 0) {
      // Over a tunnel the hill is closed.
      const dome = roadY + 9.5 + 15 * (1 - smoothstep(0, 75, n.dist)) * smoothstep(0, 1, inside * 0.8) + crag * 1.6;
      y = lerp(Math.max(dome, y), Math.max(land, y), smoothstep(45, 100, n.dist));
    }
    return y;
  }

  private inTunnel(s: number): boolean {
    return this.track.tunnelAt(s) > 0;
  }

  /** Mesh in tiles, coloured by slope, height and noise. `sun` bakes the light. */
  build(material: Material, sun: (x: number, y: number, z: number) => number): Group {
    const { track } = this;
    const pts: number[] = [];
    const ys: number[] = [];
    const add = (x: number, z: number, y: number): void => {
      pts.push(x, z);
      ys.push(y);
    };
    const p = { x: 0, y: 0, z: 0 };

    // Rows parallel to the road. The first one is exactly the verge edge.
    const rows = [0, 1.6, 3.4, 7, 13, 21, 31, 44];
    const gap = [1, 1, 2, 3, 4, 6, 8, 12];
    for (let r = 0; r < rows.length; r++)
      for (let i = 0; i < track.count; i += gap[r])
        for (const side of [1, -1]) {
          const s = i * track.ds;
          const lat = side * (this.edgeAt(s, side) + rows[r]);
          track.point(s, lat, p);
          if (r === 0) {
            if (this.inTunnel(s)) continue;
            add(p.x, p.z, p.y);
            continue;
          }
          const n = this.nearest(p.x, p.z);
          // Skip where another part of the lap, or the inside of a hairpin, is closer.
          if (n.dist < Math.abs(lat) - 0.6) continue;
          add(p.x, p.z, this.height(p.x, p.z));
        }
    // The hill over each tunnel, including a crisp row at both portals.
    for (const t of track.data.tunnels) {
      const len = track.wrap(t.to - t.from);
      for (let d = 0.4; d < len; d += d < 3 || d > len - 6 ? 2.2 : 7) {
        const s = track.wrap(t.from + d);
        const e = this.edgeAt(s, 1);
        for (let lat = -e; lat <= e + 0.01; lat += e / 2) {
          track.point(s, lat, p);
          add(p.x, p.z, this.height(p.x, p.z));
        }
      }
    }
    // Open land: finer near the road, coarse far away.
    const rng = makeRng(11);
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const M = 760;
    for (const [step, from, to] of [[17, 50, 150], [32, 150, 330], [70, 330, 3000]] as const)
      for (let x = minX - M; x <= maxX + M; x += step)
        for (let z = minZ - M; z <= maxZ + M; z += step) {
          const qx = x + (rng() - 0.5) * step * 0.7, qz = z + (rng() - 0.5) * step * 0.7;
          const n = this.nearest(qx, qz);
          if (n.dist < from + 9 || n.dist > to) continue;
          add(qx, qz, this.height(qx, qz));
        }

    for (let x = -1.45; x <= 1.45; x += 0.12)
      for (let z = -1.2; z <= 1.2; z += 0.12) {
        const px = VILLAGE.x + (x + (rng() - 0.5) * 0.06) * VILLAGE.radius, pz = VILLAGE.z + (z + (rng() - 0.5) * 0.06) * VILLAGE.radius;
        if (this.nearest(px, pz).dist > 330) add(px, pz, this.height(px, pz));
      }

    const tri = new Delaunator(Float64Array.from(pts)).triangles;
    const vis = new Float32Array(ys.length);
    for (let i = 0; i < ys.length; i++) vis[i] = sun(pts[i * 2], ys[i] + 0.6, pts[i * 2 + 1]);

    // Tiles, flat shaded, one colour per triangle for the faceted look of the period.
    const tiles = new Map<string, { pos: number[]; col: number[]; sun: number[] }>();
    const TILE = 420;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      const cx = (pts[a * 2] + pts[b * 2] + pts[c * 2]) / 3, cz = (pts[a * 2 + 1] + pts[b * 2 + 1] + pts[c * 2 + 1]) / 3;
      const n = this.nearest(cx, cz);
      const side = n.lateral >= 0 ? 1 : -1;
      if (!this.inTunnel(n.s) && n.dist < this.edgeAt(n.s, side) - 0.05) continue;
      // Delaunator returns clockwise triangles in (x, z), which is counter-clockwise from above.
      const e1x = pts[b * 2] - pts[a * 2], e1y = ys[b] - ys[a], e1z = pts[b * 2 + 1] - pts[a * 2 + 1];
      const e2x = pts[c * 2] - pts[a * 2], e2y = ys[c] - ys[a], e2z = pts[c * 2 + 1] - pts[a * 2 + 1];
      let ny = e1z * e2x - e1x * e2z;
      const nx = e1y * e2z - e1z * e2y, nz = e1x * e2y - e1y * e2x;
      const order = ny > 0 ? [a, b, c] : [a, c, b];
      ny = Math.abs(ny);
      const up = ny / (Math.hypot(nx, ny, nz) || 1);
      const y = (ys[a] + ys[b] + ys[c]) / 3;
      const [r, g, bl] = this.tint(cx, y, cz, up, n.dist);
      const key = `${Math.floor(cx / TILE)},${Math.floor(cz / TILE)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, (tile = { pos: [], col: [], sun: [] }));
      for (const i of order) {
        tile.pos.push(pts[i * 2], ys[i], pts[i * 2 + 1]);
        tile.col.push(r, g, bl);
        tile.sun.push(vis[i]);
      }
    }

    const group = new Group();
    group.name = 'terrain';
    for (const [key, tile] of tiles) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(tile.pos), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(tile.col), 3));
      g.setAttribute('sunVis', new BufferAttribute(new Float32Array(tile.sun), 1));
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const mesh = new Mesh(g, material);
      mesh.name = `terrain-${key}`;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }

  /** Linear colour of a facet: grass on flat ground, rock on steep faces, scree in between. */
  private tint(x: number, y: number, z: number, up: number, dist: number): [number, number, number] {
    const n = noise2(x / 23, z / 23, 8), m = noise2(x / 5.3, z / 5.3, 9);
    const grass: [number, number, number] = [0.15 + 0.07 * n, 0.155 + 0.03 * n, 0.05 + 0.015 * n];
    const rock: [number, number, number] = [0.24 + 0.07 * m, 0.185 + 0.055 * m, 0.15 + 0.045 * m];
    const dry = saturate((y - 70) / 90) * 0.7;
    const k = 1 - smoothstep(0.6, 0.82, up + (m - 0.5) * 0.12);
    const shade = 0.86 + 0.28 * m;
    const out: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i++) out[i] = lerp(lerp(grass[i], rock[i] * 0.9, dry), rock[i], k) * shade * (dist < 30 ? 1 : 0.94);
    return out;
  }
}

/** Height raster of the finished terrain, used to march sun rays quickly. */
export class HeightGrid {
  private readonly data: Float32Array;
  private readonly nx: number;
  private readonly nz: number;
  private readonly x0: number;
  private readonly z0: number;

  constructor(terrain: Terrain, private readonly cell = 14, margin = 700) {
    const b = terrain.bounds;
    this.x0 = b.minX - margin;
    this.z0 = b.minZ - margin;
    this.nx = Math.ceil((b.maxX + margin - this.x0) / cell) + 1;
    this.nz = Math.ceil((b.maxZ + margin - this.z0) / cell) + 1;
    this.data = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) this.data[j * this.nx + i] = terrain.height(this.x0 + i * cell, this.z0 + j * cell);
  }

  at(x: number, z: number): number {
    const u = clamp((x - this.x0) / this.cell, 0, this.nx - 1.001), v = clamp((z - this.z0) / this.cell, 0, this.nz - 1.001);
    const i = Math.floor(u), j = Math.floor(v);
    const k = j * this.nx + i;
    return lerp(lerp(this.data[k], this.data[k + 1], u - i), lerp(this.data[k + this.nx], this.data[k + this.nx + 1], u - i), v - j);
  }

  /** 1 when the sun is clear of the hills, 0 when it is behind one, soft in between. */
  sunVisibility(x: number, y: number, z: number, dir: { x: number; y: number; z: number }): number {
    const h = Math.hypot(dir.x, dir.z);
    const dx = dir.x / h, dz = dir.z / h, dy = dir.y / h;
    let vis = 1;
    for (let d = 16; d < 900; d += d < 120 ? 9 : 22) {
      const clear = y + dy * d - this.at(x + dx * d, z + dz * d);
      // The penumbra widens with distance to the ridge.
      vis = Math.min(vis, saturate(0.5 + clear / (0.7 + d * 0.022)));
      if (vis <= 0) return 0;
    }
    return vis;
  }
}
