import { ShaderChunk, ShaderLib, type Material, type Texture, type Vector3 } from 'three';

/** Linear colour. */
export type RGB = readonly [number, number, number];

/**
 * The air of a world: what the haze looks like, where the light comes from and how the picture is
 * graded. A scene carries it in `userData.air`, the post pipelines hand it to every shader.
 */
export interface Air {
  /** Unit vector towards the sun, or towards the brightest part of the sky. */
  sunDir: Vector3;
  /** Haze away from the sun, towards it, and its density per metre. */
  fog: { cool: RGB; warm: RGB; density: number };
  /** Colour of the shadows and of the highlights after tone mapping. */
  grade: { dark: RGB; light: RGB };
  /** 0..1 how much the sun throws shafts and flares. */
  glare: number;
  /** Strength of the soft glow around everything bright. */
  bloom: number;
  /** Mist that lies in low ground: thickest at `base` m, thinner by a factor of e every `height` m up; `density` per metre there. */
  mist?: { base: number; height: number; density: number };
}

/** `uAir` in every program: fog cool, fog warm, sun direction, grade of shadows, grade of highlights, mist. Shared by reference. */
export const AIR = { value: new Float32Array(18) };

/** Two chunks need it, and either may be missing from a program. */
const AIR_PARS = '#ifndef AIR\n#define AIR\nuniform vec3 uAir[6];\n#endif';

/** Makes an air the current one. Four digits are plenty, and every machine rounds them the same way. */
export function breathe({ fog, sunDir, grade, mist }: Air): void {
  [...fog.cool, ...fog.warm, sunDir.x, sunDir.y, sunDir.z, ...grade.dark, ...grade.light, mist?.density ?? 0, mist?.base ?? 0, mist?.height ?? 1].forEach((v, i) => (AIR.value[i] = Math.round(v * 1e4) / 1e4));
}

/**
 * Changes to three's built-in shaders, applied once at start-up:
 *
 * 1. Fog takes the colour of the sky behind it: warm towards the sun, cool away
 *    from it, so distant hills glow when you drive into the sunset.
 * 2. Shadow maps fade out with distance instead of ending in a line.
 * 3. A light colour grade after tone mapping: violet shadows, golden highlights.
 * 4. `uRetro`: vertices snapped to whole pixels and affine texture mapping for the
 *    "1999" look. One uniform in every program, so switching compiles nothing.
 */
/** GLSL for the share of the warm colour in a direction; `s` is the cosine to the sun. */
export const warmSide = (s: string): string => `( 0.10 + 0.90 * ${s} * ${s} * ${s} )`;

/** Seconds since the first world was built. Shared by all world shaders. */
export const TIME = { value: 0 };

/** Shadow range around the focus point, m. */
export const SHADOW_RANGE = 72;

const patchChunk = (name: keyof typeof ShaderChunk, from: string | RegExp, to: string): void => {
  const before = ShaderChunk[name];
  const after = before.replace(from, to);
  if (after === before) console.warn(`three.js changed its "${name}" chunk: part of the look is off`);
  ShaderChunk[name] = after;
};

/** GLSL: how much haze lies between the eye and a point, and its colour. */
const HAZE = /* glsl */ `	float fogFactor = 1.0 - exp( - fogDensity * vFogDepth );
	if ( uAir[5].x > 0.0 ) {
		// Mist thins out with height, so its share is an integral along the ray.
		float rise = vFogRay.y / uAir[5].z, low = max( cameraPosition.y - uAir[5].y, 0.0 ) / uAir[5].z;
		float through = abs( rise ) < 0.001 ? 1.0 : ( 1.0 - exp( - rise ) ) / rise;
		fogFactor = 1.0 - ( 1.0 - fogFactor ) * exp( - uAir[5].x * vFogDepth * exp( - low ) * min( through, 12.0 ) );
	}
	float fogSun = max( dot( normalize( vFogRay ), uAir[2] ), 0.0 );
	vec3 fogTint = mix( uAir[0], uAir[1], ${warmSide('fogSun')} );
`;
const HAZE_OVER = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );';

/**
 * For small faces that cover each other many times, such as leaves: the haze is worked out at the
 * corners instead of in every pixel. Call it in `onBeforeCompile`.
 */
