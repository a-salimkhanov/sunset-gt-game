import { CircleGeometry, Mesh, type Material } from 'three';
import { Skin } from './atlas';
import { BRIDGE, SEA_Y, inside, pavementAt } from './layout';
import type { Site } from './site';
import { VERGE_OVERLAP } from '../road';

/** Pavements beside the road, the land behind them and the quays where it ends. */
export function buildGround(site: Site): void {
  const { track } = site, step = 2, p = { x: 0, y: 0, z: 0 };
  const corner = (s: number, lat: number, drop = 0): [number, number, number] => {
    track.point(track.wrap(s), lat, p);
    return [p.x, p.y - drop, p.z];
  };
  for (const side of [1, -1] as const)
    for (let i = 0; i < track.count; i += step) {
      const s0 = i * track.ds, s1 = (i + step) * track.ds, w0 = pavementAt(track, s0, side), w1 = pavementAt(track, s1, side);
      const wide = Math.min(w0, w1);
      const wall = (s: number): number => {
        track.frameAt(track.wrap(s), site.f);
        return (side > 0 ? site.f.barrierLeft : -site.f.barrierRight) + VERGE_OVERLAP;
      };
      const a = wall(s0), b = wall(s1), fabric = site.at(s0);
      const y = track.py[i];
      fabric.ground = y;
      if (wide <= 0) continue;
      const near0 = corner(s0, side * a), near1 = corner(s1, side * b), far0 = corner(s0, side * (a + wide)), far1 = corner(s1, side * (b + wide));
      const uv = [0, s0 / 6, wide / 6, s1 / 6] as const;
      if (side > 0) fabric.sheet(far0, near0, near1, far1, { skin: Skin.Paving, uv, cuts: [3, 1], tint: [0.62, 0.62, 0.66] });
      else fabric.sheet(near0, far0, far1, near1, { skin: Skin.Paving, uv, cuts: [3, 1], tint: [0.62, 0.62, 0.66] });
      // A skirt hides the seam to the land, and is the quay wall by the water.
      const deep = 9, low0 = [far0[0], far0[1] - deep, far0[2]] as const, low1 = [far1[0], far1[1] - deep, far1[2]] as const;
      const skirt = { skin: Skin.Steel, uv: [s0 / 8, 0, s1 / 8, 1] as const, tint: [0.5, 0.48, 0.5] as const };
      if (side > 0) fabric.sheet(low1, low0, far0, far1, skirt);
      else fabric.sheet(low0, low1, far1, far0, skirt);
    }

  // Land.
  site.cells((x, z, size, [a, b, c, d]) => {
    const f = site.downtown;
    f.ground = -50;
    f.sheet([x, d, z + size], [x + size, c, z + size], [x + size, b, z], [x, a, z], { skin: Skin.Paving, uv: [0, 0, size / 6, size / 6], tint: [0.34, 0.33, 0.37] });
  });
  // Quays away from the road.
  for (const line of site.coast.quays)
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 24));
      for (let k = 0; k < n; k++) {
        const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n, x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n;
        const f = site.at(site.nearest((x0 + x1) / 2, (z0 + z1) / 2).s);
        f.ground = SEA_Y;
        const top = 3.3, look = { skin: Skin.Steel, uv: [0, 0, 3, 1] as const, tint: [0.42, 0.4, 0.44] as const };
        f.sheet([x1, -2, z1], [x0, -2, z0], [x0, top, z0], [x1, top, z1], look);
        f.sheet([x0, -2, z0], [x1, -2, z1], [x1, top, z1], [x0, top, z0], look);
      }
    }
}

/** The bay reaches to the horizon. Drawn after the land. */
export function buildBay(material: Material): Mesh {
  const water = new Mesh(new CircleGeometry(5200, 48), material);
  water.rotation.x = -Math.PI / 2;
  water.position.y = SEA_Y;
  water.updateMatrix();
  water.matrixAutoUpdate = false;
  water.renderOrder = 900;
  water.name = 'bay';
  return water;
}

export const flying = (site: Site, s: number): boolean => inside(site.track, s, BRIDGE);
