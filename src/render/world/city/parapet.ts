import { setBack } from '../barriers';
import { Panel, Skin } from './atlas';
import { Fabric, type Look, type P3 } from './fabric';
import { ROADSIDE, TUNNEL, WALLS, inside } from './layout';
import type { Site } from './site';

/** Length of one cast part, half of the picture of a wall. */
const PART = 4;
/** Adverts stand in runs of the same name with plain wall between: a row that changes every four metres is only noise at speed. */
const RUN = 4, GAP = 5;
const TOP = 0.95;

/**
 * Low concrete walls: a face that leans back a little, with something calm painted on it, a pale
 * edge along the top and the back. Left out of the mirror in the road, like all fences: seen from
 * a car it would hide everything the wet street shows.
 */
export function buildParapet(site: Site): Fabric[] {
  const { track } = site, parts = site.parts.map(() => new Fabric(site.lamps));
  for (const { from, to, side, style } of WALLS) {
    const len = track.wrap(to - from), n = Math.round(len / PART);
    const [starts, ends] = [from, to].map((s) => !inside(track, s, TUNNEL, 1));
    // The first and the last part reach a little further, to meet the rail that ends there.
    const at = (k: number, back: number, up: number): P3 => {
      const s = track.wrap(from + (k * len) / n + (k === 0 && starts ? -1.5 : k === n && ends ? 1.5 : 0));
      const b = site.beside(s, side, back + setBack(track, ROADSIDE, s, side));
      return [b.x, b.y + up, b.z];
    };
    for (let k = 0; k < n; k++) {
      const s = track.wrap(from + ((k + 0.5) * len) / n), f = parts[Math.floor(s / track.length * parts.length) % parts.length];
      f.ground = track.py[Math.floor(s / track.ds) % track.count];
      const run = Math.floor(k / (RUN + GAP)), inRun = k % (RUN + GAP);
      let row = { adverts: Panel.Stripe, stripe: Panel.Stripe, waves: Panel.Waves, bare: Panel.Bare }[style], half = k % 2;
      if (style === 'adverts' ? inRun < RUN : style !== 'stripe' && style !== 'bare' && run % 3 === 1 && inRun < 2) {
        const ad = (run * 5 + (side > 0 ? 0 : 3)) % 6;
        row = Panel.AdsA + (ad >> 1);
        half = ad % 2;
      }
      const v1 = 1 - row / 8 - 0.004, v0 = 1 - (row + 1) / 8 + 0.004, u = half / 2;
      // Seen from the road the left wall runs from left to right with the lap, the right one against it.
      const [a, b] = side > 0 ? [k, k + 1] : [k + 1, k];
      const plain = row < Panel.AdsA || row > Panel.AdsC ? 0.50 : 0.80;
      const face: Look = { skin: Skin.Panels, emit: 1, tint: [plain, plain, plain], uv: [u + 0.001, v0, u + 0.499, v1] }, edge: Look = { tint: [0.44, 0.42, 0.41] }, rear: Look = { tint: [0.27, 0.265, 0.275] };
      f.sheet(at(a, 0, -0.05), at(b, 0, -0.05), at(b, 0.08, TOP - 0.07), at(a, 0.08, TOP - 0.07), face);
      f.sheet(at(a, 0.08, TOP - 0.07), at(b, 0.08, TOP - 0.07), at(b, 0.13, TOP), at(a, 0.13, TOP), edge);
      f.sheet(at(a, 0.13, TOP), at(b, 0.13, TOP), at(b, 0.38, TOP), at(a, 0.38, TOP), edge);
      f.sheet(at(b, 0.42, -0.3), at(a, 0.42, -0.3), at(a, 0.38, TOP), at(b, 0.38, TOP), rear);
      if (k === 0 && starts) {
        // The end that faces the cars, in red and white.
        const v = 1 - Panel.Hazard / 8 - 0.004, look: Look = { skin: Skin.Panels, emit: 0.6, uv: [0.01, v - 0.117, 0.13, v] };
        const near = at(0, 0, -0.05), far = at(0, 0.42, -0.05), nearTop = at(0, 0.12, TOP), farTop = at(0, 0.38, TOP);
        if (side > 0) f.sheet(far, near, nearTop, farTop, look);
        else f.sheet(near, far, farTop, nearTop, look);
      }
    }
  }
  return parts.filter((f) => !f.empty);
}
