import { Group, Mesh, MeshLambertMaterial } from 'three';
import { makeFrame, type Track } from '../../../track/track';
import { startLine } from '../barriers';
import { withBakedSun } from '../materials';
import { StripBuilder } from '../ribbon';
import { decalTexture } from '../textures';
import type { Shade } from './shade';

/** Lime on the gravel: grid boxes and the line. Worn dashes through the village. */
export function buildPaint(track: Track, shade: Shade): Group {
  const group = new Group(), b = new StripBuilder(), f = makeFrame(), p = { x: 0, y: 0, z: 0 };
  const strip = (from: number, length: number, lat: number, w: number, tone: number): void => {
    const n = Math.max(1, Math.ceil(length / 2));
    let prev: [number, number] | null = null;
    for (let i = 0; i <= n; i++) {
      const s = track.wrap(from + (i / n) * length), row = [lat + w / 2, lat - w / 2].map((l, k) => {
        track.point(s, l, p);
        return b.vertex(p.x, p.y + 0.006, p.z, 0.56 + 0.4 * k, (i / n) * (length / 5) + from * 0.37, tone, tone, tone, shade.sunAt(p.x, p.z));
      }) as [number, number];
      if (prev) b.quad(prev[0], prev[1], row[1], row[0]);
      prev = row;
    }
  };
  // Matches the slots of Session.toGrid.
  for (let slot = 0; slot < 8; slot++) {
    const s = track.wrap(-14 - slot * 9), l = slot % 2 === 0 ? 2.1 : -2.1;
    strip(s + 2.3, 0.2, l, 2.3, 1);
    for (const e of [1.06, -1.06]) strip(s + 1.1, 1.3, l + e, 0.17, 1);
  }
  for (const t of track.data.tarmac ?? []) for (let s = t.from + 14; s < t.to - 12; s += 8) strip(s, 2.8, 0, 0.13, 0.7);
  const mesh = new Mesh(b.build(), withBakedSun(new MeshLambertMaterial({ map: decalTexture(), vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })));
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  mesh.matrixAutoUpdate = false;
  track.frameAt(0, f);
  const line = startLine(f.half), root = new Group();
  root.position.set(f.x, f.y, f.z);
  root.rotation.y = Math.atan2(f.tx, f.tz);
  root.add(line);
  group.add(mesh, root);
  return group;
}
