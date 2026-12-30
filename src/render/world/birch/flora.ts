import { BufferAttribute, BufferGeometry, DoubleSide, MeshBasicMaterial, Vector3, type Texture, type Vector2 } from 'three';
import { makeRng } from '../../../core/math';
import { TIME, hazeAtCorners } from '../materials';
import { OUTLINE, cellUv, type Cell } from './textures';

/** Light of the morning for everything that is not lit by three: sun and sky as a plain surface sends them back, linear. */
export interface Morning {
  dir: Vector3;
  sun: Vector3;
  sky: Vector3;
  earth: Vector3;
}

/** Plants are made for a height of 1. */
export interface Plant {
  geometry: BufferGeometry;
}

/** Collects bark and boughs of one plant. `part`: 1 = leaf, and how open the spot is, 0..1. */
class Sprout {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly part: number[] = [];
  private readonly idx: number[] = [];

  private push(p: Vector3, n: Vector3, u: number, v: number, leaf: number, open: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.part.push(leaf, open);
    return this.pos.length / 3 - 1;
  }

  /** A trunk or limb along points with a radius each. */
  limb(cell: Cell, points: readonly { p: Vector3; r: number }[], sides: number, open = 1): this {
    const [u0, v0, u1, v1] = cellUv(cell), rows: number[][] = [];
    points.forEach(({ p, r }, i) => {
      const way = points[Math.min(i + 1, points.length - 1)].p.clone().sub(points[Math.max(i - 1, 0)].p).normalize();
      const a = new Vector3(1, 0, 0).addScaledVector(way, -way.x).normalize(), b = way.clone().cross(a), row: number[] = [];
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2, n = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, -Math.sin(t));
        row.push(this.push(p.clone().addScaledVector(n, r), n, u0 + (u1 - u0) * (k / sides), v0 + (v1 - v0) * Math.min(1, p.y * 1.02 + 0.01), 0, open));
      }
      rows.push(row);
    });
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < sides; k++) this.idx.push(rows[i][k], rows[i + 1][k + 1], rows[i + 1][k], rows[i][k], rows[i][k + 1], rows[i + 1][k + 1]);
    return this;
  }

  /** A flat bough: middle, half width, half height, turn, lean. Lit as a part of a round crown about `core`. */
  card(cell: Cell, at: Vector3, w: number, h: number, yaw: number, lean: number, core: Vector3, flat: number, open: number, mirror = false, taper = 1): this {
    const [u0, v0, u1, v1] = cellUv(cell), c = Math.cos(yaw), s = Math.sin(yaw), k: number[] = [];
    const lie = Math.sqrt(Math.max(0.05, 1 - lean * lean)), cut = (1 - taper) / 2;
    for (const [u, v] of OUTLINE[cell] ?? [[0, 0], [1, 0], [1 - cut, 1], [cut, 1]]) {
      const up = (v * 2 - 1) * h, out = lean * up, side = (u * 2 - 1) * (mirror ? -w : w), p = new Vector3(at.x + c * side + s * out, at.y + up * lie, at.z - s * side + c * out);
      const n = p.clone().sub(core);
      n.y *= flat;
      if (n.lengthSq() < 1e-8) n.set(0, 1, 0);
      n.normalize();
      k.push(this.push(p, n, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v, 1, open * (0.78 + 0.22 * v)));
    }
    for (let i = 1; i + 1 < k.length; i++) this.idx.push(k[0], k[i], k[i + 1]);
    return this;
  }

  /** Two crossed triangles that end in a point. */
  spike(cell: Cell, foot: Vector3, w: number, h: number, core: Vector3): this {
    const [u0, v0, u1, v1] = cellUv(cell);
    for (const yaw of [0, 1.57]) {
      const c = Math.cos(yaw) * w, s = Math.sin(yaw) * w, k = [[-1, 0], [1, 0], [0, 1]].map(([x, y]) => {
        const p = new Vector3(foot.x + c * x, foot.y + h * y, foot.z - s * x), n = p.clone().sub(core).normalize();
        return this.push(p, n, u0 + (u1 - u0) * (0.5 + x * 0.3), v1 - (v1 - v0) * (0.12 + 0.3 * y), 1, 1);
      });
      this.idx.push(k[0], k[1], k[2]);
    }
    return this;
  }

  build(): Plant {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('part', new BufferAttribute(new Float32Array(this.part), 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return { geometry: g };
  }
}

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** A slim trunk that leans a little, limbs that rise, and boughs that hang from them. */
export function birch(seed: number): Plant {
  const rng = makeRng(seed), t = new Sprout(), r = 0.0098, bend = (rng() - 0.5) * 0.05, twist = rng() * 6.28;
  const axis = (y: number): Vector3 => V(Math.cos(twist) * bend * Math.sin(y * 3.4), y, Math.sin(twist) * bend * Math.sin(y * 2.6));
  t.limb('birchBark', [0, 0.02, 0.22, 0.5, 0.78, 0.95].map((y, i) => ({ p: axis(y).setY(i ? y : -0.03), r: r * [1.7, 1.12, 0.92, 0.68, 0.36, 0.08][i] })), 6);
  const boughs: Vector3[] = [];
  const n = 13;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5 * rng()) / n, y = 0.36 + 0.52 * u, a = i * 2.4 + rng() * 0.7, reach = (0.115 - 0.075 * u * u) * (0.75 + 0.5 * rng());
    const from = axis(y - 0.07 - 0.03 * rng()), to = V(from.x + Math.cos(a) * reach, y + 0.035, from.z + Math.sin(a) * reach);
    if (i < 6) t.limb('darkBark', [{ p: from, r: 0.0032 }, { p: to, r: 0.0009 }], 3, 0.7);
    boughs.push(to);
  }
  const core = V(0, 0.6, 0);
  boughs.forEach((p, i) => {
    const u = i / n, size = (0.098 - 0.03 * u) * (0.9 + 0.3 * rng()), a = Math.atan2(p.x, p.z);
    t.card(rng() < 0.55 ? 'sprayA' : 'sprayB', V(p.x * 1.02, p.y - size * 0.62, p.z * 1.02), size, size * 1.22, a + (rng() - 0.5) * 1.7 + (i % 2 ? 1.3 : 0), 0, core, 0.55, 0.62 + 0.38 * u, rng() < 0.5);
  });
  for (const a of [0, 1.05, 2.1]) t.card('top', axis(0.87), 0.062, 0.135, twist + a, 0, core, 0.6, 1, a > 1);
  t.card('sprayA', axis(0.60), 0.105, 0.14, twist, 0, core, 0.55, 0.66).card('sprayB', axis(0.66), 0.10, 0.13, twist + 1.6, 0, core, 0.55, 0.72);
  return t.build();
}

