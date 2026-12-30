import { BufferAttribute, BufferGeometry } from 'three';

/** Collects quads along the track into one indexed geometry with uv and vertex colour. */
export class StripBuilder {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly sun: number[] = [];
  private readonly gloss: number[] = [];
  private readonly idx: number[] = [];

  get empty(): boolean {
    return this.idx.length === 0;
  }

  vertex(x: number, y: number, z: number, u: number, v: number, r = 1, g = 1, b = 1, sun = 1): number {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.col.push(r, g, b);
    this.sun.push(sun);
    return this.pos.length / 3 - 1;
  }

  /** For road surfaces only: how damp the last vertex is and how much open sky it sees. */
  shine(wet: number, sky: number): void {
    this.gloss.push(wet, sky);
  }

  /** Counter-clockwise seen from the visible side. */
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    // Baked visibility of the sun, see materials.ts.
    g.setAttribute('sunVis', new BufferAttribute(new Float32Array(this.sun), 1));
    if (this.gloss.length) g.setAttribute('gloss', new BufferAttribute(new Float32Array(this.gloss), 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
