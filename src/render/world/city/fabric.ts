import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, FrontSide, Mesh, ShaderMaterial, Sphere, Uint32BufferAttribute, UniformsLib, UniformsUtils, Vector3, type DataArrayTexture, type IUniform } from 'three';
import { AIR, TIME, type RGB } from '../materials';
import { FIRST_LETTERED, SPAN, Skin } from './atlas';
import { BEAM_LIGHT, type BeamUniforms } from './beams';
import type { Lamps } from './lamps';

export type P3 = readonly [number, number, number];
/** Rectangle of a texture: u0, v0, u1, v1 with v up. */
export type UV = readonly [number, number, number, number];

export const WHITE: RGB = [1, 1, 1];
const FULL: UV = [0, 0, 1, 1];

export interface Look {
  skin?: Skin;
  /** Strength of the light the skin has of its own. */
  emit?: number;
  tint?: RGB;
  uv?: UV;
  /** Corners across and up; light is worked out at each of them. */
  cuts?: readonly [number, number];
  /** Light at the corners instead of what the lamps give: 0 for things that only shine. */
  flat?: number;
}

/**
 * Collects walls, signs and solids of one part of the city into one geometry. Everything is one
 * material; what a surface looks like comes from its corners: skin, own light, light of the lamps.
 * `ground` is the height of the wet road or water below: the mirror image hangs down from there.
 */
export class Fabric {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly light: number[] = [];
  private readonly look: number[] = [];
  private readonly idx: number[] = [];
  ground = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private cos = 1;
  private sin = 0;

  constructor(private readonly lamps: Lamps) {}

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** Local frame of the shapes that follow: +Z along the heading `yaw`, +X to its left, Y up. */
  at(x: number, y: number, z: number, yaw = 0, ground = y): this {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
    this.ground = ground;
    return this;
  }

  private world([x, y, z]: P3): [number, number, number] {
    return [this.ox + x * this.cos + z * this.sin, this.oy + y, this.oz - x * this.sin + z * this.cos];
  }

  /** Four corners counter-clockwise from the lower left one, seen from outside. */
  quad(a: P3, b: P3, c: P3, d: P3, look: Look = {}): this {
    return this.sheet(this.world(a), this.world(b), this.world(c), this.world(d), look);
  }

  /** The same in world coordinates. */
  sheet(a: P3, b: P3, c: P3, d: P3, { skin = Skin.Plain, emit = 0, tint = WHITE, uv = FULL, cuts = [1, 1], flat }: Look = {}): this {
    const { pos, light } = this, [nu, nv] = cuts, first = pos.length / 3;
    let nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (let j = 0; j <= nv; j++) {
      // Closer together near the street, where the lamps are.
      const t = nv > 1 ? (j / nv) ** 1.6 : j;
      for (let i = 0; i <= nu; i++) {
        const s = i / nu, k = [(1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t];
        const x = a[0] * k[0] + b[0] * k[1] + c[0] * k[2] + d[0] * k[3], y = a[1] * k[0] + b[1] * k[1] + c[1] * k[2] + d[1] * k[3], z = a[2] * k[0] + b[2] * k[1] + c[2] * k[2] + d[2] * k[3];
        pos.push(x, y, z);
        this.uv.push(uv[0] + (uv[2] - uv[0]) * s, uv[1] + (uv[3] - uv[1]) * t);
        if (flat === undefined) {
          const e = this.lamps.on(x + nx * 0.1, y, z + nz * 0.1, nx, ny, nz);
          light.push(e[0] * tint[0], e[1] * tint[1], e[2] * tint[2]);
        } else light.push(flat * tint[0], flat * tint[1], flat * tint[2]);
        this.look.push(skin, emit, this.ground);
      }
    }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const p = first + j * (nu + 1) + i, q = p + nu + 1;
        this.idx.push(p, p + 1, q + 1, p, q + 1, q);
      }
    return this;
  }