export function hazeAtCorners(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n#ifdef USE_FOG\n${AIR_PARS}\nuniform float fogDensity;\nvarying vec4 vHaze;\n#endif`)
    .replace('#include <fog_vertex>', `#include <fog_vertex>\n#ifdef USE_FOG\n\t{\n${HAZE}\tvHaze = vec4( fogTint, fogFactor );\n\t}\n#endif`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n#ifdef USE_FOG\nvarying vec4 vHaze;\n#endif')
    .replace('#include <tonemapping_fragment>', ShaderChunk.tonemapping_fragment.replace(HAZE, '').replace(HAZE_OVER, 'gl_FragColor.rgb = mix( gl_FragColor.rgb, vHaze.rgb, vHaze.a );'));
}

let patched = false;

export function patchShaders(): void {
  if (patched) return;
  patched = true;
  // Materials copy these when they are made, and an array of floats goes along by reference.
  for (const { uniforms } of Object.values(ShaderLib)) uniforms.uAir = AIR;
  patchChunk('fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;');
  patchChunk(
    'fog_vertex',
    'vFogDepth = - mvPosition.z;',
    'vFogDepth = length( mvPosition.xyz );\n\tvFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;',
  );
  patchChunk('fog_pars_fragment', 'varying float vFogDepth;', `varying float vFogDepth;\n\tvarying vec3 vFogRay;\n${AIR_PARS}`);
  // three fogs after tone mapping, in display space. Doing it before keeps the glow in
  // linear light and works the same when a post pipeline renders to a float target.
  ShaderChunk.fog_fragment = '';
  ShaderChunk.tonemapping_fragment = /* glsl */ `
#ifdef USE_FOG
${HAZE}	${HAZE_OVER}
#endif
${ShaderChunk.tonemapping_fragment}
#if defined( TONE_MAPPING )
	gl_FragColor.rgb = filmGrade( gl_FragColor.rgb );
#endif`;
  patchChunk('tonemapping_pars_fragment', /$/, /* glsl */ `
#ifndef FILM_GRADE
#define FILM_GRADE
${AIR_PARS}
vec3 filmGrade( vec3 c ) {
	float l = dot( c, vec3( 0.3, 0.59, 0.11 ) );
	return c * mix( uAir[3], uAir[4], smoothstep( 0.0, 0.32, l ) );
}
#endif`);
  const call = /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?\)) : 1\.0;/;
  patchChunk(
    'lights_fragment_begin',
    call,
    `directLight.color *= ( directLight.visible && receiveShadow ) ? mix( $1, 1.0, smoothstep( ${(SHADOW_RANGE * 0.95).toFixed(1)}, ${(SHADOW_RANGE * 1.35).toFixed(1)}, length( vViewPosition ) ) ) : 1.0;`,
  );

  // uRetro: xy = half the pixel grid vertices snap to (0 = off), z = share of affine texture mapping.
  patchChunk('common', /^/, 'uniform vec4 uRetro;\n');
  patchChunk('uv_pars_vertex', /$/, '\n#ifdef USE_MAP\n#define RETRO_UV\nvarying float vRetroW;\n#endif\n');
  patchChunk('uv_pars_fragment', /$/, '\n#ifdef USE_MAP\nvarying float vRetroW;\n#endif\n');
  patchChunk('uv_vertex', /$/, '\n#ifdef USE_MAP\nvRetroW = 1.0;\n#endif\n');
  patchChunk('defaultnormal_vertex', /$/, '\n#define RETRO_PLANE\n');
  patchChunk('project_vertex', /$/, /* glsl */ `
if ( uRetro.x > 0.0 && gl_Position.w > 0.0 ) {
	vec2 pixel = floor( gl_Position.xy / gl_Position.w * uRetro.xy + 0.5 ) / uRetro.xy;
	#ifdef RETRO_PLANE
	{
		// The vertex slides along its own surface: a window a centimetre above the body stays above it.
		vec3 ray = vec3( ( pixel + vec2( projectionMatrix[2][0], projectionMatrix[2][1] ) ) / vec2( projectionMatrix[0][0], projectionMatrix[1][1] ), - 1.0 );
		float facing = dot( transformedNormal, ray );
		float depth = abs( facing ) > 1e-4 ? clamp( dot( transformedNormal, mvPosition.xyz ) / facing, 0.98 * gl_Position.w, 1.02 * gl_Position.w ) : gl_Position.w;
		gl_Position.z = ( projectionMatrix[3][2] / depth - projectionMatrix[2][2] ) * gl_Position.w;
	}
	#endif
	gl_Position.xy = pixel * gl_Position.w;
}
#if defined( RETRO_UV ) && defined( USE_FOG )
	// Not for materials without fog: those are overlays such as the shadow blob under a car.
	// Interpolating uv * w and w and dividing in the pixel cancels the perspective correction.
	vRetroW = mix( 1.0, max( gl_Position.w, 0.01 ), uRetro.z );
	vMapUv *= vRetroW;
#endif
`);
  patchChunk('map_fragment', 'texture2D( map, vMapUv )', 'texture2D( map, vMapUv / vRetroW )');
}

