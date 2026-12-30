import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, FrontSide, Mesh, ShaderMaterial, Sphere, UniformsLib, UniformsUtils, Vector3, type IUniform } from 'three';
import { AIR, TIME, type RGB } from '../materials';
import { FIRST_LETTERED, SPAN, Skin, type CityAtlas } from './atlas';
import { BEAM_LIGHT, type BeamUniforms } from './beams';
import type { Lamps } from './lamps';
import { ROOM_SHEETS } from './rooms';
import { Sheet, WINDOW } from './shopfronts';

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
  /** A sign whose tubes are worn out: it stutters now and then, each seed in its own time. */
  worn?: number;
}

/** Corners a fabric has room for at first. */
const ROOM = 256;
const longer = (from: Float32Array<ArrayBuffer>, n: number): Float32Array<ArrayBuffer> => {
  const to = new Float32Array(n);
  to.set(from);
  return to;
};

/**
 * Collects walls, signs and solids of one part of the city into one geometry. Everything is one
 * material; what a surface looks like comes from its corners: skin, own light, light of the lamps.
 * `ground` is the height of the wet road or water below: the mirror image hangs down from there.
 */
export class Fabric {
  // Rows of numbers that double when they are full: the city has a hundred thousand corners.
  private pos = new Float32Array(3 * ROOM);
  private uv = new Float32Array(2 * ROOM);
  private light = new Float32Array(3 * ROOM);
  private look = new Float32Array(4 * ROOM);
  private idx = new Uint32Array(6 * ROOM);
  private corners = 0;
  private indices = 0;
  ground = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private cos = 1;
  private sin = 0;

  constructor(private readonly lamps: Lamps) {}

  get empty(): boolean {
    return this.indices === 0;
  }

  private grow(corners: number, indices: number): void {
    if (this.corners + corners > this.pos.length / 3) {
      const n = Math.max(this.corners + corners, (this.pos.length / 3) * 2);
      this.pos = longer(this.pos, 3 * n);
      this.uv = longer(this.uv, 2 * n);
      this.light = longer(this.light, 3 * n);
      this.look = longer(this.look, 4 * n);
    }
    if (this.indices + indices > this.idx.length) {
      const idx = new Uint32Array(Math.max(this.indices + indices, this.idx.length * 2));
      idx.set(this.idx);
      this.idx = idx;
    }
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
  sheet(a: P3, b: P3, c: P3, d: P3, { skin = Skin.Plain, emit = 0, tint = WHITE, uv = FULL, cuts = [1, 1], flat, worn = 0 }: Look = {}): this {
    const [nu, nv] = cuts, first = this.corners;
    this.grow((nu + 1) * (nv + 1), nu * nv * 6);
    const { pos, light, idx, ground } = this, tiles = this.uv, looks = this.look;
    let v = first, n = this.indices;
    let nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    // The shader looks into a shop along its own depth, so it has to know which way the wall faces.
    const extra = skin >= Skin.Shops && skin <= Skin.Lobbies ? Math.atan2(nx, nz) : worn;
    for (let j = 0; j <= nv; j++) {
      // Closer together near the street, where the lamps are.
      const t = nv > 1 ? (j / nv) ** 1.6 : j;
      for (let i = 0; i <= nu; i++) {
        const s = i / nu, ka = (1 - s) * (1 - t), kb = s * (1 - t), kc = s * t, kd = (1 - s) * t;
        const x = a[0] * ka + b[0] * kb + c[0] * kc + d[0] * kd, y = a[1] * ka + b[1] * kb + c[1] * kc + d[1] * kd, z = a[2] * ka + b[2] * kb + c[2] * kc + d[2] * kd;
        pos[3 * v] = x;
        pos[3 * v + 1] = y;
        pos[3 * v + 2] = z;
        tiles[2 * v] = uv[0] + (uv[2] - uv[0]) * s;
        tiles[2 * v + 1] = uv[1] + (uv[3] - uv[1]) * t;
        const e = flat === undefined ? this.lamps.on(x + nx * 0.1, y, z + nz * 0.1, nx, ny, nz) : null;
        for (let c = 0; c < 3; c++) light[3 * v + c] = (e ? e[c] : flat!) * tint[c];
        looks[4 * v] = skin;
        looks[4 * v + 1] = emit;
        looks[4 * v + 2] = ground;
        looks[4 * v + 3] = extra;
        v++;
      }
    }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const p = first + j * (nu + 1) + i, q = p + nu + 1;
        idx[n++] = p;
        idx[n++] = p + 1;
        idx[n++] = q + 1;
        idx[n++] = p;
        idx[n++] = q + 1;
        idx[n++] = q;
      }
    this.corners = v;
    this.indices = n;
    return this;
  }

