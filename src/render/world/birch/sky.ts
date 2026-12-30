import { HalfFloatType, type Mesh, type Texture, type Vector3, type WebGLRenderer } from 'three';
import { warmSide, type Air, type RGB } from '../materials';
import { SKY_NOISE, bakeCube, bakeEnvironment, bakeMirror, painting, skyDome } from '../sky';

/** Cold haze of a September morning, gold where the sun stands in it. */
export const HAZE: Air['fog'] = { cool: [0.42, 0.50, 0.63], warm: [1.32, 0.90, 0.47], density: 0.00125 };
/** Mist on the low ground, thickest at the water. */
export const MIST: NonNullable<Air['mist']> = { base: 2.4, height: 4.6, density: 0.0125 };

const vec = (v: RGB): string => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;

export const makeMirror = (renderer: WebGLRenderer, sunDir: Vector3): Texture => bakeMirror(renderer, painted(sunDir, true));
export const makeEnvironment = (renderer: WebGLRenderer, sunDir: Vector3): Texture => bakeEnvironment(renderer, painted(sunDir, true));

export function makeSky(renderer: WebGLRenderer, sunDir: Vector3): Mesh {
  return skyDome(
    { map: { value: bakeCube(renderer, 512, HalfFloatType, painted(sunDir, false)) }, sunDir: { value: sunDir } }, '', '',
    /* glsl */ `
      uniform samplerCube map;
      uniform vec3 sunDir;
      varying vec3 vRay;
      void main() {
        vec3 ray = normalize( vRay );
        float s = max( dot( ray, sunDir ), 0.0 );
        vec3 col = textureCube( map, ray ).rgb + vec3( 26.0, 20.0, 11.0 ) * smoothstep( 0.99935, 0.99968, s );
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  );
}

/** Pale blue above, thin veils of cirrus lit from below, a bank of haze along the horizon. `ground`: for reflections. */
const painted = (sunDir: Vector3, ground: boolean): Mesh =>
  painting({ sunDir: { value: sunDir } }, /* glsl */ `
      uniform vec3 sunDir;
      varying vec3 vRay;
      ${SKY_NOISE}
      void main() {
        vec3 ray = normalize( vRay );
        float s = max( dot( ray, sunDir ), 0.0 ), h = max( ray.y, 0.0 ), side = ${warmSide('s')};
        vec3 horizon = mix( ${vec(HAZE.cool)}, ${vec(HAZE.warm)}, side );
        vec3 low = mix( vec3( 0.50, 0.58, 0.72 ), vec3( 1.22, 0.92, 0.60 ), side );
        vec3 mid = mix( vec3( 0.25, 0.39, 0.66 ), vec3( 0.66, 0.66, 0.70 ), side );
        vec3 zenith = vec3( 0.085, 0.19, 0.46 );
        vec3 col = mix( horizon, low, smoothstep( 0.0, 0.09, h ) );
        col = mix( col, mid, smoothstep( 0.05, 0.34, h ) );
        col = mix( col, zenith, smoothstep( 0.22, 0.86, h ) );
        // Two veils of ice high up, combed by the wind.
        vec2 uv = ray.xz / ( h + 0.13 ), along = vec2( dot( uv, vec2( 0.42, 0.907 ) ), dot( uv, vec2( - 0.907, 0.42 ) ) );
        vec2 warp = vec2( fbm( along * 0.6 + 2.0 ), fbm( along * 0.6 + 7.0 ) ) - 0.5;
        float veil = smoothstep( 0.44, 0.80, fbm( along * vec2( 0.30, 1.9 ) + warp * 2.1 + 5.2 ) ) * 0.62;
        float flock = smoothstep( 0.50, 0.70, fbm( along * vec2( 1.5, 2.3 ) + warp * 1.4 + 21.0 ) ) * smoothstep( 0.42, 0.62, fbm( along * 0.45 + 13.0 ) ) * 0.72;
        float cloud = max( veil, flock ) * smoothstep( 0.03, 0.16, ray.y );
        vec3 lit = mix( vec3( 0.74, 0.70, 0.76 ), vec3( 1.75, 1.20, 0.72 ), side );
        col = mix( col, lit, cloud );
        col += vec3( 1.5, 0.86, 0.34 ) * pow( s, 12.0 ) * 0.36;
        col += vec3( 3.0, 1.9, 0.9 ) * pow( s, 80.0 ) * 0.62;
        col += vec3( 5.0, 3.8, 2.2 ) * pow( s, 650.0 );
        ${ground ? 'col = mix( col, vec3( 0.17, 0.125, 0.07 ) + col * 0.07, smoothstep( 0.015, -0.03, ray.y ) );' : ''}
        gl_FragColor = vec4( col, 1.0 );
      }`);