export interface WorldShaderOptions {
  /** Wind: how far the top of the object moves, as a share of its height. Object space, base at y = 0. */
  sway?: number;
  /**
   * Road surface: the `wet` attribute (0..1) makes puddles of polished tarmac that mirror
   * the sky at low angles, `sky` (0..1) is how much open sky the spot can see. For a
   * Lambert material: the shine below costs a third of a MeshStandardMaterial.
   */
  gloss?: { mask: Texture; mirror: Texture };
  /** Cloth on a pole: object space, the pole at x = 0. Instanced. */
  flag?: boolean;
  /** People atlas: figures jump to the cheering row at times. Phase in `gloss.x`. */
  crowd?: boolean;
  /** Sheet metal with a picture on the front only: its back is plain, not the picture in a mirror. */
  plate?: boolean;
}

/**
 * Multiplies the sun by a baked per-vertex (or per-instance) `sunVis` attribute,
 * so mountains shade the whole landscape at no cost per frame. The shadow map
 * only has to cover what is close to the car.
 */
export function withBakedSun<T extends Material>(material: T, options: WorldShaderOptions = {}): T {
  const { sway = 0, gloss, flag = false, crowd = false, plate = false } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = TIME;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float sunVis;\nvarying float vSunVis;\nuniform float uTime;${gloss || crowd ? '\nattribute vec2 gloss;' : ''}${gloss ? '\nvarying vec2 vGloss;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvSunVis = sunVis;${gloss ? '\n\tvGloss = gloss;' : ''}${sway ? swayChunk(sway) : ''}${flag ? FLAG : ''}${crowd ? CROWD : ''}`);
    shader.fragmentShader = sunMultiplier(shader.fragmentShader, `varying float vSunVis;${gloss ? '\nvarying vec2 vGloss;' : ''}`, 'vSunVis');
    if (plate) shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>${PLATE}`);
    if (gloss) {
      shader.uniforms.glossMask = { value: gloss.mask };
      shader.uniforms.mirror = { value: gloss.mirror };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform sampler2D glossMask;\nuniform samplerCube mirror;`)
        .replace('#include <color_fragment>', `#include <color_fragment>${WET}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${ROAD_SHINE}`);
    }
  };
  material.customProgramCacheKey = () => `baked-sun ${sway} ${!!gloss} ${flag} ${crowd} ${plate}`;
  return material;
}

const PLATE = /* glsl */ `
	if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( 0.075, 0.07, 0.066 );`;

/** The mask lives in the red channel; the wetter the spot, the more of the mask is under water. */
const WET = /* glsl */ `
	float mask = texture2D( glossMask, vMapUv / vRetroW * vec2( 1.3, 0.24 ) ).r;
	float wet = smoothstep( 1.0 - vGloss.x, 1.25 - vGloss.x, mask + 0.25 * vGloss.x );
	float rough = mix( 0.61 + 0.27 * mask, 0.13, wet );
	diffuseColor.rgb *= 1.0 - 0.42 * wet;`;

