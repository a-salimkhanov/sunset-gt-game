import { ShaderMaterial, UniformsLib, UniformsUtils, type Material, type Texture } from 'three';
import { AIR, TIME, withBakedSun } from '../materials';
import { litByCars, type BeamUniforms } from './beams';
import type { WetUniforms } from './mirror';

/** Reflection at a place on the screen: `soft` 0 is a puddle, 1 is rough tarmac. Where nothing stands, the sky. */
const WET_LOOK = /* glsl */ `
  uniform sampler2D wetSharp;
  uniform sampler2D wetSoft;
  uniform vec2 wetScreen;
  uniform samplerCube mirror;
  vec3 wetLook( vec2 shift, float soft, vec3 ray ) {
    vec2 at = gl_FragCoord.xy * wetScreen + shift;
    vec4 seen = mix( texture2D( wetSharp, at ), texture2D( wetSoft, at ), soft );
    return seen.rgb + textureLod( mirror, ray, mix( 1.0, 4.0, soft ) ).rgb * ( 1.0 - min( 1.0, seen.a ) );
  }`;

/**
 * Tarmac an hour after the rain: dark, with a film of water that shows the street upside down,
 * and puddles where the mask says so. Uses the same corners as the road of any other track.
 */
export function wetRoad<T extends Material>(material: T, mask: Texture, sky: Texture, wet: WetUniforms, beams: BeamUniforms): T {
  withBakedSun(material);
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, wet, { glossMask: { value: mask }, mirror: { value: sky } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 gloss;\nvarying vec2 vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvGloss = gloss;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D glossMask;\nvarying vec2 vGloss;\n${WET_LOOK}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
	vec2 spot = vMapUv / vRetroW;
	float mask = texture2D( glossMask, spot * vec2( 1.3, 0.24 ) ).r;
	float puddle = smoothstep( 1.0 - 0.62 * vGloss.x, 1.16 - 0.62 * vGloss.x, mask + 0.22 * vGloss.x );
	// The film of water fills the grain: half of it is gone.
	vec3 even = texture2D( map, vMapUv / vRetroW, 3.5 ).rgb / max( sampledDiffuseColor.rgb, 0.01 );
	diffuseColor.rgb *= mix( vec3( 1.0 ), even, 0.55 ) * ( 0.56 - 0.30 * puddle );`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
	{
		vec3 toEye = normalize( vViewPosition );
		float nv = max( dot( normal, toEye ), 0.001 );
		// Water on tarmac: the flatter you look at it, the more it is a mirror.
		float f = 0.025 + 0.975 * pow( 1.0 - nv, 5.0 );
		vec2 ripple = texture2D( glossMask, spot * vec2( 5.1, 2.3 ) ).rr - 0.5;
		float rough = 1.0 - puddle;
		vec3 ray = inverseTransformDirection( reflect( - toEye, normal ), viewMatrix );
		vec3 seen = wetLook( ripple * vec2( 0.012, 0.05 ) * ( 0.25 + rough ), 0.25 + 0.75 * rough, ray );
		reflectedLight.indirectDiffuse += seen * f * mix( 0.55 + 0.35 * mask, 1.0, puddle ) * smoothstep( 0.0, 0.35, vGloss.x );
	}`);
  };
  material.customProgramCacheKey = () => 'wet road';
  return litByCars(material, beams);
}

/** The bay: black water that draws every light on the other shore into a long wavering streak. */
export function bayWater(ripples: Texture, sky: Texture, wet: WetUniforms): ShaderMaterial {
  const m = new ShaderMaterial({
    name: 'bay', fog: true, uniforms: UniformsUtils.clone(UniformsLib.fog),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D ripples;
      uniform float time;
      varying vec3 vWorld;
      ${WET_LOOK}
      void main() {
        vec3 view = vWorld - cameraPosition;
        float dist = length( view );
        view /= dist;
        vec2 p = vWorld.xz;
        float a = texture2D( ripples, p / 47.0 + vec2( time * 0.013, time * 0.006 ) ).g - 0.5;
        float b = texture2D( ripples, p.yx / 17.0 - vec2( time * 0.021, time * 0.012 ) ).g - 0.5;
        float calm = 1.0 / ( 1.0 + dist * 0.004 );
        vec3 n = normalize( vec3( a * 0.22 * calm, 1.0, b * 0.22 * calm ) );
        vec3 r = reflect( view, n );
        r.y = abs( r.y ) + 0.01;
        float f = 0.03 + 0.97 * pow( 1.0 - max( dot( - view, n ), 0.0 ), 5.0 );
        vec3 seen = wetLook( vec2( a * 0.018 + b * 0.012, ( a + b ) * 0.07 ) * ( 0.35 + 0.65 * calm ), 0.72, r );
        // Crests catch more of the light than the troughs between them.
        float crest = 0.55 + 1.3 * smoothstep( -0.10, 0.26, a + b );
        gl_FragColor = vec4( vec3( 0.006, 0.010, 0.022 ) + seen * ( 0.12 + 0.80 * f ) * crest, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  Object.assign(m.uniforms, wet, { ripples: { value: ripples }, mirror: { value: sky }, time: TIME, uAir: AIR });
  return m;
}
