import { ShaderChunk, type Material, type Vector3 } from 'three';

/**
 * Two small changes to three's built-in shaders, applied once at start-up:
 *
 * 1. Fog takes the colour of the sky behind it: warm towards the sun, cool away
 *    from it, so distant hills glow when you drive into the sunset.
 * 2. Shadow maps fade out with distance instead of ending in a line.
 */
export const FOG = {
  cool: [0.4, 0.36, 0.44] as const,
  warm: [1.45, 0.66, 0.26] as const,
};

/** Shadow range around the focus point, m. */
export const SHADOW_RANGE = 72;

const glslVec = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

let patched = false;

export function patchShaders(sunDir: Vector3): void {
  if (patched) return;
  patched = true;
  const sun = glslVec([sunDir.x, sunDir.y, sunDir.z]);
  ShaderChunk.fog_pars_vertex = ShaderChunk.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;');
  ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace(
    'vFogDepth = - mvPosition.z;',
    'vFogDepth = length( mvPosition.xyz );\n\tvFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;',
  );
  ShaderChunk.fog_pars_fragment = ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;');
  // three fogs after tone mapping, in display space. Doing it before keeps the glow in
  // linear light and works the same when a post pipeline renders to a float target.
  ShaderChunk.fog_fragment = '';
  ShaderChunk.tonemapping_fragment = /* glsl */ `
#ifdef USE_FOG
	float fogFactor = 1.0 - exp( - fogDensity * vFogDepth );
	float fogSun = max( dot( normalize( vFogRay ), ${sun} ), 0.0 );
	vec3 fogTint = mix( ${glslVec(FOG.cool)}, ${glslVec(FOG.warm)}, 0.12 + 0.88 * fogSun * fogSun * fogSun );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
#endif
${ShaderChunk.tonemapping_fragment}`;
  const call = /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?\)) : 1\.0;/;
  if (!call.test(ShaderChunk.lights_fragment_begin)) console.warn('three.js changed its shadow chunk: shadow fade is off');
  ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
    call,
    `directLight.color *= ( directLight.visible && receiveShadow ) ? mix( $1, 1.0, smoothstep( ${(SHADOW_RANGE * 0.95).toFixed(1)}, ${(SHADOW_RANGE * 1.35).toFixed(1)}, length( vViewPosition ) ) ) : 1.0;`,
  );
}

/**
 * Multiplies the sun by a baked per-vertex (or per-instance) `sunVis` attribute,
 * so mountains shade the whole landscape at no cost per frame. The shadow map
 * only has to cover what is close to the car.
 */
export function withBakedSun<T extends Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sunVis;\nvarying float vSunVis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSunVis = sunVis;');
    shader.fragmentShader = sunMultiplier(shader.fragmentShader, 'varying float vSunVis;', 'vSunVis');
  };
  material.customProgramCacheKey = () => 'baked-sun';
  return material;
}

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
