import {
  BackSide, CubeCamera, HalfFloatType, LessEqualDepth, LinearFilter, LinearMipmapLinearFilter, Matrix3, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, UnsignedByteType, Vector3, WebGLCubeRenderTarget,
  type Texture, type TextureDataType, type WebGLRenderer,
} from 'three';
import { FOG, TIME } from './materials';

const vec = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;

/** Clouds go once around the sky in this many seconds. */
const CLOUD_DAY = 5200;

/** Colour of a cloud from the inputs both the live sky and the baked reflections have. */
const cloudColour = /* glsl */ `
  // x = coverage, y = how much of the glowing underside shows.
  vec3 withClouds( vec3 col, vec2 cloud, float s ) {
    float side = ${FOG.side('s')};
    vec3 body = mix( vec3( 0.25, 0.22, 0.38 ), vec3( 0.62, 0.30, 0.24 ), side );
    vec3 lit = mix( vec3( 0.70, 0.33, 0.36 ), vec3( 2.2, 0.74, 0.19 ), side );
    // Thin edges close to the sun light up.
    lit += vec3( 2.6, 1.25, 0.42 ) * pow( s, 26.0 ) * ( 1.0 - cloud.x );
    return mix( col, mix( body, lit, cloud.y ), cloud.x * 0.88 );
  }`;

/** Renders a painted sky into a cube map once and throws the painting away. */
function bakeCube(renderer: WebGLRenderer, size: number, type: TextureDataType, painted: Mesh, blurred = false): Texture {
  const target = new WebGLCubeRenderTarget(size, { type, minFilter: blurred ? LinearMipmapLinearFilter : LinearFilter, magFilter: LinearFilter, generateMipmaps: blurred });
  const scene = new Scene();
  scene.add(painted);
  new CubeCamera(0.1, 50, target).update(renderer, scene);
  painted.geometry.dispose();
  (painted.material as ShaderMaterial).dispose();
  return target.texture;
}

/** The sky as the road mirrors it. Smaller mip levels stand for rougher tarmac. */
export const makeMirror = (renderer: WebGLRenderer, sunDir: Vector3): Texture => bakeCube(renderer, 128, HalfFloatType, paintedSky(sunDir, 'all'), true);

/**
 * The sky as drawn every frame: gradient and glow baked into one cube map, clouds into
 * a second one that turns slowly, and a sharp sun disc on top. Drawn after everything
 * opaque, so hidden sky costs nothing.
 */
export function makeSky(renderer: WebGLRenderer, sunDir: Vector3): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthFunc: LessEqualDepth,
    uniforms: {
      map: { value: bakeCube(renderer, 256, HalfFloatType, paintedSky(sunDir, 'air')) },
      clouds: { value: bakeCube(renderer, 768, UnsignedByteType, paintedSky(sunDir, 'clouds')) },
      sunDir: { value: sunDir },
      drift: { value: new Matrix3() },
    },
    vertexShader: /* glsl */ `
      uniform mat3 drift;
      varying vec3 vRay;
      varying vec3 vCloudRay;
      void main() {
        vRay = position;
        vCloudRay = drift * position;
        // Rotation only, pinned to the far plane: the sky stays infinitely far away.
        gl_Position = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 );
        gl_Position.z = gl_Position.w * 0.999999;
      }`,
    fragmentShader: /* glsl */ `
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
  });
  const mesh = new Mesh(new SphereGeometry(10, 24, 16), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.onBeforeRender = () => {
    const a = (TIME.value / CLOUD_DAY) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    (material.uniforms.drift.value as Matrix3).set(c, 0, s, 0, 1, 0, -s, 0, c);
    material.uniformsNeedUpdate = true;
  };
  return mesh;
}

/**
 * Procedural sunset, baked and never drawn live. `air`: gradient and glow. `clouds`:
 * coverage and light of the cloud layer. `all`: both plus the ground, for reflections.
 */
function paintedSky(sunDir: Vector3, part: 'air' | 'clouds' | 'all'): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { sunDir: { value: sunDir } },
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sunDir;
      varying vec3 vRay;
      float hash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5453 ); }
      float noise( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
        return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
      }
      float fbm( vec2 p ) {
        float a = 0.5, v = 0.0;
        for ( int i = 0; i < 6; i ++ ) {
          v += a * noise( p );
          p = mat2( 0.8, 0.6, -0.6, 0.8 ) * p * 2.07 + 11.3;
          a *= 0.5;
        }
        return v;
      }
      ${cloudColour}
      vec3 air( vec3 ray, float s ) {
        float h = max( ray.y, 0.0 );
        float side = ${FOG.side('s')};
        vec3 horizon = mix( ${vec(FOG.cool)}, ${vec(FOG.warm)}, side );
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
      }`,
  });
  return new Mesh(new SphereGeometry(10, 32, 20), material);
}

/** Reflections for car paint, road and water: the sky above, warm ground below. */
export function makeEnvironment(renderer: WebGLRenderer, sunDir: Vector3): Texture {
  const scene = new Scene();
  const sky = paintedSky(sunDir, 'all');
  scene.add(sky);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.008, 0.1, 50);
  pmrem.dispose();
  sky.geometry.dispose();
  (sky.material as ShaderMaterial).dispose();
  return target.texture;
}