/** Tiers of drooping boughs around a dark trunk. */
export function spruce(seed: number): Plant {
  const rng = makeRng(seed), t = new Sprout();
  t.limb('darkBark', [{ p: V(0, -0.03, 0), r: 0.016 }, { p: V(0, 0.4, 0), r: 0.009 }, { p: V(0, 0.98, 0), r: 0.001 }], 5);
  const core = V(0, 0.42, 0), tiers = 9;
  for (let i = 0; i < tiers; i++) {
    const u = i / (tiers - 1), y = 0.14 + 0.77 * u, wide = 0.172 * (1 - u) ** 0.9 + 0.016, sides = i < 4 ? 5 : 4, taper = Math.max(0.12, 0.62 - 0.5 * u);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * 6.283 + i * 1.1 + rng() * 0.3, w = wide * Math.tan(Math.PI / sides) * 1.25, h = 0.066 + 0.055 * (1 - u);
      // Every bough leans out from the trunk like the side of a tent.
      t.card('spruce', V(Math.sin(a) * wide * 0.56, y - h * 0.2, Math.cos(a) * wide * 0.56), w, h, a, -Math.min(0.86, (wide * 0.62) / h), core, 0.4, 0.5 + 0.5 * u, rng() < 0.5, taper);
    }
  }
  // The tip is a shoot, not a card, or it would end in a square.
  t.spike('spruce', V(0, 0.84, 0), 0.036, 0.17, core);
  return t.build();
}

/** Round crown of lumps on a short trunk: maple, oak and willow. */
export function round(seed: number, o: { low: number; half: number; trunk: number; lumps: number; size: number; cell: Cell; hang?: boolean }): Plant {
  const rng = makeRng(seed), t = new Sprout(), mid = (1 + o.low) / 2;
  t.limb('darkBark', [{ p: V(0, -0.03, 0), r: o.trunk * 1.5 }, { p: V(0.004, 0.04, 0), r: o.trunk }, { p: V(-0.01, o.low + 0.1, 0.01), r: o.trunk * 0.72 }], 6);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + rng() * 0.6, reach = o.half * (0.4 + 0.3 * rng());
    t.limb('darkBark', [{ p: V(-0.01, o.low + 0.05 + 0.03 * i * 0.5, 0.01), r: o.trunk * 0.5 }, { p: V(Math.cos(a) * reach, mid + 0.1 * rng(), Math.sin(a) * reach), r: o.trunk * 0.12 }], 4, 0.7);
  }
  const core = V(0, mid, 0);
  // Dark leaves inside, so that nobody looks through the crown.
  for (let i = 0; i < 4; i++) t.card(o.cell, V((rng() - 0.5) * o.half * 0.5, mid + (i - 1.5) * (1 - o.low) * 0.13, (rng() - 0.5) * o.half * 0.5), o.half * 0.62, (1 - o.low) * 0.3, i * 0.8, 0, core, 0.9, 0.42, i % 2 > 0);
  for (let i = 0; i < o.lumps; i++) {
    const y = 1 - (2 * (i + 0.5)) / o.lumps, a = i * 2.4 + rng() * 0.4, ring = Math.sqrt(1 - y * y), k = 0.62 + 0.24 * rng(), s = o.size * (0.85 + 0.4 * rng());
    const p = V(Math.cos(a) * ring * (o.half - s * 0.45) * k * 1.25, mid + y * ((1 - o.low) / 2 - s * 0.45) * 1.02, Math.sin(a) * ring * (o.half - s * 0.45) * k * 1.25);
    t.card(o.cell, p, s, s * (o.hang ? 1.35 : 0.95), a + 1.57 + (rng() - 0.5) * 1.4, (rng() - 0.5) * 0.5, core, 0.9, 0.55 + 0.45 * ((y + 1) / 2), rng() < 0.5);
  }
  return t.build();
}

