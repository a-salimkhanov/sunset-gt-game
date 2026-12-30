import { MeshLambertMaterial, Vector2, Vector3, type Texture, type WebGLRenderer } from 'three';
import { sunMultiplier } from '../materials';
import type { Shade } from './shade';
import { GRAVEL_M, LITTER_M, TURF_M, gravelTexture, grey, litterTexture, noiseTexture, turfTexture } from './textures';

/** Pictures every surface of the hollow shares. */
export interface Skin {
  gravel: Texture;
  turf: Texture;
  litter: Texture;
  noise: Texture;
  /** The sky as puddles mirror it. */
  mirror: Texture;
  /** Light that gets past crowns and past trunks, seen from above. */
  crowns: Texture;
  trunks: Texture;
  /** Corner of these two on the map and one over their size, 1/m. */
  shade: Vector3;
  /** Way of the shadows on the ground. */
  way: Vector2;
}

function bytes(map: Float32Array): Uint8Array {
  const out = new Uint8Array(map.length);
  for (let i = 0; i < map.length; i++) out[i] = 255 * map[i];
  return out;
}

export function makeSkin(renderer: WebGLRenderer, shade: Shade, sun: { x: number; z: number }, mirror: Texture): Skin {
  return {
    gravel: gravelTexture(renderer, sun), turf: turfTexture(renderer, sun), litter: litterTexture(renderer, sun), noise: noiseTexture(), mirror,
    crowns: grey(bytes(shade.crowns), shade.soft, shade.soft), trunks: grey(bytes(shade.trunks), shade.size, shade.size),
    shade: new Vector3(shade.x0, shade.z0, 1 / (shade.size * shade.cell)), way: new Vector2(shade.dx, shade.dz),
  };
}

/**
 * Earth, grass, leaves and gravel in one shader, so that a road without painted lines runs out
 * softly into the wood. `road`: the mesh knows where the road is (`lane`: offset, half width, where
 * the cars drive, gravel; `rim`: way to the left, windrow on the left and on the right).
 * Every mesh has `cover`: fallen leaves, stubble, water, open sky.
 */
