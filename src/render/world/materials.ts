import { ShaderChunk, Vector3, type Material } from 'three';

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
export const FOG = {
  cool: [0.40, 0.275, 0.385] as const,
  warm: [1.12, 0.42, 0.125] as const,
  /** GLSL for the share of the warm colour in a direction; `s` is the cosine to the sun. */
  side: (s: string): string => `( 0.10 + 0.90 * ${s} * ${s} * ${s} )`,
};

/** Unit vector towards the sun, and seconds since the world was built. Shared by all world shaders. */
export const SUN_DIR = new Vector3(0, 1, 0);
export const TIME = { value: 0 };

/** Shadow range around the focus point, m. */
export const SHADOW_RANGE = 72;

const glslVec = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

const patchChunk = (name: keyof typeof ShaderChunk, from: string | RegExp, to: string): void => {
  const before = ShaderChunk[name];
  const after = before.replace(from, to);
  if (after === before) console.warn(`three.js changed its "${name}" chunk: part of the look is off`);
  ShaderChunk[name] = after;
};

let patched = false;

export function patchShaders(sunDir: Vector3): void {
  SUN_DIR.copy(sunDir);
  if (patched) return;
  patched = true;
  const sun = glslVec([sunDir.x, sunDir.y, sunDir.z]);
  patchChunk('fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;');
  patchChunk(
    'fog_vertex',
    'vFogDepth = - mvPosition.z;',
    'vFogDepth = length( mvPosition.xyz );\n\tvFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;',
  );
  patchChunk('fog_pars_fragment', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;');
  // three fogs after tone mapping, in display space. Doing it before keeps the glow in
  // linear light and works the same when a post pipeline renders to a float target.
  ShaderChunk.fog_fragment = '';
  ShaderChunk.tonemapping_fragment = /* glsl */ `
#ifdef USE_FOG
	float fogFactor = 1.0 - exp( - fogDensity * vFogDepth );
	float fogSun = max( dot( normalize( vFogRay ), ${sun} ), 0.0 );
	vec3 fogTint = mix( ${glslVec(FOG.cool)}, ${glslVec(FOG.warm)}, ${FOG.side('fogSun')} );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
#endif
${ShaderChunk.tonemapping_fragment}
#if defined( TONE_MAPPING )
	gl_FragColor.rgb = filmGrade( gl_FragColor.rgb );
#endif`;
  patchChunk('tonemapping_pars_fragment', /$/, /* glsl */ `
#ifndef FILM_GRADE
#define FILM_GRADE
vec3 filmGrade( vec3 c ) {
	float l = dot( c, vec3( 0.3, 0.59, 0.11 ) );
	return c * mix( vec3( 0.90, 0.93, 1.17 ), vec3( 1.05, 1.0, 0.92 ), smoothstep( 0.0, 0.32, l ) );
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
  patchChunk('project_vertex', /$/, /* glsl */ `
if ( uRetro.x > 0.0 && gl_Position.w > 0.0 ) {
	gl_Position.xy = floor( gl_Position.xy / gl_Position.w * uRetro.xy + 0.5 ) / uRetro.xy * gl_Position.w;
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
   * the sky at low angles, `sky` (0..1) is how much open sky the spot can see.
   */
  gloss?: boolean;
  /** Cloth on a pole: object space, the pole at x = 0. Instanced. */
  flag?: boolean;
  /** People atlas: figures jump to the cheering row at times. Phase in `gloss.x`. */
  crowd?: boolean;
}

/**
 * Multiplies the sun by a baked per-vertex (or per-instance) `sunVis` attribute,
 * so mountains shade the whole landscape at no cost per frame. The shadow map
 * only has to cover what is close to the car.
 */
export function withBakedSun<T extends Material>(material: T, options: WorldShaderOptions = {}): T {
  const { sway = 0, gloss = false, flag = false, crowd = false } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = TIME;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float sunVis;\nvarying float vSunVis;\nuniform float uTime;${gloss || crowd ? '\nattribute vec2 gloss;' : ''}${gloss ? '\nvarying vec2 vGloss;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvSunVis = sunVis;${gloss ? '\n\tvGloss = gloss;' : ''}${sway ? swayChunk(sway) : ''}${flag ? FLAG : ''}${crowd ? CROWD : ''}`);
    shader.fragmentShader = sunMultiplier(shader.fragmentShader, `varying float vSunVis;${gloss ? '\nvarying vec2 vGloss;' : ''}`, 'vSunVis');
    if (gloss)
      shader.fragmentShader = shader.fragmentShader
        // The mask lives in the red channel; the wetter the spot, the more of the mask is under water.
        .replace(
          '#include <roughnessmap_fragment>',
          `float glossMask = texture2D( roughnessMap, vRoughnessMapUv ).r;
	float wet = smoothstep( 1.0 - vGloss.x, 1.25 - vGloss.x, glossMask + 0.25 * vGloss.x );
	float roughnessFactor = mix( roughness * ( 0.82 + 0.36 * glossMask ), 0.13, wet );
	diffuseColor.rgb *= 1.0 - 0.42 * wet;`,
        )
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectSpecular *= vGloss.y * ( 1.0 + 0.9 * wet );\n\treflectedLight.indirectSpecular /= 1.0 + 0.85 * reflectedLight.indirectSpecular.r;');
  };
  material.customProgramCacheKey = () => `baked-sun ${sway} ${gloss} ${flag} ${crowd}`;
  return material;
}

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

function sunMultiplier(fragment: string, declaration: string, factor: string): string {
  // The chunk is not expanded yet, so expand it here and scale the directional light.
  const chunk = ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ${factor};`,
  );
  return fragment.replace('#include <common>', `#include <common>\n${declaration}`).replace('#include <lights_fragment_begin>', chunk);
}