/** What a trunk of any kind looks like to the sun: height 1, radius 1 above the roots. */
export function pole(): BufferGeometry {
  return new Sprout().limb('darkBark', [{ p: V(0, -0.03, 0), r: 1.6 }, { p: V(0, 0.1, 0), r: 1 }, { p: V(0, 0.92, 0), r: 0.15 }], 4).build().geometry;
}

/** Two or three crossed pictures that stand on the ground: bushes, tufts of grass, reeds. */
export function crossed(cell: Cell, half: number, n: number, open = 0.5): Plant {
  const t = new Sprout();
  for (let i = 0; i < n; i++) t.card(cell, V(0, 0.48, 0), half, 0.5, (i / n) * Math.PI + 0.3, 0, V(0, 0.1, 0), 0.8, open + 0.4, i % 2 === 1);
  return t.build();
}

/** GLSL: light on a leaf or on bark. Leaves let the sun through and glow against it. */
const LIGHT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSky;
uniform vec3 uEarth;
vec3 daylight( vec3 n, vec3 eyeRay, float leaf, float open, float sun ) {
	float nl = dot( n, uSunDir ), thru = max( dot( eyeRay, uSunDir ), 0.0 );
	float lit = mix( max( nl, 0.0 ), 0.16 + 0.60 * smoothstep( - 0.75, 1.0, nl ) + 0.95 * thru * thru * thru, leaf );
	return mix( uEarth, uSky, 0.5 + 0.5 * n.y ) * open + uSunLight * lit * sun * mix( 1.0, 0.45 + 0.55 * open, leaf );
}
`;

const lights = (m: Morning): Record<string, { value: Vector3 }> => ({ uSunDir: { value: m.dir }, uSunLight: { value: m.sun }, uSky: { value: m.sky }, uEarth: { value: m.earth } });

/** Sharp leaves far away: smaller pictures lose their thin parts, so the coverage is made up for. */
const LEAF_ALPHA = (size: string): string => /* glsl */ `
	{
		vec2 px = fwidth( vMapUv / vRetroW ) * ${size};
		diffuseColor.a *= 1.0 + 0.32 * max( 0.0, log2( max( px.x, px.y ) ) );
	}`;

/** Distance where a plant changes from boughs to a picture, m. Every plant has its own, a little off. */
export const NEAR = 84;
export const REACH = { value: NEAR };
const switchAt = (reach: number): string => `${reach === NEAR ? 'uReach' : reach.toFixed(1)} * ( 0.88 + 0.24 * fract( root.x * 0.37 + root.z * 0.61 ) )`;

/**
 * Plants close to the camera. Instanced: `tint` is the colour of the leaves, `lit` the sun on the
 * crown, the sun on the foot and the height in metres.
 */
export function boughs(map: Texture, morning: Morning, reach = NEAR, sway = 0.012): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ map, alphaTest: 0.42, side: DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights(morning), { uTime: TIME, uReach: REACH });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${LIGHT}
uniform float uTime;
uniform float uReach;
attribute vec2 part;
attribute vec3 tint;
attribute vec3 lit;
varying vec3 vShine;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	vec3 root = instanceMatrix[3].xyz;
	{
		float far = distance( cameraPosition.xz, root.xz );
		if ( far > ${switchAt(reach)} ) transformed *= 0.0;
		float gust = 0.55 + 0.45 * sin( uTime * 0.6 - dot( root.xz, vec2( 0.021, 0.013 ) ) );
		float bend = position.y * position.y * ${sway.toFixed(4)} * gust;
		transformed.x += bend * sin( uTime * 1.3 + root.x * 0.7 + root.z * 0.31 ) + part.x * 0.0022 * sin( uTime * 4.1 + position.y * 60.0 + root.x );
		transformed.z += bend * 0.7 * cos( uTime * 1.1 + root.z * 0.6 ) + part.x * 0.0022 * cos( uTime * 3.7 + position.x * 70.0 + root.z );
		vec3 n = normalize( mat3( instanceMatrix ) * normal ), at = ( instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
		float sun = mix( lit.y, lit.x, smoothstep( 0.0, 0.55, position.y ) );
		vShine = daylight( n, normalize( at - cameraPosition ), part.x, part.y, sun ) * mix( vec3( 1.0 ), tint, part.x );
	}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShine;')
      .replace('#include <map_fragment>', `#include <map_fragment>\n${LEAF_ALPHA('vec2( 2048.0, 1024.0 )')}\n\tdiffuseColor.rgb *= vShine;`);
    hazeAtCorners(shader);
  };
  m.customProgramCacheKey = () => `boughs ${reach} ${sway}`;
  return m;
}