export function soil(skin: Skin, road: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map: skin.gravel });
  // The "1999" look finds its pictures here.
  m.userData.maps = [skin.turf, skin.litter];
  m.onBeforeCompile = (shader) => {
    for (const k of ['turf', 'litter', 'noise', 'mirror', 'crowns', 'trunks'] as const) shader.uniforms[`${k}Map`] = { value: skin[k] };
    shader.uniforms.shadeAt = { value: skin.shade };
    shader.uniforms.shadeWay = { value: skin.way };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 cover;
varying vec4 vCover;
varying vec2 vGround;
${road ? 'attribute vec4 lane;\nattribute vec4 rim;\nvarying vec4 vLane;\nvarying vec4 vRim;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	vCover = cover;
	vGround = position.xz;
	${road ? 'vLane = lane;\n\tvRim = rim;' : ''}`);
    shader.fragmentShader = sunMultiplier(shader.fragmentShader, PARS + (road ? 'varying vec4 vLane;\nvarying vec4 vRim;' : ''), 'gSun')
      .replace('#include <map_fragment>', NOISE + (road ? ROAD + land(true) + ROAD_OVER_LAND : land(false)) + SHADE)
      .replace('#include <normal_fragment_maps>', road ? '#include <normal_fragment_maps>\n\tnormal = normalize( normal - gSlope * ( viewMatrix * vec4( vRim.x, 0.0, vRim.y, 0.0 ) ).xyz );' : '')
      .replace('#include <aomap_fragment>', `	reflectedLight.indirectDiffuse *= gOpen;${GLINT}${road ? POOL : ''}`);
  };
  m.customProgramCacheKey = () => `soil ${road}`;
  return m;
}

const PARS = /* glsl */ `
uniform sampler2D turfMap;
uniform sampler2D litterMap;
uniform sampler2D noiseMap;
uniform sampler2D crownsMap;
uniform sampler2D trunksMap;
uniform samplerCube mirrorMap;
uniform vec3 shadeAt;
uniform vec2 shadeWay;
varying vec4 vCover;
varying vec2 vGround;
float gSun = 1.0;
float gOpen = 1.0;
float gSlope = 0.0;
float gPool = 0.0;
float gDew = 1.0;
`;

const f = (v: number): string => v.toFixed(5);

/** Two looks at the noise serve everything on the ground: red, green and blue are three different ones. */
const NOISE = /* glsl */ `
	vec2 onMap = vMapUv / vRetroW;
	vec4 wide = texture2D( noiseMap, vGround * ${f(1 / 83)} ), close = texture2D( noiseMap, vGround * ${f(1 / 17)} + 0.37 );
	float broad = wide.r, patchy = close.r;
	gOpen = vCover.w;
`;

/** Grass, leaves and stubble. On the road mesh only where any of it shows: three pictures at a flat angle are dear. */
const land = (road: boolean): string => {
  const look = (map: string, m: number): string => (road ? `textureGrad( ${map}, onMap * ${f(GRAVEL_M / m)}, alongX * ${f(GRAVEL_M / m)}, alongY * ${f(GRAVEL_M / m)} )` : `texture2D( ${map}, onMap * ${f(GRAVEL_M / m)} )`);
  return /* glsl */ `
	vec3 land = vec3( 0.0 ), fallen = vec3( 0.0 );
	float row = vGround.x * 0.34 + vGround.y * 0.94, rowStep = fwidth( row );
	${road ? 'vec2 alongX = dFdx( onMap ), alongY = dFdy( onMap );\n\tif ( grass > 0.004 || drift > 0.004 )' : ''}
	{
		fallen = ${look('litterMap', LITTER_M)}.rgb;
		vec3 turf = ${look('turfMap', TURF_M)}.rgb;
		// Green in the shade and in hollows, straw where the summer sun has been.
		turf *= mix( vec3( 0.80, 1.02, 0.74 ), vec3( 1.34, 1.10, 0.92 ), smoothstep( 0.3, 0.72, broad ) ) * ( 0.78 + 0.44 * patchy );
		float leafy = smoothstep( 0.34, 0.62, vCover.x + ( patchy - 0.5 ) * 0.75 );
		land = mix( turf, fallen * ( 0.86 + 0.3 * broad ), leafy );
		if ( vCover.y > 0.01 ) {
			// Stubble in rows, and the double track of the harvester.
			float drills = 0.5 + 0.5 * sin( row * 17.0 ), track = smoothstep( 0.44, 0.49, abs( fract( row / 11.0 ) - 0.5 ) );
			// Too fine for a pixel, the rows would swim.
			float fine = 1.0 - smoothstep( 0.05, 0.14, rowStep );
			vec3 straw = vec3( 0.52, 0.375, 0.165 ) * ( 0.5 + 2.1 * turf.g ) * mix( 1.0, 0.72 + 0.5 * drills, fine ) * ( 0.84 + 0.32 * broad );
			land = mix( land, mix( straw, vec3( 0.27, 0.185, 0.105 ), 0.6 * track ), smoothstep( 0.2, 0.8, vCover.y + ( patchy - 0.5 ) * 0.5 ) );
		}
	}
	${road ? '' : 'diffuseColor.rgb *= land;'}
`;
};

const ROAD = /* glsl */ `
	vec3 stones = texture2D( map, onMap ).rgb;
	float lat = vLane.x, beside = abs( lat ) - vLane.y, off = lat - vLane.z + ( patchy - 0.5 ) * 0.55;
	float rutAt = ( abs( off ) - 0.79 ) / 0.31, rut = exp( - rutAt * rutAt ), lane = exp( - off * off * 0.23 );
	float side = lat > 0.0 ? 1.0 : - 1.0, heap = lat > 0.0 ? vRim.z : vRim.w;
	float ridgeAt = ( beside - 0.25 - ( broad - 0.5 ) * 0.9 ) / 0.34, ridge = exp( - ridgeAt * ridgeAt ) * heap;
	gSlope = 0.10 * rut * rutAt * sign( off ) * ( 0.55 + 0.9 * broad ) - 0.62 * ridge * ridgeAt * side;
	// Rolled hard and pale where wheels run, loose and stony elsewhere.
	vec3 fines = vec3( 0.50, 0.405, 0.285 ) * ( 0.86 + 0.28 * patchy );
	float loose = clamp( 1.05 - 0.75 * rut - 0.28 * lane + 0.6 * smoothstep( - 1.4, 0.2, beside ), 0.0, 1.25 );
	vec3 gravel = max( mix( fines, stones * vec3( 0.98, 0.94, 0.9 ), loose ), 0.0 ) * mix( 1.0, 0.86, smoothstep( 0.2, 1.0, loose ) );
	gravel *= 1.0 - 0.16 * smoothstep( 0.4, 0.0, abs( off ) ) * ( 1.0 - ridge );
	// Tarmac of the village, patched many times, dust along its edges and where the gravel begins.
	if ( vLane.w < 0.999 ) {
		vec3 tar = mix( vec3( 0.150, 0.142, 0.134 ), vec3( 0.094, 0.090, 0.088 ), smoothstep( 0.55, 0.6, wide.g ) ) * ( 0.62 + 1.1 * stones.g ) * ( 1.0 + 0.25 * lane );
		float dust = smoothstep( 0.25, 0.95, vLane.w * 1.25 + ( patchy - 0.5 ) * 0.9 * step( 0.001, vLane.w ) + 0.75 * smoothstep( - 0.9, 0.15, beside + ( patchy - 0.5 ) * 0.9 ) );
		gravel = mix( tar, gravel, dust );
		gSlope *= dust;
	}
	// The shoulder: gravel thins out in the grass.
	float grass = smoothstep( 0.1, 1.25, beside + ( patchy - 0.5 ) * 1.9 + ( stones.g - 0.36 ) * 1.6 - 0.8 * ridge );
	// Leaves gather at the edges and between the ruts.
	float drift = vCover.x * smoothstep( 0.62, 0.86, close.g + 0.22 * smoothstep( - 1.6, 0.0, beside ) - 0.35 * rut - 0.12 * lane );
`;

const ROAD_OVER_LAND = /* glsl */ `
	gravel = mix( gravel, fallen * 1.15, 0.85 * drift );
	// Water stands in the ruts of low places.
	if ( vCover.z > 0.0 ) {
		gPool = vCover.z * ( 1.0 - grass );
		float water = close.b + 0.2 * rut - 0.1;
		float damp = smoothstep( 1.0 - 1.25 * gPool, 1.35 - 1.25 * gPool, water + 0.25 ) * min( 1.0, gPool * 5.0 );
		gPool = smoothstep( 1.0 - 0.72 * gPool, 1.045 - 0.72 * gPool, water ) * step( 0.02, gPool );
		gravel *= 1.0 - 0.5 * damp;
		gSlope *= 1.0 - gPool;
	}
	gDew = grass;
	gOpen = mix( min( 1.0, vCover.w * 1.12 ), vCover.w, grass );
	diffuseColor.rgb = mix( gravel, diffuseColor.rgb * land, grass );
`;

/** Light past crowns: the map knows how much, the noise breaks it into flecks drawn out along the way of the sun. */
const SHADE = /* glsl */ `
	{
		vec2 above = ( vGround - shadeAt.xy ) * shadeAt.z;
		float past = texture2D( crownsMap, above ).r;
		vec2 flow = vec2( dot( vGround, shadeWay ), vGround.y * shadeWay.x - vGround.x * shadeWay.y );
		float flecks = texture2D( noiseMap, flow * vec2( 0.028, 0.105 ) ).r;
		gSun = smoothstep( 0.0, 1.0, clamp( past + ( flecks - 0.5 ) * 5.2 * past * ( 1.0 - past ), 0.0, 1.0 ) );
		// Trunks and walls: from the shadow map close by, from the map far away.
		if ( vFogDepth > 66.0 ) gSun *= mix( 1.0, texture2D( trunksMap, above ).r, smoothstep( 68.0, 97.0, vFogDepth ) );
	}
`;

/** Dew on grass and dust in the road glow when the light comes from ahead. */
const GLINT = /* glsl */ `
	{
		vec3 eye = normalize( vViewPosition );
		float low = 1.0 - max( dot( normal, eye ), 0.0 ), ahead = max( - dot( eye, directLight.direction ), 0.0 );
		low *= low * low;
		reflectedLight.directDiffuse += directLight.color * low * ( 0.012 + 0.10 * ahead * ahead * ahead ) * mix( vec3( 0.55, 0.46, 0.36 ), vec3( 0.62, 0.64, 0.52 ), gDew );
	}
`;

const POOL = /* glsl */ `
	if ( gPool > 0.0 ) {
		vec3 eye = normalize( vViewPosition ), up = normalize( mix( normal, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz, 0.9 ) );
		vec3 ray = inverseTransformDirection( reflect( - eye, up ), viewMatrix );
		// Between trees only the strip above the road is sky.
		float aside = abs( ray.x * vRim.x + ray.z * vRim.y );
		vec3 seen = textureLod( mirrorMap, ray, 0.6 ).rgb;
		seen = mix( vec3( 0.075, 0.058, 0.036 ) + 0.10 * seen, seen, max( smoothstep( 0.7, 1.7, ray.y / max( aside, 0.02 ) ), smoothstep( 0.75, 1.0, vCover.w ) ) );
		float fresnel = 0.05 + 0.95 * pow( 1.0 - max( dot( up, eye ), 0.0 ), 4.0 );
		reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse * 0.6, seen, gPool * fresnel );
		reflectedLight.indirectDiffuse *= 1.0 - gPool * mix( 0.4, 1.0, fresnel );
	}
`;
