import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, type Scene } from 'three';
import type { Track } from '../track/track';
import { distanceOf, type LicenceTest } from './licences';

/** Start line, finish gate and stop box of a licence test, laid on the road. The only part of the career that draws. */
export class TestMarkers {
  private readonly meshes: Mesh[] = [];
  private readonly made: { dispose(): void }[] = [];

  constructor(private readonly scene: Scene, private readonly track: Track, test: LicenceTest) {
    const end = test.from + distanceOf(test, track);
    this.band(test.from + 1.6, 0.5, '#fff3df', 0.85);
    if (test.zone === undefined) {
      this.checks(end);
      this.gate(end, '#ffb03a');
    } else {
      this.band(end + test.zone / 2, test.zone, '#ffb03a', 0.4);
      this.band(end, 0.7, '#fff3df', 0.95);
      this.band(end + test.zone, 0.7, '#ff5a36', 0.95);
      this.gate(end, '#fff3df');
      this.gate(end + test.zone, '#ff5a36');
      // Boards before the zone, as at a braking point: 150, 100 and 50 m as three, two and one bar.
      for (let i = 1; i <= 3; i++) for (let k = 0; k < i; k++) this.band(end - i * 50 + k * 1.6, 0.7, '#fff3df', 0.7, 0.35);
    }
  }

  private add(positions: number[], index: number[], color: string, opacity: number): void {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    g.setIndex(index);
    // Lifted off the asphalt and pulled towards the eye, so the paint never flickers.
    const m = new MeshBasicMaterial({ color, transparent: true, opacity, side: DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const mesh = new Mesh(g, m);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.meshes.push(mesh);
    this.made.push(g, m);
  }

  /** Painted strip across the road, `length` metres along it; `share` narrows it to the edges of the lane. */
  private band(s: number, length: number, color: string, opacity: number, share = 1): void {
    const { track } = this;
    const p = { x: 0, y: 0, z: 0 };
    const along = Math.max(1, Math.ceil(length / 2)), across = 4;
    const pos: number[] = [], index: number[] = [];
    const half = track.half[Math.round(track.wrap(s) / track.ds) % track.count];
    for (let i = 0; i <= along; i++)
      for (let j = 0; j <= across; j++) {
        const side = share < 1 ? half * (1 - share + (share * j) / across) : half * ((2 * j) / across - 1);
        track.point(track.wrap(s - length / 2 + (length * i) / along), side, p);
        pos.push(p.x, p.y + 0.03, p.z);
        if (i && j) {
          const a = i * (across + 1) + j, b = a - across - 1;
          index.push(a, a - 1, b, b, a - 1, b - 1);
        }
      }
    this.add(pos, index, color, opacity);
  }

  /** Two rows of checks for a finish line. */
  private checks(s: number): void {
    const { track } = this;
    const half = track.half[Math.round(track.wrap(s) / track.ds) % track.count];
    const p = { x: 0, y: 0, z: 0 };
    const n = 12;
    for (const [shade, color] of [[0, '#fff3df'], [1, '#17121f']] as const) {
      const pos: number[] = [], index: number[] = [];
      for (let row = 0; row < 2; row++)
        for (let j = 0; j < n; j++) {
          if ((row + j) % 2 !== shade) continue;
          const base = pos.length / 3;
          for (const [ds, dj] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
            track.point(track.wrap(s + (row + ds) * 0.8), half * ((2 * (j + dj)) / n - 1), p);
            pos.push(p.x, p.y + 0.03, p.z);
          }
          index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        }
      this.add(pos, index, color, 0.95);
    }
  }

  /** Two posts beside the road that can be seen from far away. */
  private gate(s: number, color: string): void {
    const { track } = this;
    const i = Math.round(track.wrap(s) / track.ds) % track.count;
    const p = { x: 0, y: 0, z: 0 };
    for (const side of [1, -1]) {
      track.point(track.wrap(s), side * (track.half[i] + 0.7), p);
      const w = 0.09, h = 2.6;
      const pos: number[] = [], index: number[] = [];
      for (const [dx, dz] of [[-w, -w], [w, -w], [w, w], [-w, w]]) pos.push(p.x + dx, p.y - 0.3, p.z + dz, p.x + dx, p.y + h, p.z + dz);
      for (let k = 0; k < 4; k++) {
        const a = k * 2, b = ((k + 1) % 4) * 2;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
      this.add(pos, index, color, 0.95);
    }
  }

  dispose(): void {
    for (const m of this.meshes) this.scene.remove(m);
    for (const d of this.made) d.dispose();
  }
}