  /** Upright wall from a to b in world x, z; outside is on the right of somebody who walks from b to a. */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, look: Look = {}): this {
    const w = Math.hypot(bx - ax, bz - az);
    return this.sheet([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], { cuts: [Math.max(1, Math.round(w / 9)), Math.max(1, Math.min(4, Math.round((y1 - y0) / 5)))], ...look });
  }

  /** Box in the local frame: centre x, z, bottom y and size. No bottom. `top: null` leaves the lid off. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, look: Look = {}, top: Look | null = look): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], look);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], look);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], look);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], look);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    return this;
  }

  /** Upright cylinder or cone. */
  post(x: number, y: number, z: number, r0: number, r1: number, h: number, sides: number, look: Look = {}): this {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const p = (r: number, t: number, up: number): P3 => [x + Math.sin(t) * r, up, z + Math.cos(t) * r];
      this.quad(p(r0, a, y), p(r0, b, y), p(r1, b, y + h), p(r1, a, y + h), look);
      if (r1 > 0.05) this.quad(p(r1, a, y + h), p(r1, b, y + h), [x, y + h, z], [x, y + h, z], look);
    }
    return this;
  }

  /** Straight square beam between two local points. */
  beam(a: P3, b: P3, t: number, look: Look = {}): this {
    d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    u.set(0, 1, 0).cross(d);
    if (u.lengthSq() < 0.01) u.set(1, 0, 0);
    u.normalize().multiplyScalar(t / 2);
    w.copy(d).cross(u).normalize().multiplyScalar(t / 2);
    const k = (p: P3, i: number, j: number): P3 => [p[0] + u.x * i + w.x * j, p[1] + u.y * i + w.y * j, p[2] + u.z * i + w.z * j];
    const [ux, uy, uz, wx, wy, wz] = [u.x, u.y, u.z, w.x, w.y, w.z];
    for (const [i, j, m, n] of [[1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1], [1, -1, 1, 1]] as const) {
      u.set(ux, uy, uz);
      w.set(wx, wy, wz);
      this.quad(k(a, i, j), k(a, m, n), k(b, m, n), k(b, i, j), look);
    }
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('light', new BufferAttribute(new Float32Array(this.light), 3));
    g.setAttribute('look', new BufferAttribute(new Float32Array(this.look), 3));
    g.setIndex(new Uint32BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}
const d = new Vector3(), u = new Vector3(), w = new Vector3();

/** Texture rectangle that repeats a skin over a wall of the given size, starting at a random window. */
export function tiles(skin: keyof typeof SPAN, width: number, height: number, shiftU = 0, shiftV = 0): UV {
  const [tw, th] = SPAN[skin];
  return [shiftU, shiftV, shiftU + width / tw, shiftV + height / th];
}

const VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec3 light;
  attribute vec3 look;
  varying vec2 vTile;
  varying vec3 vLight;
  varying vec3 vPlace;
  varying float vEmit;
  varying float vHigh;
  flat varying float vSkin;
  void main() {
    vTile = uv;
    vLight = light;
    vSkin = look.x;
    vEmit = look.y;
    vHigh = position.y - look.z;
    vPlace = position;
    vec3 transformed = position;
    #ifdef MIRROR
      transformed.y = look.z - vHigh;
    #endif
    #include <project_vertex>
    #include <fog_vertex>
  }`;

const FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2DArray skins;
  ${BEAM_LIGHT}
  varying vec2 vTile;
  varying vec3 vLight;
  varying vec3 vPlace;
  varying float vEmit;
  varying float vHigh;
  flat varying float vSkin;
  void main() {
    #ifdef MIRROR
      // What is below the ground has no reflection.
      if ( vHigh < 0.0 ) discard;
    #endif
    vec4 t;
    if ( uRetro.x > 0.0 ) {
      // Hard texels and few of them, but signs stay readable.
      float n = vSkin >= ${FIRST_LETTERED.toFixed(1)} ? 256.0 : 128.0;
      t = textureGrad( skins, vec3( ( floor( vTile * n ) + 0.5 ) / n, vSkin ), dFdx( vTile ), dFdy( vTile ) );
    } else t = texture( skins, vec3( vTile, vSkin ) );
    vec3 light = vLight;
    #ifndef MIRROR
      if ( vHigh < 5.0 ) light += beamOnWall( vPlace.xz ) * clamp( 1.15 - vHigh * 0.34, 0.0, 1.0 );
    #endif
    float own = t.a * vEmit;
    #ifdef MIRROR
      // Neon is far brighter than a screen can show; the film of water only gives a part of it back.
      if ( vSkin >= ${FIRST_LETTERED.toFixed(1)} ) own *= 2.2;
    #endif
    gl_FragColor = vec4( t.rgb * ( light + own ), 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export interface CityMaterials {
  /** As seen, and hanging upside down for the reflection in the wet road. */
  wall: ShaderMaterial;
  wallMirror: ShaderMaterial;
  glow: ShaderMaterial;
  glowMirror: ShaderMaterial;
}

export function cityMaterials(atlas: DataArrayTexture, beams: BeamUniforms): CityMaterials {
  const shared: Record<string, IUniform> = { skins: { value: atlas }, uAir: AIR, ...beams };
  const wall = (mirror: boolean): ShaderMaterial => {
    const m = new ShaderMaterial({ name: 'city', fog: true, side: mirror ? BackSide : FrontSide, uniforms: UniformsUtils.clone(UniformsLib.fog), vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: mirror ? { MIRROR: '' } : {} });
    Object.assign(m.uniforms, shared);
    return m;
  };
  const glow = (mirror: boolean): ShaderMaterial => new ShaderMaterial({
    name: 'city-glow', transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { time: TIME }, defines: mirror ? { MIRROR: '' } : {},
    vertexShader: /* glsl */ `
      attribute vec2 corner;
      attribute vec3 light;
      attribute vec2 look;
      uniform float time;
      varying vec2 vCorner;
      varying vec3 vLight;
      void main() {
        vec3 p = position;
        #ifdef MIRROR
          p.y = 2.0 * look.y - p.y;
        #endif
        vec4 eye = viewMatrix * vec4( p, 1.0 );
        float far_ = length( eye.xyz );
        vCorner = corner;
        // Far lamps never get smaller than a few pixels, and thin out in the haze instead.
        vLight = light * exp( - far_ * 0.0011 ) * smoothstep( 1.5, 7.0, far_ );
        // Red lamps on masts and towers warn aircraft: each one blinks in its own time.
        if ( light.r > 0.8 && light.g + light.b < 0.15 ) vLight *= 0.25 + 0.95 * smoothstep( -0.2, 0.5, sin( time * 2.3 + position.x * 0.37 ) );
        eye.xyz += normalize( - eye.xyz ) * min( 0.5, far_ * 0.1 );
        eye.xy += corner * ( look.x + far_ * 0.0032 );
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying vec3 vLight;
      void main() {
        float a = max( 0.0, 1.0 - length( vCorner ) );
        #ifdef MIRROR
          // Linear light, bright in the middle: it is smeared over many metres of road later.
          gl_FragColor = vec4( vLight * ( a * a * 0.6 + pow( a, 5.0 ) * 14.0 ), a );
        #else
          gl_FragColor = vec4( vLight * ( a * a * a * 0.42 + pow( a, 9.0 ) * 1.3 ), 1.0 );
        #endif
        #include <colorspace_fragment>
      }`,
  });
  return { wall: wall(false), wallMirror: wall(true), glow: glow(false), glowMirror: glow(true) };
}

/** Halos around everything that shines, all in one draw call. */
export class Glows {
  private readonly pos: number[] = [];
  private readonly corner: number[] = [];
  private readonly light: number[] = [];
  private readonly look: number[] = [];
  private readonly idx: number[] = [];

  /** `ground`: where the wet road or the water below it is. */
  add(x: number, y: number, z: number, size: number, colour: RGB, strength: number, ground: number): void {
    const i = this.pos.length / 3;
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.pos.push(x, y, z);
      this.corner.push(cx, cy);
      this.light.push(colour[0] * strength, colour[1] * strength, colour[2] * strength);
      this.look.push(size, ground);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  build(material: ShaderMaterial): Mesh {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('corner', new BufferAttribute(new Float32Array(this.corner), 2));
    g.setAttribute('light', new BufferAttribute(new Float32Array(this.light), 3));
    g.setAttribute('look', new BufferAttribute(new Float32Array(this.look), 2));
    g.setIndex(this.idx);
    const m = new Mesh(g, material);
    m.frustumCulled = false;
    m.raycast = () => {};
    m.name = 'glows';
    m.matrixAutoUpdate = false;
    m.renderOrder = 6;
    return m;
  }
}

/** Mesh of a mirror image: same corners, other material, and a ball around it that lies below the ground. */
export function mirrored(mesh: Mesh, material: ShaderMaterial, ground: number): Mesh {
  const m = new Mesh(mesh.geometry, material) as Mesh & { boundingSphere?: Sphere };
  const ball = mesh.geometry.boundingSphere;
  if (ball) {
    m.boundingSphere = ball.clone();
    m.boundingSphere.center.y = 2 * ground - ball.center.y;
  }
  m.frustumCulled = mesh.frustumCulled;
  m.matrixAutoUpdate = false;
  return m;
}
