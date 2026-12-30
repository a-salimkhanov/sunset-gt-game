import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { makeRng } from '../../core/math';
import { DUST, EARTH, MUD } from '../../fx/soil';

/**
 * What a gravel road leaves on a car. Only cars with the gravel kit carry this code, in shader
 * programs of their own; the others are drawn exactly as before.
 *
 * Two layers: a film of dry dust that dulls everything a little, and splashes on top. Where they
 * come first is a rule about places (sills, behind the wheels, the tail), the same for all models.
 * The shape of a splash comes from one picture: every texel says how early it gets dirty.
 */

const SIZE = 256;

/** Tileable smooth noise 0..1 with `m` cells across the picture. */
function clouds(m: number, rng: () => number): (x: number, y: number) => number {
  const g = Array.from({ length: m * m }, rng);
  const s = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = (x / SIZE) * m, fy = (y / SIZE) * m, ix = Math.floor(fx), iy = Math.floor(fy), tx = s(fx - ix), ty = s(fy - iy);
    const at = (i: number, j: number): number => g[(((j % m) + m) % m) * m + (((i % m) + m) % m)];
    return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
  };
}

/**
 * R: the order in which places get dirty, spread evenly, so that a cover of 0.3 dirties 30 % of them.
 * G: grain of the dirt. B: large soft patches. A: thick clots.
 */
export function paintSplash(): Uint8Array {
  const n = SIZE, rng = makeRng(311), order = new Float32Array(n * n), clot = new Float32Array(n * n);
  const wide = [clouds(4, rng), clouds(9, rng), clouds(23, rng), clouds(61, rng)], patch = [clouds(3, rng), clouds(7, rng), clouds(15, rng)], grain = clouds(97, rng);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) order[y * n + x] = 1 + 0.5 * (0.3 * wide[0](x, y) + 0.32 * wide[1](x, y) + 0.24 * wide[2](x, y) + 0.14 * wide[3](x, y));
  /** A drop that hit and burst: a lumpy blot, drawn out along the car, with a tail of smaller ones. */
  const drop = (cx: number, cy: number, r: number, long: number, when: number): void => {
    const turn = rng() * 6.28, lumps = 3 + Math.floor(rng() * 4), reach = Math.ceil(r * long * 1.4) + 1;
    for (let j = -reach; j <= reach; j++)
      for (let i = -reach; i <= reach; i++) {
        const u = i / long, a = Math.atan2(j, u), edge = r * (1 + 0.13 * Math.sin(a * lumps + turn) + 0.07 * Math.sin(a * 7 + turn * 3));
        const d = Math.hypot(u, j) / edge;
        if (d > 1.25) continue;
        const k = ((((cy + j) | 0) + n * 4) % n) * n + ((((cx + i) | 0) + n * 4) % n);
        order[k] = Math.min(order[k], when + 0.5 * Math.max(0, d - 0.55));
        if (r > 3) clot[k] = Math.max(clot[k], 1 - d * d);
      }
  };
  for (let i = 0; i < 900; i++) {
    const r = 0.6 + 7 * rng() ** 5, x = rng() * n, y = rng() * n, long = 1 + rng() * 1.3, when = 0.15 + 0.85 * rng() ** 0.7;
    drop(x, y, r, long, when);
    for (let k = 0; r > 3 && k < 5; k++) drop(x - r * (1.5 + rng() * 3), y + (rng() - 0.3) * r * 3, r * (0.12 + 0.2 * rng()), 1.5, when + 0.12 * rng());
  }
  // Even out the order: the share of texels below a value is that value.
  const rank = Array.from(order.keys()).sort((a, b) => order[a] - order[b]);
  const out = new Uint8Array(n * n * 4);
  rank.forEach((k, i) => (out[k * 4] = Math.round((i / (n * n - 1)) * 255)));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = y * n + x;
      out[k * 4 + 1] = 255 * (0.55 * grain(x, y) + 0.45 * rng());
      out[k * 4 + 2] = 255 * (0.5 * patch[0](x, y) + 0.32 * patch[1](x, y) + 0.18 * patch[2](x, y));
      out[k * 4 + 3] = 255 * clot[k];
    }
  return out;
}

let splash: DataTexture | null = null;

export function splashTexture(): DataTexture {
  if (splash) return splash;
  splash = new DataTexture(paintSplash(), SIZE, SIZE, RGBAFormat, UnsignedByteType);
  splash.colorSpace = NoColorSpace;
  splash.wrapS = splash.wrapT = RepeatWrapping;
  splash.magFilter = LinearFilter;
  splash.minFilter = LinearMipmapLinearFilter;
  splash.generateMipmaps = true;
  splash.anisotropy = 4;
  splash.needsUpdate = true;
  return splash;
}

/** What `soil.y` says about a vertex. */
export const Place = { Body: 0, Wheel: 1, Screen: 2 } as const;

export const DIRT_VERTEX_HEAD = /* glsl */ `
/* How much the part catches, where it is (Place), and for the windscreen the way up the glass. */
attribute vec3 soil;
varying vec3 vBody;
varying vec3 vFace;
varying vec3 vSoil;`;

export const DIRT_VERTEX = /* glsl */ `
	vBody = position;
	vFace = normal;
	vSoil = soil;`;

const rgb = (c: readonly number[]): string => `vec3( ${c.map((v) => v.toFixed(4)).join(', ')} )`;