  /** Upright wall from a to b in world x, z; outside is on the right of somebody who walks from b to a. */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, look: Look = {}): this {
    const w = Math.hypot(bx - ax, bz - az);
    return this.sheet([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], { cuts: [Math.max(1, Math.round(w / 9)), Math.max(1, Math.min(4, Math.round((y1 - y0) / 5)))], ...look });
  }

  /** Box in the local frame: centre x, z, bottom y and size. It has a bottom when that is above eye level. `top: null` leaves the lid off. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, look: Look = {}, top: Look | null = look): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], look);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], look);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], look);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], look);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    if (y > 1.4) this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], look);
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

  /** Round pipe between two local points, closed at both ends. */
  pipe(a: P3, b: P3, r: number, sides: number, look: Look = {}, ends: Look = look): this {
    const p = (o: P3, i: number): P3 => {
      const t = (i / sides) * Math.PI * 2, x = Math.cos(t) * r, y = Math.sin(t) * r;
      return [o[0] + u.x * x + w.x * y, o[1] + u.y * x + w.y * y, o[2] + u.z * x + w.z * y];
    };
    d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    u.set(0, 1, 0).cross(d);
    if (u.lengthSq() < 0.01) u.set(1, 0, 0);
    u.normalize();
    w.copy(d).cross(u);
    for (let i = 0; i < sides; i++) {
      this.quad(p(a, i), p(a, i + 1), p(b, i + 1), p(b, i), look);
      this.quad(b, p(b, i), p(b, i + 1), p(b, i + 1), ends).quad(a, p(a, i + 1), p(a, i), p(a, i), ends);
    }
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const n = this.corners;
    g.setAttribute('position', new BufferAttribute(this.pos.slice(0, 3 * n), 3));
    g.setAttribute('uv', new BufferAttribute(this.uv.slice(0, 2 * n), 2));
    g.setAttribute('light', new BufferAttribute(this.light.slice(0, 3 * n), 3));
    g.setAttribute('look', new BufferAttribute(this.look.slice(0, 4 * n), 4));
    g.setIndex(new BufferAttribute(this.idx.slice(0, this.indices), 1));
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

/** Skins of house walls: how many windows their picture has across, and as many floors. */
const WINDOWS = { [Skin.Office]: 8, [Skin.Flats]: 8, [Skin.Hotel]: 8, [Skin.Old]: 4, [Skin.Tower]: 16 } as const;
export type WallSkin = keyof typeof WINDOWS;

/**
 * Part of a wall skin for a wall of this size, from about u, v on. It starts and ends between two windows and between
 * two floors, stretched a little to fit: a pavement or a corner never cuts a window.
 */
export function wholeWindows(skin: WallSkin, width: number, height: number, u: number, v: number): UV {
  const n = WINDOWS[skin], [tw, th] = SPAN[skin], count = (len: number, span: number): number => Math.max(1, Math.round((len / span) * n)) / n;
  const u0 = Math.floor(u * n) / n, v0 = Math.floor(v * n) / n;
  return [u0, v0, u0 + count(width, tw), v0 + count(height, th)];
}

const VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec3 light;
  attribute vec4 look;
  varying vec2 vTile;
  varying vec3 vLight;
  varying vec3 vPlace;
  varying float vEmit;
  varying float vHigh;
  flat varying float vSkin;
  flat varying float vExtra;
  void main() {
    vTile = uv;
    vExtra = look.w;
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

/**
 * Metres into the room until a look leaves the window's outline `lo`..`hi`, along one axis. Straight ahead that is far
 * away: the divisor keeps its sign, or the row of pixels at eye level stops right behind the glass and goes dark.
 */
export const roomReach = (slope: string, p: string, lo: string, hi: string): string =>
  `( ${slope} > 0.0 ? ( ${hi} - ${p} ) / max( ${slope}, 1e-4 ) : ( ${lo} - ${p} ) / min( ${slope}, -1e-4 ) )`;

const FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2DArray skins;
  uniform sampler2DArray rooms;
  uniform float time;
  ${BEAM_LIGHT}
  varying vec2 vTile;
  varying vec3 vLight;
  varying vec3 vPlace;
  varying float vEmit;
  varying float vHigh;
  flat varying float vSkin;
  flat varying float vExtra;

  /* One sheet of a room at p, 0..1 within the field of the shop: light, and how much it covers. */
  vec4 sheetAt( const in vec2 p, const in vec2 field, const in float layer, const in vec2 gx, const in vec2 gy ) {
    vec2 q = ( field + clamp( p, 0.002, 0.998 ) ) * 0.5;
    if ( uRetro.x > 0.0 ) q = ( floor( q * 128.0 ) + 0.5 ) / 128.0;
    return textureGrad( rooms, vec3( q, layer ), gx, gy );
  }

  /* What is behind the glass: a box whose walls all carry the picture of the far one, people in the middle of it, goods in front. */
  vec3 roomAt( const in vec2 p, const in vec2 field ) {
    float first = ( vSkin - ${Skin.Shops.toFixed(1)} ) * ${ROOM_SHEETS.toFixed(1)} - 1.0;
    vec2 gx = dFdx( vTile ), gy = dFdy( vTile );
    #ifdef MIRROR
      vec2 slope = vec2( 0.0 );
      vec3 c = sheetAt( p, field, first + ${Sheet.Wall.toFixed(1)}, gx, gy ).rgb;
    #else
      const vec4 box = vec4( ${WINDOW.left.toFixed(4)}, ${WINDOW.low.toFixed(4)}, ${WINDOW.right.toFixed(4)}, ${WINDOW.high.toFixed(4)} );
      const float deep = 3.0;
      vec3 way = vPlace - cameraPosition;
      vec2 n = vec2( sin( vExtra ), cos( vExtra ) );
      // Parts of the field per metre into the room.
      vec2 slope = vec2( dot( way.xz, vec2( n.y, - n.x ) ), way.y ) / max( 0.08 * length( way ), - dot( way.xz, n ) ) / vec2( 6.0, 4.4 );
      float side = ${roomReach('slope.x', 'p.x', 'box.x', 'box.z')};
      float level = ${roomReach('slope.y', 'p.y', 'box.y', 'box.w')};
      float d = max( 0.0, min( deep, min( side, level ) ) );
      vec2 h = p + slope * d;
      float shade = 1.0 - 0.10 * ( deep - d );
      if ( d == deep ) shade = 0.95;
      else if ( side < level ) {
        // Shelves go on along the side wall.
        h.x = slope.x > 0.0 ? box.z - ( deep - d ) / 6.0 : box.x + ( deep - d ) / 6.0;
        shade *= 0.72;
      } else if ( slope.y > 0.0 ) {
        h.y = box.w - 0.02;
        shade *= 0.80;
      } else {
        h.y = box.y + 0.02 + 0.10 * ( d / deep );
        shade *= 0.45;
      }
      vec3 c = sheetAt( h, field, first + ${Sheet.Wall.toFixed(1)}, gx, gy ).rgb * shade;
    #endif
    for ( float k = ${Sheet.Far.toFixed(1)}; k > 0.5; k -= 1.0 ) {
      float at = k > 1.5 ? 1.5 : 0.45;
      vec2 q = p + slope * at;
      if ( min( q.x, q.y ) < 0.0 || max( q.x, q.y ) > 1.0 ) continue;
      vec4 s = sheetAt( q, field, first + k, gx, gy );
      #ifndef MIRROR
        s *= step( at, d );
      #endif
      c = s.rgb + c * ( 1.0 - s.a );
    }
    return c;
  }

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
    if ( vSkin > ${(Skin.Shops - 0.5).toFixed(1)} && vSkin < ${(Skin.Lobbies + 0.5).toFixed(1)} ) {
      vec2 field = floor( vTile * 2.0 ), p = vTile * 2.0 - field;
      if ( p.y < ${WINDOW.sill.toFixed(4)} ) {
        // Below the sign the light byte says where the wall is; the rest is glass.
        vec3 c = t.rgb * light;
        if ( t.a < 0.98 ) {
          vec3 inside = roomAt( p, field ) * vEmit;
          #ifndef MIRROR
            float facing = abs( dot( normalize( vPlace - cameraPosition ).xz, vec2( sin( vExtra ), cos( vExtra ) ) ) );
            inside = mix( inside, vec3( 0.05, 0.04, 0.09 ) + 0.22 * vLight, 0.05 + 0.55 * pow( 1.0 - facing, 4.0 ) );
          #endif
          c = mix( inside, c, t.a );
        }
        t.rgb = c;
        light = vec3( 1.0 );
        own = 0.0;
      }
    } else if ( vExtra > 0.0 && fract( time * 0.043 + vExtra * 7.31 ) > 0.93 )
      own *= 0.25 + 0.75 * step( 0.45, fract( sin( floor( time * 15.0 ) * 12.9898 + vExtra * 78.2 ) * 43758.5 ) );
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

export function cityMaterials({ skins, rooms }: CityAtlas, beams: BeamUniforms): CityMaterials {
  const shared: Record<string, IUniform> = { skins: { value: skins }, rooms: { value: rooms }, time: TIME, uAir: AIR, ...beams };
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
        vec3 p = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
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

/**
 * A dark triangle smaller than `SPECK`, m², is less than a dot in the picture of the wet road from `FAR` metres on,
 * times the lens: 150 m for the eye of the driver, a kilometre and more for a long lens by the road. `DARK`: light on it.
 */
const SPECK = 0.35, FAR = 87, DARK = 0.5;

/**
 * The corners of a fabric with only the triangles that its mirror image can show. Left out: what lies below the
 * ground, and tops, which a mirror on the ground turns away from every eye. Dark specks come last: `userData.bold`
 * is the length of the index without them.
 */
export function reflection(fabric: BufferGeometry): BufferGeometry {
  const p = fabric.getAttribute('position').array, look = fabric.getAttribute('look').array, light = fabric.getAttribute('light').array, all = fabric.getIndex()!.array;
  const dark = (v: number): boolean => look[4 * v + 1] === 0 && Math.max(light[3 * v], light[3 * v + 1], light[3 * v + 2]) < DARK;
  const bold: number[] = [], specks: number[] = [];
  for (let i = 0; i < all.length; i += 3) {
    const a = all[i], b = all[i + 1], c = all[i + 2], ground = look[4 * a + 2];
    const x = p[3 * a], y = p[3 * a + 1], z = p[3 * a + 2];
    if (y <= ground && p[3 * b + 1] <= ground && p[3 * c + 1] <= ground) continue;
    const ux = p[3 * b] - x, uy = p[3 * b + 1] - y, uz = p[3 * b + 2] - z, vx = p[3 * c] - x, vy = p[3 * c + 1] - y, vz = p[3 * c + 2] - z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, twice = Math.hypot(nx, ny, nz);
    if (ny > 0.9999 * twice) continue;
    (twice < 2 * SPECK && dark(a) && dark(b) && dark(c) ? specks : bold).push(a, b, c);
  }
  const g = new BufferGeometry(), index = new Uint32Array(bold.length + specks.length);
  index.set(bold);
  index.set(specks, bold.length);
  for (const name of ['position', 'uv', 'light', 'look']) g.setAttribute(name, fabric.getAttribute(name));
  g.setIndex(new BufferAttribute(index, 1));
  g.boundingSphere = fabric.boundingSphere;
  g.userData.bold = bold.length;
  return g;
}

/** Mesh of a mirror image: same corners, other material, and a ball around it that lies below the ground. */
export function mirrored(mesh: Mesh, material: ShaderMaterial, ground: number, geometry = mesh.geometry): Mesh {
  const m = new Mesh(geometry, material) as Mesh & { boundingSphere?: Sphere };
  const ball = mesh.geometry.boundingSphere;
  if (ball) {
    m.boundingSphere = ball.clone();
    m.boundingSphere.center.y = 2 * ground - ball.center.y;
  }
  const { bold } = geometry.userData as { bold?: number };
  if (ball && bold !== undefined)
    m.onBeforeRender = (_renderer, _scene, camera) => geometry.setDrawRange(0, ball.distanceToPoint(camera.position) > FAR * camera.projectionMatrix.elements[5] ? bold : Infinity);
  m.frustumCulled = mesh.frustumCulled;
  m.matrixAutoUpdate = false;
  return m;
}