/** Paints plants for the pictures far away: red = leaf, green = bark, blue = where the surface looks, left to right. */
export function portraitMaterial(map: Texture): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ map, alphaTest: 0.42, side: DoubleSide, fog: false, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 part;\nvarying vec3 vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPart = vec3( part, normalize( mat3( modelViewMatrix ) * normal ).x * 0.5 + 0.5 );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
      .replace('#include <opaque_fragment>', `
	float grey = dot( diffuseColor.rgb, vec3( 0.34, 0.5, 0.16 ) ) * vPart.y;
	gl_FragColor = vec4( grey * vPart.x, grey * ( 1.0 - vPart.x ), vPart.z, 1.0 );`)
      .replace('#include <colorspace_fragment>', '');
  };
  m.customProgramCacheKey = () => 'portrait';
  return m;
}

/** Heights at which the outline of a far plant is known. */
export const LEVELS = [0, 0.17, 0.32, 0.55, 0.8, 1] as const;

/**
 * Plants far away: one upright picture each, turned to the camera and cut along the plant. `cell`:
 * rectangle in the picture; `lit`: sun on crown and foot, width over height (negative: mirrored) and
 * which plant it is; `edges`: left and right end of every plant at every level, in widths.
 */
export function pictures(map: Texture, morning: Morning, edges: readonly Vector2[], reach = NEAR): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ map, alphaTest: 0.4, alphaToCoverage: true, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights(morning), { uReach: REACH, uEdge: { value: edges } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uReach;
uniform vec2 uEdge[${edges.length}];
attribute vec4 place;
attribute vec4 cell;
attribute vec3 tint;
attribute vec4 lit;
varying vec3 vTint;
varying vec4 vLit;
varying vec3 vAside;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
	vec2 edge = uEdge[int( lit.w ) * ${LEVELS.length} + int( position.z )];
	float aside = mix( edge.x, edge.y, position.x );
	vMapUv = mix( cell.xy, cell.zw, vec2( aside + 0.5, position.y ) );`)
      .replace('#include <begin_vertex>', `
	vec3 root = place.xyz, transformed;
	{
		vec2 way = root.xz - cameraPosition.xz;
		float far = length( way );
		way /= max( far, 0.01 );
		vAside = vec3( - way.y, way );
		float show = far > ${switchAt(reach)} || abs( lit.z ) > 1.2 ? 1.0 : 0.0;
		transformed = root + vec3( - way.y, 0.0, way.x ) * ( aside * place.w * lit.z * show ) + vec3( 0.0, position.y * place.w * show, 0.0 );
		vTint = tint;
		vLit = vec4( lit.xyz, position.y );
	}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${LIGHT}\nvarying vec3 vTint;\nvarying vec4 vLit;\nvarying vec3 vAside;`)
      .replace('#include <map_fragment>', `
	vec4 seen = texture2D( map, vMapUv / vRetroW );
	diffuseColor.a = seen.a;
	${LEAF_ALPHA('vec2( 1024.0, 512.0 )')}
	{
		// The picture is stored with its colours already thinned by the holes.
		seen.rgb /= max( seen.a, 0.02 );
		float x = ( seen.b * 2.0 - 1.0 ) * sign( vLit.z ), leaf = clamp( seen.r / max( seen.r + seen.g, 0.001 ), 0.0, 1.0 );
		vec3 to = vec3( vAside.y, 0.0, vAside.z ), n = normalize( vec3( vAside.x, 0.0, vAside.y ) * x - to * sqrt( max( 0.0, 1.0 - x * x ) ) * 0.8 + vec3( 0.0, ( vLit.w - 0.45 ) * leaf, 0.0 ) );
		diffuseColor.rgb = daylight( n, to, leaf, 0.9, mix( vLit.y, vLit.x, smoothstep( 0.0, 0.55, vLit.w ) ) ) * ( vTint * seen.r + vec3( seen.g ) );
	}`);
    hazeAtCorners(shader);
  };
  m.customProgramCacheKey = () => `pictures ${reach}`;
  return m;
}