/** GGX highlight of the sun and one blurred look into the sky, on top of Lambert. */
const ROAD_SHINE = /* glsl */ `
	{
		vec3 toEye = normalize( vViewPosition );
		float nv = max( dot( normal, toEye ), 0.001 );
		#if NUM_DIR_LIGHTS > 0
			// After the loop directLight still holds the sun with its shadow.
			vec3 h = normalize( directLight.direction + toEye );
			float nl = max( dot( normal, directLight.direction ), 0.0 ), nh = max( dot( normal, h ), 0.0 );
			float a2 = pow4( rough ), d = nh * nh * ( a2 - 1.0 ) + 1.0;
			float v = 0.5 / max( nl * sqrt( a2 + ( 1.0 - a2 ) * nv * nv ) + nv * sqrt( a2 + ( 1.0 - a2 ) * nl * nl ), 1e-4 );
			float g = 1.0 - max( dot( toEye, h ), 0.0 ), f = 0.04 + 0.96 * pow4( g ) * g;
			reflectedLight.directDiffuse += directLight.color * ( nl * RECIPROCAL_PI * a2 / ( d * d ) * v * f );
		#endif
		// Share of the sky mirrored at this angle: Karis, "Physically based shading on mobile".
		vec4 r = rough * vec4( - 1.0, - 0.0275, - 0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, - 0.04 );
		float a004 = min( r.x * r.x, exp2( - 9.28 * nv ) ) * r.x + r.y;
		float share = 0.04 * ( - 1.04 * a004 + r.z ) + 1.04 * a004 + r.w;
		vec3 ray = inverseTransformDirection( reflect( - toEye, normal ), viewMatrix );
		vec3 seen = textureLod( mirror, ray, mix( 5.0, 1.2, wet ) ).rgb * share * mix( 0.85, 1.7, wet );
		// The glow of the whole sky on flat ground, on top of the hemisphere light.
		vec3 glow = vec3( 0.62, 0.50, 0.86 ) * BRDF_Lambert( diffuseColor.rgb );
		reflectedLight.indirectDiffuse += ( seen / ( 1.0 + 0.85 * seen.r ) + glow ) * vGloss.y;
	}`;

/** Trees bend with height; the phase comes from the instance position, gusts travel across the land. */
const swayChunk = (amount: number): string => /* glsl */ `
	#ifdef USE_INSTANCING
	{
		vec2 root = instanceMatrix[3].xz;
		float gust = 0.55 + 0.45 * sin( uTime * 0.53 - dot( root, vec2( 0.021, 0.013 ) ) );
		float bend = position.y * position.y * ${amount.toFixed(4)} * gust;
		transformed.x += bend * sin( uTime * 1.9 + root.x * 0.7 + root.y * 0.31 );
		transformed.z += bend * 0.7 * cos( uTime * 1.55 + root.y * 0.6 );
	}
	#endif`;

const FLAG = /* glsl */ `
	#ifdef USE_INSTANCING
	{
		float phase = uTime * 7.5 - position.x * 4.2 + instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.4;
		transformed.z += sin( phase ) * position.x * 0.17;
		transformed.y -= position.x * ( 0.10 + 0.05 * sin( phase * 0.5 ) );
	}
	#endif`;

const CROWD = /* glsl */ `
	{
		float mood = fract( uTime * 0.31 + gloss.x + 0.35 * sin( uTime * 0.17 + gloss.x * 21.0 ) );
		float cheer = step( 0.62, mood ) * step( 0.5, fract( uTime * 2.6 + gloss.x * 7.0 ) );
		#ifdef USE_MAP
			vMapUv.y -= 0.5 * cheer;
		#endif
		transformed.y += 0.06 * cheer;
	}`;

/** Same, but with one value for the whole object: used by moving cars. Returns the uniform. */
export function withSunUniform(material: Material, uniform: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunVis = uniform;
    shader.fragmentShader = sunMultiplier(shader.fragmentShader, 'uniform float uSunVis;', 'uSunVis');
  };
  material.customProgramCacheKey = () => 'uniform-sun';
}

export function sunMultiplier(fragment: string, declaration: string, factor: string): string {
  // The chunk is not expanded yet, so expand it here and scale the directional light.
  const chunk = ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ${factor};`,
  );
  return fragment.replace('#include <common>', `#include <common>\n${declaration}`).replace('#include <lights_fragment_begin>', chunk);
}
