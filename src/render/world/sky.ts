import {
  BackSide, CubeCamera, HalfFloatType, LessEqualDepth, LinearFilter, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLCubeRenderTarget,
  type Texture, type WebGLRenderer,
} from 'three';
import { FOG } from './materials';

const vec = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;

/**
 * The sky as drawn every frame: the painted one below, baked into a cube map, with a
 * sharp sun disc on top. Drawn after everything opaque, so hidden sky costs nothing.
 */
export function makeSky(renderer: WebGLRenderer, sunDir: Vector3): Mesh {
  const target = new WebGLCubeRenderTarget(768, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
  const scene = new Scene();
  scene.add(paintedSky(sunDir));
  new CubeCamera(0.1, 50, target).update(renderer, scene);
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthFunc: LessEqualDepth,
    uniforms: { map: { value: target.texture }, sunDir: { value: sunDir } },
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = position;
        // Rotation only, pinned to the far plane: the sky stays infinitely far away.
        gl_Position = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 );
        gl_Position.z = gl_Position.w * 0.999999;
      }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube map;
      uniform vec3 sunDir;
      varying vec3 vRay;
      void main() {
        vec3 ray = normalize( vRay );
        vec3 col = textureCube( map, vec3( - ray.x, ray.yz ) ).rgb;
        col += vec3( 22.0, 16.0, 9.0 ) * smoothstep( 0.99955, 0.99975, dot( ray, sunDir ) );
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(10, 24, 16), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  return mesh;
}

/** Procedural sunset: gradient, glow, streaks of cloud lit from below. Baked, never drawn live. */
function paintedSky(sunDir: Vector3, withGround = false): Mesh {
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
        f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
      }
      void main() {
        vec3 ray = normalize( vRay );
        float h = max( ray.y, 0.0 );
        float s = max( dot( ray, sunDir ), 0.0 );
        float side = 0.12 + 0.88 * s * s * s;
        vec3 horizon = mix( ${vec(FOG.cool)}, ${vec(FOG.warm)}, side );
        vec3 mid = mix( vec3( 0.40, 0.33, 0.50 ), vec3( 1.0, 0.50, 0.32 ), side * 0.8 );
        vec3 zenith = vec3( 0.105, 0.15, 0.36 );
        vec3 col = mix( horizon, mid, smoothstep( 0.0, 0.20, h ) );
        col = mix( col, zenith, smoothstep( 0.08, 0.72, h ) );
        // Cloud streaks on a flat layer, stretched across the sunset.
        vec2 uv = ray.xz / ( ray.y + 0.10 );
        float c = noise( uv * vec2( 0.9, 2.4 ) + 3.7 ) * 0.6 + noise( uv * vec2( 2.1, 6.0 ) ) * 0.3 + noise( uv * vec2( 5.0, 13.0 ) ) * 0.1;
        c = smoothstep( 0.50, 0.78, c ) * smoothstep( 0.015, 0.12, ray.y );
        vec3 lit = mix( vec3( 0.52, 0.36, 0.46 ), vec3( 2.1, 0.95, 0.42 ), side );
        col = mix( col, lit, c * 0.72 );
        col += vec3( 1.5, 0.72, 0.28 ) * pow( s, 24.0 ) * 0.55;
        col += vec3( 3.0, 2.0, 1.1 ) * pow( s, 420.0 );
        ${withGround ? 'col = mix( col, vec3( 0.13, 0.095, 0.075 ) + col * 0.10, smoothstep( 0.015, -0.03, ray.y ) );' : ''}
        gl_FragColor = vec4( col, 1.0 );
      }`,
  });
  return new Mesh(new SphereGeometry(10, 32, 20), material);
}

/** Reflections for car paint and water: the sky above, warm ground below. */
export function makeEnvironment(renderer: WebGLRenderer, sunDir: Vector3): Texture {
  const scene = new Scene();
  scene.add(paintedSky(sunDir, true));
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.008, 0.1, 50);
  pmrem.dispose();
  return target.texture;
}
