import { HalfFloatType, Vector3, type Mesh, type Texture, type WebGLRenderer } from 'three';
import { TIME, warmSide, type Air, type RGB } from '../materials';
import { SKY_NOISE, bakeCube, bakeEnvironment, bakeMirror, painting, skyDome } from '../sky';

/** Haze over the bay: blue night, and the glow of downtown across the water. */
export const HAZE: Air['fog'] = { cool: [0.030, 0.034, 0.082], warm: [0.190, 0.070, 0.112], density: 0.00092 };

const vec = (v: RGB): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

/** Towards the moon, over the old town. */
export const MOON = new Vector3(-0.86, 0.36, 0.30).normalize();

const NIGHT = /* glsl */ `
  uniform vec3 glow;
  uniform vec3 moon;
  varying vec3 vRay;
  ${SKY_NOISE}
  vec3 night( vec3 ray ) {
    float h = max( ray.y, 0.0 );
    float s = max( dot( normalize( vec3( ray.x, 0.0, ray.z ) + 1e-5 ), normalize( vec3( glow.x, 0.0, glow.z ) ) ), 0.0 );
    float side = ${warmSide('s')};
    vec3 col = mix( ${vec(HAZE.cool)}, ${vec(HAZE.warm)}, side );
    // Lamps of a million people on the underside of the haze: orange low down, then violet.
    vec3 low = mix( vec3( 0.075, 0.045, 0.105 ), vec3( 0.34, 0.115, 0.115 ), side );
    col = mix( col, low, smoothstep( 0.0, 0.06, h ) );
    col = mix( col, vec3( 0.052, 0.034, 0.118 ), smoothstep( 0.05, 0.28, h ) );
    col = mix( col, vec3( 0.0075, 0.011, 0.042 ), smoothstep( 0.18, 0.75, h ) );
    // Broken clouds that the city lights from below, the moon from behind.
    vec2 uv = ray.xz / ( h + 0.16 );
    vec2 warp = vec2( fbm( uv * 0.8 + 3.0 ), fbm( uv * 0.8 + 8.0 ) ) - 0.5;
    float heap = fbm( uv * vec2( 0.8, 1.15 ) + warp * 1.5 + 21.0 );
    float cover = smoothstep( 0.47, 0.72, heap ) * smoothstep( 0.02, 0.12, ray.y );
    vec3 lit = mix( vec3( 0.105, 0.058, 0.120 ), vec3( 0.40, 0.140, 0.135 ), side ) * mix( 1.0, 0.42, smoothstep( 0.05, 0.6, h ) );
    float m = max( dot( ray, moon ), 0.0 );
    lit += vec3( 0.20, 0.24, 0.36 ) * pow( m, 18.0 ) * smoothstep( 0.8, 0.5, heap );
    col = mix( col, lit * ( 0.55 + 0.9 * smoothstep( 0.72, 0.5, heap ) ), cover * 0.86 );
    col += vec3( 0.10, 0.13, 0.22 ) * ( pow( m, 60.0 ) * 0.55 + pow( m, 700.0 ) * 1.2 );
    return col;
  }`;

/**
 * What cars mirror: the sky, and all around it the street as a car sees it, dark walls with bands
 * of lit windows. The rest of the street slides over it, see `surroundings` in cars/materials.ts.
 */
const AROUND = /* glsl */ `
  vec3 around( vec3 ray ) {
    vec3 col = night( ray ) * 1.25;
    float turn = atan( ray.z, ray.x ) * 3.5014, h = ray.y / max( length( ray.xz ), 1e-3 );
    float block = floor( turn * 1.0 );
    float top = 0.12 + 0.55 * hash( vec2( block, 3.0 ) ) * hash( vec2( block, 9.0 ) ) + 0.10 * hash( vec2( block, 5.0 ) );
    if ( h < top ) {
      vec2 cell = vec2( turn * 7.0, h * 26.0 );
      float on = step( 0.62, hash( floor( cell ) + 17.0 ) );
      vec2 q = abs( fract( cell ) - 0.5 );
      vec3 tone = mix( vec3( 1.0, 0.62, 0.30 ), vec3( 0.55, 0.75, 1.0 ), step( 0.66, hash( floor( cell ) + 5.0 ) ) );
      col = vec3( 0.020, 0.018, 0.036 ) + tone * 0.65 * on * step( q.x, 0.33 ) * step( q.y, 0.3 );
      // Shop windows and neon at street level.
      float n = hash( vec2( floor( turn * 2.0 ), 1.0 ) );
      vec3 neon = n < 0.3 ? vec3( 1.0, 0.10, 0.42 ) : n < 0.55 ? vec3( 0.08, 0.75, 1.0 ) : vec3( 1.0, 0.62, 0.28 );
      col += neon * 0.95 * smoothstep( 0.015, 0.03, h ) * smoothstep( 0.10, 0.075, h ) * step( 0.2, n );
    }
    return mix( col, vec3( 0.022, 0.020, 0.032 ), smoothstep( 0.01, -0.02, ray.y ) );
  }`;

const paint = (glow: Vector3, code: string, main: string): Mesh => painting({ glow: { value: glow }, moon: { value: MOON } }, `${NIGHT}\n${code}\nvoid main() { vec3 ray = normalize( vRay ); gl_FragColor = vec4( ${main}, 1.0 ); }`);

export const makeMirror = (renderer: WebGLRenderer, glow: Vector3): Texture => bakeMirror(renderer, paint(glow, '', 'night( vec3( ray.x, abs( ray.y ), ray.z ) )'));
export const makeEnvironment = (renderer: WebGLRenderer, glow: Vector3): Texture => bakeEnvironment(renderer, paint(glow, AROUND, 'around( ray )'));

/** Night over the bay with a moon and a few stars that the city could not drown. */
export function makeSky(renderer: WebGLRenderer, glow: Vector3): Mesh {
  const mesh = skyDome(
    { map: { value: bakeCube(renderer, 512, HalfFloatType, paint(glow, '', 'night( ray )')) }, moon: { value: MOON }, time: TIME },
    '', '',
    /* glsl */ `
      uniform samplerCube map;
      uniform vec3 moon;
      uniform float time;
      varying vec3 vRay;
      float hash3( vec3 p ) { return fract( sin( dot( p, vec3( 41.3, 289.1, 97.7 ) ) ) * 43758.5453 ); }
      void main() {
        vec3 ray = normalize( vRay );
        vec3 col = textureCube( map, ray ).rgb;
        vec3 cell = ray * 95.0, id = floor( cell );
        float r = hash3( id );
        if ( r > 0.9915 && ray.y > 0.12 ) {
          float d = length( fract( cell ) - 0.5 );
          float twinkle = 0.75 + 0.25 * sin( time * ( 2.0 + 5.0 * fract( r * 777.0 ) ) + r * 900.0 );
          col += vec3( 0.75, 0.82, 1.0 ) * smoothstep( 0.16, 0.0, d ) * twinkle * smoothstep( 0.12, 0.45, ray.y ) * smoothstep( 0.14, 0.05, col.r );
        }
        // Moon with a hint of its seas.
        float m = dot( ray, moon );
        if ( m > 0.9990 ) {
          float disc = smoothstep( 0.99962, 0.99968, m );
          col = mix( col, vec3( 1.25, 1.22, 1.08 ) * ( 0.86 + 0.14 * sin( ray.x * 190.0 ) * sin( ray.y * 230.0 ) ), disc );
        }
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  );
  return mesh;
}
