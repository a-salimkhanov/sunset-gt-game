import { HalfFloatType, Matrix3, UnsignedByteType, type Mesh, type Texture, type Vector3, type WebGLRenderer } from 'three';
import { TIME, warmSide, type Air, type RGB } from '../materials';
import { SKY_NOISE, bakeCube, bakeEnvironment, bakeMirror, painting, skyDome } from '../sky';

/** Haze over the pass: warm towards the sun, cool away from it. */
export const HAZE: Air['fog'] = { cool: [0.40, 0.275, 0.385], warm: [1.12, 0.42, 0.125], density: 0.00072 };

const vec = (v: RGB): string => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;

/** Clouds go once around the sky in this many seconds. */
const CLOUD_DAY = 5200;

/** Colour of a cloud from the inputs both the live sky and the baked reflections have. */
const cloudColour = /* glsl */ `
  // x = coverage, y = how much of the glowing underside shows.
  vec3 withClouds( vec3 col, vec2 cloud, float s ) {
    float side = ${warmSide('s')};
    vec3 body = mix( vec3( 0.25, 0.22, 0.38 ), vec3( 0.62, 0.30, 0.24 ), side );
    vec3 lit = mix( vec3( 0.70, 0.33, 0.36 ), vec3( 2.2, 0.74, 0.19 ), side );
    // Thin edges close to the sun light up.
    lit += vec3( 2.6, 1.25, 0.42 ) * pow( s, 26.0 ) * ( 1.0 - cloud.x );
    return mix( col, mix( body, lit, cloud.y ), cloud.x * 0.88 );
  }`;

/** The sky as the road mirrors it. */
export const makeMirror = (renderer: WebGLRenderer, sunDir: Vector3): Texture => bakeMirror(renderer, paintedSky(sunDir, 'all'));

/** Reflections for car paint, road and water: the sky above, warm ground below. */
export const makeEnvironment = (renderer: WebGLRenderer, sunDir: Vector3): Texture => bakeEnvironment(renderer, paintedSky(sunDir, 'all'));

/**
 * The sky as drawn every frame: gradient and glow baked into one cube map, clouds into
 * a second one that turns slowly, and a sharp sun disc on top.
 */
export function makeSky(renderer: WebGLRenderer, sunDir: Vector3): Mesh {
  const drift = { value: new Matrix3() };
  const mesh = skyDome(
    {
      map: { value: bakeCube(renderer, 256, HalfFloatType, paintedSky(sunDir, 'air')) },
      clouds: { value: bakeCube(renderer, 768, UnsignedByteType, paintedSky(sunDir, 'clouds')) },
      sunDir: { value: sunDir },
      drift,
    },
    'uniform mat3 drift;\n      varying vec3 vCloudRay;',
    'vCloudRay = drift * position;',
    /* glsl */ `
      uniform samplerCube map;
      uniform samplerCube clouds;
      uniform vec3 sunDir;
      varying vec3 vRay;
      varying vec3 vCloudRay;
      ${cloudColour}
      void main() {
        vec3 ray = normalize( vRay );
        float s = max( dot( ray, sunDir ), 0.0 );
        vec2 cloud = textureCube( clouds, vCloudRay ).rg;
        vec3 col = withClouds( textureCube( map, ray ).rgb, cloud, s );
        col += vec3( 24.0, 14.0, 5.5 ) * smoothstep( 0.99935, 0.99965, s ) * ( 1.0 - 0.75 * cloud.x );
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  );
  mesh.onBeforeRender = () => {
    const a = (TIME.value / CLOUD_DAY) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    drift.value.set(c, 0, s, 0, 1, 0, -s, 0, c);
    mesh.material.uniformsNeedUpdate = true;
  };
  return mesh;
}

/**
 * Procedural sunset, baked and never drawn live. `air`: gradient and glow. `clouds`:
 * coverage and light of the cloud layer. `all`: both plus the ground, for reflections.
 */
const paintedSky = (sunDir: Vector3, part: 'air' | 'clouds' | 'all'): Mesh =>
  painting({ sunDir: { value: sunDir } }, /* glsl */ `
      uniform vec3 sunDir;
      varying vec3 vRay;
      ${SKY_NOISE}
      ${cloudColour}
      vec3 air( vec3 ray, float s ) {
        float h = max( ray.y, 0.0 );
        float side = ${warmSide('s')};
        vec3 horizon = mix( ${vec(HAZE.cool)}, ${vec(HAZE.warm)}, side );
        // Opposite the sun: the pink band over the blue shadow of the earth.
        vec3 band = mix( vec3( 0.50, 0.26, 0.36 ), vec3( 1.02, 0.34, 0.11 ), side );
        vec3 mid = mix( vec3( 0.27, 0.23, 0.46 ), vec3( 0.66, 0.26, 0.21 ), side );
        vec3 zenith = vec3( 0.060, 0.095, 0.27 );
        vec3 col = mix( horizon, band, smoothstep( 0.0, 0.10, h ) );
        col = mix( col, mid, smoothstep( 0.07, 0.32, h ) );
        col = mix( col, zenith, smoothstep( 0.20, 0.80, h ) );
        col += vec3( 1.5, 0.52, 0.10 ) * pow( s, 14.0 ) * 0.34;
        col += vec3( 2.6, 1.15, 0.32 ) * pow( s, 90.0 ) * 0.7;
        col += vec3( 4.0, 2.6, 1.2 ) * pow( s, 700.0 );
        return col;
      }
      // Two decks on flat layers: long streaks high up, broken heaps lower down.
      vec2 clouds( vec3 ray ) {
        vec2 uv = ray.xz / ( max( ray.y, 0.0 ) + 0.11 );
        vec2 along = vec2( dot( uv, normalize( vec2( sunDir.z, - sunDir.x ) ) ), dot( uv, normalize( sunDir.xz ) ) );
        vec2 warp = vec2( fbm( along * 0.7 + 4.0 ), fbm( along * 0.7 + 9.0 ) ) - 0.5;
        float streaks = fbm( along * vec2( 0.45, 1.7 ) + warp * 1.6 + 3.7 );
        float heaps = fbm( along * vec2( 0.95, 1.35 ) + warp * 1.1 + 31.0 );
        float a = smoothstep( 0.50, 0.74, streaks ) * 0.72;
        float b = smoothstep( 0.53, 0.70, heaps );
        // The side of a heap that looks at the low sun is lit, the thick middle stays dark.
        float shade = fbm( along * vec2( 0.95, 1.35 ) + warp * 1.1 + 31.0 + vec2( 0.0, 0.16 ) );
        float lit = clamp( 0.42 + ( heaps - shade ) * 5.0, 0.0, 1.0 ) * ( 1.0 - 0.45 * smoothstep( 0.62, 0.8, heaps ) );
        float fade = smoothstep( 0.010, 0.085, ray.y );
        float cover = max( a, b ) * fade;
        return vec2( cover, mix( 0.86, lit, b ) );
      }
      void main() {
        vec3 ray = normalize( vRay );
        float s = max( dot( ray, sunDir ), 0.0 );
        ${part === 'air' ? 'gl_FragColor = vec4( air( ray, s ), 1.0 );' : ''}
        ${part === 'clouds' ? 'gl_FragColor = vec4( clouds( ray ), 0.0, 1.0 );' : ''}
        ${part === 'all' ? `
        vec3 col = withClouds( air( ray, s ), clouds( ray ), s );
        col = mix( col, vec3( 0.12, 0.085, 0.07 ) + col * 0.08, smoothstep( 0.015, -0.03, ray.y ) );
        gl_FragColor = vec4( col, 1.0 );` : ''}
      }`);