export const DIRT_FRAGMENT_HEAD = /* glsl */ `
uniform float uDirt;
/* Half the wheelbase, radius of a wheel, half the width of the windscreen. */
uniform vec3 uMeasure;
uniform sampler2D uSplash;
varying vec3 vBody;
varying vec3 vFace;
varying vec3 vSoil;
/* vSurf after the dirt, and how much of the paint is hidden. */
vec4 vSkin;

/* 0..1: how early a place gets dirty. */
float exposed( const in vec3 p, const in vec3 n ) {
	float low = 1.0 - smoothstep( 0.16, 0.92, p.y );
	/* Each wheel sprays a fan that rises behind it. */
	vec2 back = vec2( uMeasure.x, - uMeasure.x ) - p.z;
	vec2 fan = smoothstep( vec2( -0.62 ), vec2( 0.2 ), back ) * ( 1.0 - smoothstep( vec2( 0.3 ), vec2( 1.55 ), back ) )
		* ( 1.0 - smoothstep( 0.34 + 0.16 * back, 0.72 + 0.3 * back, vec2( p.y ) ) );
	float side = 0.13 + 0.42 * low + 0.6 * max( fan.x, fan.y );
	/* The air behind a car carries dust onto everything that looks back. */
	float tail = smoothstep( 0.2, 0.75, - n.z ) * ( 0.92 - 0.45 * smoothstep( 0.35, 1.2, p.y ) );
	return min( 1.0, max( side * ( 1.0 - 0.45 * smoothstep( 0.3, 0.9, n.y ) ), tail ) );
}

/* Two arms that swing about points at the foot of the glass. */
float wiped( const in vec2 at ) {
	vec2 a = at - vec2( -0.12, -0.04 ), b = at - vec2( 0.62, -0.04 );
	vec4 r = vec4( length( a ), length( b ), atan( a.y, a.x ), atan( b.y, b.x ) );
	vec2 reach = smoothstep( vec2( 0.10 ), vec2( 0.14 ), r.xy ) * ( 1.0 - smoothstep( vec2( 0.74 ), vec2( 0.77 ), r.xy ) );
	vec2 swing = smoothstep( vec2( 0.10 ), vec2( 0.15 ), r.zw ) * ( 1.0 - smoothstep( vec2( 2.0 ), vec2( 2.05 ), r.zw ) );
	return max( reach.x * swing.x, reach.y * swing.y );
}`;

/** After the colour of the part is known. `diffuseColor.a` matters only on glass. */
export const DIRT_FRAGMENT = /* glsl */ `
	vSkin = vSurf;
	vec3 lampTint = diffuseColor.rgb;
	if ( uDirt > 0.0 ) {
		vec3 p = vBody, n = vFace;
		vec2 at;
		/* What the air carries to the tail is dust, not mud. */
		float place, tyre = 0.0, haze = 0.0;
		if ( vSoil.y > 0.5 && vSoil.y < 1.5 ) {
			float r = length( p.yz ) / uMeasure.y;
			at = vec2( p.y + p.x, p.z ) * 1.4;
			tyre = smoothstep( 0.70, 0.78, r );
			place = mix( 0.6, 0.8, tyre );
		} else {
			/* One flat picture that turns with the surface: sides see it along z and y, the roof along z and x, the tail along x and y. */
			at = vec2( p.z + p.x * n.z, p.y + p.x * n.y );
			place = exposed( p, n );
			haze = 0.45 * smoothstep( 0.2, 0.75, - n.z );
		}
		vec4 near_ = texture2D( uSplash, at * 0.8 );
		float patch_ = texture2D( uSplash, at * 0.23 + 0.37 ).b;
		float texels = length( fwidth( at ) ) * ${(SIZE * 0.8).toFixed(1)};
		/* Tyres pick up the road at once. */
		float d = mix( uDirt, 0.8 * ( 1.0 - exp( - 9.0 * uDirt ) ), tyre );
		float cover = pow( place, mix( 2.7, 0.62, d ) ) * min( 1.0, d * 2.3 ) * vSoil.x * ( 0.35 + 1.3 * patch_ );
		float film = min( 0.8, d * ( 0.03 + 0.78 * place ) * vSoil.x * ( 0.7 + 0.6 * patch_ ) );
		if ( vSoil.y > 1.5 ) {
			float clear_ = 1.0 - wiped( vec2( p.x, vSoil.z ) / uMeasure.z );
			cover *= 0.05 + 1.35 * clear_;
			film *= 0.1 + 1.3 * clear_;
		}
		/* Glass takes dust rather than mud. */
		if ( diffuseColor.a < 0.99 ) cover *= 0.5;
		/* Close by a texel is dirty or not; far away only the share is left. */
		float soft = 0.05;
		float spots = clamp( ( cover * ( 1.0 + 2.0 * soft ) - soft - near_.r ) / ( 2.0 * soft ) + 0.5, 0.0, 1.0 );
		float mud = mix( spots, min( 1.0, cover ), smoothstep( 1.8, 6.0, texels ) ) * mix( 0.93, 0.5, tyre );
		vec3 dry = ${rgb(DUST)} * ( 0.72 + 0.4 * near_.g );
		vec3 wet = mix( ${rgb(EARTH)}, ${rgb(MUD)}, 0.55 * near_.a * near_.a + 0.25 * place * place ) * ( 0.75 + 0.5 * near_.g );
		wet = mix( wet, dry * 0.85, 0.3 * smoothstep( 0.35, 0.0, cover - near_.r ) + haze );
		diffuseColor.rgb = mix( mix( diffuseColor.rgb, dry, film * 0.72 ), wet, mud );
		diffuseColor.a = mix( mix( diffuseColor.a, 0.9, film * 0.75 ), 0.97, mud );
		float dull = max( mud, film * 0.92 );
		vSkin.x = mix( vSkin.x, 0.94, dull );
		vSkin.y *= 1.0 - dull;
		vSkin.z *= 1.0 - 0.93 * dull;
		lampTint *= 1.0 - 0.8 * max( mud, film * 0.5 );
	}`;
