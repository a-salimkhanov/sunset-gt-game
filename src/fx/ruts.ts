import { CustomBlending, DstColorFactor, ShaderMaterial, SrcColorFactor } from 'three';

/** Pieces of rut at once and the length of one, m: the last 600 m behind each of six cars. */
export const RUTS = { pieces: 6000, step: 1.2 };

/** One cell of `Worn`, m along the road and across it, how far to the sides it reaches, and the depth at which a place is dug out. */
const ALONG = 2.4, ACROSS = 0.3, SIDE = 12, DUG = 1.1;
/** A pass over a dug out place still leaves this much of its rut. */
const AGAIN = 0.15;

/**
 * How deep the road is dug already. Ruts multiply with what lies under them, so a field that brakes on one line would
 * leave black grooves with white edges: every pass over the same place digs less than the one before.
 */
export class Worn {
  private readonly rows: number;
  private readonly depth: Float32Array;
  /** Number of the piece dug there last: when the ring has come round, the rut is gone. */
  private readonly piece: Int32Array;
  /** Per wheel: the cell it is in, what is left for it to dig there and how much it has dug. */
  private readonly cell: Int32Array;
  private readonly left: Float32Array;
  private readonly own: Float32Array;

  constructor(length: number, wheels: number, private readonly pieces = RUTS.pieces) {
    this.rows = Math.ceil(length / ALONG);
    const cells = this.rows * ((2 * SIDE) / ACROSS);
    this.depth = new Float32Array(cells);
    this.piece = new Int32Array(cells);
    this.cell = new Int32Array(wheels);
    this.left = new Float32Array(wheels);
    this.own = new Float32Array(wheels);
    this.clear();
  }

  /** Depth of the rut wheel `key` leaves here when a fresh road would give `deep`. `made`: pieces of rut so far. */
  dig(key: number, s: number, lateral: number, deep: number, made: number): number {
    const across = (2 * SIDE) / ACROSS;
    const c = (Math.floor(s / ALONG) % this.rows) * across + Math.min(across - 1, Math.max(0, Math.floor((lateral + SIDE) / ACROSS)));
    if (made - this.piece[c] >= this.pieces) this.depth[c] = 0;
    if (c !== this.cell[key]) {
      this.cell[key] = c;
      this.left[key] = Math.max(AGAIN, 1 - this.depth[c] / DUG);
      this.own[key] = 0;
    }
    const d = deep * this.left[key];
    if (d > this.own[key]) {
      this.depth[c] += d - this.own[key];
      this.own[key] = d;
    }
    this.piece[c] = made;
    return d;
  }

  clear(): void {
    this.depth.fill(0);
    this.cell.fill(-1);
  }
}

/**
 * Wheel ruts in gravel, for `Skids`. They have no colour of their own: twice the product with what is there darkens the
 * swept bottom and lifts the pale edges, so a rut fits any road, in the sun and in the shade.
 */
export const rutMaterial = (): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: DstColorFactor,
    blendDst: SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute vec2 tone;
      varying vec3 vRut;
      varying vec2 vGround;
      void main() {
        vec4 eye = viewMatrix * vec4( position, 1.0 );
        // Left and right corner by turns.
        vRut = vec3( float( gl_VertexID & 1 ) * 2.0 - 1.0, tone.x, 1.0 - smoothstep( 60.0, 230.0, length( eye.xyz ) ) );
        vGround = position.xz;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vRut;
      varying vec2 vGround;
      float grain( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        vec4 h = fract( sin( vec4( dot( i, vec2( 12.99, 78.23 ) ), dot( i + vec2( 1.0, 0.0 ), vec2( 12.99, 78.23 ) ), dot( i + vec2( 0.0, 1.0 ), vec2( 12.99, 78.23 ) ), dot( i + 1.0, vec2( 12.99, 78.23 ) ) ) ) * 43758.5 );
        f *= f * ( 3.0 - 2.0 * f );
        return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y );
      }
      void main() {
        float a = abs( vRut.x ), deep = vRut.y, n = grain( vGround * 17.0 );
        // Swept clean in the middle, stones heaped along the edges.
        float bottom = ( 1.0 - smoothstep( 0.42, 0.72, a + ( n - 0.5 ) * 0.34 ) );
        float edge = smoothstep( 0.5, 0.74, a + ( n - 0.5 ) * 0.3 ) * ( 1.0 - smoothstep( 0.8, 1.0, a ) );
        float shade = - bottom * ( 0.10 + 0.17 * deep ) * ( 0.75 + 0.5 * n ) + edge * ( 0.05 + 0.12 * deep ) * ( 0.5 + n );
        gl_FragColor = vec4( vec3( 0.5 ) + 0.5 * shade * vRut.z * min( 1.0, deep * 2.4 ) * vec3( 0.94, 1.0, 1.08 ), 1.0 );
      }`,
  });
