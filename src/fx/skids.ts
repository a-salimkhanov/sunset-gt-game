import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, ShaderMaterial } from 'three';
import type { Vec3 } from '../core/math';

/** Pieces of rubber on the road at once; the oldest disappears first. About 900 m of marks. */
export const PIECES = 2400;
/** Length of one piece, m, unless told otherwise. */
const STEP = 0.4;
/** Height above the road, m. The road mesh is a little flatter than the surface the tyres feel. */
const LIFT = 0.014;

/** End of a running mark: two points across the tyre and how dark it is there. */
interface End {
  lx: number;
  ly: number;
  lz: number;
  rx: number;
  ry: number;
  rz: number;
  a: number;
}

interface Trail {
  /** Piece being stretched, -1 between two pieces. */
  piece: number;
  /** Null until the tyre has moved far enough to know its direction. */
  from: End | null;
  x: number;
  y: number;
  z: number;
  soil: number;
}

/** Marks of tyres in one mesh: a ring of quads, of which only the ones being written are sent to the card. */
export class Skids {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly pos: BufferAttribute;
  private readonly tone: BufferAttribute;
  private readonly trails = new Map<number, Trail>();
  private next = 0;
  /** Pieces on the road; the draw range grows until the ring is full. */
  used = 0;
  /** Pieces begun since the start, the ones written over included. */
  made = 0;

  constructor(material: ShaderMaterial, private readonly pieces = PIECES, private readonly step = STEP) {
    const g = new BufferGeometry();
    this.pos = new BufferAttribute(new Float32Array(pieces * 12), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    // Opacity, and 1 for torn-up earth instead of rubber.
    this.tone = new BufferAttribute(new Float32Array(pieces * 8), 2).setUsage(DynamicDrawUsage) as BufferAttribute;
    const index = new Uint32Array(pieces * 6);
    for (let i = 0; i < pieces; i++) index.set([i * 4, i * 4 + 1, i * 4 + 3, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
    g.setAttribute('position', this.pos);
    g.setAttribute('tone', this.tone);
    g.setIndex(new BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'skids';
  }

  /**
   * Extends the mark of one wheel to where it stands now. `key` is unique per wheel, `dark` 0
   * lifts the tyre. The direction of the mark comes from its own path.
   */
  draw(key: number, x: number, y: number, z: number, normal: Vec3, width: number, dark: number, soil: boolean): void {
    let t = this.trails.get(key);
    if (dark <= 0) {
      this.trails.delete(key);
      return;
    }
    const kind = soil ? 1 : 0;
    if (t && (t.soil !== kind || Math.hypot(x - t.x, z - t.z) > 4)) t = undefined;
    if (!t) {
      this.trails.set(key, { piece: -1, from: null, x, y, z, soil: kind });
      return;
    }
    const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    // Across the path and along the ground.
    const ax = dz / d, az = -dx / d, ay = -(normal.x * ax + normal.z * az) / normal.y, h = width / 2;
    const end: End = {
      lx: x + ax * h + normal.x * LIFT, ly: y + ay * h + normal.y * LIFT, lz: z + az * h + normal.z * LIFT,
      rx: x - ax * h + normal.x * LIFT, ry: y - ay * h + normal.y * LIFT, rz: z - az * h + normal.z * LIFT,
      a: dark,
    };
    // A mark fades in from where the slide began.
    t.from ??= { lx: end.lx - dx, ly: end.ly - y + t.y, lz: end.lz - dz, rx: end.rx - dx, ry: end.ry - y + t.y, rz: end.rz - dz, a: 0 };
    if (t.piece < 0) {
      t.piece = this.next;
      this.next = (this.next + 1) % this.pieces;
      this.used = Math.min(this.used + 1, this.pieces);
      this.made++;
      this.mesh.geometry.setDrawRange(0, this.used * 6);
    }
    this.write(t.piece, t.from, end, kind);
    if (d >= this.step) {
      t.piece = -1;
      t.from = end;
      t.x = x;
      t.y = y;
      t.z = z;
    }
  }

  private write(i: number, a: End, b: End, soil: number): void {
    const { pos, tone } = this, v = i * 4;
    pos.setXYZ(v, a.lx, a.ly, a.lz);
    pos.setXYZ(v + 1, a.rx, a.ry, a.rz);
    pos.setXYZ(v + 2, b.lx, b.ly, b.lz);
    pos.setXYZ(v + 3, b.rx, b.ry, b.rz);
    tone.setXY(v, a.a, soil);
    tone.setXY(v + 1, a.a, soil);
    tone.setXY(v + 2, b.a, soil);
    tone.setXY(v + 3, b.a, soil);
    pos.addUpdateRange(i * 12, 12);
    tone.addUpdateRange(i * 8, 8);
    pos.needsUpdate = tone.needsUpdate = true;
  }

  /** Lifts all tyres, e.g. when time jumps. */
  lift(): void {
    this.trails.clear();
  }

  clear(): void {
    this.lift();
    this.next = this.used = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

/** Dark, see-through, fades in the haze. One material for every set of marks. */
export const skidMaterial = (): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute vec2 tone;
      varying vec2 vTone;
      void main() {
        vec4 eye = viewMatrix * vec4( position, 1.0 );
        float far_ = length( eye.xyz );
        vTone = vec2( tone.x * ( 1.0 - smoothstep( 90.0, 320.0, far_ ) ), tone.y );
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vTone;
      void main() {
        gl_FragColor = vec4( mix( vec3( 0.012, 0.011, 0.014 ), vec3( 0.045, 0.026, 0.013 ), vTone.y ), vTone.x * mix( 0.62, 0.5, vTone.y ) );
        #include <colorspace_fragment>
      }`,
  });
